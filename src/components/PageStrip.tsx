import { useRef } from 'react';
import {
  Copy,
  FilePlus,
  Grid,
  ImagePlus,
  Redo2,
  SlidersHorizontal,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { EditorPage } from '../types/editor';

interface PageStripProps {
  pages: EditorPage[];
  activePageIndex: number;
  onSelectPage: (index: number) => void;
  onAddBlankPage: () => void;
  onImportMoreFiles: (files: FileList) => void;
  onDuplicatePage: () => void;
  onDeletePage: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  onFitZoom: () => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  onToggleMobileInspector?: () => void;
}

export function PageStrip({
  pages,
  activePageIndex,
  onSelectPage,
  onAddBlankPage,
  onImportMoreFiles,
  onDuplicatePage,
  onDeletePage,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  zoom,
  onZoomChange,
  onFitZoom,
  showGrid,
  onToggleGrid,
  onToggleMobileInspector,
}: PageStripProps) {
  const appendInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <footer className="h-12 px-4 bg-[#12151c] border-t border-slate-800/90 flex items-center justify-between gap-4 shrink-0">
      {/* Undo / Redo */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          aria-label="Undo (Ctrl+Z)"
          title="Undo (Ctrl+Z)"
          className="p-2 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          aria-label="Redo (Ctrl+Y)"
          title="Redo (Ctrl+Y)"
          className="p-2 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <Redo2 className="w-4 h-4" />
        </button>
      </div>

      {/* Multi-Page Switcher & Page Operations */}
      <div className="flex items-center gap-2 overflow-x-auto py-1">
        <div className="flex items-center gap-1 bg-[#0b0d12] p-1 rounded-lg border border-slate-800">
          {pages.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPage(idx)}
              className={`px-2.5 py-1 rounded-md text-xs font-mono-tabular transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                idx === activePageIndex
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
              title={p.name}
            >
              P{idx + 1}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onAddBlankPage}
          aria-label="Add Blank Page"
          title="Add Blank Page"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FilePlus className="w-3.5 h-3.5" />
          Add Page
        </button>

        <input
          ref={appendInputRef}
          type="file"
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,image/svg+xml"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onImportMoreFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => appendInputRef.current?.click()}
          aria-label="Append PDF or Image"
          title="Append PDF or Image Page"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-slate-800/80 hover:bg-slate-700 text-xs text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ImagePlus className="w-3.5 h-3.5" />
          Append
        </button>

        <button
          type="button"
          onClick={onDuplicatePage}
          aria-label="Duplicate Active Page"
          title="Duplicate Active Page"
          className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer shrink-0"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onDeletePage}
          disabled={pages.length <= 1}
          aria-label="Delete Active Page"
          title="Delete Active Page"
          className="p-1.5 rounded-md text-slate-300 hover:bg-red-950/60 hover:text-red-300 disabled:opacity-35 disabled:pointer-events-none cursor-pointer shrink-0"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Grid & Zoom Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onToggleGrid}
          aria-label="Toggle Alignment Grid"
          aria-pressed={showGrid}
          title="Toggle Alignment Grid"
          className={`p-1.5 rounded-md cursor-pointer transition-colors ${
            showGrid
              ? 'bg-slate-700 text-amber-300'
              : 'text-slate-400 hover:text-white hover:bg-slate-800'
          }`}
        >
          <Grid className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onZoomChange(zoom - 0.15)}
          aria-label="Zoom Out"
          title="Zoom Out"
          className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onFitZoom}
          title="Fit Page to Screen"
          className="px-2 py-1 rounded-md text-xs font-mono-tabular text-slate-200 hover:bg-slate-800 cursor-pointer min-w-[54px] text-center"
        >
          {Math.round(zoom * 100)}%
        </button>

        <button
          type="button"
          onClick={() => onZoomChange(zoom + 0.15)}
          aria-label="Zoom In"
          title="Zoom In"
          className="p-1.5 rounded-md text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>

        {onToggleMobileInspector && (
          <button
            type="button"
            onClick={onToggleMobileInspector}
            aria-label="Open Inspector"
            className="md:hidden inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 text-xs text-slate-200 cursor-pointer ml-1"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
            Panel
          </button>
        )}
      </div>
    </footer>
  );
}
