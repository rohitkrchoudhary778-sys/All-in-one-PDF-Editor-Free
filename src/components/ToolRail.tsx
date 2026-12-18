import {
  Brush,
  Crop,
  Eraser,
  Hand,
  Highlighter,
  MousePointer2,
  PenTool,
  ShieldAlert,
  Square,
  Stamp,
  Type,
} from 'lucide-react';
import type { EditorTool, ShapeKind } from '../types/editor';

interface ToolRailProps {
  activeTool: EditorTool;
  onSelectTool: (tool: EditorTool) => void;
  activeShapeKind: ShapeKind;
  onSelectShapeKind: (kind: ShapeKind) => void;
  strokeColor: string;
  onChangeStrokeColor: (color: string) => void;
  onOpenSignatureModal: () => void;
}

const TOOL_DEFS: Array<{
  id: EditorTool;
  label: string;
  shortcut: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'select', label: 'Select & Transform', shortcut: 'V', icon: MousePointer2 },
  { id: 'pan', label: 'Pan Canvas', shortcut: 'H', icon: Hand },
  { id: 'text', label: 'Add / Edit Text', shortcut: 'T', icon: Type },
  { id: 'brush', label: 'Freehand Brush', shortcut: 'B', icon: Brush },
  { id: 'highlighter', label: 'Highlighter', shortcut: 'M', icon: Highlighter },
  { id: 'patch', label: 'Patch / Erase Scan', shortcut: 'E', icon: Eraser },
  { id: 'clone', label: 'Clone Stamp', shortcut: 'S', icon: Stamp },
  { id: 'shape', label: 'Shapes & Arrows', shortcut: 'R', icon: Square },
  { id: 'redact', label: 'Redact Area', shortcut: 'X', icon: ShieldAlert },
  { id: 'signature', label: 'Signature / Image Overlay', shortcut: 'P', icon: PenTool },
  { id: 'crop', label: 'Crop Page / Image', shortcut: 'C', icon: Crop },
];

export function ToolRail({
  activeTool,
  onSelectTool,
  activeShapeKind,
  onSelectShapeKind,
  strokeColor,
  onChangeStrokeColor,
  onOpenSignatureModal,
}: ToolRailProps) {
  return (
    <aside
      aria-label="Editor tools"
      className="w-11 md:w-14 bg-[#12151c] border-r border-slate-800/90 flex flex-col items-center py-2.5 gap-1 shrink-0 overflow-y-auto"
    >
      {TOOL_DEFS.map((tool) => {
        const Icon = tool.icon;
        const isActive = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            aria-label={`${tool.label} (${tool.shortcut})`}
            aria-pressed={isActive}
            title={`${tool.label} (${tool.shortcut})`}
            onClick={() => {
              if (tool.id === 'signature') {
                onOpenSignatureModal();
              } else {
                onSelectTool(tool.id);
              }
            }}
            className={`w-9 h-9 md:w-10 md:h-10 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
              isActive
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}

      {activeTool === 'shape' && (
        <div className="mt-1 pt-2 border-t border-slate-800 flex flex-col items-center gap-1 w-full px-1">
          {(['rect', 'rounded', 'ellipse', 'line', 'arrow'] as ShapeKind[]).map((sk) => (
            <button
              key={sk}
              type="button"
              onClick={() => onSelectShapeKind(sk)}
              aria-label={`Shape ${sk}`}
              className={`w-10 py-1 rounded text-[10px] font-medium capitalize cursor-pointer ${
                activeShapeKind === sk
                  ? 'bg-slate-700 text-amber-300'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              {sk === 'rounded' ? 'Rnd' : sk.slice(0, 4)}
            </button>
          ))}
        </div>
      )}

      <div className="mt-auto pt-2 border-t border-slate-800 flex flex-col items-center gap-2">
        <label className="flex flex-col items-center gap-1 cursor-pointer" title="Active Stroke & Ink Color">
          <input
            type="color"
            aria-label="Active Tool Color"
            value={strokeColor}
            onChange={(e) => onChangeStrokeColor(e.target.value)}
            className="w-7 h-7 rounded border border-slate-700 bg-transparent cursor-pointer"
          />
        </label>
      </div>
    </aside>
  );
}
