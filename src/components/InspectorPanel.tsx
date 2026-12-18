import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Lock,
  RotateCcw,
  RotateCw,
  ScanText,
  Sliders,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  DEFAULT_ADJUSTMENTS,
  type EditorLayer,
  type EditorPage,
  type EditorTool,
  type ImageAdjustments,
} from '../types/editor';
import { createLayerId, reorderLayer } from '../utils/documentMath';
import {
  bakeAdjustmentsIntoBase,
  flipBaseImage,
  rotatePage90,
} from '../utils/canvasRenderer';

interface InspectorPanelProps {
  page: EditorPage;
  selectedLayer: EditorLayer | null;
  activeTool: EditorTool;
  brushSize: number;
  onChangeBrushSize: (n: number) => void;
  strokeColor: string;
  onChangeStrokeColor: (c: string) => void;
  fillColor: string;
  onChangeFillColor: (c: string) => void;
  toolOpacity: number;
  onChangeToolOpacity: (n: number) => void;
  onSelectLayer: (id: string | null) => void;
  onUpdatePage: (updater: (prev: EditorPage) => EditorPage, recordHistory?: boolean) => void;
  onRunOcr: () => void;
  isOcrRunning: boolean;
  ocrProgress: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const FONT_FAMILIES = [
  { label: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans, DM Sans, sans-serif' },
  { label: 'DM Sans', value: 'DM Sans, sans-serif' },
  { label: 'Georgia Serif', value: 'Georgia, serif' },
  { label: 'JetBrains Mono', value: 'JetBrains Mono, monospace' },
  { label: 'System Sans', value: 'Arial, Helvetica, sans-serif' },
];

export function InspectorPanel({
  page,
  selectedLayer,
  activeTool,
  brushSize,
  onChangeBrushSize,
  strokeColor,
  onChangeStrokeColor,
  fillColor,
  onChangeFillColor,
  toolOpacity,
  onChangeToolOpacity,
  onSelectLayer,
  onUpdatePage,
  onRunOcr,
  isOcrRunning,
  ocrProgress,
  mobileOpen = false,
  onCloseMobile,
}: InspectorPanelProps) {
  const [tab, setTab] = useState<'properties' | 'layers' | 'adjustments'>('properties');

  const updateSelected = (patch: Partial<EditorLayer>, record = true) => {
    if (!selectedLayer) return;
    onUpdatePage(
      (prev) => ({
        ...prev,
        layers: prev.layers.map((l) =>
          l.id === selectedLayer.id ? ({ ...l, ...patch } as EditorLayer) : l
        ),
      }),
      record
    );
  };

  const duplicateLayer = (layer: EditorLayer) => {
    const copy: EditorLayer = {
      ...layer,
      id: createLayerId(layer.type),
      name: `${layer.name} Copy`,
      x: layer.x + 18,
      y: layer.y + 18,
      ...(layer.type === 'path'
        ? { points: layer.points.map((p) => ({ x: p.x + 18, y: p.y + 18 })) }
        : {}),
    } as EditorLayer;
    onUpdatePage((prev) => ({ ...prev, layers: [...prev.layers, copy] }), true);
    onSelectLayer(copy.id);
  };

  const deleteLayer = (id: string) => {
    onUpdatePage(
      (prev) => ({ ...prev, layers: prev.layers.filter((l) => l.id !== id) }),
      true
    );
    if (selectedLayer?.id === id) onSelectLayer(null);
  };

  const updateAdjustment = <K extends keyof ImageAdjustments>(
    key: K,
    value: ImageAdjustments[K]
  ) => {
    onUpdatePage(
      (prev) => ({
        ...prev,
        adjustments: { ...prev.adjustments, [key]: value },
      }),
      false
    );
  };

  const sourceLabel =
    page.sourceType === 'pdf-text'
      ? 'Native PDF Text'
      : page.sourceType === 'pdf-scanned'
        ? 'Scanned PDF Page'
        : page.sourceType === 'image'
          ? 'Raster Image'
          : 'Blank Sheet';

  return (
    <aside
      aria-label="Inspector and layers panel"
      className={`${
        mobileOpen ? 'fixed inset-y-13 right-0 z-40 flex shadow-2xl' : 'hidden md:flex'
      } w-76 bg-[#12151c] border-l border-slate-800/90 flex-col shrink-0 overflow-hidden`}
    >
      {/* Segmented Panel Tabs */}
      <div className="p-2.5 border-b border-slate-800/90 flex items-center gap-2">
        <div className="flex-1 grid grid-cols-3 gap-1 p-1 bg-[#0b0d12] rounded-lg border border-slate-800">
          {(['properties', 'layers', 'adjustments'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                tab === t
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t}
              {t === 'layers' && (
                <span className="ml-1 font-mono-tabular text-[10px] text-slate-400">
                  {page.layers.length}
                </span>
              )}
            </button>
          ))}
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close inspector"
            className="md:hidden px-2 py-1.5 rounded-md bg-slate-800 text-xs text-slate-200 cursor-pointer"
          >
            Done
          </button>
        )}
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {tab === 'properties' && (
          <>
            {selectedLayer ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {selectedLayer.name}
                    </p>
                    <p className="text-[11px] text-slate-400 capitalize">
                      {selectedLayer.type} layer
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => duplicateLayer(selectedLayer)}
                      aria-label="Duplicate selected layer"
                      title="Duplicate Layer"
                      className="p-1.5 rounded bg-slate-800 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteLayer(selectedLayer.id)}
                      aria-label="Delete selected layer"
                      title="Delete Layer"
                      className="p-1.5 rounded bg-slate-800 text-slate-300 hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {selectedLayer.type === 'text' && (
                  <div className="space-y-3">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-400">Text Content</span>
                      <textarea
                        rows={3}
                        aria-label="Selected text content"
                        value={selectedLayer.text}
                        onChange={(e) =>
                          updateSelected({
                            text: e.target.value,
                            name: e.target.value.slice(0, 26) || 'Text',
                          })
                        }
                        className="w-full bg-[#0b0d12] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-medium text-slate-400">Typeface</span>
                      <select
                        aria-label="Font Family"
                        value={selectedLayer.fontFamily}
                        onChange={(e) => updateSelected({ fontFamily: e.target.value })}
                        className="w-full bg-[#0b0d12] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                      >
                        {FONT_FAMILIES.map((f) => (
                          <option key={f.value} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-slate-400">Size (px)</span>
                        <input
                          type="number"
                          min={8}
                          max={240}
                          value={selectedLayer.fontSize}
                          onChange={(e) =>
                            updateSelected({ fontSize: Math.max(8, Number(e.target.value) || 14) })
                          }
                          className="w-full bg-[#0b0d12] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-mono-tabular text-slate-100"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-[11px] font-medium text-slate-400">Ink Color</span>
                        <div className="flex items-center gap-2 bg-[#0b0d12] border border-slate-700 rounded-lg px-2 py-1">
                          <input
                            type="color"
                            aria-label="Text Color"
                            value={selectedLayer.color}
                            onChange={(e) => updateSelected({ color: e.target.value })}
                            className="w-6 h-5 rounded bg-transparent cursor-pointer"
                          />
                          <span className="text-[11px] font-mono-tabular text-slate-300">
                            {selectedLayer.color}
                          </span>
                        </div>
                      </label>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected({
                            fontWeight: selectedLayer.fontWeight === 'bold' ? 'normal' : 'bold',
                          })
                        }
                        className={`flex-1 py-1.5 rounded-md text-xs font-bold border cursor-pointer ${
                          selectedLayer.fontWeight === 'bold'
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-[#0b0d12] border-slate-800 text-slate-300'
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelected({
                            fontStyle: selectedLayer.fontStyle === 'italic' ? 'normal' : 'italic',
                          })
                        }
                        className={`flex-1 py-1.5 rounded-md text-xs italic border cursor-pointer ${
                          selectedLayer.fontStyle === 'italic'
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-[#0b0d12] border-slate-800 text-slate-300'
                        }`}
                      >
                        I
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelected({ underline: !selectedLayer.underline })}
                        className={`flex-1 py-1.5 rounded-md text-xs underline border cursor-pointer ${
                          selectedLayer.underline
                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                            : 'bg-[#0b0d12] border-slate-800 text-slate-300'
                        }`}
                      >
                        U
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(['left', 'center', 'right'] as const).map((align) => (
                        <button
                          key={align}
                          type="button"
                          onClick={() => updateSelected({ textAlign: align })}
                          className={`py-1 rounded text-[11px] capitalize border cursor-pointer ${
                            selectedLayer.textAlign === align
                              ? 'bg-slate-700 border-slate-600 text-white'
                              : 'bg-[#0b0d12] border-slate-800 text-slate-400'
                          }`}
                        >
                          {align}
                        </button>
                      ))}
                    </div>

                    <div className="pt-1 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span>Background Patch</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelected({
                              backgroundColor:
                                selectedLayer.backgroundColor === 'transparent'
                                  ? '#ffffff'
                                  : 'transparent',
                            })
                          }
                          className="text-amber-400 hover:underline cursor-pointer"
                        >
                          {selectedLayer.backgroundColor === 'transparent' ? 'Add Fill' : 'Clear Fill'}
                        </button>
                      </div>
                      {selectedLayer.backgroundColor !== 'transparent' && (
                        <div className="flex items-center gap-2 bg-[#0b0d12] border border-slate-700 rounded-lg px-2.5 py-1.5">
                          <input
                            type="color"
                            aria-label="Text Background Fill"
                            value={selectedLayer.backgroundColor}
                            onChange={(e) => updateSelected({ backgroundColor: e.target.value })}
                            className="w-6 h-5 rounded bg-transparent cursor-pointer"
                          />
                          <span className="text-xs font-mono-tabular text-slate-300">
                            {selectedLayer.backgroundColor}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {selectedLayer.type === 'shape' && selectedLayer.shapeKind !== 'redact' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Stroke</span>
                        <input
                          type="color"
                          value={
                            selectedLayer.strokeColor === 'transparent'
                              ? '#000000'
                              : selectedLayer.strokeColor
                          }
                          onChange={(e) => updateSelected({ strokeColor: e.target.value })}
                          className="w-full h-8 rounded bg-[#0b0d12] border border-slate-700 cursor-pointer"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[11px] text-slate-400">Fill</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="color"
                            value={
                              selectedLayer.fillColor === 'transparent'
                                ? '#ffffff'
                                : selectedLayer.fillColor
                            }
                            onChange={(e) => updateSelected({ fillColor: e.target.value })}
                            className="w-full h-8 rounded bg-[#0b0d12] border border-slate-700 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => updateSelected({ fillColor: 'transparent' })}
                            className="px-2 py-1.5 text-[10px] rounded bg-slate-800 text-slate-300 cursor-pointer"
                          >
                            None
                          </button>
                        </div>
                      </label>
                    </div>
                    <label className="flex items-center justify-between text-xs text-slate-300">
                      <span>Stroke Width</span>
                      <input
                        type="range"
                        min={0}
                        max={24}
                        value={selectedLayer.strokeWidth}
                        onChange={(e) => updateSelected({ strokeWidth: Number(e.target.value) })}
                        className="w-28 accent-amber-500"
                      />
                    </label>
                  </div>
                )}

                {selectedLayer.type === 'path' && (
                  <div className="space-y-3">
                    <label className="flex items-center justify-between text-xs text-slate-300">
                      <span>Stroke Color</span>
                      <input
                        type="color"
                        value={selectedLayer.strokeColor}
                        onChange={(e) => updateSelected({ strokeColor: e.target.value })}
                        className="w-8 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between text-xs text-slate-300">
                      <span>Stroke Width</span>
                      <input
                        type="range"
                        min={1}
                        max={64}
                        value={selectedLayer.strokeWidth}
                        onChange={(e) => updateSelected({ strokeWidth: Number(e.target.value) })}
                        className="w-28 accent-amber-500"
                      />
                    </label>
                  </div>
                )}

                {selectedLayer.type === 'image' && (
                  <label className="block space-y-1">
                    <span className="text-[11px] text-slate-400">Blend Mode</span>
                    <select
                      value={selectedLayer.blendMode}
                      onChange={(e) =>
                        updateSelected({ blendMode: e.target.value as GlobalCompositeOperation })
                      }
                      className="w-full bg-[#0b0d12] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="source-over">Normal</option>
                      <option value="multiply">Multiply</option>
                      <option value="screen">Screen</option>
                      <option value="overlay">Overlay</option>
                    </select>
                  </label>
                )}

                {/* Common Transform & Opacity */}
                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Opacity</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={selectedLayer.opacity}
                        onChange={(e) => updateSelected({ opacity: parseFloat(e.target.value) })}
                        className="w-24 accent-amber-500"
                      />
                      <span className="font-mono-tabular text-[11px] text-slate-400 w-9 text-right">
                        {Math.round(selectedLayer.opacity * 100)}%
                      </span>
                    </div>
                  </label>

                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Rotation</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={-180}
                        max={180}
                        value={selectedLayer.rotation}
                        onChange={(e) => updateSelected({ rotation: Number(e.target.value) })}
                        className="w-24 accent-amber-500"
                      />
                      <span className="font-mono-tabular text-[11px] text-slate-400 w-9 text-right">
                        {Math.round(selectedLayer.rotation)}°
                      </span>
                    </div>
                  </label>
                </div>
              </div>
            ) : (
              /* Page & Active Tool Inspector when no layer is selected */
              <div className="space-y-5">
                <div className="space-y-1.5 pb-3 border-b border-slate-800">
                  <p className="text-xs font-semibold text-white truncate">{page.name}</p>
                  <p className="text-xs text-slate-400 font-mono-tabular">
                    <span>{sourceLabel}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span>
                      {page.width} × {page.height} px
                    </span>
                  </p>
                </div>

                {/* Active Tool Options */}
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-300 capitalize">
                    Tool Settings ({activeTool})
                  </p>
                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Brush / Stamp Size</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={2}
                        max={64}
                        value={brushSize}
                        onChange={(e) => onChangeBrushSize(Number(e.target.value))}
                        className="w-24 accent-amber-500"
                      />
                      <span className="font-mono-tabular text-[11px] text-slate-400 w-7 text-right">
                        {brushSize}
                      </span>
                    </div>
                  </label>

                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Tool Opacity</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={toolOpacity}
                        onChange={(e) => onChangeToolOpacity(parseFloat(e.target.value))}
                        className="w-24 accent-amber-500"
                      />
                      <span className="font-mono-tabular text-[11px] text-slate-400 w-8 text-right">
                        {Math.round(toolOpacity * 100)}%
                      </span>
                    </div>
                  </label>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <label className="flex items-center justify-between bg-[#0b0d12] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300">
                      <span>Ink</span>
                      <input
                        type="color"
                        value={strokeColor}
                        onChange={(e) => onChangeStrokeColor(e.target.value)}
                        className="w-6 h-5 rounded bg-transparent cursor-pointer"
                      />
                    </label>
                    <label className="flex items-center justify-between bg-[#0b0d12] border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-300">
                      <span>Fill</span>
                      <input
                        type="color"
                        value={fillColor === 'transparent' ? '#f59e0b' : fillColor}
                        onChange={(e) => onChangeFillColor(e.target.value)}
                        className="w-6 h-5 rounded bg-transparent cursor-pointer"
                      />
                    </label>
                  </div>
                </div>

                {/* Scanned PDF / Image OCR CTA */}
                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <p className="text-xs font-medium text-slate-300">Scanned Text Recognition</p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Convert text inside scanned PDFs or images into editable, movable text layers.
                  </p>
                  <button
                    type="button"
                    disabled={isOcrRunning}
                    onClick={onRunOcr}
                    className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-500/50 text-amber-300 hover:bg-amber-500/25 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <ScanText className="w-3.5 h-3.5" />
                    {isOcrRunning
                      ? `Recognizing Text (${ocrProgress}%)`
                      : 'Extract Editable Text (OCR)'}
                  </button>
                </div>

                {/* Page Geometry Actions */}
                <div className="pt-3 border-t border-slate-800 space-y-2">
                  <p className="text-xs font-medium text-slate-300">Page Orientation</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await rotatePage90(page, false);
                        onUpdatePage(() => next, true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0b0d12] border border-slate-800 hover:border-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Rotate 90° L
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await rotatePage90(page, true);
                        onUpdatePage(() => next, true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0b0d12] border border-slate-800 hover:border-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      Rotate 90° R
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await flipBaseImage(page, 'horizontal');
                        onUpdatePage(() => next, true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0b0d12] border border-slate-800 hover:border-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      Flip H
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const next = await flipBaseImage(page, 'vertical');
                        onUpdatePage(() => next, true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#0b0d12] border border-slate-800 hover:border-slate-700 text-xs text-slate-200 cursor-pointer"
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                      Flip V
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'layers' && (
          <div className="space-y-2">
            {page.layers.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-xs font-medium text-slate-300">No overlay layers yet</p>
                <p className="text-[11px] text-slate-500">
                  Add text, brush strokes, shapes, or run OCR to edit scanned content.
                </p>
              </div>
            ) : (
              [...page.layers].reverse().map((layer) => {
                const isSelected = selectedLayer?.id === layer.id;
                return (
                  <div
                    key={layer.id}
                    className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-lg border transition-colors ${
                      isSelected
                        ? 'bg-amber-500/12 border-amber-500/60'
                        : 'bg-[#0b0d12] border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectLayer(layer.id)}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-xs font-medium text-slate-200 truncate">{layer.name}</p>
                      <p className="text-[10px] text-slate-500 capitalize">{layer.type}</p>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Move ${layer.name} up`}
                        onClick={() =>
                          onUpdatePage(
                            (prev) => ({
                              ...prev,
                              layers: reorderLayer(prev.layers, layer.id, 'up'),
                            }),
                            true
                          )
                        }
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${layer.name} down`}
                        onClick={() =>
                          onUpdatePage(
                            (prev) => ({
                              ...prev,
                              layers: reorderLayer(prev.layers, layer.id, 'down'),
                            }),
                            true
                          )
                        }
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`}
                        onClick={() =>
                          onUpdatePage(
                            (prev) => ({
                              ...prev,
                              layers: prev.layers.map((l) =>
                                l.id === layer.id ? { ...l, visible: !l.visible } : l
                              ),
                            }),
                            true
                          )
                        }
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        {layer.visible ? (
                          <Eye className="w-3.5 h-3.5" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-slate-600" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`}
                        onClick={() =>
                          onUpdatePage(
                            (prev) => ({
                              ...prev,
                              layers: prev.layers.map((l) =>
                                l.id === layer.id ? { ...l, locked: !l.locked } : l
                              ),
                            }),
                            true
                          )
                        }
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        {layer.locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-400" />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${layer.name}`}
                        onClick={() => deleteLayer(layer.id)}
                        className="p-1 text-slate-400 hover:text-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {tab === 'adjustments' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <Sliders className="w-3.5 h-3.5 text-amber-400" />
                Image &amp; Scan Tone
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdatePage((prev) => ({ ...prev, adjustments: { ...DEFAULT_ADJUSTMENTS } }), true)
                }
                className="text-[11px] text-amber-400 hover:underline cursor-pointer"
              >
                Reset
              </button>
            </div>

            {(
              [
                { key: 'brightness', label: 'Brightness', min: 20, max: 200, unit: '%' },
                { key: 'contrast', label: 'Contrast', min: 20, max: 220, unit: '%' },
                { key: 'saturation', label: 'Saturation', min: 0, max: 200, unit: '%' },
                { key: 'exposure', label: 'Exposure', min: -60, max: 60, unit: '' },
                { key: 'hue', label: 'Hue Shift', min: -180, max: 180, unit: '°' },
                { key: 'blur', label: 'Soften / Blur', min: 0, max: 12, unit: 'px' },
              ] as const
            ).map((s) => (
              <label key={s.key} className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-300">
                  <span>{s.label}</span>
                  <span className="font-mono-tabular text-slate-400">
                    {page.adjustments[s.key]}
                    {s.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={page.adjustments[s.key]}
                  onChange={(e) => updateAdjustment(s.key, Number(e.target.value))}
                  onPointerUp={() => onUpdatePage((p) => p, true)}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </label>
            ))}

            {/* Quick Tone Filters */}
            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {(
                [
                  { key: 'grayscale', label: 'Grayscale' },
                  { key: 'sepia', label: 'Sepia' },
                  { key: 'invert', label: 'Invert' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() =>
                    onUpdatePage(
                      (prev) => ({
                        ...prev,
                        adjustments: {
                          ...prev.adjustments,
                          [t.key]: !prev.adjustments[t.key],
                        },
                      }),
                      true
                    )
                  }
                  className={`py-1.5 rounded-md text-[11px] font-medium border cursor-pointer ${
                    page.adjustments[t.key]
                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                      : 'bg-[#0b0d12] border-slate-800 text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Scanned Document B&W Threshold Cleanup */}
            <div className="pt-3 border-t border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Scan B&amp;W Cleanup</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdatePage(
                      (prev) => ({
                        ...prev,
                        adjustments: {
                          ...prev.adjustments,
                          thresholdEnabled: !prev.adjustments.thresholdEnabled,
                        },
                      }),
                      true
                    )
                  }
                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                    page.adjustments.thresholdEnabled
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {page.adjustments.thresholdEnabled ? 'Enabled' : 'Off'}
                </button>
              </div>
              {page.adjustments.thresholdEnabled && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>Threshold Cutoff</span>
                    <span className="font-mono-tabular">{page.adjustments.thresholdValue}</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={235}
                    value={page.adjustments.thresholdValue}
                    onChange={(e) => updateAdjustment('thresholdValue', Number(e.target.value))}
                    className="w-full accent-amber-500"
                  />
                </label>
              )}
            </div>

            <button
              type="button"
              onClick={async () => {
                const baked = await bakeAdjustmentsIntoBase(page);
                onUpdatePage(() => baked, true);
              }}
              className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 cursor-pointer"
            >
              Bake Adjustments into Base
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
