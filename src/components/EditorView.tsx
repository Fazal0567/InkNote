import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  FileDown,
  Share2,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Minimize2,
  Sun,
  Moon,
  Cloud,
  Plus,
  Image as ImageIcon,
  Check,
  Loader2,
  HardDrive,
  Bookmark,
} from 'lucide-react';
import {
  DEFAULT_SNIP_CATEGORIES,
  isDarkHex,
  type AppTheme,
  type BeautifyLevel,
  type CanvasMode,
  type ClipboardData,
  type EraserMode,
  type NotebookPage,
  type NotebookWithPages,
  type PageElement,
  type PaperStyle,
  type PenStyle,
  type SavedSnip,
  type ShapeType,
  type ToolbarDock,
  type ToolType,
} from '../types/notebook';
import {
  HandwritingCanvas,
  type HandwritingCanvasHandle,
} from './HandwritingCanvas';
import { FloatingToolbar } from './FloatingToolbar';
import { PageManagerDrawer } from './PageManagerDrawer';
import { PaperSettingsPopover } from './PaperSettingsPopover';
import { SnipLibraryDrawer } from './SnipLibraryDrawer';
import { createId } from '../lib/id';
import {
  deleteSnipFromDb,
  loadAllSnips,
  loadSnipCategories,
  saveSnipCategories,
  saveSnipToDb,
} from '../lib/storage';
import {
  exportNotebookToPdf,
  exportPageToPng,
  generateNotebookPdfBlob,
  sharePageNote,
} from '../lib/pdfExport';
import {
  clearDriveAccessToken,
  getDriveAccessToken,
  reconnectGoogleDrive,
} from '../lib/firebase';
import {
  DriveAuthError,
  findOrCreateInkNoteFolder,
  listDrivePdfBackups,
  uploadPdfMultipart,
} from '../lib/googleDrive';
import { prefetchPdfPages } from '../lib/pdfCache';

interface EditorViewProps {
  notebook: NotebookWithPages;
  activePageId: string;
  theme: AppTheme;
  toolbarDock: ToolbarDock;
  stylusOnly: boolean;
  clipboard: ClipboardData | null;
  onSetClipboard: (data: ClipboardData | null) => void;
  onBack: () => void;
  onSelectPage: (pageId: string) => void;
  onRenameNotebook: (title: string) => void;
  onUpdatePageElements: (pageId: string, elements: PageElement[]) => void;
  onUpdatePageMeta: (
    pageId: string,
    patch: Partial<Pick<NotebookPage, 'title' | 'paperStyle' | 'paperColor' | 'canvasMode'>>
  ) => void;
  onApplyPaperToAll: (
    paperStyle: PaperStyle,
    paperColor: string,
    canvasMode: CanvasMode
  ) => void;
  onAddPage: () => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (pageId: string, direction: -1 | 1) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
  onToggleTheme: () => void;
  onToggleDock: () => void;
  onToggleStylusOnly: () => void;
  onOpenBackup: () => void;
  onToast: (message: string) => void;
}

interface PageHistory {
  past: PageElement[][];
  future: PageElement[][];
}

const MAX_HISTORY = 80;

async function compressImageFile(
  file: File
): Promise<{ dataUrl: string; width: number; height: number }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = rawUrl;
  });

  const maxDim = 960;
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (w > maxDim || h > maxDim) {
    const ratio = Math.min(maxDim / w, maxDim / h);
    w = Math.round(w * ratio);
    h = Math.round(h * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: rawUrl, width: w, height: h };
  ctx.drawImage(img, 0, 0, w, h);

  const isPng = file.type === 'image/png';
  const dataUrl = isPng
    ? canvas.toDataURL('image/png')
    : canvas.toDataURL('image/jpeg', 0.78);
  // If PNG is huge (>260KB), fall back to JPEG so offline/cloud backups remain fast
  const finalUrl =
    dataUrl.length > 350000 ? canvas.toDataURL('image/jpeg', 0.74) : dataUrl;
  return { dataUrl: finalUrl, width: w, height: h };
}

export const EditorView: React.FC<EditorViewProps> = ({
  notebook,
  activePageId,
  theme,
  toolbarDock,
  stylusOnly,
  clipboard,
  onSetClipboard,
  onBack,
  onSelectPage,
  onRenameNotebook,
  onUpdatePageElements,
  onUpdatePageMeta,
  onApplyPaperToAll,
  onAddPage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onReorderPages,
  onToggleTheme,
  onToggleDock,
  onToggleStylusOnly,
  onOpenBackup,
  onToast,
}) => {
  const canvasRef = useRef<HandwritingCanvasHandle | null>(null);
  const shareMenuRef = useRef<HTMLDivElement | null>(null);

  const activeIndex = Math.max(
    0,
    notebook.pages.findIndex((p) => p.id === activePageId)
  );
  const activePage = notebook.pages[activeIndex] ?? notebook.pages[0];

  const [tool, setTool] = useState<ToolType>('pen');
  const [penColor, setPenColor] = useState('#18181B');
  const [penSize, setPenSize] = useState(3.5);
  const [penStyle, setPenStyle] = useState<PenStyle>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('inknote_pen_prefs_v1') || '{}') as {
        penStyle?: PenStyle;
      };
      return saved.penStyle ?? 'fountain';
    } catch {
      return 'fountain';
    }
  });
  const [penOpacity, setPenOpacity] = useState<number>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('inknote_pen_prefs_v1') || '{}') as {
        penOpacity?: number;
      };
      return typeof saved.penOpacity === 'number' ? saved.penOpacity : 1;
    } catch {
      return 1;
    }
  });
  const [beautifyLevel, setBeautifyLevel] = useState<BeautifyLevel>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('inknote_pen_prefs_v1') || '{}') as {
        beautifyLevel?: BeautifyLevel;
      };
      return saved.beautifyLevel ?? 'light';
    } catch {
      return 'light';
    }
  });
  const [autoStraighten, setAutoStraighten] = useState<boolean>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('inknote_pen_prefs_v1') || '{}') as {
        autoStraighten?: boolean;
      };
      return typeof saved.autoStraighten === 'boolean' ? saved.autoStraighten : true;
    } catch {
      return true;
    }
  });
  const [pencilColor, setPencilColor] = useState('#3F3F46');
  const [pencilSize, setPencilSize] = useState(2.8);
  const [highlighterColor, setHighlighterColor] = useState('#FACC15');
  const [highlighterSize, setHighlighterSize] = useState(22);
  const [eraserMode, setEraserMode] = useState<EraserMode>('stroke');
  const [eraserSize, setEraserSize] = useState(18);
  const [shapeType, setShapeType] = useState<ShapeType>('rectangle');
  const [shapeColor, setShapeColor] = useState('#1E40AF');
  const [shapeSize, setShapeSize] = useState(2.5);
  const [textColor, setTextColor] = useState('#18181B');
  const [textSize, setTextSize] = useState(18);

  useEffect(() => {
    try {
      localStorage.setItem(
        'inknote_pen_prefs_v1',
        JSON.stringify({ penStyle, penOpacity, beautifyLevel, autoStraighten })
      );
    } catch {
      // ignore storage errors
    }
  }, [penStyle, penOpacity, beautifyLevel, autoStraighten]);

  const [zoom, setZoom] = useState(1);
  const [focusMode, setFocusMode] = useState(false);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [snipsOpen, setSnipsOpen] = useState(false);
  const [paperOpen, setPaperOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(notebook.title);
  const [snips, setSnips] = useState<SavedSnip[]>([]);
  const [snipCategories, setSnipCategories] = useState<string[]>([
    ...DEFAULT_SNIP_CATEGORIES,
  ]);

  useEffect(() => {
    let active = true;
    void Promise.all([loadAllSnips(), loadSnipCategories()]).then(
      ([loadedSnips, loadedCats]) => {
        if (!active) return;
        setSnips(loadedSnips);
        setSnipCategories(loadedCats);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Per-page undo/redo stacks kept in memory
  const historyMapRef = useRef<Map<string, PageHistory>>(new Map());
  const [, setHistoryTick] = useState(0);

  // Auto-adapt default ink contrast if user switches to a dark paper page
  useEffect(() => {
    if (!activePage) return;
    const darkPaper = isDarkHex(activePage.paperColor);
    if (darkPaper && penColor === '#18181B') {
      setPenColor('#F4F4F5');
      setPencilColor('#D4D4D8');
      setTextColor('#F4F4F5');
    } else if (!darkPaper && penColor === '#F4F4F5') {
      setPenColor('#18181B');
      setPencilColor('#3F3F46');
      setTextColor('#18181B');
    }
  }, [activePage?.id, activePage?.paperColor]);

  useEffect(() => {
    setDraftTitle(notebook.title);
  }, [notebook.title]);

  useEffect(() => {
    if (!shareOpen) return;
    const close = (e: MouseEvent) => {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setShareOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [shareOpen]);

  const getHistory = (pageId: string): PageHistory => {
    let h = historyMapRef.current.get(pageId);
    if (!h) {
      h = { past: [], future: [] };
      historyMapRef.current.set(pageId, h);
    }
    return h;
  };

  const currentHistory = activePage ? getHistory(activePage.id) : { past: [], future: [] };

  const handleCommitElements = useCallback(
    (next: PageElement[]) => {
      if (!activePage) return;
      const h = getHistory(activePage.id);
      h.past.push(activePage.elements);
      if (h.past.length > MAX_HISTORY) h.past.shift();
      h.future = [];
      onUpdatePageElements(activePage.id, next);
      setHistoryTick((t) => t + 1);
    },
    [activePage, onUpdatePageElements]
  );

  const handleUndo = useCallback(() => {
    if (!activePage) return;
    const h = getHistory(activePage.id);
    if (h.past.length === 0) return;
    const prev = h.past.pop()!;
    h.future.push(activePage.elements);
    onUpdatePageElements(activePage.id, prev);
    setHistoryTick((t) => t + 1);
  }, [activePage, onUpdatePageElements]);

  const handleRedo = useCallback(() => {
    if (!activePage) return;
    const h = getHistory(activePage.id);
    if (h.future.length === 0) return;
    const next = h.future.pop()!;
    h.past.push(activePage.elements);
    onUpdatePageElements(activePage.id, next);
    setHistoryTick((t) => t + 1);
  }, [activePage, onUpdatePageElements]);

  const canGoPrev = activeIndex > 0;
  const canGoNext = activeIndex < notebook.pages.length - 1;

  const handlePrevPage = useCallback(() => {
    if (activeIndex > 0) {
      onSelectPage(notebook.pages[activeIndex - 1].id);
    }
  }, [activeIndex, notebook.pages, onSelectPage]);

  const handleNextPage = useCallback(() => {
    if (activeIndex < notebook.pages.length - 1) {
      onSelectPage(notebook.pages[activeIndex + 1].id);
    }
  }, [activeIndex, notebook.pages, onSelectPage]);

  // Prefetch neighboring PDF pages so Previous / Next page turns feel instant
  useEffect(() => {
    const assetId = activePage?.pdfSource?.assetId;
    if (!assetId) return;
    const neighborPageNums: number[] = [];
    const prevSource = notebook.pages[activeIndex - 1]?.pdfSource;
    const nextSource = notebook.pages[activeIndex + 1]?.pdfSource;
    const next2Source = notebook.pages[activeIndex + 2]?.pdfSource;
    if (prevSource && prevSource.assetId === assetId) {
      neighborPageNums.push(prevSource.pageNumber);
    }
    if (nextSource && nextSource.assetId === assetId) {
      neighborPageNums.push(nextSource.pageNumber);
    }
    if (next2Source && next2Source.assetId === assetId) {
      neighborPageNums.push(next2Source.pageNumber);
    }
    if (neighborPageNums.length > 0) {
      prefetchPdfPages(assetId, neighborPageNums);
    }
  }, [activeIndex, activePage?.pdfSource?.assetId, notebook.pages]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        if (canvasRef.current?.copySelection()) e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        if (canvasRef.current?.pasteClipboard()) e.preventDefault();
        return;
      }
      if (mod && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        canvasRef.current?.selectAll();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (canvasRef.current?.deleteSelection()) e.preventDefault();
        return;
      }
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        canvasRef.current?.zoomIn();
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        canvasRef.current?.zoomOut();
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        canvasRef.current?.fitToWidth();
        return;
      }

      if (e.key === 'PageUp' || (!mod && !e.altKey && e.key === 'ArrowLeft')) {
        if (canGoPrev) {
          e.preventDefault();
          handlePrevPage();
        }
        return;
      }
      if (e.key === 'PageDown' || (!mod && !e.altKey && e.key === 'ArrowRight')) {
        if (canGoNext) {
          e.preventDefault();
          handleNextPage();
        }
        return;
      }

      // Single-letter tool shortcuts
      if (!mod && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === 'p') setTool('pen');
        else if (k === 'h') setTool('highlighter');
        else if (k === 'e') setTool('eraser');
        else if (k === 'l') setTool('lasso');
        else if (k === 'x') setTool('snip');
        else if (k === 's') setTool('shape');
        else if (k === 't') setTool('text');
        else if (k === 'v') setTool('pan');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, handlePrevPage, handleNextPage, canGoPrev, canGoNext]);

  const handleInsertImageFile = async (file: File) => {
    try {
      const { dataUrl, width, height } = await compressImageFile(file);
      canvasRef.current?.insertImage(dataUrl, width, height);
    } catch {
      onToast('Could not load that image file.');
    }
  };

  const handleExportPdf = async () => {
    setShareOpen(false);
    setExportingPdf(true);
    try {
      await exportNotebookToPdf(notebook);
      onToast(`Exported "${notebook.title}.pdf"`);
    } catch {
      onToast('Failed to generate PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handleSavePdfToDrive = async () => {
    setShareOpen(false);
    let token = getDriveAccessToken();
    if (!token) {
      try {
        token = await reconnectGoogleDrive();
      } catch {
        onToast('Google Drive sign-in cancelled');
        return;
      }
      if (!token) {
        onOpenBackup();
        return;
      }
    }
    setExportingPdf(true);
    try {
      const folderId = await findOrCreateInkNoteFolder(token);
      const { files } = await listDrivePdfBackups(token);
      const { blob, fileName } = await generateNotebookPdfBlob(notebook);
      const existing = files.find((f) => f.name === fileName);
      if (existing) {
        onOpenBackup();
        onToast('Confirm update in Backup & Sync');
        return;
      }
      await uploadPdfMultipart(token, fileName, blob, folderId);
      onToast(`Saved "${fileName}" to Google Drive`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        onOpenBackup();
        onToast('Reconnect Google Drive to save PDF');
      } else {
        onToast('Could not upload PDF to Google Drive.');
      }
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportPng = async () => {
    if (!activePage) return;
    setShareOpen(false);
    try {
      await exportPageToPng(notebook.title, activePage);
      onToast('Saved current page as PNG');
    } catch {
      onToast('Failed to export PNG.');
    }
  };

  const handleSharePage = async () => {
    if (!activePage) return;
    setShareOpen(false);
    try {
      const outcome = await sharePageNote(notebook.title, activePage);
      if (outcome === 'copied') onToast('Page image copied to clipboard');
      else if (outcome === 'downloaded') onToast('Page image downloaded to share');
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        onToast('Unable to share note.');
      }
    }
  };

  const handleSaveSnip = useCallback(
    (payload: {
      dataUrl: string;
      width: number;
      height: number;
      sourcePageTitle: string;
      category?: string;
      title?: string;
    }) => {
      const snip: SavedSnip = {
        id: createId('snip'),
        title:
          payload.title?.trim() ||
          `Cutout · ${payload.sourcePageTitle || 'Page'}`,
        category: payload.category || 'General',
        dataUrl: payload.dataUrl,
        width: Math.max(24, payload.width),
        height: Math.max(24, payload.height),
        sourceNotebookId: notebook.id,
        sourceNotebookTitle: notebook.title,
        sourcePageTitle: payload.sourcePageTitle,
        isFavorite: false,
        createdAt: Date.now(),
      };
      setSnips((prev) => [snip, ...prev]);
      void saveSnipToDb(snip).catch(() => {
        onToast('Could not save cutout offline.');
      });
      onToast('Saved to Snips sidebar');
    },
    [notebook.id, notebook.title, onToast]
  );

  const handleUpdateSnip = useCallback(
    (
      id: string,
      patch: Partial<Pick<SavedSnip, 'title' | 'category' | 'isFavorite'>>
    ) => {
      setSnips((prev) => {
        const next = prev.map((s) => (s.id === id ? { ...s, ...patch } : s));
        const updated = next.find((s) => s.id === id);
        if (updated) {
          void saveSnipToDb(updated).catch(() => {});
        }
        return next;
      });
    },
    []
  );

  const handleDeleteSnip = useCallback(
    (id: string) => {
      setSnips((prev) => prev.filter((s) => s.id !== id));
      void deleteSnipFromDb(id).catch(() => {});
      onToast('Deleted saved cutout');
    },
    [onToast]
  );

  const handleAddSnipCategory = useCallback(
    (name: string) => {
      setSnipCategories((prev) => {
        if (prev.some((c) => c.toLowerCase() === name.toLowerCase())) {
          return prev;
        }
        const next = [...prev, name];
        void saveSnipCategories(next).catch(() => {});
        return next;
      });
    },
    []
  );

  const handleDeleteSnipCategory = useCallback(
    (name: string) => {
      if (DEFAULT_SNIP_CATEGORIES.includes(name)) return;
      setSnipCategories((prev) => {
        const next = prev.filter((c) => c !== name);
        void saveSnipCategories(next).catch(() => {});
        return next;
      });
      setSnips((prev) => {
        const next = prev.map((s) => {
          if (s.category !== name) return s;
          const updated = { ...s, category: 'General' };
          void saveSnipToDb(updated).catch(() => {});
          return updated;
        });
        return next;
      });
      onToast(`Removed "${name}" — cutouts moved to General`);
    },
    [onToast]
  );

  const handleInsertSnip = useCallback(
    (snip: SavedSnip) => {
      canvasRef.current?.insertImage(snip.dataUrl, snip.width, snip.height);
    },
    []
  );

  const handleCopySnip = useCallback(
    async (snip: SavedSnip) => {
      const bounds = { minX: 0, minY: 0, maxX: snip.width, maxY: snip.height };
      onSetClipboard({
        elements: [
          {
            id: createId('clip'),
            type: 'image',
            x: 0,
            y: 0,
            width: snip.width,
            height: snip.height,
            dataUrl: snip.dataUrl,
            opacity: 1,
          },
        ],
        bounds,
      });
      let copiedSystem = false;
      try {
        if (
          typeof navigator !== 'undefined' &&
          navigator.clipboard &&
          typeof ClipboardItem !== 'undefined'
        ) {
          const resp = await fetch(snip.dataUrl);
          const blob = await resp.blob();
          await navigator.clipboard.write([
            new ClipboardItem({ [blob.type || 'image/png']: blob }),
          ]);
          copiedSystem = true;
        }
      } catch {
        // ignore system clipboard permission errors
      }
      onToast(
        copiedSystem
          ? 'Cutout copied — paste on any page or app'
          : 'Cutout copied — paste on any page'
      );
    },
    [onSetClipboard, onToast]
  );

  const handleUploadSnipFile = useCallback(
    async (file: File, category: string) => {
      try {
        const { dataUrl, width, height } = await compressImageFile(file);
        const cleanTitle =
          file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ||
          'Uploaded cutout';
        handleSaveSnip({
          dataUrl,
          width,
          height,
          sourcePageTitle: activePage?.title || 'Uploaded',
          category,
          title: cleanTitle,
        });
      } catch {
        onToast('Could not add that image file.');
      }
    },
    [activePage?.title, handleSaveSnip, onToast]
  );

  const commitTitle = () => {
    const cleaned = draftTitle.trim();
    if (cleaned && cleaned !== notebook.title) {
      onRenameNotebook(cleaned);
    } else {
      setDraftTitle(notebook.title);
    }
    setEditingTitle(false);
  };

  if (!activePage) return null;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-[#EAEAE6] dark:bg-[#131519]">
      {/* Compact Top Header Bar (hidden in Focus Mode) */}
      {!focusMode && (
        <header className="z-20 flex h-13 shrink-0 items-center justify-between gap-2 border-b border-zinc-200/80 bg-white/92 px-2.5 backdrop-blur-md sm:px-4 dark:border-zinc-800 dark:bg-[#17191D]/92 pt-safe">
          {/* Left: Back + Title */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <button
              onClick={onBack}
              title="Back to library"
              aria-label="Back to library"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-[18px] w-[18px]" />
            </button>

            <div className="min-w-0">
              {editingTitle ? (
                <input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTitle();
                    if (e.key === 'Escape') {
                      setDraftTitle(notebook.title);
                      setEditingTitle(false);
                    }
                  }}
                  autoFocus
                  className="w-40 rounded-lg border border-blue-600 bg-white px-2 py-0.5 text-sm font-semibold text-zinc-900 outline-none sm:w-56 dark:bg-zinc-800 dark:text-zinc-100"
                />
              ) : (
                <button
                  onClick={() => setEditingTitle(true)}
                  title="Rename notebook"
                  className="block max-w-[140px] truncate text-left text-sm font-semibold text-zinc-900 hover:text-blue-800 sm:max-w-[240px] dark:text-zinc-100 dark:hover:text-blue-400"
                >
                  {notebook.title}
                </button>
              )}
              <div className="hidden items-center gap-1 text-[11px] text-zinc-500 sm:flex dark:text-zinc-400">
                <span className="truncate max-w-[140px]">{activePage.title}</span>
                <span>·</span>
                <span className="capitalize">{activePage.paperStyle}</span>
              </div>
            </div>
          </div>

          {/* Center: Page Switcher + Zoom (desktop) */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            <button
              onClick={handlePrevPage}
              disabled={!canGoPrev}
              aria-label="Previous page"
              title="Previous page"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => setPagesOpen(true)}
              className="font-mono-num flex h-8 items-center gap-1 rounded-lg px-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 sm:gap-1.5 sm:px-2 dark:text-zinc-200 dark:hover:bg-zinc-800"
              title="Open page manager"
            >
              <LayoutGrid className="hidden h-3.5 w-3.5 sm:block" />
              <span>
                {activeIndex + 1}/{notebook.pages.length}
              </span>
            </button>
            <button
              onClick={handleNextPage}
              disabled={!canGoNext}
              aria-label="Next page"
              title="Next page"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              onClick={onAddPage}
              aria-label="Add new page"
              title="Add new page"
              className="hidden h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 sm:flex dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Plus className="h-4 w-4" />
            </button>

            <div className="mx-1 hidden h-5 w-px bg-zinc-200 md:block dark:bg-zinc-700" />

            <div className="hidden items-center gap-0.5 md:flex">
              <button
                onClick={() => canvasRef.current?.zoomOut()}
                aria-label="Zoom out"
                title="Zoom out (Ctrl+-)"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => canvasRef.current?.fitToWidth()}
                title="Fit page to screen"
                className="font-mono-num min-w-[44px] rounded-lg px-1.5 py-1 text-center text-xs text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                onClick={() => canvasRef.current?.zoomIn()}
                aria-label="Zoom in"
                title="Zoom in (Ctrl++)"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Snips / Paper / Share / Focus / Theme */}
          <div className="flex items-center gap-0.5 sm:gap-1">
            <button
              onClick={() => {
                setSnipsOpen((v) => !v);
                setPagesOpen(false);
                setPaperOpen(false);
                setShareOpen(false);
              }}
              title="Saved snips & cutouts"
              aria-label="Saved snips & cutouts"
              className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition ${
                snipsOpen
                  ? 'bg-blue-800 text-white dark:bg-blue-600'
                  : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <Bookmark className="h-[17px] w-[17px]" />
              {snips.length > 0 && !snipsOpen && (
                <span className="font-mono-num absolute top-1 right-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-blue-800 px-0.5 text-[9px] font-semibold text-white dark:bg-blue-500">
                  {snips.length > 99 ? '99+' : snips.length}
                </span>
              )}
            </button>

            <button
              onClick={() => {
                setPaperOpen((v) => !v);
                setSnipsOpen(false);
                setShareOpen(false);
              }}
              title="Paper style & canvas layout"
              aria-label="Paper style"
              className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <SlidersHorizontal className="h-[17px] w-[17px]" />
            </button>

            <div className="relative" ref={shareMenuRef}>
              <button
                onClick={() => {
                  setShareOpen((v) => !v);
                  setPaperOpen(false);
                }}
                disabled={exportingPdf}
                title="Export & share"
                aria-label="Export and share"
                className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {exportingPdf ? (
                  <Loader2 className="h-[17px] w-[17px] animate-spin text-blue-700" />
                ) : (
                  <Share2 className="h-[17px] w-[17px]" />
                )}
              </button>
              {shareOpen && (
                <div className="animate-modal-in absolute right-0 top-11 z-40 w-52 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                  <button
                    onClick={() => void handleExportPdf()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <FileDown className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                    Export Notebook PDF
                  </button>
                  <button
                    onClick={() => void handleSavePdfToDrive()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <HardDrive className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                    Save PDF to Drive
                  </button>
                  <button
                    onClick={() => void handleExportPng()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ImageIcon className="h-4 w-4 text-zinc-500" />
                    Save Page as PNG
                  </button>
                  <button
                    onClick={() => void handleSharePage()}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Share2 className="h-4 w-4 text-zinc-500" />
                    Share Note
                  </button>
                  <div className="my-1 h-px bg-zinc-100 dark:bg-zinc-800" />
                  <button
                    onClick={() => {
                      setShareOpen(false);
                      onOpenBackup();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <Cloud className="h-4 w-4 text-zinc-500" />
                    Cloud & File Backup
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={() => setFocusMode(true)}
              title="Distraction-free writing mode"
              aria-label="Enter focus mode"
              className="hidden h-9 w-9 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 sm:flex dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <Maximize2 className="h-4 w-4" />
            </button>

            <button
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
              aria-label="Toggle theme"
              className="hidden h-9 w-9 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 sm:flex dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </header>
      )}

      {/* Focus mode subtle exit button */}
      {focusMode && (
        <button
          onClick={() => setFocusMode(false)}
          className="fixed top-3 right-3 z-30 flex h-9 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/90 px-3 text-xs font-medium text-zinc-700 shadow-sm backdrop-blur-md transition hover:bg-white dark:border-zinc-700 dark:bg-zinc-900/90 dark:text-zinc-200"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          Exit Focus
        </button>
      )}

      {/* Full-Screen Vector Handwriting Canvas */}
      <div className="relative flex-1 overflow-hidden">
        <HandwritingCanvas
          ref={canvasRef}
          page={activePage}
          notebookTitle={notebook.title}
          tool={tool}
          penColor={penColor}
          penSize={penSize}
          penStyle={penStyle}
          penOpacity={penOpacity}
          beautifyLevel={beautifyLevel}
          autoStraighten={autoStraighten}
          pencilColor={pencilColor}
          pencilSize={pencilSize}
          highlighterColor={highlighterColor}
          highlighterSize={highlighterSize}
          eraserMode={eraserMode}
          eraserSize={eraserSize}
          shapeType={shapeType}
          shapeColor={shapeColor}
          shapeSize={shapeSize}
          textColor={textColor}
          textSize={textSize}
          stylusOnly={stylusOnly}
          isDarkTheme={theme === 'dark'}
          clipboard={clipboard}
          onSetClipboard={onSetClipboard}
          onCommitElements={handleCommitElements}
          onZoomChange={setZoom}
          onRequestSelectLassoTool={() => setTool('lasso')}
          onSaveSnip={handleSaveSnip}
          onToast={onToast}
        />

        {/* Floating Edge Previous / Next Buttons for Multi-Page Navigation */}
        {notebook.pages.length > 1 && (
          <>
            <button
              onClick={handlePrevPage}
              disabled={!canGoPrev}
              aria-label="Previous page"
              title="Previous page (←)"
              className="fixed top-1/2 left-2.5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-200/90 bg-white/85 text-zinc-700 shadow-md backdrop-blur-sm transition hover:bg-white hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-0 sm:left-4 sm:h-11 sm:w-11 dark:border-zinc-700/80 dark:bg-zinc-900/85 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              onClick={handleNextPage}
              disabled={!canGoNext}
              aria-label="Next page"
              title="Next page (→)"
              className="fixed top-1/2 right-2.5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-zinc-200/90 bg-white/85 text-zinc-700 shadow-md backdrop-blur-sm transition hover:bg-white hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-0 sm:right-4 sm:h-11 sm:w-11 dark:border-zinc-700/80 dark:bg-zinc-900/85 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        {/* Quiet Saved indicator on bottom-left */}
        <div className="pointer-events-none fixed bottom-4 left-4 z-10 hidden items-center gap-1 text-[11px] text-zinc-400 lg:flex">
          <Check className="h-3 w-3" />
          <span>Saved</span>
        </div>
      </div>

      {/* Floating Dockable Writing Toolbar */}
      <FloatingToolbar
        tool={tool}
        onSelectTool={setTool}
        penColor={penColor}
        onPenColor={setPenColor}
        penSize={penSize}
        onPenSize={setPenSize}
        penStyle={penStyle}
        onPenStyle={setPenStyle}
        penOpacity={penOpacity}
        onPenOpacity={setPenOpacity}
        beautifyLevel={beautifyLevel}
        onBeautifyLevel={setBeautifyLevel}
        autoStraighten={autoStraighten}
        onToggleAutoStraighten={() => setAutoStraighten((v) => !v)}
        onBeautifyPage={() => canvasRef.current?.beautifyAllStrokes()}
        pencilColor={pencilColor}
        onPencilColor={setPencilColor}
        pencilSize={pencilSize}
        onPencilSize={setPencilSize}
        highlighterColor={highlighterColor}
        onHighlighterColor={setHighlighterColor}
        highlighterSize={highlighterSize}
        onHighlighterSize={setHighlighterSize}
        eraserMode={eraserMode}
        onEraserMode={setEraserMode}
        eraserSize={eraserSize}
        onEraserSize={setEraserSize}
        shapeType={shapeType}
        onShapeType={setShapeType}
        shapeColor={shapeColor}
        onShapeColor={setShapeColor}
        shapeSize={shapeSize}
        onShapeSize={setShapeSize}
        textColor={textColor}
        onTextColor={setTextColor}
        textSize={textSize}
        onTextSize={setTextSize}
        canUndo={currentHistory.past.length > 0}
        canRedo={currentHistory.future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        hasClipboard={Boolean(clipboard && clipboard.elements.length > 0)}
        onPaste={() => {
          canvasRef.current?.pasteClipboard();
        }}
        onInsertImageFile={(file) => void handleInsertImageFile(file)}
        stylusOnly={stylusOnly}
        onToggleStylusOnly={onToggleStylusOnly}
        dock={toolbarDock}
        onToggleDock={onToggleDock}
      />

      {/* Paper Style & Canvas Mode Popover */}
      <PaperSettingsPopover
        open={paperOpen}
        paperStyle={activePage.paperStyle}
        paperColor={activePage.paperColor}
        canvasMode={activePage.canvasMode}
        onClose={() => setPaperOpen(false)}
        onChangeStyle={(style) =>
          onUpdatePageMeta(activePage.id, { paperStyle: style })
        }
        onChangeColor={(color) =>
          onUpdatePageMeta(activePage.id, { paperColor: color })
        }
        onChangeCanvasMode={(mode) =>
          onUpdatePageMeta(activePage.id, { canvasMode: mode })
        }
        onApplyToAll={() => {
          onApplyPaperToAll(
            activePage.paperStyle,
            activePage.paperColor,
            activePage.canvasMode
          );
          setPaperOpen(false);
          onToast('Applied paper style to all pages');
        }}
      />

      {/* Page Manager Drawer */}
      <PageManagerDrawer
        open={pagesOpen}
        pages={notebook.pages}
        activePageId={activePage.id}
        onClose={() => setPagesOpen(false)}
        onSelectPage={(pid) => {
          onSelectPage(pid);
          setPagesOpen(false);
        }}
        onAddPage={onAddPage}
        onRenamePage={(pid, title) => onUpdatePageMeta(pid, { title })}
        onDuplicatePage={onDuplicatePage}
        onDeletePage={onDeletePage}
        onMovePage={onMovePage}
        onReorderPages={onReorderPages}
      />

      {/* Saved Snips & Cutouts Sidebar Drawer */}
      <SnipLibraryDrawer
        open={snipsOpen}
        snips={snips}
        categories={snipCategories}
        onClose={() => setSnipsOpen(false)}
        onInsertSnip={handleInsertSnip}
        onCopySnip={(snip) => void handleCopySnip(snip)}
        onUpdateSnip={handleUpdateSnip}
        onDeleteSnip={handleDeleteSnip}
        onAddCategory={handleAddSnipCategory}
        onDeleteCategory={handleDeleteSnipCategory}
        onUploadSnipFile={(file, cat) => void handleUploadSnipFile(file, cat)}
        onStartSnipping={() => {
          setSnipsOpen(false);
          setTool('snip');
        }}
      />
    </div>
  );
};
