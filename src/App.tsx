import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_ADJUSTMENTS,
  type EditorPage,
  type EditorTool,
  type ImageLayer,
  type Point2D,
  type ShapeKind,
  type WorkspaceMode,
} from './types/editor';
import { computeFitZoom, clampZoom, createLayerId } from './utils/documentMath';
import { createPageFromImageFile } from './utils/canvasRenderer';
import { createBuiltInSamplePages, parsePdfToPages } from './utils/pdfEngine';
import { runOcrOnPage } from './utils/ocrEngine';
import { TopBar } from './components/TopBar';
import { ToolRail } from './components/ToolRail';
import { EditorCanvas } from './components/EditorCanvas';
import { InspectorPanel } from './components/InspectorPanel';
import { PageStrip } from './components/PageStrip';
import { SignatureModal } from './components/SignatureModal';
import { ExportModal } from './components/ExportModal';
import { ThreeStageView } from './components/ThreeStageView';

function createBlankPage(index: number): EditorPage {
  return {
    id: `page_blank_${Date.now().toString(36)}_${index}`,
    name: `Blank Sheet ${index}`,
    width: 1190,
    height: 1684,
    sourceType: 'blank',
    backgroundColor: '#ffffff',
    baseImageDataUrl: null,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    layers: [],
  };
}

export default function App() {
  const [pages, setPages] = useState<EditorPage[]>([]);
  const [history, setHistory] = useState<EditorPage[][]>([]);
  const [historyIdx, setHistoryIdx] = useState(-1);
  const [activePageIndex, setActivePageIndex] = useState(0);
  const [isInitializing, setIsInitializing] = useState(true);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('2d');
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [activeShapeKind, setActiveShapeKind] = useState<ShapeKind>('rect');
  const [strokeColor, setStrokeColor] = useState('#111827');
  const [fillColor, setFillColor] = useState('transparent');
  const [brushSize, setBrushSize] = useState(6);
  const [toolOpacity, setToolOpacity] = useState(1);

  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(false);

  const [isOcrRunning, setIsOcrRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);

  const [showSignatureModal, setShowSignatureModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const pushSnapshot = useCallback(
    (nextPages: EditorPage[]) => {
      setHistory((prev) => {
        const sliced = prev.slice(0, historyIdx + 1);
        const updated = [...sliced, nextPages].slice(-35);
        setHistoryIdx(updated.length - 1);
        return updated;
      });
    },
    [historyIdx]
  );

  // Initialize sample multi-page PDF (1 native text page + 1 scanned inspection page)
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const initial = await createBuiltInSamplePages();
        if (!mounted) return;
        setPages(initial);
        setHistory([initial]);
        setHistoryIdx(0);
        if (initial[0]) {
          const fit = computeFitZoom(
            initial[0].width,
            initial[0].height,
            Math.max(480, window.innerWidth - 360),
            Math.max(400, window.innerHeight - 130)
          );
          setZoom(fit);
        }
      } catch {
        if (!mounted) return;
        const fallback = [createBlankPage(1)];
        setPages(fallback);
        setHistory([fallback]);
        setHistoryIdx(0);
      } finally {
        if (mounted) setIsInitializing(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const showToast = (msg: string) => {
    setStatusNotice(msg);
    window.setTimeout(() => {
      setStatusNotice((curr) => (curr === msg ? null : curr));
    }, 3600);
  };

  const activePage = pages[activePageIndex] || pages[0];

  const handleUpdateActivePage = useCallback(
    (updater: (prev: EditorPage) => EditorPage, recordHistory = true) => {
      setPages((prevPages) => {
        const nextPages = prevPages.map((p, idx) =>
          idx === activePageIndex ? updater(p) : p
        );
        if (recordHistory) {
          pushSnapshot(nextPages);
        }
        return nextPages;
      });
    },
    [activePageIndex, pushSnapshot]
  );

  const handleUndo = useCallback(() => {
    if (historyIdx <= 0) return;
    const targetIdx = historyIdx - 1;
    setPages(history[targetIdx]);
    setHistoryIdx(targetIdx);
    setSelectedLayerId(null);
  }, [history, historyIdx]);

  const handleRedo = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const targetIdx = historyIdx + 1;
    setPages(history[targetIdx]);
    setHistoryIdx(targetIdx);
    setSelectedLayerId(null);
  }, [history, historyIdx]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isTyping) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isTyping) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      if (isTyping || workspaceMode !== '2d') return;

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLayerId) {
        e.preventDefault();
        handleUpdateActivePage(
          (prev) => ({
            ...prev,
            layers: prev.layers.filter((l) => l.id !== selectedLayerId),
          }),
          true
        );
        setSelectedLayerId(null);
        return;
      }

      const keyMap: Record<string, EditorTool> = {
        v: 'select',
        h: 'pan',
        t: 'text',
        b: 'brush',
        m: 'highlighter',
        e: 'patch',
        s: 'clone',
        r: 'shape',
        x: 'redact',
        c: 'crop',
      };
      const mapped = keyMap[e.key.toLowerCase()];
      if (mapped) {
        setActiveTool(mapped);
      } else if (e.key.toLowerCase() === 'p') {
        setShowSignatureModal(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, selectedLayerId, workspaceMode, handleUpdateActivePage]);

  const loadFiles = async (files: FileList, appendMode: boolean) => {
    const imported: EditorPage[] = [];
    for (const file of Array.from(files)) {
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        const buf = await file.arrayBuffer();
        const pdfPages = await parsePdfToPages(buf, file.name.replace(/\.pdf$/i, ''));
        imported.push(...pdfPages);
      } else if (file.type.startsWith('image/')) {
        const imgPage = await createPageFromImageFile(file);
        imported.push(imgPage);
      }
    }

    if (imported.length === 0) {
      showToast('Please select a valid PDF or image file.');
      return;
    }

    const nextPages = appendMode ? [...pages, ...imported] : imported;
    const nextIdx = appendMode ? pages.length : 0;
    setPages(nextPages);
    pushSnapshot(nextPages);
    setActivePageIndex(nextIdx);
    setSelectedLayerId(null);
    setPan({ x: 0, y: 0 });
    const target = nextPages[nextIdx];
    if (target) {
      setZoom(
        computeFitZoom(
          target.width,
          target.height,
          Math.max(480, window.innerWidth - 360),
          Math.max(400, window.innerHeight - 130)
        )
      );
    }
    showToast(
      `Loaded ${imported.length} ${imported.length === 1 ? 'page' : 'pages'}.`
    );
  };

  const handleRunOcr = async () => {
    if (!activePage || isOcrRunning) return;
    setIsOcrRunning(true);
    setOcrProgress(5);
    try {
      const result = await runOcrOnPage(activePage, (pct) => setOcrProgress(pct));
      if (result.layers.length === 0) {
        showToast('No text blocks detected on this page.');
      } else {
        handleUpdateActivePage(
          (prev) => ({
            ...prev,
            baseImageDataUrl: result.patchedBaseDataUrl,
            layers: [...prev.layers, ...result.layers],
          }),
          true
        );
        setSelectedLayerId(result.layers[0].id);
        setActiveTool('select');
        showToast(
          result.usedFallback
            ? `Detected ${result.layers.length} scanned regions (double-click to edit).`
            : `Extracted ${result.layers.length} editable text layers.`
        );
      }
    } catch {
      showToast('Could not detect text on this page.');
    } finally {
      setIsOcrRunning(false);
      setOcrProgress(0);
    }
  };

  const handleInsertImageOverlay = (
    dataUrl: string,
    width: number,
    height: number,
    label: string
  ) => {
    if (!activePage) return;
    const layer: ImageLayer = {
      id: createLayerId('img'),
      name: label,
      type: 'image',
      src: dataUrl,
      x: Math.round((activePage.width - width) / 2),
      y: Math.round((activePage.height - height) / 2),
      width,
      height,
      rotation: 0,
      opacity: 1,
      visible: true,
      locked: false,
      blendMode: 'source-over',
    };
    handleUpdateActivePage((prev) => ({ ...prev, layers: [...prev.layers, layer] }), true);
    setSelectedLayerId(layer.id);
    setActiveTool('select');
  };

  if (isInitializing || !activePage) {
    return (
      <div className="h-screen w-screen bg-[#0c0e12] flex items-center justify-center text-slate-300">
        <div className="text-center space-y-2">
          <p className="font-display text-lg font-semibold text-white">FolioForge</p>
          <p className="text-xs text-slate-400">Preparing PDF &amp; image studio...</p>
        </div>
      </div>
    );
  }

  if (workspaceMode === '3d') {
    return (
      <ThreeStageView
        pages={pages}
        activePageIndex={activePageIndex}
        onSelectPage={(idx) => setActivePageIndex(idx)}
        onExit3D={() => setWorkspaceMode('2d')}
      />
    );
  }

  const selectedLayer = activePage.layers.find((l) => l.id === selectedLayerId) || null;

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#0c0e12] text-slate-100 overflow-hidden"
      data-state="ready"
    >
      <TopBar
        workspaceMode={workspaceMode}
        onToggleWorkspaceMode={setWorkspaceMode}
        onOpenFiles={(files) => loadFiles(files, false)}
        onNewBlankPage={() => {
          const blank = createBlankPage(pages.length + 1);
          const next = [...pages, blank];
          setPages(next);
          pushSnapshot(next);
          setActivePageIndex(next.length - 1);
          setSelectedLayerId(null);
        }}
        onRunOcr={handleRunOcr}
        isOcrRunning={isOcrRunning}
        ocrProgress={ocrProgress}
        onOpenExport={() => setShowExportModal(true)}
      />

      <main className="flex-1 flex min-h-0 overflow-hidden relative">
        <ToolRail
          activeTool={activeTool}
          onSelectTool={setActiveTool}
          activeShapeKind={activeShapeKind}
          onSelectShapeKind={setActiveShapeKind}
          strokeColor={strokeColor}
          onChangeStrokeColor={setStrokeColor}
          onOpenSignatureModal={() => setShowSignatureModal(true)}
        />

        <EditorCanvas
          page={activePage}
          zoom={zoom}
          pan={pan}
          onPanChange={setPan}
          onZoomChange={(z) => setZoom(clampZoom(z))}
          activeTool={activeTool}
          activeShapeKind={activeShapeKind}
          strokeColor={strokeColor}
          fillColor={fillColor}
          brushSize={brushSize}
          toolOpacity={toolOpacity}
          selectedLayerId={selectedLayerId}
          onSelectLayer={setSelectedLayerId}
          onUpdatePage={handleUpdateActivePage}
          onImportFiles={(files) => loadFiles(files, false)}
          showGrid={showGrid}
          onToolChange={setActiveTool}
        />

        <InspectorPanel
          page={activePage}
          selectedLayer={selectedLayer}
          activeTool={activeTool}
          brushSize={brushSize}
          onChangeBrushSize={setBrushSize}
          strokeColor={strokeColor}
          onChangeStrokeColor={setStrokeColor}
          fillColor={fillColor}
          onChangeFillColor={setFillColor}
          toolOpacity={toolOpacity}
          onChangeToolOpacity={setToolOpacity}
          onSelectLayer={setSelectedLayerId}
          onUpdatePage={handleUpdateActivePage}
          onRunOcr={handleRunOcr}
          isOcrRunning={isOcrRunning}
          ocrProgress={ocrProgress}
          mobileOpen={mobileInspectorOpen}
          onCloseMobile={() => setMobileInspectorOpen(false)}
        />

        {statusNotice && (
          <div
            role="status"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 px-4 py-2 rounded-lg bg-[#141821] border border-slate-700 text-xs text-slate-200 shadow-xl"
          >
            {statusNotice}
          </div>
        )}
      </main>

      <PageStrip
        pages={pages}
        activePageIndex={activePageIndex}
        onSelectPage={(idx) => {
          setActivePageIndex(idx);
          setSelectedLayerId(null);
          setPan({ x: 0, y: 0 });
        }}
        onAddBlankPage={() => {
          const blank = createBlankPage(pages.length + 1);
          const next = [...pages, blank];
          setPages(next);
          pushSnapshot(next);
          setActivePageIndex(next.length - 1);
          setSelectedLayerId(null);
        }}
        onImportMoreFiles={(files) => loadFiles(files, true)}
        onDuplicatePage={() => {
          const copy: EditorPage = {
            ...activePage,
            id: `page_copy_${Date.now().toString(36)}`,
            name: `${activePage.name} Copy`,
            layers: activePage.layers.map((l) => ({ ...l, id: createLayerId(l.type) })),
          };
          const next = [...pages];
          next.splice(activePageIndex + 1, 0, copy);
          setPages(next);
          pushSnapshot(next);
          setActivePageIndex(activePageIndex + 1);
        }}
        onDeletePage={() => {
          if (pages.length <= 1) return;
          const next = pages.filter((_, i) => i !== activePageIndex);
          setPages(next);
          pushSnapshot(next);
          setActivePageIndex(Math.max(0, activePageIndex - 1));
          setSelectedLayerId(null);
        }}
        canUndo={historyIdx > 0}
        canRedo={historyIdx < history.length - 1}
        onUndo={handleUndo}
        onRedo={handleRedo}
        zoom={zoom}
        onZoomChange={(z) => setZoom(clampZoom(z))}
        onFitZoom={() => {
          setPan({ x: 0, y: 0 });
          setZoom(
            computeFitZoom(
              activePage.width,
              activePage.height,
              Math.max(480, window.innerWidth - 360),
              Math.max(400, window.innerHeight - 130)
            )
          );
        }}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((g) => !g)}
        onToggleMobileInspector={() => setMobileInspectorOpen((v) => !v)}
      />

      {showSignatureModal && (
        <SignatureModal
          onClose={() => setShowSignatureModal(false)}
          onInsertImageDataUrl={handleInsertImageOverlay}
        />
      )}

      {showExportModal && (
        <ExportModal
          pages={pages}
          activePageIndex={activePageIndex}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
