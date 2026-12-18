import { useState } from 'react';
import { Download, FileText, Image as ImageIcon, X } from 'lucide-react';
import type { EditorPage } from '../types/editor';
import { exportPageToDataUrl } from '../utils/canvasRenderer';
import { exportPagesToPdf } from '../utils/pdfEngine';

interface ExportModalProps {
  pages: EditorPage[];
  activePageIndex: number;
  onClose: () => void;
}

export function ExportModal({ pages, activePageIndex, onClose }: ExportModalProps) {
  const [format, setFormat] = useState<'pdf' | 'png' | 'jpeg' | 'webp'>('pdf');
  const [scale, setScale] = useState(1);
  const [quality, setQuality] = useState(0.92);
  const [isExporting, setIsExporting] = useState(false);

  const activePage = pages[activePageIndex];

  const handleExport = async () => {
    setIsExporting(true);
    try {
      if (format === 'pdf') {
        const bytes = await exportPagesToPdf(pages);
        const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `folioforge-document-${Date.now()}.pdf`;
        a.click();
        URL.revokeObjectURL(url);
      } else if (activePage) {
        const mime =
          format === 'png'
            ? 'image/png'
            : format === 'jpeg'
              ? 'image/jpeg'
              : 'image/webp';
        const dataUrl = await exportPageToDataUrl(activePage, mime, quality, scale);
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${activePage.name.replace(/\s+/g, '-').toLowerCase()}.${format === 'jpeg' ? 'jpg' : format}`;
        a.click();
      }
      onClose();
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Document or Image"
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-[#141821] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">Export Document</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-300 mb-2">Output Format</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'pdf', label: `PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})`, icon: FileText },
                { id: 'png', label: 'PNG (Active Page)', icon: ImageIcon },
                { id: 'jpeg', label: 'JPEG (Active Page)', icon: ImageIcon },
                { id: 'webp', label: 'WebP (Active Page)', icon: ImageIcon },
              ].map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormat(opt.id as typeof format)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      format === opt.id
                        ? 'bg-amber-500/15 border-amber-500 text-amber-300'
                        : 'bg-[#0b0d12] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {format !== 'pdf' && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Resolution Scale</span>
                <div className="flex items-center gap-1">
                  {[1, 1.5, 2].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setScale(s)}
                      className={`px-2.5 py-1 rounded font-mono-tabular cursor-pointer ${
                        scale === s
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'bg-[#0b0d12] text-slate-300 border border-slate-800'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>

              {(format === 'jpeg' || format === 'webp') && (
                <label className="flex items-center justify-between gap-4 text-xs text-slate-300">
                  <span>Quality</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.5}
                      max={1}
                      step={0.02}
                      value={quality}
                      onChange={(e) => setQuality(parseFloat(e.target.value))}
                      className="w-28 accent-amber-500"
                    />
                    <span className="font-mono-tabular w-9 text-right">
                      {Math.round(quality * 100)}%
                    </span>
                  </div>
                </label>
              )}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {isExporting ? 'Generating...' : 'Download File'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
