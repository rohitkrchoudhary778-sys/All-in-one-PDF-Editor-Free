import {
  DEFAULT_ADJUSTMENTS,
  type EditorLayer,
  type EditorPage,
  type ImageLayer,
  type PathLayer,
  type Rect2D,
  type ShapeLayer,
  type TextLayer,
} from '../types/editor';
import {
  applyThresholdToImageData,
  buildCanvasFilterString,
  getHandlePositions,
} from './documentMath';

// In-memory cache for decoded HTMLImageElements so 60fps interactive dragging stays smooth
const imageCache = new Map<string, HTMLImageElement>();
const loadingCallbacks = new Map<string, Set<() => void>>();

export function getCachedImage(src: string, onLoad?: () => void): HTMLImageElement | null {
  const existing = imageCache.get(src);
  if (existing && existing.complete && existing.naturalWidth > 0) {
    return existing;
  }
  if (onLoad) {
    if (!loadingCallbacks.has(src)) loadingCallbacks.set(src, new Set());
    loadingCallbacks.get(src)!.add(onLoad);
  }
  if (!existing) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const cbs = loadingCallbacks.get(src);
      if (cbs) {
        cbs.forEach((cb) => cb());
        loadingCallbacks.delete(src);
      }
    };
    img.src = src;
    imageCache.set(src, img);
  }
  return existing && existing.complete && existing.naturalWidth > 0 ? existing : null;
}

export function preloadPageAssets(page: EditorPage): Promise<void> {
  const srcs: string[] = [];
  if (page.baseImageDataUrl) srcs.push(page.baseImageDataUrl);
  for (const layer of page.layers) {
    if (layer.type === 'image') srcs.push(layer.src);
  }
  return Promise.all(
    srcs.map(
      (src) =>
        new Promise<void>((resolve) => {
          const cached = getCachedImage(src, () => resolve());
          if (cached) resolve();
        })
    )
  ).then(() => undefined);
}

export interface RenderOptions {
  selectedLayerId?: string | null;
  hoveredLayerId?: string | null;
  showSelectionUI?: boolean;
  showGrid?: boolean;
  zoom?: number;
  cropRect?: Rect2D | null;
  cloneSource?: { x: number; y: number } | null;
  onAssetLoad?: () => void;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  const safeWidth = Math.max(20, maxWidth);

  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }
    const words = para.split(' ');
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= safeWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawTextLayer(ctx: CanvasRenderingContext2D, layer: TextLayer): void {
  ctx.save();
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.translate(-layer.width / 2, -layer.height / 2);
  ctx.globalAlpha = layer.opacity;

  if (layer.backgroundColor && layer.backgroundColor !== 'transparent') {
    ctx.fillStyle = layer.backgroundColor;
    ctx.fillRect(0, 0, layer.width, layer.height);
  }

  const fontWeight = layer.fontWeight === 'bold' ? '700' : '400';
  const fontStyle = layer.fontStyle === 'italic' ? 'italic' : 'normal';
  ctx.font = `${fontStyle} ${fontWeight} ${layer.fontSize}px ${layer.fontFamily}`;
  ctx.fillStyle = layer.color;
  ctx.textBaseline = 'top';

  const pad = layer.padding ?? 2;
  const innerW = Math.max(10, layer.width - pad * 2);
  const lines = wrapTextLines(ctx, layer.text, innerW);
  const lineH = layer.fontSize * (layer.lineHeight || 1.25);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const y = pad + i * lineH;
    let x = pad;
    if (layer.textAlign === 'center') {
      ctx.textAlign = 'center';
      x = layer.width / 2;
    } else if (layer.textAlign === 'right') {
      ctx.textAlign = 'right';
      x = layer.width - pad;
    } else {
      ctx.textAlign = 'left';
    }

    if (layer.letterSpacing && 'letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.letterSpacing}px`;
    }
    ctx.fillText(line, x, y);

    if (layer.underline && line.length > 0) {
      const metrics = ctx.measureText(line);
      let ux = x;
      if (layer.textAlign === 'center') ux = x - metrics.width / 2;
      else if (layer.textAlign === 'right') ux = x - metrics.width;
      ctx.fillRect(ux, y + layer.fontSize * 1.02, metrics.width, Math.max(1, layer.fontSize * 0.07));
    }
  }

  ctx.restore();
}

function drawShapeLayer(ctx: CanvasRenderingContext2D, layer: ShapeLayer): void {
  ctx.save();
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.translate(-layer.width / 2, -layer.height / 2);
  ctx.globalAlpha = layer.opacity;

  const w = layer.width;
  const h = layer.height;

  if (layer.shapeKind === 'redact') {
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    return;
  }

  if (layer.shapeKind === 'line' || layer.shapeKind === 'arrow') {
    ctx.strokeStyle = layer.strokeColor;
    ctx.lineWidth = Math.max(1, layer.strokeWidth);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    if (layer.shapeKind === 'arrow') {
      const headLen = Math.min(24, Math.max(10, layer.strokeWidth * 3.5));
      const angle = 0;
      ctx.fillStyle = layer.strokeColor;
      ctx.beginPath();
      ctx.moveTo(w, h / 2);
      ctx.lineTo(w - headLen * Math.cos(angle - Math.PI / 6), h / 2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(w - headLen * Math.cos(angle + Math.PI / 6), h / 2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  ctx.beginPath();
  if (layer.shapeKind === 'ellipse') {
    ctx.ellipse(w / 2, h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
  } else if (layer.shapeKind === 'rounded') {
    const r = Math.min(layer.cornerRadius || 12, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.roundRect(0, 0, w, h, r);
  } else {
    ctx.rect(0, 0, w, h);
  }

  if (layer.fillColor && layer.fillColor !== 'transparent') {
    ctx.fillStyle = layer.fillColor;
    ctx.fill();
  }
  if (layer.strokeWidth > 0 && layer.strokeColor !== 'transparent') {
    ctx.strokeStyle = layer.strokeColor;
    ctx.lineWidth = layer.strokeWidth;
    ctx.stroke();
  }

  ctx.restore();
}

function drawPathLayer(ctx: CanvasRenderingContext2D, layer: PathLayer): void {
  if (layer.points.length === 0) return;
  ctx.save();
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.translate(-cx, -cy);

  ctx.globalAlpha = layer.toolKind === 'highlighter' ? Math.min(0.45, layer.opacity) : layer.opacity;
  if (layer.toolKind === 'highlighter') {
    ctx.globalCompositeOperation = 'multiply';
  }
  ctx.strokeStyle = layer.strokeColor;
  ctx.lineWidth = layer.strokeWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(layer.points[0].x, layer.points[0].y);
  if (layer.points.length === 1) {
    ctx.lineTo(layer.points[0].x + 0.1, layer.points[0].y + 0.1);
  } else {
    for (let i = 1; i < layer.points.length - 1; i++) {
      const midX = (layer.points[i].x + layer.points[i + 1].x) / 2;
      const midY = (layer.points[i].y + layer.points[i + 1].y) / 2;
      ctx.quadraticCurveTo(layer.points[i].x, layer.points[i].y, midX, midY);
    }
    const last = layer.points[layer.points.length - 1];
    ctx.lineTo(last.x, last.y);
  }
  ctx.stroke();
  ctx.restore();
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ImageLayer,
  onAssetLoad?: () => void
): void {
  const img = getCachedImage(layer.src, onAssetLoad);
  if (!img) return;
  ctx.save();
  const cx = layer.x + layer.width / 2;
  const cy = layer.y + layer.height / 2;
  ctx.translate(cx, cy);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.globalAlpha = layer.opacity;
  ctx.globalCompositeOperation = layer.blendMode || 'source-over';
  ctx.drawImage(img, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
  ctx.restore();
}

function drawLayer(
  ctx: CanvasRenderingContext2D,
  layer: EditorLayer,
  onAssetLoad?: () => void
): void {
  if (!layer.visible) return;
  switch (layer.type) {
    case 'text':
      drawTextLayer(ctx, layer);
      break;
    case 'shape':
      drawShapeLayer(ctx, layer);
      break;
    case 'path':
      drawPathLayer(ctx, layer);
      break;
    case 'image':
      drawImageLayer(ctx, layer, onAssetLoad);
      break;
  }
}

export function renderPageToCanvas(
  canvas: HTMLCanvasElement,
  page: EditorPage,
  options: RenderOptions = {}
): void {
  const {
    selectedLayerId,
    hoveredLayerId,
    showSelectionUI = false,
    showGrid = false,
    zoom = 1,
    cropRect = null,
    cloneSource = null,
    onAssetLoad,
  } = options;

  if (canvas.width !== page.width || canvas.height !== page.height) {
    canvas.width = page.width;
    canvas.height = page.height;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, page.width, page.height);

  // Page paper background
  if (page.backgroundColor !== 'transparent') {
    ctx.fillStyle = page.backgroundColor;
    ctx.fillRect(0, 0, page.width, page.height);
  }

  // Base image with non-destructive adjustments
  if (page.baseImageDataUrl) {
    const img = getCachedImage(page.baseImageDataUrl, onAssetLoad);
    if (img) {
      const adj = page.adjustments || DEFAULT_ADJUSTMENTS;
      const filterStr = buildCanvasFilterString(adj);

      if (adj.thresholdEnabled) {
        const scratch = document.createElement('canvas');
        scratch.width = page.width;
        scratch.height = page.height;
        const sctx = scratch.getContext('2d');
        if (sctx) {
          sctx.filter = filterStr;
          sctx.drawImage(img, 0, 0, page.width, page.height);
          sctx.filter = 'none';
          const imgData = sctx.getImageData(0, 0, page.width, page.height);
          applyThresholdToImageData(imgData.data, adj.thresholdValue);
          sctx.putImageData(imgData, 0, 0);
          ctx.drawImage(scratch, 0, 0);
        }
      } else {
        ctx.save();
        ctx.filter = filterStr;
        ctx.drawImage(img, 0, 0, page.width, page.height);
        ctx.restore();
      }
    }
  }

  // Draw all layers
  for (const layer of page.layers) {
    drawLayer(ctx, layer, onAssetLoad);
  }

  // Optional alignment grid
  if (showGrid) {
    ctx.save();
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.14)';
    ctx.lineWidth = Math.max(1, 1 / zoom);
    const step = 40;
    for (let x = step; x < page.width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, page.height);
      ctx.stroke();
    }
    for (let y = step; y < page.height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(page.width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Hover & Selection UI
  if (showSelectionUI) {
    const invZoom = 1 / Math.max(0.25, zoom);

    if (hoveredLayerId && hoveredLayerId !== selectedLayerId) {
      const hovered = page.layers.find((l) => l.id === hoveredLayerId);
      if (hovered && hovered.visible) {
        ctx.save();
        const cx = hovered.x + hovered.width / 2;
        const cy = hovered.y + hovered.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((hovered.rotation * Math.PI) / 180);
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
        ctx.lineWidth = 1.5 * invZoom;
        ctx.setLineDash([4 * invZoom, 3 * invZoom]);
        ctx.strokeRect(-hovered.width / 2, -hovered.height / 2, hovered.width, hovered.height);
        ctx.restore();
      }
    }

    if (selectedLayerId) {
      const selected = page.layers.find((l) => l.id === selectedLayerId);
      if (selected && selected.visible) {
        ctx.save();
        const cx = selected.x + selected.width / 2;
        const cy = selected.y + selected.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((selected.rotation * Math.PI) / 180);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2 * invZoom;
        ctx.strokeRect(-selected.width / 2, -selected.height / 2, selected.width, selected.height);
        ctx.restore();

        const rotateOffset = 26 * invZoom;
        const handles = getHandlePositions(
          { x: selected.x, y: selected.y, width: selected.width, height: selected.height },
          selected.rotation,
          rotateOffset
        );

        // Stem line to rotation handle
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.5 * invZoom;
        ctx.beginPath();
        ctx.moveTo(handles.n.x, handles.n.y);
        ctx.lineTo(handles.rotate.x, handles.rotate.y);
        ctx.stroke();

        const rSize = 4.5 * invZoom;
        const keys = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
        for (const k of keys) {
          const p = handles[k];
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 1.5 * invZoom;
          ctx.beginPath();
          ctx.rect(p.x - rSize, p.y - rSize, rSize * 2, rSize * 2);
          ctx.fill();
          ctx.stroke();
        }

        // Rotation knob
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(handles.rotate.x, handles.rotate.y, 5.5 * invZoom, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Clone source crosshair
    if (cloneSource) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.8 * invZoom;
      const r = 10 * invZoom;
      ctx.beginPath();
      ctx.arc(cloneSource.x, cloneSource.y, r, 0, Math.PI * 2);
      ctx.moveTo(cloneSource.x - r * 1.4, cloneSource.y);
      ctx.lineTo(cloneSource.x + r * 1.4, cloneSource.y);
      ctx.moveTo(cloneSource.x, cloneSource.y - r * 1.4);
      ctx.lineTo(cloneSource.x, cloneSource.y + r * 1.4);
      ctx.stroke();
      ctx.restore();
    }

    // Crop overlay
    if (cropRect && cropRect.width > 4 && cropRect.height > 4) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.beginPath();
      ctx.rect(0, 0, page.width, page.height);
      ctx.rect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
      ctx.fill('evenodd');

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2 * invZoom;
      ctx.strokeRect(cropRect.x, cropRect.y, cropRect.width, cropRect.height);
      ctx.restore();
    }
  }
}

export async function exportPageToDataUrl(
  page: EditorPage,
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
  quality = 0.94,
  scale = 1
): Promise<string> {
  await preloadPageAssets(page);
  const offscreen = document.createElement('canvas');
  renderPageToCanvas(offscreen, page, { showSelectionUI: false, showGrid: false });
  if (scale === 1) {
    return offscreen.toDataURL(mimeType, quality);
  }
  const scaled = document.createElement('canvas');
  scaled.width = Math.max(1, Math.round(page.width * scale));
  scaled.height = Math.max(1, Math.round(page.height * scale));
  const sctx = scaled.getContext('2d');
  if (sctx) {
    sctx.drawImage(offscreen, 0, 0, scaled.width, scaled.height);
  }
  return scaled.toDataURL(mimeType, quality);
}

export async function bakeAdjustmentsIntoBase(page: EditorPage): Promise<EditorPage> {
  await preloadPageAssets(page);
  const c = document.createElement('canvas');
  c.width = page.width;
  c.height = page.height;
  const ctx = c.getContext('2d');
  if (!ctx) return page;
  if (page.backgroundColor !== 'transparent') {
    ctx.fillStyle = page.backgroundColor;
    ctx.fillRect(0, 0, page.width, page.height);
  }
  if (page.baseImageDataUrl) {
    const img = getCachedImage(page.baseImageDataUrl);
    if (img) {
      const adj = page.adjustments;
      if (adj.thresholdEnabled) {
        const scratch = document.createElement('canvas');
        scratch.width = page.width;
        scratch.height = page.height;
        const sctx = scratch.getContext('2d')!;
        sctx.filter = buildCanvasFilterString(adj);
        sctx.drawImage(img, 0, 0, page.width, page.height);
        sctx.filter = 'none';
        const d = sctx.getImageData(0, 0, page.width, page.height);
        applyThresholdToImageData(d.data, adj.thresholdValue);
        sctx.putImageData(d, 0, 0);
        ctx.drawImage(scratch, 0, 0);
      } else {
        ctx.filter = buildCanvasFilterString(adj);
        ctx.drawImage(img, 0, 0, page.width, page.height);
        ctx.filter = 'none';
      }
    }
  }
  return {
    ...page,
    baseImageDataUrl: c.toDataURL('image/png'),
    adjustments: { ...DEFAULT_ADJUSTMENTS },
  };
}

export async function rotatePage90(page: EditorPage, clockwise = true): Promise<EditorPage> {
  await preloadPageAssets(page);
  let nextBase: string | null = null;
  if (page.baseImageDataUrl) {
    const img = getCachedImage(page.baseImageDataUrl);
    if (img) {
      const c = document.createElement('canvas');
      c.width = page.height;
      c.height = page.width;
      const ctx = c.getContext('2d')!;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(clockwise ? Math.PI / 2 : -Math.PI / 2);
      ctx.drawImage(img, -page.width / 2, -page.height / 2, page.width, page.height);
      nextBase = c.toDataURL('image/png');
    }
  }

  const nextLayers = page.layers.map((layer) => {
    const cx = layer.x + layer.width / 2;
    const cy = layer.y + layer.height / 2;
    const newCx = clockwise ? page.height - cy : cy;
    const newCy = clockwise ? cx : page.width - cx;
    const deltaDeg = clockwise ? 90 : -90;

    if (layer.type === 'path') {
      const nextPoints = layer.points.map((pt) => ({
        x: clockwise ? page.height - pt.y : pt.y,
        y: clockwise ? pt.x : page.width - pt.x,
      }));
      return {
        ...layer,
        x: newCx - layer.width / 2,
        y: newCy - layer.height / 2,
        points: nextPoints,
        rotation: (layer.rotation + deltaDeg + 360) % 360,
      };
    }

    return {
      ...layer,
      x: newCx - layer.width / 2,
      y: newCy - layer.height / 2,
      rotation: (layer.rotation + deltaDeg + 360) % 360,
    };
  });

  return {
    ...page,
    width: page.height,
    height: page.width,
    baseImageDataUrl: nextBase,
    layers: nextLayers,
  };
}

export async function flipBaseImage(
  page: EditorPage,
  axis: 'horizontal' | 'vertical'
): Promise<EditorPage> {
  await preloadPageAssets(page);
  const c = document.createElement('canvas');
  c.width = page.width;
  c.height = page.height;
  const ctx = c.getContext('2d')!;
  if (page.backgroundColor !== 'transparent') {
    ctx.fillStyle = page.backgroundColor;
    ctx.fillRect(0, 0, page.width, page.height);
  }
  if (page.baseImageDataUrl) {
    const img = getCachedImage(page.baseImageDataUrl);
    if (img) {
      ctx.save();
      ctx.translate(axis === 'horizontal' ? page.width : 0, axis === 'vertical' ? page.height : 0);
      ctx.scale(axis === 'horizontal' ? -1 : 1, axis === 'vertical' ? -1 : 1);
      ctx.drawImage(img, 0, 0, page.width, page.height);
      ctx.restore();
    }
  }
  return {
    ...page,
    baseImageDataUrl: c.toDataURL('image/png'),
  };
}

export async function cropPageToRect(page: EditorPage, rect: Rect2D): Promise<EditorPage> {
  await preloadPageAssets(page);
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const width = Math.max(40, Math.min(page.width - x, Math.round(rect.width)));
  const height = Math.max(40, Math.min(page.height - y, Math.round(rect.height)));

  let nextBase: string | null = null;
  if (page.baseImageDataUrl) {
    const img = getCachedImage(page.baseImageDataUrl);
    if (img) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, x, y, width, height, 0, 0, width, height);
      nextBase = c.toDataURL('image/png');
    }
  }

  const nextLayers = page.layers.map((layer) => {
    if (layer.type === 'path') {
      return {
        ...layer,
        x: layer.x - x,
        y: layer.y - y,
        points: layer.points.map((pt) => ({ x: pt.x - x, y: pt.y - y })),
      };
    }
    return {
      ...layer,
      x: layer.x - x,
      y: layer.y - y,
    };
  });

  return {
    ...page,
    width,
    height,
    baseImageDataUrl: nextBase,
    layers: nextLayers,
  };
}

export function cloneStampPixelsOnCanvas(
  baseCanvas: HTMLCanvasElement,
  sourcePoint: { x: number; y: number },
  targetPoint: { x: number; y: number },
  radius: number
): void {
  const ctx = baseCanvas.getContext('2d');
  if (!ctx) return;
  const r = Math.max(4, radius);
  const sx = Math.round(sourcePoint.x - r);
  const sy = Math.round(sourcePoint.y - r);
  const tx = Math.round(targetPoint.x - r);
  const ty = Math.round(targetPoint.y - r);
  const size = Math.ceil(r * 2);

  // Use a soft circular stamp buffer
  const stamp = document.createElement('canvas');
  stamp.width = size;
  stamp.height = size;
  const sctx = stamp.getContext('2d');
  if (!sctx) return;

  sctx.save();
  sctx.beginPath();
  sctx.arc(r, r, r, 0, Math.PI * 2);
  sctx.clip();
  sctx.drawImage(baseCanvas, sx, sy, size, size, 0, 0, size, size);
  sctx.restore();

  ctx.drawImage(stamp, tx, ty);
}

export function samplePixelColor(page: EditorPage, x: number, y: number): string {
  const c = document.createElement('canvas');
  renderPageToCanvas(c, page, { showSelectionUI: false });
  const ctx = c.getContext('2d');
  if (!ctx) return '#ffffff';
  const px = Math.max(0, Math.min(page.width - 1, Math.round(x)));
  const py = Math.max(0, Math.min(page.height - 1, Math.round(y)));
  const data = ctx.getImageData(px, py, 1, 1).data;
  return (
    '#' +
    [data[0], data[1], data[2]].map((v) => v.toString(16).padStart(2, '0')).join('')
  );
}

export async function createPageFromImageFile(file: File): Promise<EditorPage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported image format'));
    el.src = dataUrl;
  });

  const maxDim = 2200;
  let w = img.naturalWidth || 1200;
  let h = img.naturalHeight || 900;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);

  return {
    id: `page_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name.replace(/\.[^/.]+$/, ''),
    width: w,
    height: h,
    sourceType: 'image',
    backgroundColor: 'transparent',
    baseImageDataUrl: c.toDataURL('image/png'),
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    layers: [],
  };
}
