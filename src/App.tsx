import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { WifiOff, Loader2 } from 'lucide-react';
import {
  DEFAULT_PAGE_HEIGHT,
  DEFAULT_PAGE_WIDTH,
  type CanvasMode,
  type ClipboardData,
  type InkSettings,
  type NotebookPage,
  type NotebookWithPages,
  type PageElement,
  type PaperStyle,
} from './types/notebook';
import {
  deleteNotebookFromDb,
  deletePageFromDb,
  loadAllNotebooks,
  loadSettings,
  mergeNotebooksIntoDb,
  saveNotebookMeta,
  saveNotebookWithPages,
  savePage,
  saveSettings,
} from './lib/storage';
import {
  clearDriveAccessToken,
  getDriveAccessToken,
  reconnectGoogleDrive,
  signInWithGoogle,
  subscribeAuth,
} from './lib/firebase';
import {
  DriveAuthError,
  findOrCreateInkNoteFolder,
  listDrivePdfBackups,
  uploadPdfMultipart,
} from './lib/googleDrive';
import { exportNotebookToPdf, generateNotebookPdfBlob } from './lib/pdfExport';
import { importExternalPdfAsNotebook } from './lib/pdfImport';
import { evictPdfCache } from './lib/pdfCache';
import { createId } from './lib/id';
import { cloneElementsWithNewIds } from './lib/geometry';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { LibraryView } from './components/LibraryView';
import { EditorView } from './components/EditorView';
import { CreateNotebookModal } from './components/CreateNotebookModal';
import { CloudBackupModal } from './components/CloudBackupModal';

export default function App() {
  const [settings, setSettings] = useState<InkSettings>(() => loadSettings());
  const [notebooks, setNotebooks] = useState<NotebookWithPages[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);
  const [user, setUser] = useState<User | null>(null);

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingNotebook, setEditingNotebook] = useState<NotebookWithPages | null>(null);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<NotebookWithPages | null>(null);
  const [pdfImportProgress, setPdfImportProgress] = useState<{
    label: string;
    current: number;
    total: number;
  } | null>(null);
  const [syncingNotebookId, setSyncingNotebookId] = useState<string | null>(null);
  const [driveOverwritePrompt, setDriveOverwritePrompt] = useState<{
    notebook: NotebookWithPages;
    fileName: string;
    folderId: string;
    existingFileId: string;
    blob: Blob;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const isOnline = useOnlineStatus();
  const toastTimerRef = useRef<number | null>(null);
  const pendingSavesRef = useRef<Map<string, NotebookPage>>(new Map());
  const saveTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveSettings(settings);
  }, [settings]);

  // Initial IndexedDB hydration
  useEffect(() => {
    let active = true;
    void loadAllNotebooks()
      .then((list) => {
        if (!active) return;
        setNotebooks(list);
      })
      .catch((err) => {
        console.error('Failed to load offline notebooks:', err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to Firebase Auth state (optional cloud backup)
  useEffect(() => {
    return subscribeAuth((nextUser) => setUser(nextUser));
  }, []);

  // Flush queued page autosaves to IndexedDB immediately
  const flushPendingSaves = useCallback(async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const entries = Array.from(pendingSavesRef.current.values());
    if (entries.length === 0) return;
    pendingSavesRef.current.clear();
    for (const page of entries) {
      await savePage(page).catch(() => null);
    }
  }, []);

  const schedulePageSave = useCallback(
    (page: NotebookPage) => {
      pendingSavesRef.current.set(page.id, page);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        void flushPendingSaves();
      }, 280);
    },
    [flushPendingSaves]
  );

  // Flush saves when tab goes hidden or closes
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        void flushPendingSaves();
      }
    };
    const onBeforeUnload = () => {
      void flushPendingSaves();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [flushPendingSaves]);

  const activeNotebook = activeNotebookId
    ? notebooks.find((n) => n.id === activeNotebookId) ?? null
    : null;

  const handleOpenNotebook = (id: string) => {
    const found = notebooks.find((n) => n.id === id);
    if (!found) return;
    setActiveNotebookId(id);
    setActivePageId(found.pages[0]?.id ?? null);
  };

  const handleBackToLibrary = () => {
    void flushPendingSaves();
    setActiveNotebookId(null);
    setActivePageId(null);
  };

  const handleSaveNotebookModal = async (payload: {
    id?: string;
    title: string;
    coverColor: string;
    coverAccent: string;
    defaultPaperStyle: PaperStyle;
    defaultPaperColor: string;
    defaultCanvasMode: CanvasMode;
  }) => {
    const now = Date.now();
    if (payload.id) {
      setNotebooks((prev) =>
        prev.map((nb) => {
          if (nb.id !== payload.id) return nb;
          const updated: NotebookWithPages = {
            ...nb,
            title: payload.title,
            coverColor: payload.coverColor,
            coverAccent: payload.coverAccent,
            defaultPaperStyle: payload.defaultPaperStyle,
            defaultPaperColor: payload.defaultPaperColor,
            defaultCanvasMode: payload.defaultCanvasMode,
            updatedAt: now,
          };
          const { pages: _pages, ...meta } = updated;
          void saveNotebookMeta(meta);
          return updated;
        })
      );
      showToast('Notebook updated');
      return;
    }

    const nbId = createId('nb');
    const pageId = createId('pg');
    const firstPage: NotebookPage = {
      id: pageId,
      notebookId: nbId,
      title: 'Page 1',
      paperStyle: payload.defaultPaperStyle,
      paperColor: payload.defaultPaperColor,
      canvasMode: payload.defaultCanvasMode,
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      elements: [],
      createdAt: now,
      updatedAt: now,
    };
    const newNb: NotebookWithPages = {
      id: nbId,
      title: payload.title,
      coverColor: payload.coverColor,
      coverAccent: payload.coverAccent,
      defaultPaperStyle: payload.defaultPaperStyle,
      defaultPaperColor: payload.defaultPaperColor,
      defaultCanvasMode: payload.defaultCanvasMode,
      isFavorite: false,
      pageOrder: [pageId],
      createdAt: now,
      updatedAt: now,
      pages: [firstPage],
    };
    await saveNotebookWithPages(newNb);
    setNotebooks((prev) => [newNb, ...prev]);
    setActiveNotebookId(nbId);
    setActivePageId(pageId);
  };

  const handleToggleFavorite = (id: string) => {
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== id) return nb;
        const updated = { ...nb, isFavorite: !nb.isFavorite };
        const { pages: _pages, ...meta } = updated;
        void saveNotebookMeta(meta);
        return updated;
      })
    );
  };

  const handleDuplicateNotebook = async (id: string) => {
    const source = notebooks.find((n) => n.id === id);
    if (!source) return;
    const now = Date.now();
    const newNbId = createId('nb');
    const copiedPages: NotebookPage[] = source.pages.map((p) => ({
      ...p,
      id: createId('pg'),
      notebookId: newNbId,
      elements: cloneElementsWithNewIds(p.elements, () => createId('el')),
      createdAt: now,
      updatedAt: now,
    }));
    const copy: NotebookWithPages = {
      ...source,
      id: newNbId,
      title: `${source.title} (Copy)`,
      isFavorite: false,
      pageOrder: copiedPages.map((p) => p.id),
      createdAt: now,
      updatedAt: now,
      pages: copiedPages,
    };
    await saveNotebookWithPages(copy);
    setNotebooks((prev) => [copy, ...prev]);
    showToast('Notebook duplicated');
  };

  const handleConfirmDeleteNotebook = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    setDeleteTarget(null);
    const removedAssetIds = await deleteNotebookFromDb(id);
    for (const assetId of removedAssetIds) {
      void evictPdfCache(assetId);
    }
    setNotebooks((prev) => prev.filter((nb) => nb.id !== id));
    if (activeNotebookId === id) {
      setActiveNotebookId(null);
      setActivePageId(null);
    }
    showToast('Notebook deleted');
  };

  const handleExportPdf = async (nb: NotebookWithPages) => {
    try {
      showToast(`Exporting "${nb.title}.pdf"…`);
      await exportNotebookToPdf(nb);
      showToast('PDF downloaded');
    } catch {
      showToast('Failed to export PDF');
    }
  };

  const handleSyncNotebookToDrive = async (nb: NotebookWithPages) => {
    if (syncingNotebookId) return;
    let token = getDriveAccessToken();
    if (!token) {
      try {
        if (user) {
          token = await reconnectGoogleDrive(user.email);
        } else {
          await signInWithGoogle();
          token = getDriveAccessToken();
        }
      } catch {
        showToast('Google Drive sign-in cancelled');
        return;
      }
      if (!token) {
        showToast('Could not connect to Google Drive');
        return;
      }
    }

    setSyncingNotebookId(nb.id);
    showToast(`Syncing "${nb.title}" to Google Drive…`);
    try {
      const folderId = await findOrCreateInkNoteFolder(token);
      const [{ blob, fileName }, { files }] = await Promise.all([
        generateNotebookPdfBlob(nb),
        listDrivePdfBackups(token),
      ]);
      const existing = files.find((f) => f.name === fileName);
      if (existing) {
        setDriveOverwritePrompt({
          notebook: nb,
          fileName,
          folderId,
          existingFileId: existing.id,
          blob,
        });
        return;
      }
      await uploadPdfMultipart(token, fileName, blob, folderId);
      setSettings((s) => ({ ...s, lastBackupAt: Date.now() }));
      showToast(`Synced "${nb.title}" to Google Drive`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        showToast('Google Drive session expired — tap Sync again');
      } else {
        showToast('Could not sync to Google Drive');
      }
    } finally {
      setSyncingNotebookId(null);
    }
  };

  const handleConfirmDriveOverwrite = async () => {
    if (!driveOverwritePrompt) return;
    const { notebook, fileName, folderId, existingFileId, blob } = driveOverwritePrompt;
    setDriveOverwritePrompt(null);

    const token = getDriveAccessToken();
    if (!token) {
      showToast('Google Drive session expired — tap Sync again');
      return;
    }

    setSyncingNotebookId(notebook.id);
    showToast(`Updating "${fileName}" on Google Drive…`);
    try {
      await uploadPdfMultipart(token, fileName, blob, folderId, existingFileId);
      setSettings((s) => ({ ...s, lastBackupAt: Date.now() }));
      showToast(`Updated "${notebook.title}" on Google Drive`);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        clearDriveAccessToken();
        showToast('Google Drive session expired — tap Sync again');
      } else {
        showToast('Could not update PDF on Google Drive');
      }
    } finally {
      setSyncingNotebookId(null);
    }
  };

  const handleImportPdfFile = async (file: File) => {
    setPdfImportProgress({ label: 'Opening PDF…', current: 0, total: 1 });
    try {
      const result = await importExternalPdfAsNotebook(
        file,
        (label, current, total) => setPdfImportProgress({ label, current, total })
      );
      await saveNotebookWithPages(result.notebook);
      setNotebooks((prev) => [result.notebook, ...prev]);
      setActiveNotebookId(result.notebook.id);
      setActivePageId(result.notebook.pages[0]?.id ?? null);
      showToast(
        `Opened PDF (${result.importedPages} ${
          result.importedPages === 1 ? 'page' : 'pages'
        })`
      );
    } catch {
      showToast('Could not open that PDF file.');
    } finally {
      setPdfImportProgress(null);
    }
  };

  // Editor callbacks
  const handleRenameActiveNotebook = (title: string) => {
    if (!activeNotebookId) return;
    const now = Date.now();
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebookId) return nb;
        const updated = { ...nb, title, updatedAt: now };
        const { pages: _pages, ...meta } = updated;
        void saveNotebookMeta(meta);
        return updated;
      })
    );
  };

  const handleUpdatePageElements = useCallback(
    (pageId: string, elements: PageElement[]) => {
      if (!activeNotebookId) return;
      const now = Date.now();
      setNotebooks((prev) =>
        prev.map((nb) => {
          if (nb.id !== activeNotebookId) return nb;
          const updatedPages = nb.pages.map((p) => {
            if (p.id !== pageId) return p;
            const nextPage: NotebookPage = { ...p, elements, updatedAt: now };
            schedulePageSave(nextPage);
            return nextPage;
          });
          const nextNb = { ...nb, pages: updatedPages, updatedAt: now };
          const { pages: _pages, ...meta } = nextNb;
          void saveNotebookMeta(meta);
          return nextNb;
        })
      );
    },
    [activeNotebookId, schedulePageSave]
  );

  const handleUpdatePageMeta = useCallback(
    (
      pageId: string,
      patch: Partial<
        Pick<NotebookPage, 'title' | 'paperStyle' | 'paperColor' | 'canvasMode'>
      >
    ) => {
      if (!activeNotebookId) return;
      const now = Date.now();
      setNotebooks((prev) =>
        prev.map((nb) => {
          if (nb.id !== activeNotebookId) return nb;
          const updatedPages = nb.pages.map((p) => {
            if (p.id !== pageId) return p;
            const nextPage = { ...p, ...patch, updatedAt: now };
            void savePage(nextPage);
            return nextPage;
          });
          const nextNb = { ...nb, pages: updatedPages, updatedAt: now };
          const { pages: _pages, ...meta } = nextNb;
          void saveNotebookMeta(meta);
          return nextNb;
        })
      );
    },
    [activeNotebookId]
  );

  const handleApplyPaperToAll = (
    paperStyle: PaperStyle,
    paperColor: string,
    canvasMode: CanvasMode
  ) => {
    if (!activeNotebookId) return;
    const now = Date.now();
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebookId) return nb;
        const updatedPages = nb.pages.map((p) => {
          const nextPage = {
            ...p,
            paperStyle,
            paperColor,
            canvasMode,
            updatedAt: now,
          };
          void savePage(nextPage);
          return nextPage;
        });
        const nextNb: NotebookWithPages = {
          ...nb,
          defaultPaperStyle: paperStyle,
          defaultPaperColor: paperColor,
          defaultCanvasMode: canvasMode,
          pages: updatedPages,
          updatedAt: now,
        };
        const { pages: _pages, ...meta } = nextNb;
        void saveNotebookMeta(meta);
        return nextNb;
      })
    );
  };

  const handleAddPage = () => {
    if (!activeNotebook) return;
    const now = Date.now();
    const refPage =
      activeNotebook.pages.find((p) => p.id === activePageId) ??
      activeNotebook.pages[activeNotebook.pages.length - 1];
    const newPageId = createId('pg');
    const newPage: NotebookPage = {
      id: newPageId,
      notebookId: activeNotebook.id,
      title: `Page ${activeNotebook.pages.length + 1}`,
      paperStyle: refPage?.paperStyle ?? activeNotebook.defaultPaperStyle,
      paperColor: refPage?.paperColor ?? activeNotebook.defaultPaperColor,
      canvasMode: refPage?.canvasMode ?? activeNotebook.defaultCanvasMode,
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      elements: [],
      createdAt: now,
      updatedAt: now,
    };
    void savePage(newPage);
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebook.id) return nb;
        const pages = [...nb.pages, newPage];
        const nextNb = {
          ...nb,
          pages,
          pageOrder: pages.map((p) => p.id),
          updatedAt: now,
        };
        const { pages: _pages, ...meta } = nextNb;
        void saveNotebookMeta(meta);
        return nextNb;
      })
    );
    setActivePageId(newPageId);
  };

  const handleDuplicatePage = (pageId: string) => {
    if (!activeNotebook) return;
    const idx = activeNotebook.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    const src = activeNotebook.pages[idx];
    const now = Date.now();
    const copyId = createId('pg');
    const copy: NotebookPage = {
      ...src,
      id: copyId,
      title: `${src.title} (Copy)`,
      elements: cloneElementsWithNewIds(src.elements, () => createId('el')),
      createdAt: now,
      updatedAt: now,
    };
    void savePage(copy);
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebook.id) return nb;
        const pages = [...nb.pages];
        pages.splice(idx + 1, 0, copy);
        const nextNb = {
          ...nb,
          pages,
          pageOrder: pages.map((p) => p.id),
          updatedAt: now,
        };
        const { pages: _pages, ...meta } = nextNb;
        void saveNotebookMeta(meta);
        return nextNb;
      })
    );
    setActivePageId(copyId);
    showToast('Page duplicated');
  };

  const handleDeletePage = (pageId: string) => {
    if (!activeNotebook || activeNotebook.pages.length <= 1) return;
    const idx = activeNotebook.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    void deletePageFromDb(pageId);
    const remaining = activeNotebook.pages.filter((p) => p.id !== pageId);
    const nextActive = remaining[Math.max(0, idx - 1)]?.id ?? remaining[0].id;
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebook.id) return nb;
        const nextNb = {
          ...nb,
          pages: remaining,
          pageOrder: remaining.map((p) => p.id),
          updatedAt: Date.now(),
        };
        const { pages: _pages, ...meta } = nextNb;
        void saveNotebookMeta(meta);
        return nextNb;
      })
    );
    if (activePageId === pageId) setActivePageId(nextActive);
    showToast('Page deleted');
  };

  const handleMovePage = (pageId: string, direction: -1 | 1) => {
    if (!activeNotebook) return;
    const idx = activeNotebook.pages.findIndex((p) => p.id === pageId);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= activeNotebook.pages.length) return;
    handleReorderPages(idx, target);
  };

  const handleReorderPages = (fromIndex: number, toIndex: number) => {
    if (!activeNotebook || fromIndex === toIndex) return;
    setNotebooks((prev) =>
      prev.map((nb) => {
        if (nb.id !== activeNotebook.id) return nb;
        const pages = [...nb.pages];
        const [moved] = pages.splice(fromIndex, 1);
        pages.splice(toIndex, 0, moved);
        const nextNb = {
          ...nb,
          pages,
          pageOrder: pages.map((p) => p.id),
          updatedAt: Date.now(),
        };
        const { pages: _pages, ...meta } = nextNb;
        void saveNotebookMeta(meta);
        return nextNb;
      })
    );
  };

  const handleRestoreNotebooks = async (incoming: NotebookWithPages[]) => {
    await mergeNotebooksIntoDb(incoming);
    const refreshed = await loadAllNotebooks();
    setNotebooks(refreshed);
  };

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-[#F4F4F1] text-zinc-500 dark:bg-[#111214] dark:text-zinc-400">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-blue-700 dark:text-blue-400" />
          <p className="text-sm font-medium">Opening InkNote…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full">
      {activeNotebook && activePageId ? (
        <EditorView
          notebook={activeNotebook}
          activePageId={activePageId}
          theme={settings.theme}
          toolbarDock={settings.toolbarDock}
          stylusOnly={settings.stylusOnly}
          clipboard={clipboard}
          onSetClipboard={setClipboard}
          onBack={handleBackToLibrary}
          onSelectPage={(pid) => {
            void flushPendingSaves();
            setActivePageId(pid);
          }}
          onRenameNotebook={handleRenameActiveNotebook}
          onUpdatePageElements={handleUpdatePageElements}
          onUpdatePageMeta={handleUpdatePageMeta}
          onApplyPaperToAll={handleApplyPaperToAll}
          onAddPage={handleAddPage}
          onDuplicatePage={handleDuplicatePage}
          onDeletePage={handleDeletePage}
          onMovePage={handleMovePage}
          onReorderPages={handleReorderPages}
          onToggleTheme={() =>
            setSettings((s) => ({
              ...s,
              theme: s.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          onToggleDock={() =>
            setSettings((s) => ({
              ...s,
              toolbarDock: s.toolbarDock === 'bottom' ? 'top' : 'bottom',
            }))
          }
          onToggleStylusOnly={() => {
            setSettings((s) => {
              const next = !s.stylusOnly;
              showToast(
                next
                  ? 'Stylus-only draw enabled (finger pans)'
                  : 'Stylus and finger draw enabled'
              );
              return { ...s, stylusOnly: next };
            });
          }}
          onOpenBackup={() => setBackupModalOpen(true)}
          onToast={showToast}
        />
      ) : (
        <LibraryView
          notebooks={notebooks}
          theme={settings.theme}
          user={user}
          onToggleTheme={() =>
            setSettings((s) => ({
              ...s,
              theme: s.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          onOpenNotebook={handleOpenNotebook}
          onCreateNotebook={() => {
            setEditingNotebook(null);
            setCreateModalOpen(true);
          }}
          onEditNotebook={(nb) => {
            setEditingNotebook(nb);
            setCreateModalOpen(true);
          }}
          onToggleFavorite={handleToggleFavorite}
          onDuplicateNotebook={(id) => void handleDuplicateNotebook(id)}
          onExportPdf={(nb) => void handleExportPdf(nb)}
          onSyncToDrive={(nb) => void handleSyncNotebookToDrive(nb)}
          syncingNotebookId={syncingNotebookId}
          onDeleteNotebook={(id) => {
            const found = notebooks.find((n) => n.id === id);
            if (found) setDeleteTarget(found);
          }}
          onOpenBackup={() => setBackupModalOpen(true)}
          onImportPdfFile={(file) => void handleImportPdfFile(file)}
        />
      )}

      {/* Create / Edit Notebook Modal */}
      <CreateNotebookModal
        open={createModalOpen}
        editingNotebook={editingNotebook}
        onClose={() => setCreateModalOpen(false)}
        onSave={(payload) => void handleSaveNotebookModal(payload)}
      />

      {/* Optional Cloud Backup & Local Backup Modal */}
      <CloudBackupModal
        open={backupModalOpen}
        user={user}
        notebooks={notebooks}
        lastBackupAt={settings.lastBackupAt}
        onClose={() => setBackupModalOpen(false)}
        onRestoreNotebooks={handleRestoreNotebooks}
        onBackupCompleted={(ts) =>
          setSettings((s) => ({ ...s, lastBackupAt: ts }))
        }
        onToast={showToast}
      />

      {/* Delete Notebook Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setDeleteTarget(null)}
          />
          <div className="animate-modal-in relative z-10 w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Delete "{deleteTarget.title}"?
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              This will permanently remove this notebook and all {deleteTarget.pages.length}{' '}
              {deleteTarget.pages.length === 1 ? 'page' : 'pages'} from local storage.
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDeleteNotebook()}
                className="min-h-[40px] rounded-xl bg-red-600 px-4 text-sm font-medium text-white transition hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Drive Overwrite Confirmation Modal */}
      {driveOverwritePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
            onClick={() => setDriveOverwritePrompt(null)}
          />
          <div className="animate-modal-in relative z-10 w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
            <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Update file in Google Drive?
            </h2>
            <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
              "{driveOverwritePrompt.fileName}" already exists in your InkNote Backups folder. Replace it with this latest version?
            </p>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                onClick={() => setDriveOverwritePrompt(null)}
                className="min-h-[40px] rounded-xl px-4 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                onClick={() => void handleConfirmDriveOverwrite()}
                className="min-h-[40px] rounded-xl bg-blue-800 px-4 text-sm font-medium text-white transition hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                Update File
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PDF Import Progress Modal */}
      {pdfImportProgress && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
          <div className="animate-modal-in relative z-10 w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-blue-700 dark:text-blue-400" />
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Importing PDF
                </h2>
                <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                  {pdfImportProgress.label}
                </p>
              </div>
            </div>
            <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-blue-700 transition-all duration-150 dark:bg-blue-500"
                style={{
                  width: `${
                    pdfImportProgress.total > 0
                      ? Math.min(
                          100,
                          Math.round(
                            (pdfImportProgress.current / pdfImportProgress.total) * 100
                          )
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
          <WifiOff className="h-3.5 w-3.5" />
          Offline — notes are saved locally
        </div>
      )}

      {/* Quiet Toast */}
      {toast && (
        <div className="animate-sheet-up pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900">
          {toast}
        </div>
      )}
    </div>
  );
}
