import { useEffect, useRef, useState } from 'react';
import { ImagePlus, PenTool, Stamp, X } from 'lucide-react';

interface SignatureModalProps {
  onClose: () => void;
  onInsertImageDataUrl: (dataUrl: string, width: number, height: number, label: string) => void;
}

const PRESET_STAMPS = [
  { text: 'APPROVED', color: '#15803d' },
  { text: 'CONFIDENTIAL', color: '#b91c1c' },
  { text: 'DRAFT', color: '#b45309' },
  { text: 'VERIFIED', color: '#1d4ed8' },
  { text: 'PAID', color: '#0f766e' },
];

export function SignatureModal({ onClose, onInsertImageDataUrl }: SignatureModalProps) {
  const [tab, setTab] = useState<'draw' | 'stamp' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#111827');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [hasDrawn, setHasDrawn] = useState(false);

  const padRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = padRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, c.width, c.height);
    }
  }, [tab]);

  const getPadPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = getPadPoint(e);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || !lastPtRef.current || !padRef.current) return;
    const pt = getPadPoint(e);
    const ctx = padRef.current.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
    setHasDrawn(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const handleClearPad = () => {
    const c = padRef.current;
    if (!c) return;
    c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
    setHasDrawn(false);
  };

  const handleInsertSignature = () => {
    const c = padRef.current;
    if (!c || !hasDrawn) return;
    onInsertImageDataUrl(c.toDataURL('image/png'), 280, 112, 'Signature');
    onClose();
  };

  const handleInsertStamp = (text: string, color: string) => {
    const c = document.createElement('canvas');
    c.width = 440;
    c.height = 130;
    const ctx = c.getContext('2d')!;
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 420, 110);
    ctx.fillStyle = color;
    ctx.font = 'bold 46px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 220, 66);
    onInsertImageDataUrl(c.toDataURL('image/png'), 220, 65, `Stamp: ${text}`);
    onClose();
  };

  const handleUploadImage = async (file: File) => {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('Failed to load image'));
      r.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.src = dataUrl;
    });
    const ratio = Math.min(360 / Math.max(1, img.naturalWidth), 360 / Math.max(1, img.naturalHeight), 1);
    onInsertImageDataUrl(
      dataUrl,
      Math.round(img.naturalWidth * ratio),
      Math.round(img.naturalHeight * ratio),
      file.name.replace(/\.[^/.]+$/, '')
    );
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Insert Signature, Stamp, or Image Overlay"
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-[#141821] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Insert Signature, Stamp, or Image</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0b0d12] rounded-lg border border-slate-800">
            <button
              type="button"
              onClick={() => setTab('draw')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'draw' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <PenTool className="w-3.5 h-3.5" />
              Draw Signature
            </button>
            <button
              type="button"
              onClick={() => setTab('stamp')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'stamp' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Stamp className="w-3.5 h-3.5" />
              Stamps
            </button>
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={`inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                tab === 'upload' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <ImagePlus className="w-3.5 h-3.5" />
              Upload Image
            </button>
          </div>
        </div>

        <div className="p-5">
          {tab === 'draw' && (
            <div className="space-y-4">
              <div className="bg-white rounded-lg border border-slate-600 overflow-hidden">
                <canvas
                  ref={padRef}
                  width={560}
                  height={224}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  className="w-full h-44 touch-none cursor-crosshair block"
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    Ink
                    <input
                      type="color"
                      value={inkColor}
                      onChange={(e) => setInkColor(e.target.value)}
                      className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300">
                    Weight
                    <input
                      type="range"
                      min={2}
                      max={10}
                      value={strokeWidth}
                      onChange={(e) => setStrokeWidth(Number(e.target.value))}
                      className="w-20 accent-amber-500"
                    />
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleClearPad}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={!hasDrawn}
                    onClick={handleInsertSignature}
                    className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                  >
                    Place on Page
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'stamp' && (
            <div className="grid grid-cols-2 gap-3">
              {PRESET_STAMPS.map((st) => (
                <button
                  key={st.text}
                  type="button"
                  onClick={() => handleInsertStamp(st.text, st.color)}
                  className="p-4 rounded-lg bg-[#0b0d12] border border-slate-800 hover:border-amber-500/60 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <span
                    className="px-3 py-1 border-2 font-mono text-sm font-bold tracking-wider"
                    style={{ color: st.color, borderColor: st.color }}
                  >
                    {st.text}
                  </span>
                </button>
              ))}
            </div>
          )}

          {tab === 'upload' && (
            <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-amber-500 rounded-xl p-8 cursor-pointer transition-colors bg-[#0b0d12]">
              <ImagePlus className="w-8 h-8 text-amber-400 mb-2" />
              <span className="text-sm font-medium text-slate-200">
                Choose PNG, JPEG, WebP, or SVG overlay
              </span>
              <span className="text-xs text-slate-400 mt-1">
                Placed as an editable, movable, resizable layer
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleUploadImage(file);
                }}
              />
            </label>
          )}
        </div>
      </div>
    </div>
  );
}
