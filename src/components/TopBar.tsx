import { useRef } from 'react';
import { Box, Download, FilePlus2, FolderOpen, ScanText } from 'lucide-react';
import type { WorkspaceMode } from '../types/editor';

interface TopBarProps {
  workspaceMode: WorkspaceMode;
  onToggleWorkspaceMode: (mode: WorkspaceMode) => void;
  onOpenFiles: (files: FileList) => void;
  onNewBlankPage: () => void;
  onRunOcr: () => void;
  isOcrRunning: boolean;
  ocrProgress: number;
  onOpenExport: () => void;
}

export function TopBar({
  workspaceMode,
  onToggleWorkspaceMode,
  onOpenFiles,
  onNewBlankPage,
  onRunOcr,
  isOcrRunning,
  ocrProgress,
  onOpenExport,
}: TopBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <header className="h-13 px-5 bg-[#12151c] border-b border-slate-800/90 flex items-center justify-between gap-8 shrink-0">
      {/* Zone 1: Brand wordmark (single text element) */}
      <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
        FolioForge
      </span>

      {/* Zone 2: Clean single-line workspace navigation & document actions */}
      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary studio actions">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp,image/svg+xml"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onOpenFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
          Open PDF / Image
        </button>

        <button
          type="button"
          onClick={onNewBlankPage}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          <FilePlus2 className="w-3.5 h-3.5 text-slate-400" />
          New Blank
        </button>

        <button
          type="button"
          onClick={onRunOcr}
          disabled={isOcrRunning}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-amber-300 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
        >
          <ScanText className="w-3.5 h-3.5 text-amber-400" />
          {isOcrRunning ? `Detecting Text (${ocrProgress}%)` : 'Detect Scanned Text'}
        </button>

        <button
          type="button"
          onClick={() => onToggleWorkspaceMode(workspaceMode === '2d' ? '3d' : '2d')}
          className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 border-b-2 ${
            workspaceMode === '3d'
              ? 'text-amber-400 border-amber-400'
              : 'text-slate-300 hover:text-white border-transparent'
          }`}
        >
          <Box className="w-3.5 h-3.5" />
          3D Stage
        </button>
      </nav>

      {/* Zone 3: Single Primary Action */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
      </div>
    </header>
  );
}
