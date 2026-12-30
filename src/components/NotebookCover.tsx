import React, { useEffect, useRef, useState } from 'react';
import {
  MoreHorizontal,
  Star,
  PencilLine,
  Copy,
  FileDown,
  Trash2,
  CloudUpload,
  Loader2,
} from 'lucide-react';
import type { NotebookWithPages } from '../types/notebook';
import { renderPageToCanvas } from '../lib/renderer';

interface NotebookCoverProps {
  notebook: NotebookWithPages;
  onOpen: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onEdit: (notebook: NotebookWithPages) => void;
  onDuplicate: (id: string) => void;
  onExportPdf: (notebook: NotebookWithPages) => void;
  onSyncToDrive: (notebook: NotebookWithPages) => void;
  onDelete: (id: string) => void;
  isSyncing?: boolean;
}

function formatRelativeTime(ts: number): string {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(ts).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export const NotebookCover: React.FC<NotebookCoverProps> = ({
  notebook,
  onOpen,
  onToggleFavorite,
  onEdit,
  onDuplicate,
  onExportPdf,
  onSyncToDrive,
  onDelete,
  isSyncing = false,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const firstPage = notebook.pages[0];

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !firstPage) return;
    void renderPageToCanvas(firstPage, 0.25, canvas);
  }, [firstPage]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  return (
    <article className="group relative flex flex-col">
      {/* Tactile bound notebook cover */}
      <button
        onClick={() => onOpen(notebook.id)}
        className="notebook-cover-texture relative flex aspect-[3/4] w-full flex-col justify-between overflow-hidden rounded-r-2xl rounded-l-md p-4 text-left shadow-[0_8px_20px_-6px_rgba(15,23,42,0.22)] transition duration-200 hover:-translate-y-1 hover:shadow-[0_14px_28px_-8px_rgba(15,23,42,0.3)] active:translate-y-0 dark:shadow-[0_10px_24px_-6px_rgba(0,0,0,0.6)]"
        style={{ backgroundColor: notebook.coverColor }}
      >
        {/* Left cloth spine seam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 left-0 w-4 bg-gradient-to-r from-black/30 via-black/10 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 bottom-0 left-4 w-px bg-white/15"
        />

        {/* Subtle elastic band on right edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 right-4 bottom-0 w-2 opacity-20"
          style={{ backgroundColor: notebook.coverAccent }}
        />

        {/* Top hairline label plate */}
        <div className="relative z-10 pl-3">
          <p className="font-display line-clamp-2 text-[17px] leading-snug font-semibold text-white">
            {notebook.title}
          </p>
        </div>

        {/* Embedded miniature page-1 live window */}
        {firstPage && (
          <div className="relative z-10 mx-3 mt-4 mb-1 aspect-[3/3.6] overflow-hidden rounded-md border border-black/15 bg-white shadow-md transition duration-200 group-hover:scale-[1.02]">
            <canvas
              ref={previewRef}
              className="h-full w-full object-cover object-top"
            />
          </div>
        )}

        {/* Quiet embossed accent line */}
        <div className="relative z-10 flex items-center justify-between pl-3 pt-1">
          <span
            className="h-1 w-8 rounded-full opacity-75"
            style={{ backgroundColor: notebook.coverAccent }}
          />
          <span className="font-mono-num text-[10px] text-white/65">
            {notebook.pages.length}p
          </span>
        </div>
      </button>

      {/* Clean unboxed metadata row below cover */}
      <div className="mt-2.5 flex items-start justify-between gap-2 px-0.5">
        <div className="min-w-0 flex-1">
          <button
            onClick={() => onOpen(notebook.id)}
            className="block w-full truncate text-left text-sm font-semibold text-zinc-900 hover:text-blue-800 dark:text-zinc-100 dark:hover:text-blue-400"
          >
            {notebook.title}
          </button>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="tabular-nums">
              {notebook.pages.length} {notebook.pages.length === 1 ? 'page' : 'pages'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="capitalize">{notebook.defaultPaperStyle}</span>
            <span aria-hidden="true">·</span>
            <span>{formatRelativeTime(notebook.updatedAt)}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            onClick={() => onToggleFavorite(notebook.id)}
            aria-label={notebook.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
              notebook.isFavorite
                ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                : 'text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <Star className={`h-4 w-4 ${notebook.isFavorite ? 'fill-current' : ''}`} />
          </button>

          <div className="relative" ref={menuRef}>
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Notebook options"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-200/70 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menuOpen && (
              <div className="animate-modal-in absolute right-0 bottom-9 z-30 w-44 rounded-xl border border-zinc-200 bg-white p-1.5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onEdit(notebook);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <PencilLine className="h-3.5 w-3.5" />
                  Rename & Cover
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onDuplicate(notebook.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Duplicate
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onExportPdf(notebook);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <FileDown className="h-3.5 w-3.5" />
                  Export PDF
                </button>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onSyncToDrive(notebook);
                  }}
                  disabled={isSyncing}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                >
                  {isSyncing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" />
                  )}
                  {isSyncing ? 'Syncing…' : 'Sync to Drive'}
                </button>
                <div className="my-1 h-px bg-zinc-100 dark:bg-zinc-800" />
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(notebook.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Notebook
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
