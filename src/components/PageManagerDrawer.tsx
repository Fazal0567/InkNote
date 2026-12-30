import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  X,
  Copy,
  Trash2,
  ChevronUp,
  ChevronDown,
  Infinity as InfinityIcon,
  PencilLine,
} from 'lucide-react';
import type { NotebookPage } from '../types/notebook';
import { renderPageToCanvas } from '../lib/renderer';

interface PageThumbnailProps {
  page: NotebookPage;
}

const PageThumbnail: React.FC<PageThumbnailProps> = ({ page }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    if (typeof IntersectionObserver !== 'function') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    void renderPageToCanvas(page, 0.24, canvas).then(() => {
      if (cancelled) return;
    });
    return () => {
      cancelled = true;
    };
  }, [page, visible]);

  return (
    <div ref={containerRef} className="h-full w-full bg-white">
      {visible && (
        <canvas
          ref={canvasRef}
          className="h-full w-full object-contain"
        />
      )}
    </div>
  );
};

interface PageManagerDrawerProps {
  open: boolean;
  pages: NotebookPage[];
  activePageId: string;
  onClose: () => void;
  onSelectPage: (pageId: string) => void;
  onAddPage: () => void;
  onRenamePage: (pageId: string, title: string) => void;
  onDuplicatePage: (pageId: string) => void;
  onDeletePage: (pageId: string) => void;
  onMovePage: (pageId: string, direction: -1 | 1) => void;
  onReorderPages: (fromIndex: number, toIndex: number) => void;
}

export const PageManagerDrawer: React.FC<PageManagerDrawerProps> = ({
  open,
  pages,
  activePageId,
  onClose,
  onSelectPage,
  onAddPage,
  onRenamePage,
  onDuplicatePage,
  onDeletePage,
  onMovePage,
  onReorderPages,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [jumpValue, setJumpValue] = useState('');
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      activeItemRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [open, activePageId]);

  if (!open) return null;

  const commitRename = (pageId: string) => {
    const cleaned = draftTitle.trim();
    if (cleaned) onRenamePage(pageId, cleaned);
    setEditingId(null);
  };

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseInt(jumpValue, 10);
    if (!Number.isFinite(num)) return;
    const clamped = Math.max(1, Math.min(pages.length, num));
    const target = pages[clamped - 1];
    if (target) {
      onSelectPage(target.id);
      setJumpValue('');
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="animate-modal-in relative z-10 flex h-full w-full max-w-[320px] flex-col border-l border-zinc-200 bg-[#F9F9F6] shadow-2xl dark:border-zinc-800 dark:bg-[#17191D]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Pages
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} · Drag to reorder
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close pages panel"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {pages.length > 6 && (
          <form
            onSubmit={handleJumpSubmit}
            className="flex items-center gap-2 border-b border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800"
          >
            <input
              type="number"
              min={1}
              max={pages.length}
              inputMode="numeric"
              value={jumpValue}
              onChange={(e) => setJumpValue(e.target.value)}
              placeholder={`Go to page (1–${pages.length})`}
              className="font-mono-num h-9 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs text-zinc-900 outline-none focus:border-blue-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            <button
              type="submit"
              className="h-9 shrink-0 rounded-lg bg-zinc-900 px-3 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Go
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          <div className="flex flex-col gap-2.5">
            {pages.map((p, index) => {
              const active = p.id === activePageId;
              const isDropTarget = dragOverIndex === index && dragIndex !== index;
              return (
                <div
                  key={p.id}
                  ref={active ? activeItemRef : undefined}
                  draggable
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverIndex(index);
                  }}
                  onDragLeave={() => setDragOverIndex(null)}
                  onDrop={() => {
                    if (dragIndex !== null && dragIndex !== index) {
                      onReorderPages(dragIndex, index);
                    }
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`group rounded-2xl border p-2 transition ${
                    active
                      ? 'border-blue-700 bg-white shadow-sm dark:border-blue-500 dark:bg-zinc-900'
                      : 'border-zinc-200/80 bg-white/70 hover:bg-white dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:bg-zinc-900'
                  } ${isDropTarget ? 'ring-2 ring-blue-600/40' : ''}`}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      onClick={() => onSelectPage(p.id)}
                      className="relative h-24 w-[70px] shrink-0 overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-xs dark:border-zinc-700"
                    >
                      <PageThumbnail page={p} />
                      <span className="font-mono-num absolute right-1 bottom-1 rounded bg-black/55 px-1 py-0.2 text-[10px] text-white">
                        {index + 1}
                      </span>
                    </button>

                    <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-0.5">
                      {editingId === p.id ? (
                        <input
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onBlur={() => commitRename(p.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(p.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="w-full rounded-md border border-blue-600 bg-white px-1.5 py-0.5 text-xs font-medium text-zinc-900 outline-none dark:bg-zinc-800 dark:text-zinc-100"
                        />
                      ) : (
                        <button
                          onClick={() => onSelectPage(p.id)}
                          className="truncate text-left text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                        >
                          {p.title}
                        </button>
                      )}

                      <div className="flex items-center gap-1 text-[11px] text-zinc-500 capitalize dark:text-zinc-400">
                        <span>{p.paperStyle}</span>
                        {p.canvasMode === 'infinite' && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5">
                              <InfinityIcon className="h-3 w-3" />
                              Infinite
                            </span>
                          </>
                        )}
                      </div>

                      <div className="mt-1 flex items-center gap-0.5">
                        <button
                          onClick={() => {
                            setEditingId(p.id);
                            setDraftTitle(p.title);
                          }}
                          title="Rename page"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <PencilLine className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDuplicatePage(p.id)}
                          title="Duplicate page"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onMovePage(p.id, -1)}
                          disabled={index === 0}
                          title="Move up"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:hover:bg-zinc-800"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onMovePage(p.id, 1)}
                          disabled={index === pages.length - 1}
                          title="Move down"
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 disabled:opacity-30 dark:hover:bg-zinc-800"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeletePage(p.id)}
                          disabled={pages.length <= 1}
                          title={pages.length <= 1 ? 'Cannot delete last page' : 'Delete page'}
                          className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-25 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t border-zinc-200 p-3 pb-safe dark:border-zinc-800">
          <button
            onClick={onAddPage}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-800 px-4 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Plus className="h-4 w-4" />
            Add Page
          </button>
        </div>
      </aside>
    </div>
  );
};
