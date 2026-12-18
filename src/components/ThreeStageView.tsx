import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronUp,
  Layers,
  RotateCcw,
} from 'lucide-react';
import type { EditorPage, ThreeStageSettings } from '../types/editor';
import { preloadPageAssets, renderPageToCanvas } from '../utils/canvasRenderer';

interface ThreeStageViewProps {
  pages: EditorPage[];
  activePageIndex: number;
  onSelectPage: (idx: number) => void;
  onExit3D: () => void;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function createCuttingMatTexture(maxAniso: number): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b2029';
  ctx.fillRect(0, 0, size, size);

  // Subtle surface grain
  ctx.fillStyle = 'rgba(255,255,255,0.015)';
  for (let i = 0; i < 1800; i++) {
    ctx.fillRect((i * 7919) % size, (i * 6271) % size, 2, 2);
  }

  // Fine grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  const step = 64;
  for (let p = step; p < size; p += step) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Calibration border & crosshairs
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, size - 72, size - 72);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.35)';
  ctx.font = '600 18px monospace';
  ctx.fillText('METRIC STAGE 100MM', 52, size - 52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createScaleRulerTexture(maxAniso: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 64);

  ctx.strokeStyle = '#1e293b';
  for (let x = 16; x <= 496; x += 8) {
    const major = (x - 16) % 40 === 0;
    ctx.lineWidth = major ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, major ? 26 : 14);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 124);
  grad.addColorStop(0, 'rgba(0,0,0,0.65)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRoundedRectShape(w: number, h: number, r: number): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = w / 2;
  const hh = h / 2;
  const rad = Math.min(r, hw * 0.4, hh * 0.4);
  shape.moveTo(-hw + rad, -hh);
  shape.lineTo(hw - rad, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + rad);
  shape.lineTo(hw, hh - rad);
  shape.quadraticCurveTo(hw, hh, hw - rad, hh);
  shape.lineTo(-hw + rad, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - rad);
  shape.lineTo(-hw, -hh + rad);
  shape.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
  return shape;
}

export function ThreeStageView({
  pages,
  activePageIndex,
  onSelectPage,
  onExit3D,
}: ThreeStageViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [settings, setSettings] = useState<ThreeStageSettings>({
    layout: 'stack',
    lighting: 'daylight',
    finish: 'matte',
    explodedGap: 0.35,
  });
  const [webglError, setWebglError] = useState<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const activeIdxRef = useRef(activePageIndex);
  activeIdxRef.current = activePageIndex;

  const sceneHandlesRef = useRef<{
    requestRender: () => void;
    rebuildPages: () => void;
    applyLighting: (mode: ThreeStageSettings['lighting']) => void;
    applyFinish: (finish: ThreeStageSettings['finish']) => void;
    resetCamera: () => void;
    exportSnapshot: () => void;
  } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((v) => !v);
      } else if (e.key === 'Escape') {
        onExit3D();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExit3D]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL (SwiftShader / llvmpipe / WARP) from renderer string
    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser context.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.94;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    renderer.setSize(width, height);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1016);
    scene.fog = new THREE.FogExp2(0x0d1016, 0.042);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(2.8, 3.2, 4.4);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.55, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.8;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();

    // Lighting Rig: Warm key + Cool Hemisphere + Rim
    const hemiLight = new THREE.HemisphereLight(0xcbd5e1, 0x1e293b, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.35);
    keyLight.position.set(4.5, 6.5, 4.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 4;
    keyLight.shadow.camera.bottom = -4;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.9);
    rimLight.position.set(-4, 3.5, -4);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: Array<{ dispose: () => void }> = [envTex];

    // Studio Ground Plane
    const floorGeo = new THREE.PlaneGeometry(40, 40);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0f131b,
      roughness: 0.9,
      metalness: 0.05,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    scene.add(floor);
    disposables.push(floorGeo, floorMat);

    // Composite 8-Part Procedural Studio Drafting Plinth (THREE.Group, bottom-center pivoted at y=0)
    const plinthGroup = new THREE.Group();
    scene.add(plinthGroup);

    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.CircleGeometry(3.2, 40);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.005;
    plinthGroup.add(shadowDisc);
    disposables.push(shadowTex, shadowGeo, shadowMat);

    // Part 1: Beveled Anodized Aluminum Base
    const baseShape = createRoundedRectShape(4.2, 3.2, 0.14);
    const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    baseGeo.rotateX(-Math.PI / 2);
    const aluminumMat = new THREE.MeshStandardMaterial({
      color: 0x2b313c,
      metalness: 0.85,
      roughness: 0.28,
    });
    const baseMesh = new THREE.Mesh(baseGeo, aluminumMat);
    baseMesh.position.y = 0.025;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    plinthGroup.add(baseMesh);
    disposables.push(baseGeo, aluminumMat);

    // Part 2: Matte Slate Cutting Mat Inset
    const matTex = createCuttingMatTexture(maxAniso);
    const matGeo = new THREE.BoxGeometry(3.9, 0.02, 2.9);
    const matSurface = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: matTex,
      roughness: 0.86,
      metalness: 0.04,
    });
    const matMesh = new THREE.Mesh(matGeo, matSurface);
    matMesh.position.y = 0.18;
    matMesh.receiveShadow = true;
    plinthGroup.add(matMesh);
    disposables.push(matTex, matGeo, matSurface);

    // Part 3-6: Four Brushed Brass Corner Registration Brackets
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd4a34b,
      metalness: 0.92,
      roughness: 0.22,
    });
    const bracketGeo = new THREE.BoxGeometry(0.28, 0.04, 0.08);
    const bracketShortGeo = new THREE.BoxGeometry(0.08, 0.04, 0.28);
    disposables.push(brassMat, bracketGeo, bracketShortGeo);

    const corners: Array<[number, number, number, number]> = [
      [-1.92, -1.42, 1, 1],
      [1.92, -1.42, -1, 1],
      [-1.92, 1.42, 1, -1],
      [1.92, 1.42, -1, -1],
    ];
    for (const [cx, cz, sx, sz] of corners) {
      const b1 = new THREE.Mesh(bracketGeo, brassMat);
      b1.position.set(cx + sx * 0.1, 0.2, cz);
      b1.castShadow = true;
      const b2 = new THREE.Mesh(bracketShortGeo, brassMat);
      b2.position.set(cx, 0.2, cz + sz * 0.1);
      b2.castShadow = true;
      plinthGroup.add(b1, b2);
    }

    // Part 7: Stainless Steel Precision Scale Rail
    const rulerTex = createScaleRulerTexture(maxAniso);
    const rulerGeo = new THREE.BoxGeometry(3.4, 0.028, 0.16);
    const rulerMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: rulerTex,
      metalness: 0.72,
      roughness: 0.26,
    });
    const rulerMesh = new THREE.Mesh(rulerGeo, rulerMat);
    rulerMesh.position.set(0, 0.205, 1.32);
    rulerMesh.castShadow = true;
    plinthGroup.add(rulerMesh);
    disposables.push(rulerTex, rulerGeo, rulerMat);

    // Part 8: LatheGeometry Calibration Pins
    const pinPts = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.055, 0),
      new THREE.Vector2(0.055, 0.02),
      new THREE.Vector2(0.032, 0.03),
      new THREE.Vector2(0.032, 0.085),
      new THREE.Vector2(0.042, 0.095),
      new THREE.Vector2(0, 0.105),
    ];
    const pinGeo = new THREE.LatheGeometry(pinPts, 20);
    const pin1 = new THREE.Mesh(pinGeo, brassMat);
    pin1.position.set(-1.72, 0.19, 1.32);
    pin1.castShadow = true;
    const pin2 = new THREE.Mesh(pinGeo, brassMat);
    pin2.position.set(1.72, 0.19, 1.32);
    pin2.castShadow = true;
    plinthGroup.add(pin1, pin2);
    disposables.push(pinGeo);

    // Document Pages Container
    const pagesGroup = new THREE.Group();
    scene.add(pagesGroup);

    interface PageNode {
      group: THREE.Group;
      sheetMat: THREE.MeshStandardMaterial;
      basePlaneMat: THREE.MeshStandardMaterial;
      textOverlayMesh: THREE.Mesh | null;
      annotOverlayMesh: THREE.Mesh | null;
      targetPos: THREE.Vector3;
      targetRot: THREE.Euler;
      pageDisposables: Array<{ dispose: () => void }>;
    }

    let pageNodes: PageNode[] = [];
    let isDisposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let cameraGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
    let lastTime = performance.now();

    function clearPageNodes() {
      for (const node of pageNodes) {
        pagesGroup.remove(node.group);
        node.pageDisposables.forEach((d) => d.dispose());
      }
      pageNodes = [];
    }

    async function rebuildPages() {
      clearPageNodes();
      const currentPages = pagesRef.current;
      const activeIdx = activeIdxRef.current;

      await Promise.all(currentPages.map((p) => preloadPageAssets(p)));
      if (isDisposed) return;

      for (let i = 0; i < currentPages.length; i++) {
        const page = currentPages[i];
        const aspect = page.width / Math.max(1, page.height);
        const docH = 2.05;
        const docW = Math.min(2.7, docH * aspect);

        const group = new THREE.Group();
        const pageDisposables: Array<{ dispose: () => void }> = [];

        // Beveled Backing Sheet
        const backingShape = createRoundedRectShape(docW + 0.04, docH + 0.04, 0.02);
        const backingGeo = new THREE.ExtrudeGeometry(backingShape, {
          depth: 0.024,
          bevelEnabled: true,
          bevelThickness: 0.006,
          bevelSize: 0.006,
          bevelSegments: 2,
        });
        const finish = settingsRef.current.finish;
        const sheetMat = new THREE.MeshStandardMaterial({
          color: finish === 'aluminum' ? 0xcbd5e1 : 0xf1f5f9,
          roughness: finish === 'satin' ? 0.25 : finish === 'aluminum' ? 0.28 : 0.78,
          metalness: finish === 'aluminum' ? 0.8 : 0.05,
        });
        const backingMesh = new THREE.Mesh(backingGeo, sheetMat);
        backingMesh.castShadow = true;
        backingMesh.receiveShadow = true;
        backingMesh.position.z = -0.026;
        group.add(backingMesh);
        pageDisposables.push(backingGeo, sheetMat);

        const isActive = i === activeIdx;

        // Base Canvas Texture (if active, separate base from text/annotations so Exploded View separates real layers!)
        const baseCanvas = document.createElement('canvas');
        renderPageToCanvas(
          baseCanvas,
          isActive ? { ...page, layers: [] } : page,
          { showSelectionUI: false, showGrid: false }
        );
        const baseTex = new THREE.CanvasTexture(baseCanvas);
        baseTex.colorSpace = THREE.SRGBColorSpace;
        baseTex.anisotropy = maxAniso;

        const faceGeo = new THREE.PlaneGeometry(docW, docH);
        const basePlaneMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          map: baseTex,
          roughness: finish === 'satin' ? 0.28 : 0.75,
          metalness: 0.02,
        });
        const baseFace = new THREE.Mesh(faceGeo, basePlaneMat);
        baseFace.position.z = 0.006;
        group.add(baseFace);
        pageDisposables.push(baseTex, faceGeo, basePlaneMat);

        let textOverlayMesh: THREE.Mesh | null = null;
        let annotOverlayMesh: THREE.Mesh | null = null;

        const hasTextLayers = page.layers.some((l) => l.type === 'text');
        const hasAnnotLayers = page.layers.some((l) => l.type !== 'text');

        if (isActive && hasTextLayers) {
          // Exploded Layer 1: Editable Text Layers
          const textCanvas = document.createElement('canvas');
          renderPageToCanvas(
            textCanvas,
            {
              ...page,
              backgroundColor: 'transparent',
              baseImageDataUrl: null,
              layers: page.layers.filter((l) => l.type === 'text'),
            },
            { showSelectionUI: false }
          );
          const textTex = new THREE.CanvasTexture(textCanvas);
          textTex.colorSpace = THREE.SRGBColorSpace;
          textTex.anisotropy = maxAniso;

          const textMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: textTex,
            transparent: true,
            roughness: 0.55,
            depthWrite: false,
          });
          textOverlayMesh = new THREE.Mesh(faceGeo, textMat);
          textOverlayMesh.position.z = 0.03;
          group.add(textOverlayMesh);
          pageDisposables.push(textTex, textMat);
        }

        if (isActive && hasAnnotLayers) {
          // Exploded Layer 2: Shapes, Brush Strokes, Signatures, Redactions
          const annotCanvas = document.createElement('canvas');
          renderPageToCanvas(
            annotCanvas,
            {
              ...page,
              backgroundColor: 'transparent',
              baseImageDataUrl: null,
              layers: page.layers.filter((l) => l.type !== 'text'),
            },
            { showSelectionUI: false }
          );
          const annotTex = new THREE.CanvasTexture(annotCanvas);
          annotTex.colorSpace = THREE.SRGBColorSpace;
          annotTex.anisotropy = maxAniso;

          const annotMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: annotTex,
            transparent: true,
            roughness: 0.45,
            depthWrite: false,
          });
          annotOverlayMesh = new THREE.Mesh(faceGeo, annotMat);
          annotOverlayMesh.position.z = 0.055;
          group.add(annotOverlayMesh);
          pageDisposables.push(annotTex, annotMat);
        }

        pagesGroup.add(group);
        pageNodes.push({
          group,
          sheetMat,
          basePlaneMat,
          textOverlayMesh,
          annotOverlayMesh,
          targetPos: new THREE.Vector3(),
          targetRot: new THREE.Euler(),
          pageDisposables,
        });
      }

      computeLayoutTargets(true);
      requestRender();
    }

    function computeLayoutTargets(snap = false) {
      const { layout } = settingsRef.current;
      const activeIdx = activeIdxRef.current;
      const total = pageNodes.length;

      pageNodes.forEach((node, i) => {
        const rel = i - activeIdx;
        if (layout === 'flat') {
          node.targetPos.set(rel * 2.25, 0.25, 0);
          node.targetRot.set(-Math.PI / 2, 0, 0);
        } else if (layout === 'spread') {
          node.targetPos.set(rel * 1.95, 1.28, -Math.abs(rel) * 0.25);
          node.targetRot.set(-0.18, rel * -0.14, 0);
        } else if (layout === 'carousel') {
          const angle = (rel / Math.max(1, total)) * Math.PI * 1.3;
          const radius = 1.85;
          node.targetPos.set(Math.sin(angle) * radius, 1.28, Math.cos(angle) * radius - radius + 0.3);
          node.targetRot.set(-0.1, angle, 0);
        } else {
          // 'stack': active page rises angled slightly forward, others stacked cleanly behind
          if (i === activeIdx) {
            node.targetPos.set(0, 1.28, 0.35);
            node.targetRot.set(-0.22, 0.08, 0);
          } else {
            const offset = i - activeIdx;
            node.targetPos.set(offset * 0.16, 1.22 - Math.abs(offset) * 0.03, -Math.abs(offset) * 0.18 - 0.15);
            node.targetRot.set(-0.22, offset * 0.05, 0);
          }
        }

        if (snap) {
          node.group.position.copy(node.targetPos);
          node.group.rotation.copy(node.targetRot);
        }
      });
    }

    function applyLighting(mode: ThreeStageSettings['lighting']) {
      if (mode === 'editorial') {
        scene.background = new THREE.Color(0x161210);
        (scene.fog as THREE.FogExp2).color.setHex(0x161210);
        keyLight.color.setHex(0xffd7a8);
        keyLight.intensity = 1.5;
        hemiLight.color.setHex(0xfde68a);
        hemiLight.groundColor.setHex(0x292524);
        hemiLight.intensity = 0.55;
        rimLight.color.setHex(0xf59e0b);
        rimLight.intensity = 0.85;
      } else if (mode === 'darkroom') {
        scene.background = new THREE.Color(0x06080c);
        (scene.fog as THREE.FogExp2).color.setHex(0x06080c);
        keyLight.color.setHex(0xe2e8f0);
        keyLight.intensity = 1.25;
        hemiLight.color.setHex(0x64748b);
        hemiLight.groundColor.setHex(0x090d14);
        hemiLight.intensity = 0.35;
        rimLight.color.setHex(0x38bdf8);
        rimLight.intensity = 1.1;
      } else {
        scene.background = new THREE.Color(0x0d1016);
        (scene.fog as THREE.FogExp2).color.setHex(0x0d1016);
        keyLight.color.setHex(0xfff1dc);
        keyLight.intensity = 1.35;
        hemiLight.color.setHex(0xcbd5e1);
        hemiLight.groundColor.setHex(0x1e293b);
        hemiLight.intensity = 0.65;
        rimLight.color.setHex(0x93c5fd);
        rimLight.intensity = 0.75;
      }
      requestRender();
    }

    function applyFinish(finish: ThreeStageSettings['finish']) {
      for (const node of pageNodes) {
        node.sheetMat.color.setHex(finish === 'aluminum' ? 0xcbd5e1 : 0xf1f5f9);
        node.sheetMat.roughness = finish === 'satin' ? 0.25 : finish === 'aluminum' ? 0.28 : 0.78;
        node.sheetMat.metalness = finish === 'aluminum' ? 0.8 : 0.05;
        node.basePlaneMat.roughness = finish === 'satin' ? 0.28 : 0.75;
      }
      requestRender();
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function stepTransitions(dt: number): boolean {
      let moving = false;
      computeLayoutTargets(false);
      const { explodedGap } = settingsRef.current;

      for (const node of pageNodes) {
        const px = THREE.MathUtils.damp(node.group.position.x, node.targetPos.x, 8, dt);
        const py = THREE.MathUtils.damp(node.group.position.y, node.targetPos.y, 8, dt);
        const pz = THREE.MathUtils.damp(node.group.position.z, node.targetPos.z, 8, dt);
        const rx = THREE.MathUtils.damp(node.group.rotation.x, node.targetRot.x, 8, dt);
        const ry = THREE.MathUtils.damp(node.group.rotation.y, node.targetRot.y, 8, dt);
        const rz = THREE.MathUtils.damp(node.group.rotation.z, node.targetRot.z, 8, dt);

        if (
          Math.abs(px - node.targetPos.x) > 0.002 ||
          Math.abs(py - node.targetPos.y) > 0.002 ||
          Math.abs(pz - node.targetPos.z) > 0.002 ||
          Math.abs(rx - node.targetRot.x) > 0.002 ||
          Math.abs(ry - node.targetRot.y) > 0.002
        ) {
          moving = true;
        }
        node.group.position.set(px, py, pz);
        node.group.rotation.set(rx, ry, rz);

        if (node.textOverlayMesh) {
          const targetZ = 0.015 + explodedGap * 0.42;
          const nz = THREE.MathUtils.damp(node.textOverlayMesh.position.z, targetZ, 10, dt);
          if (Math.abs(nz - targetZ) > 0.002) moving = true;
          node.textOverlayMesh.position.z = nz;
        }
        if (node.annotOverlayMesh) {
          const targetZ = 0.025 + explodedGap * 0.85;
          const nz = THREE.MathUtils.damp(node.annotOverlayMesh.position.z, targetZ, 10, dt);
          if (Math.abs(nz - targetZ) > 0.002) moving = true;
          node.annotOverlayMesh.position.z = nz;
        }
      }

      if (cameraGoal) {
        _vec3A.set(
          THREE.MathUtils.damp(camera.position.x, cameraGoal.pos.x, 7, dt),
          THREE.MathUtils.damp(camera.position.y, cameraGoal.pos.y, 7, dt),
          THREE.MathUtils.damp(camera.position.z, cameraGoal.pos.z, 7, dt)
        );
        _vec3B.set(
          THREE.MathUtils.damp(controls.target.x, cameraGoal.target.x, 7, dt),
          THREE.MathUtils.damp(controls.target.y, cameraGoal.target.y, 7, dt),
          THREE.MathUtils.damp(controls.target.z, cameraGoal.target.z, 7, dt)
        );
        camera.position.copy(_vec3A);
        controls.target.copy(_vec3B);
        if (_vec3A.distanceTo(cameraGoal.pos) < 0.01) {
          cameraGoal = null;
        } else {
          moving = true;
        }
      }

      return moving;
    }

    function requestRender() {
      if (isDisposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (isDisposed) return;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        renderDirty = false;

        const stillMoving = stepTransitions(dt);
        const controlsMoved = controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!isDisposed && (renderDirty || stillMoving || (!isSoftwareGl && controlsMoved))) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const onControlStart = () => {
      cameraGoal = null;
    };
    const onControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    const onResize = () => {
      if (!container || isDisposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    sceneHandlesRef.current = {
      requestRender,
      rebuildPages,
      applyLighting,
      applyFinish,
      resetCamera: () => {
        cameraGoal = {
          pos: new THREE.Vector3(2.8, 3.2, 4.4),
          target: new THREE.Vector3(0, 0.75, 0),
        };
        requestRender();
      },
      exportSnapshot: () => {
        renderer.render(scene, camera);
        const url = renderer.domElement.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = url;
        a.download = `folioforge-3d-stage-${Date.now()}.png`;
        a.click();
      },
    };

    rebuildPages();
    applyLighting(settingsRef.current.lighting);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      window.removeEventListener('resize', onResize);
      clearPageNodes();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      sceneHandlesRef.current = null;
    };
  }, []);

  // Sync live pages / active page changes to 3D stage
  useEffect(() => {
    sceneHandlesRef.current?.rebuildPages();
  }, [pages, activePageIndex]);

  useEffect(() => {
    sceneHandlesRef.current?.applyLighting(settings.lighting);
  }, [settings.lighting]);

  useEffect(() => {
    sceneHandlesRef.current?.applyFinish(settings.finish);
  }, [settings.finish]);

  useEffect(() => {
    sceneHandlesRef.current?.requestRender();
  }, [settings.layout, settings.explodedGap]);

  return (
    <div
      className="relative w-full h-screen overflow-hidden bg-[#0d1016] select-none"
      data-testid="three-stage-viewport"
    >
      {/* Isolated WebGL mount outside React overlays */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0d1016] text-slate-300">
          <div className="max-w-md text-center p-6 border border-slate-800 rounded-xl bg-[#131720]">
            <p className="text-base font-medium text-white mb-2">3D Viewport Unavailable</p>
            <p className="text-sm text-slate-400 mb-4">{webglError}</p>
            <button
              type="button"
              onClick={onExit3D}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 transition-colors"
            >
              Return to 2D Editor
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Navigation Overlay (solid surface, zero backdrop-blur over WebGL) */}
      <div className="absolute top-4 left-4 z-10 flex items-center gap-3">
        <button
          type="button"
          onClick={onExit3D}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#141821]/95 border border-slate-700/80 text-xs font-medium text-slate-100 hover:bg-[#1c222e] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-amber-400" />
          Back to 2D Editor
        </button>
        <div className="px-3 py-2 rounded-lg bg-[#141821]/90 border border-slate-800 text-xs text-slate-300 whitespace-nowrap">
          <span>3D Document Stage</span>
          <span className="mx-2 text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono-tabular text-slate-400">
            Page {activePageIndex + 1} / {pages.length}
          </span>
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (<= 15% viewport footprint, solid rgba surface) */}
      <div className="fixed bottom-4 inset-x-0 z-20 flex flex-col items-center pointer-events-none px-4">
        <div
          className="w-[min(1060px,96vw)] transition-transform duration-200 pointer-events-auto"
          style={{
            transform: dockOpen ? 'translateY(0)' : 'translateY(calc(100% + 24px))',
          }}
        >
          <div className="flex justify-center mb-1.5">
            <button
              type="button"
              onClick={() => setDockOpen((v) => !v)}
              aria-label={dockOpen ? 'Hide 3D controls' : 'Show 3D controls'}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#141821]/95 border border-b-0 border-slate-700/80 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
            >
              {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              {dockOpen ? 'Hide Controls (H)' : 'Show Controls (H)'}
            </button>
          </div>

          <div className="bg-[#141821]/95 border border-slate-700/80 rounded-xl px-3.5 py-2.5 shadow-2xl flex flex-wrap items-center justify-between gap-2.5">
          {/* Layout Modes */}
          <div className="flex items-center gap-1 bg-[#0c0f15] p-1 rounded-lg border border-slate-800">
            {(['stack', 'spread', 'carousel', 'flat'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setSettings((s) => ({ ...s, layout: mode }))}
                className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  settings.layout === mode
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Exploded Layer Separation Slider */}
          <label className="flex items-center gap-2.5 text-xs text-slate-300">
            <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="whitespace-nowrap">Explode Layers</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={settings.explodedGap}
              onChange={(e) =>
                setSettings((s) => ({ ...s, explodedGap: parseFloat(e.target.value) }))
              }
              className="w-24 accent-amber-500 cursor-pointer"
              aria-label="Explode 3D Layers"
            />
            <span className="font-mono-tabular text-[11px] text-slate-400 w-8 text-right">
              {Math.round(settings.explodedGap * 100)}%
            </span>
          </label>

          {/* Lighting & Finish Selectors */}
          <div className="flex items-center gap-2">
            <select
              aria-label="Studio Lighting Preset"
              value={settings.lighting}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  lighting: e.target.value as ThreeStageSettings['lighting'],
                }))
              }
              className="bg-[#0c0f15] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="daylight">Daylight Studio</option>
              <option value="editorial">Warm Editorial</option>
              <option value="darkroom">Darkroom Contrast</option>
            </select>

            <select
              aria-label="Sheet Finish Preset"
              value={settings.finish}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  finish: e.target.value as ThreeStageSettings['finish'],
                }))
              }
              className="bg-[#0c0f15] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
            >
              <option value="matte">Matte Archival</option>
              <option value="satin">Satin Photo</option>
              <option value="aluminum">Mounted Aluminum</option>
            </select>
          </div>

          {/* Page Navigation & Snapshots */}
          <div className="flex items-center gap-1.5">
            {pages.length > 1 && (
              <div className="flex items-center gap-1 bg-[#0c0f15] px-1.5 py-1 rounded-lg border border-slate-800">
                {pages.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectPage(idx)}
                    aria-label={`Focus Page ${idx + 1}`}
                    className={`px-2 py-0.5 text-[11px] font-mono-tabular rounded transition-colors cursor-pointer ${
                      idx === activePageIndex
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    P{idx + 1}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => sceneHandlesRef.current?.resetCamera()}
              title="Reset 3D Camera"
              aria-label="Reset 3D Camera"
              className="p-1.5 rounded-lg bg-[#0c0f15] border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => sceneHandlesRef.current?.exportSnapshot()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Save 3D PNG
            </button>
          </div>
        </div>
        </div>
      </div>

      {/* Collapsed Floating Re-open Button */}
      {!dockOpen && (
        <button
          type="button"
          onClick={() => setDockOpen(true)}
          aria-label="Show 3D controls"
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#141821]/95 border border-slate-700 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
        >
          <ChevronUp className="w-3.5 h-3.5 text-amber-400" />
          Show Controls (H)
        </button>
      )}
    </div>
  );
}
