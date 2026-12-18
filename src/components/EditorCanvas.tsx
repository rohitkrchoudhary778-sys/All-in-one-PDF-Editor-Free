import { useEffect, useRef, useState } from 'react';
import { Check, Upload, X } from 'lucide-react';
import type {
  EditorLayer,
  EditorPage,
  EditorTool,
  PathLayer,
  Point2D,
  Rect2D,
  ResizeHandle,
  ShapeKind,
  ShapeLayer,
  TextLayer,
} from '../types/editor';
import {
  createLayerId,
  getResizeHandleAtPoint,
  hitTestLayers,
  screenToCanvas,
} from '../utils/documentMath';
import {
  cloneStampPixelsOnCanvas,
  getCachedImage,
  renderPageToCanvas,
  samplePixelColor,
} from '../utils/canvasRenderer';

interface EditorCanvasProps {
  page: EditorPage;
  zoom: number;
  pan: Point2D;
  onPanChange: (nextPan: Point2D) => void;
  onZoomChange: (nextZoom: number) => void;
  activeTool: EditorTool;
  activeShapeKind: ShapeKind;
  strokeColor: string;
  fillColor: string;
  brushSize: number;
  toolOpacity: number;
  selectedLayerId: string | null;
  onSelectLayer: (id: string | null) => void;
  onUpdatePage: (updater: (prev: EditorPage) => EditorPage, recordHistory?: boolean) => void;
  onImportFiles: (files: FileList) => void;
  showGrid: boolean;
  onToolChange: (tool: EditorTool) => void;
}

type InteractionState =
  | { kind: 'none' }
  | { kind: 'pan'; startClient: Point2D; startPan: Point2D }
  | {
      kind: 'drag-layer';
      layerId: string;
      startPt: Point2D;
      origX: number;
      origY: number;
      origPoints?: Point2D[];
      moved: boolean;
    }
  | {
      kind: 'resize-layer';
      layerId: string;
      handle: ResizeHandle;
      startPt: Point2D;
      origRect: Rect2D;
      origRotation: number;
      origPoints?: Point2D[];
    }
  | {
      kind: 'rotate-layer';
      layerId: string;
      center: Point2D;
      startAngle: number;
      origRotation: number;
    }
  | {
      kind: 'draw-path';
      layer: PathLayer;
    }
  | {
      kind: 'draw-shape';
      startPt: Point2D;
      layer: ShapeLayer;
    }
  | {
      kind: 'draw-crop';
      startPt: Point2D;
    }
  | {
      kind: 'clone-paint';
      startTarget: Point2D;
      sourceAnchor: Point2D;
      workingCanvas: HTMLCanvasElement;
    };

export function EditorCanvas({
  page,
  zoom,
  pan,
  onPanChange,
  onZoomChange,
  activeTool,
  activeShapeKind,
  strokeColor,
  fillColor,
  brushSize,
  toolOpacity,
  selectedLayerId,
  onSelectLayer,
  onUpdatePage,
  onImportFiles,
  showGrid,
  onToolChange,
}: EditorCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoveredLayerId, setHoveredLayerId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');
  const [cropRect, setCropRect] = useState<Rect2D | null>(null);
  const [cloneSource, setCloneSource] = useState<Point2D | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [draftLayer, setDraftLayer] = useState<EditorLayer | null>(null);
  const [clonePreviewUrl, setClonePreviewUrl] = useState<string | null>(null);

  const interactionRef = useRef<InteractionState>({ kind: 'none' });

  // Clear inline edit / crop when switching pages or tools
  useEffect(() => {
    setEditingTextId(null);
    setCropRect(null);
  }, [page.id]);

  useEffect(() => {
    if (activeTool !== 'crop') {
      setCropRect(null);
    }
  }, [activeTool]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !editingTextId) {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          setSpacePressed(true);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [editingTextId]);

  // Render canvas whenever page, zoom, selection, or draft layer updates
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const effectivePage: EditorPage = {
      ...page,
      baseImageDataUrl: clonePreviewUrl ?? page.baseImageDataUrl,
      layers: draftLayer ? [...page.layers, draftLayer] : page.layers,
    };
    renderPageToCanvas(canvas, effectivePage, {
      selectedLayerId: editingTextId ? null : selectedLayerId,
      hoveredLayerId,
      showSelectionUI: true,
      showGrid,
      zoom,
      cropRect,
      cloneSource: activeTool === 'clone' ? cloneSource : null,
      onAssetLoad: () => {
        if (canvasRef.current) {
          renderPageToCanvas(canvasRef.current, effectivePage, {
            selectedLayerId: editingTextId ? null : selectedLayerId,
            hoveredLayerId,
            showSelectionUI: true,
            showGrid,
            zoom,
            cropRect,
            cloneSource: activeTool === 'clone' ? cloneSource : null,
          });
        }
      },
    });
  }, [
    page,
    zoom,
    selectedLayerId,
    hoveredLayerId,
    showGrid,
    cropRect,
    cloneSource,
    activeTool,
    draftLayer,
    clonePreviewUrl,
    editingTextId,
  ]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    return screenToCanvas(e.clientX, e.clientY, rect, zoom);
  };

  const commitTextEdit = () => {
    if (!editingTextId) return;
    const trimmed = editingDraft;
    onUpdatePage(
      (prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === editingTextId && l.type === 'text'
            ? {
                ...l,
                text: trimmed,
                name: trimmed.trim().slice(0, 26) || 'Text Layer',
              }
            : l
        ),
      }),
      true
    );
    setEditingTextId(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editingTextId) {
      commitTextEdit();
    }

    const canvas = e.currentTarget;
    canvas.setPointerCapture(e.pointerId);
    const pt = getCanvasPoint(e);

    // Pan mode or Space+Drag or Middle Mouse
    if (activeTool === 'pan' || spacePressed || e.button === 1) {
      interactionRef.current = {
        kind: 'pan',
        startClient: { x: e.clientX, y: e.clientY },
        startPan: { ...pan },
      };
      return;
    }

    if (activeTool === 'text') {
      const newLayer: TextLayer = {
        id: createLayerId('txt'),
        name: 'New Text',
        type: 'text',
        x: Math.max(8, Math.min(page.width - 180, pt.x - 10)),
        y: Math.max(8, Math.min(page.height - 40, pt.y - 12)),
        width: 240,
        height: 44,
        rotation: 0,
        opacity: 1,
        visible: true,
        locked: false,
        text: 'Type here',
        fontFamily: 'Plus Jakarta Sans, DM Sans, sans-serif',
        fontSize: 22,
        fontWeight: 'normal',
        fontStyle: 'normal',
        underline: false,
        color: strokeColor,
        backgroundColor: 'transparent',
        padding: 4,
        textAlign: 'left',
        lineHeight: 1.25,
        letterSpacing: 0,
      };
      onUpdatePage((prev) => ({ ...prev, layers: [...prev.layers, newLayer] }), true);
      onSelectLayer(newLayer.id);
      setEditingTextId(newLayer.id);
      setEditingDraft('Type here');
      onToolChange('select');
      return;
    }

    if (activeTool === 'brush' || activeTool === 'highlighter' || activeTool === 'patch') {
      const stroke =
        activeTool === 'patch' ? samplePixelColor(page, pt.x, pt.y) : strokeColor;
      const layer: PathLayer = {
        id: createLayerId(activeTool),
        name:
          activeTool === 'brush'
            ? 'Brush Stroke'
            : activeTool === 'highlighter'
              ? 'Highlight'
              : 'Paper Patch',
        type: 'path',
        toolKind: activeTool,
        points: [pt],
        x: pt.x,
        y: pt.y,
        width: 2,
        height: 2,
        rotation: 0,
        opacity: activeTool === 'highlighter' ? 0.42 : toolOpacity,
        visible: true,
        locked: false,
        strokeColor: stroke,
        strokeWidth: activeTool === 'highlighter' ? Math.max(16, brushSize * 2.2) : brushSize,
      };
      setDraftLayer(layer);
      interactionRef.current = { kind: 'draw-path', layer };
      return;
    }

    if (activeTool === 'clone') {
      if (e.altKey || !cloneSource) {
        setCloneSource(pt);
        return;
      }
      // Build a working base canvas from current page baseImageDataUrl
      const wc = document.createElement('canvas');
      wc.width = page.width;
      wc.height = page.height;
      const wctx = wc.getContext('2d')!;
      if (page.backgroundColor !== 'transparent') {
        wctx.fillStyle = page.backgroundColor;
        wctx.fillRect(0, 0, page.width, page.height);
      }
      if (page.baseImageDataUrl) {
        const img = getCachedImage(page.baseImageDataUrl);
        if (img) wctx.drawImage(img, 0, 0, page.width, page.height);
      }
      cloneStampPixelsOnCanvas(wc, cloneSource, pt, Math.max(8, brushSize));
      setClonePreviewUrl(wc.toDataURL('image/png'));
      interactionRef.current = {
        kind: 'clone-paint',
        startTarget: pt,
        sourceAnchor: cloneSource,
        workingCanvas: wc,
      };
      return;
    }

    if (activeTool === 'shape' || activeTool === 'redact') {
      const isRedact = activeTool === 'redact';
      const layer: ShapeLayer = {
        id: createLayerId(isRedact ? 'redact' : 'shape'),
        name: isRedact ? 'Redaction Box' : `Shape (${activeShapeKind})`,
        type: 'shape',
        shapeKind: isRedact ? 'redact' : activeShapeKind,
        x: pt.x,
        y: pt.y,
        width: 2,
        height: 2,
        rotation: 0,
        opacity: isRedact ? 1 : toolOpacity,
        visible: true,
        locked: false,
        fillColor: isRedact ? '#09090b' : fillColor,
        strokeColor: isRedact ? 'transparent' : strokeColor,
        strokeWidth: isRedact ? 0 : 3,
        cornerRadius: 12,
      };
      setDraftLayer(layer);
      interactionRef.current = { kind: 'draw-shape', startPt: pt, layer };
      return;
    }

    if (activeTool === 'crop') {
      setCropRect({ x: pt.x, y: pt.y, width: 2, height: 2 });
      interactionRef.current = { kind: 'draw-crop', startPt: pt };
      return;
    }

    // Select tool
    if (selectedLayerId) {
      const sel = page.layers.find((l) => l.id === selectedLayerId);
      if (sel && sel.visible && !sel.locked) {
        const handle = getResizeHandleAtPoint(
          pt,
          { x: sel.x, y: sel.y, width: sel.width, height: sel.height },
          sel.rotation,
          zoom
        );
        if (handle === 'rotate') {
          const cx = sel.x + sel.width / 2;
          const cy = sel.y + sel.height / 2;
          interactionRef.current = {
            kind: 'rotate-layer',
            layerId: sel.id,
            center: { x: cx, y: cy },
            startAngle: Math.atan2(pt.y - cy, pt.x - cx),
            origRotation: sel.rotation,
          };
          return;
        }
        if (handle) {
          interactionRef.current = {
            kind: 'resize-layer',
            layerId: sel.id,
            handle,
            startPt: pt,
            origRect: { x: sel.x, y: sel.y, width: sel.width, height: sel.height },
            origRotation: sel.rotation,
            origPoints: sel.type === 'path' ? sel.points.map((p) => ({ ...p })) : undefined,
          };
          return;
        }
      }
    }

    const hit = hitTestLayers(page.layers, pt);
    if (hit) {
      onSelectLayer(hit.id);
      interactionRef.current = {
        kind: 'drag-layer',
        layerId: hit.id,
        startPt: pt,
        origX: hit.x,
        origY: hit.y,
        origPoints: hit.type === 'path' ? hit.points.map((p) => ({ ...p })) : undefined,
        moved: false,
      };
    } else {
      onSelectLayer(null);
      interactionRef.current = { kind: 'none' };
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const state = interactionRef.current;
    const pt = getCanvasPoint(e);

    if (state.kind === 'none') {
      if (activeTool === 'select') {
        const hit = hitTestLayers(page.layers, pt);
        setHoveredLayerId(hit ? hit.id : null);
      } else if (hoveredLayerId) {
        setHoveredLayerId(null);
      }
      return;
    }

    if (state.kind === 'pan') {
      onPanChange({
        x: state.startPan.x + (e.clientX - state.startClient.x),
        y: state.startPan.y + (e.clientY - state.startClient.y),
      });
      return;
    }

    if (state.kind === 'drag-layer') {
      const dx = pt.x - state.startPt.x;
      const dy = pt.y - state.startPt.y;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) state.moved = true;
      onUpdatePage(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== state.layerId) return l;
            if (l.type === 'path' && state.origPoints) {
              return {
                ...l,
                x: state.origX + dx,
                y: state.origY + dy,
                points: state.origPoints.map((p) => ({ x: p.x + dx, y: p.y + dy })),
              };
            }
            return {
              ...l,
              x: state.origX + dx,
              y: state.origY + dy,
            };
          }),
        }),
        false
      );
      return;
    }

    if (state.kind === 'rotate-layer') {
      const angle = Math.atan2(pt.y - state.center.y, pt.x - state.center.x);
      const degDelta = ((angle - state.startAngle) * 180) / Math.PI;
      onUpdatePage(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) =>
            l.id === state.layerId ? { ...l, rotation: Math.round(state.origRotation + degDelta) } : l
          ),
        }),
        false
      );
      return;
    }

    if (state.kind === 'resize-layer') {
      const dx = pt.x - state.startPt.x;
      const dy = pt.y - state.startPt.y;
      const o = state.origRect;
      let nx = o.x;
      let ny = o.y;
      let nw = o.width;
      let nh = o.height;

      if (state.handle.includes('e')) nw = Math.max(16, o.width + dx);
      if (state.handle.includes('s')) nh = Math.max(14, o.height + dy);
      if (state.handle.includes('w')) {
        const nextW = Math.max(16, o.width - dx);
        nx = o.x + (o.width - nextW);
        nw = nextW;
      }
      if (state.handle.includes('n')) {
        const nextH = Math.max(14, o.height - dy);
        ny = o.y + (o.height - nextH);
        nh = nextH;
      }

      onUpdatePage(
        (prev) => ({
          ...prev,
          layers: prev.layers.map((l) => {
            if (l.id !== state.layerId) return l;
            if (l.type === 'path' && state.origPoints) {
              const sx = nw / Math.max(1, o.width);
              const sy = nh / Math.max(1, o.height);
              return {
                ...l,
                x: nx,
                y: ny,
                width: nw,
                height: nh,
                points: state.origPoints.map((p) => ({
                  x: nx + (p.x - o.x) * sx,
                  y: ny + (p.y - o.y) * sy,
                })),
              };
            }
            return { ...l, x: nx, y: ny, width: nw, height: nh };
          }),
        }),
        false
      );
      return;
    }

    if (state.kind === 'draw-path') {
      const pts = [...state.layer.points, pt];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const nextLayer: PathLayer = {
        ...state.layer,
        points: pts,
        x: minX,
        y: minY,
        width: Math.max(4, maxX - minX),
        height: Math.max(4, maxY - minY),
      };
      state.layer = nextLayer;
      setDraftLayer(nextLayer);
      return;
    }

    if (state.kind === 'draw-shape') {
      const x = Math.min(state.startPt.x, pt.x);
      const y = Math.min(state.startPt.y, pt.y);
      const width = Math.max(4, Math.abs(pt.x - state.startPt.x));
      const height = Math.max(4, Math.abs(pt.y - state.startPt.y));
      const nextLayer: ShapeLayer = { ...state.layer, x, y, width, height };
      state.layer = nextLayer;
      setDraftLayer(nextLayer);
      return;
    }

    if (state.kind === 'draw-crop') {
      const x = Math.max(0, Math.min(state.startPt.x, pt.x));
      const y = Math.max(0, Math.min(state.startPt.y, pt.y));
      const maxW = page.width - x;
      const maxH = page.height - y;
      setCropRect({
        x,
        y,
        width: Math.min(maxW, Math.abs(pt.x - state.startPt.x)),
        height: Math.min(maxH, Math.abs(pt.y - state.startPt.y)),
      });
      return;
    }

    if (state.kind === 'clone-paint') {
      const dx = pt.x - state.startTarget.x;
      const dy = pt.y - state.startTarget.y;
      const src = { x: state.sourceAnchor.x + dx, y: state.sourceAnchor.y + dy };
      cloneStampPixelsOnCanvas(state.workingCanvas, src, pt, Math.max(8, brushSize));
      setClonePreviewUrl(state.workingCanvas.toDataURL('image/png'));
    }
  };

  const handlePointerUp = () => {
    const state = interactionRef.current;
    interactionRef.current = { kind: 'none' };

    if (state.kind === 'drag-layer' && state.moved) {
      onUpdatePage((p) => p, true);
    } else if (state.kind === 'resize-layer' || state.kind === 'rotate-layer') {
      onUpdatePage((p) => p, true);
    } else if (state.kind === 'draw-path') {
      setDraftLayer(null);
      onUpdatePage((prev) => ({ ...prev, layers: [...prev.layers, state.layer] }), true);
      onSelectLayer(state.layer.id);
    } else if (state.kind === 'draw-shape') {
      setDraftLayer(null);
      if (state.layer.width >= 6 && state.layer.height >= 6) {
        onUpdatePage((prev) => ({ ...prev, layers: [...prev.layers, state.layer] }), true);
        onSelectLayer(state.layer.id);
      }
    } else if (state.kind === 'clone-paint') {
      const finalUrl = state.workingCanvas.toDataURL('image/png');
      setClonePreviewUrl(null);
      onUpdatePage((prev) => ({ ...prev, baseImageDataUrl: finalUrl }), true);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pt = screenToCanvas(e.clientX, e.clientY, rect, zoom);
    const hit = hitTestLayers(page.layers, pt);
    if (hit && hit.type === 'text') {
      onSelectLayer(hit.id);
      setEditingTextId(hit.id);
      setEditingDraft(hit.text);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      onZoomChange(zoom + delta);
    }
  };

  const activeTextEditingLayer = editingTextId
    ? page.layers.find((l): l is TextLayer => l.id === editingTextId && l.type === 'text')
    : null;

  const cursorClass =
    activeTool === 'pan' || spacePressed
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'text'
        ? 'cursor-text'
        : activeTool === 'select'
          ? 'cursor-default'
          : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onImportFiles(e.dataTransfer.files);
        }
      }}
      className="relative flex-1 bg-[#0b0d12] overflow-auto flex items-center justify-center p-8 select-none"
    >
      {/* Contextual hint banner for Clone or Crop */}
      {activeTool === 'clone' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg bg-[#141821] border border-slate-700 text-xs text-slate-200 shadow-lg whitespace-nowrap">
          {cloneSource
            ? 'Drag anywhere to clone pixels · Alt+Click to pick a new source point'
            : 'Click anywhere on the page to set the clone source point'}
        </div>
      )}

      {activeTool === 'crop' && cropRect && cropRect.width > 16 && cropRect.height > 16 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#141821] border border-slate-700 shadow-lg">
          <span className="text-xs font-mono-tabular text-slate-300">
            {Math.round(cropRect.width)} × {Math.round(cropRect.height)} px
          </span>
          <button
            type="button"
            onClick={async () => {
              const { cropPageToRect } = await import('../utils/canvasRenderer');
              const cropped = await cropPageToRect(page, cropRect);
              onUpdatePage(() => cropped, true);
              setCropRect(null);
              onToolChange('select');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Apply Crop
          </button>
          <button
            type="button"
            onClick={() => setCropRect(null)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 text-xs text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Cancel
          </button>
        </div>
      )}

      {/* Drag & drop overlay */}
      {isDragOver && (
        <div className="absolute inset-4 z-30 rounded-xl border-2 border-dashed border-amber-400 bg-[#0b0d12]/85 flex flex-col items-center justify-center pointer-events-none">
          <Upload className="w-10 h-10 text-amber-400 mb-2" />
          <p className="text-sm font-medium text-white">Drop PDF or Image files to open</p>
        </div>
      )}

      {/* Scaled Canvas Wrapper */}
      <div
        className="relative shrink-0 shadow-[0_24px_60px_rgba(0,0,0,0.65)] ring-1 ring-slate-700/60 bg-checkerboard"
        style={{
          width: Math.round(page.width * zoom),
          height: Math.round(page.height * zoom),
          transform: `translate(${pan.x}px, ${pan.y}px)`,
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid="editor-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={handleDoubleClick}
          className={`block w-full h-full touch-none ${cursorClass}`}
        />

        {/* Inline Direct Text Editor Overlay */}
        {activeTextEditingLayer && (
          <textarea
            autoFocus
            aria-label="Edit text content inline"
            value={editingDraft}
            onChange={(e) => setEditingDraft(e.target.value)}
            onBlur={commitTextEdit}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setEditingTextId(null);
              } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                commitTextEdit();
              }
            }}
            style={{
              left: activeTextEditingLayer.x * zoom,
              top: activeTextEditingLayer.y * zoom,
              width: Math.max(80, activeTextEditingLayer.width * zoom),
              height: Math.max(32, activeTextEditingLayer.height * zoom),
              fontSize: activeTextEditingLayer.fontSize * zoom,
              fontFamily: activeTextEditingLayer.fontFamily,
              fontWeight: activeTextEditingLayer.fontWeight,
              fontStyle: activeTextEditingLayer.fontStyle,
              color: activeTextEditingLayer.color,
              backgroundColor:
                activeTextEditingLayer.backgroundColor === 'transparent'
                  ? 'rgba(255,255,255,0.92)'
                  : activeTextEditingLayer.backgroundColor,
              lineHeight: activeTextEditingLayer.lineHeight,
              textAlign: activeTextEditingLayer.textAlign,
            }}
            className="absolute z-20 p-0.5 border-2 border-amber-500 rounded-sm resize-both focus:outline-none shadow-lg"
          />
        )}
      </div>
    </div>
  );
}
