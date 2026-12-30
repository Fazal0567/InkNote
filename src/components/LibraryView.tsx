import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Cloud,
  Sun,
  Moon,
  BookOpen,
  Smartphone,
  FileUp,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { AppTheme, NotebookWithPages } from '../types/notebook';
import { NotebookCover } from './NotebookCover';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface LibraryViewProps {
  notebooks: NotebookWithPages[];
  theme: AppTheme;
  user: User | null;
  onToggleTheme: () => void;
  onOpenNotebook: (id: string) => void;
  onCreateNotebook: () => void;
  onEditNotebook: (nb: NotebookWithPages) => void;
  onToggleFavorite: (id: string) => void;
  onDuplicateNotebook: (id: string) => void;
  onExportPdf: (nb: NotebookWithPages) => void;
  onSyncToDrive: (nb: NotebookWithPages) => void;
  syncingNotebookId: string | null;
  onDeleteNotebook: (id: string) => void;
  onOpenBackup: () => void;
  onImportPdfFile: (file: File) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  notebooks,
  theme,
  user,
  onToggleTheme,
  onOpenNotebook,
  onCreateNotebook,
  onEditNotebook,
  onToggleFavorite,
  onDuplicateNotebook,
  onExportPdf,
  onSyncToDrive,
  syncingNotebookId,
  onDeleteNotebook,
  onOpenBackup,
  onImportPdfFile,
}) => {
  const [filter, setFilter] = useState<'all' | 'favorites'>('all');
  const [query, setQuery] = useState('');
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const { isInstallable, isInstalled, install } = usePWAInstall();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notebooks.filter((nb) => {
      if (filter === 'favorites' && !nb.isFavorite) return false;
      if (!q) return true;
      if (nb.title.toLowerCase().includes(q)) return true;
      return nb.pages.some((p) => p.title.toLowerCase().includes(q));
    });
  }, [notebooks, filter, query]);

  const totalPages = useMemo(
    () => notebooks.reduce((sum, nb) => sum + nb.pages.length, 0),
    [notebooks]
  );

  return (
    <div className="flex min-h-full w-full flex-col bg-[#F4F4F1] text-zinc-900 dark:bg-[#111214] dark:text-zinc-100">
      {/* Clean minimal header */}
      <header className="sticky top-0 z-20 border-b border-zinc-200/80 bg-[#F4F4F1]/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#111214]/90 pt-safe">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <span className="font-display whitespace-nowrap shrink-0 text-xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
            InkNote
          </span>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              onClick={() => pdfInputRef.current?.click()}
              title="Open external PDF from device"
              aria-label="Open PDF"
              className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 sm:px-3 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <FileUp className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">Open PDF</span>
            </button>
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportPdfFile(file);
                e.target.value = '';
              }}
            />

            {!isInstalled && isInstallable && (
              <button
                onClick={() => void install()}
                className="hidden min-h-[38px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 sm:inline-flex dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Smartphone className="h-3.5 w-3.5" />
                Install App
              </button>
            )}
            <button
              onClick={onOpenBackup}
              title={user ? `Cloud backup (${user.email})` : 'Backup & sync'}
              aria-label="Backup & sync"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl px-2.5 text-zinc-600 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <Cloud
                className={`h-[18px] w-[18px] ${
                  user ? 'text-blue-700 dark:text-blue-400' : ''
                }`}
              />
              <span className="hidden text-xs font-medium sm:inline whitespace-nowrap">
                {user ? 'Synced' : 'Backup'}
              </span>
            </button>

            <button
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              {theme === 'dark' ? (
                <Sun className="h-[18px] w-[18px]" />
              ) : (
                <Moon className="h-[18px] w-[18px]" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Shelf Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-28 sm:px-6 lg:px-8">
        {/* Heading & Filter Controls */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 sm:text-3xl dark:text-zinc-100">
              Notebooks
            </h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              <span className="tabular-nums">{notebooks.length}</span>{' '}
              {notebooks.length === 1 ? 'notebook' : 'notebooks'}
              <span aria-hidden="true" className="mx-1.5">·</span>
              <span className="tabular-nums">{totalPages}</span>{' '}
              {totalPages === 1 ? 'page' : 'pages'}
              <span aria-hidden="true" className="mx-1.5">·</span>
              Saved offline
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Segmented Filter */}
            <div className="flex items-center rounded-xl bg-zinc-200/75 p-1 dark:bg-zinc-800/80">
              <button
                onClick={() => setFilter('all')}
                className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                  filter === 'all'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                All
              </button>
              <button
                onClick={() => setFilter('favorites')}
                className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                  filter === 'favorites'
                    ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                }`}
              >
                Favorites
              </button>
            </div>

            {/* Search */}
            <div className="relative flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search notebooks…"
                className="w-full rounded-xl border border-zinc-200/90 bg-white py-2 pr-3 pl-9 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-blue-700 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Notebook Grid */}
        {filtered.length > 0 ? (
          <div className="mt-7 grid grid-cols-2 gap-5 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4 xl:grid-cols-5">
            {filtered.map((nb) => (
              <NotebookCover
                key={nb.id}
                notebook={nb}
                onOpen={onOpenNotebook}
                onToggleFavorite={onToggleFavorite}
                onEdit={onEditNotebook}
                onDuplicate={onDuplicateNotebook}
                onExportPdf={onExportPdf}
                onSyncToDrive={onSyncToDrive}
                isSyncing={syncingNotebookId === nb.id}
                onDelete={onDeleteNotebook}
              />
            ))}
          </div>
        ) : (
          <div className="mt-16 flex flex-col items-center justify-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-zinc-200 bg-white text-zinc-400 dark:border-zinc-800 dark:bg-zinc-900">
              <BookOpen className="h-7 w-7" />
            </div>
            <h2 className="font-display mt-4 text-base font-semibold text-zinc-900 dark:text-zinc-100">
              {notebooks.length === 0
                ? 'Start your first notebook'
                : 'No matching notebooks'}
            </h2>
            <p className="mt-1 max-w-xs text-sm text-zinc-500 dark:text-zinc-400">
              {notebooks.length === 0
                ? 'Tap the plus button to create a blank, ruled, grid, or dotted notebook.'
                : 'Try adjusting your search or filter to see more notebooks.'}
            </p>
            {notebooks.length === 0 && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  onClick={onCreateNotebook}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-800 px-5 text-sm font-medium text-white transition hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  Create Notebook
                </button>
                <button
                  onClick={() => pdfInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-medium text-zinc-800 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
                >
                  <FileUp className="h-4 w-4" />
                  Open PDF
                </button>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Floating Plus Button (Android FAB) */}
      <button
        onClick={onCreateNotebook}
        aria-label="Create new notebook"
        title="New notebook"
        className="fixed right-6 bottom-6 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-800 text-white shadow-[0_10px_28px_rgba(30,58,138,0.38)] transition hover:scale-105 hover:bg-blue-700 active:scale-95 dark:bg-blue-600 dark:shadow-[0_10px_28px_rgba(0,0,0,0.55)] dark:hover:bg-blue-500 sm:right-8 sm:bottom-8"
      >
        <Plus className="h-6 w-6 stroke-[2.2]" />
      </button>
    </div>
  );
};
