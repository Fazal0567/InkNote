import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Search,
  Plus,
  Star,
  Copy,
  Download,
  Trash2,
  PencilLine,
  Scissors,
  ImagePlus,
  Check,
  FolderPlus,
} from 'lucide-react';
import {
  DEFAULT_SNIP_CATEGORIES,
  type SavedSnip,
} from '../types/notebook';

interface SnipLibraryDrawerProps {
  open: boolean;
  snips: SavedSnip[];
  categories: string[];
  onClose: () => void;
  onInsertSnip: (snip: SavedSnip) => void;
  onCopySnip: (snip: SavedSnip) => void;
  onUpdateSnip: (id: string, patch: Partial<Pick<SavedSnip, 'title' | 'category' | 'isFavorite'>>) => void;
  onDeleteSnip: (id: string) => void;
  onAddCategory: (name: string) => void;
  onDeleteCategory: (name: string) => void;
  onUploadSnipFile: (file: File, category: string) => void;
  onStartSnipping: () => void;
}

export const SnipLibraryDrawer: React.FC<SnipLibraryDrawerProps> = ({
  open,
  snips,
  categories,
  onClose,
  onInsertSnip,
  onCopySnip,
  onUpdateSnip,
  onDeleteSnip,
  onAddCategory,
  onDeleteCategory,
  onUploadSnipFile,
  onStartSnipping,
}) => {
  const [selectedTab, setSelectedTab] = useState<string>('__all__');
  const [query, setQuery] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of snips) {
      map.set(s.category, (map.get(s.category) ?? 0) + 1);
    }
    return map;
  }, [snips]);

  const starredCount = useMemo(
    () => snips.filter((s) => Boolean(s.isFavorite)).length,
    [snips]
  );

  const filteredSnips = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snips.filter((s) => {
      if (selectedTab === '__starred__' && !s.isFavorite) return false;
      if (
        selectedTab !== '__all__' &&
        selectedTab !== '__starred__' &&
        s.category !== selectedTab
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.sourceNotebookTitle.toLowerCase().includes(q) ||
        s.sourcePageTitle.toLowerCase().includes(q)
      );
    });
  }, [snips, selectedTab, query]);

  if (!open) return null;

  const activeUploadCategory =
    selectedTab !== '__all__' && selectedTab !== '__starred__'
      ? selectedTab
      : 'General';

  const isCustomCategory = (cat: string) =>
    !DEFAULT_SNIP_CATEGORIES.includes(cat);

  const commitCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newCategoryName.trim().slice(0, 24);
    if (!cleaned) return;
    onAddCategory(cleaned);
    setSelectedTab(cleaned);
    setNewCategoryName('');
    setAddingCategory(false);
  };

  const commitRename = (id: string) => {
    const cleaned = draftTitle.trim();
    if (cleaned) onUpdateSnip(id, { title: cleaned });
    setEditingId(null);
  };

  const handleDownload = (snip: SavedSnip) => {
    const safeName =
      snip.title
        .trim()
        .replace(/[^a-zA-Z0-9_\-\s]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 48) || 'snip';
    const link = document.createElement('a');
    link.href = snip.dataUrl;
    link.download = `${safeName}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
        onClick={onClose}
      />
      <aside className="animate-modal-in relative z-10 flex h-full w-full max-w-[360px] flex-col border-l border-zinc-200 bg-[#F9F9F6] shadow-2xl dark:border-zinc-800 dark:bg-[#17191D]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div>
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Saved Snips
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {snips.length} {snips.length === 1 ? 'cutout' : 'cutouts'} · Click to insert
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => fileInputRef.current?.click()}
              title="Add image to snips"
              aria-label="Add image to snips"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <ImagePlus className="h-4 w-4" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadSnipFile(file, activeUploadCategory);
                e.target.value = '';
              }}
            />
            <button
              onClick={onClose}
              aria-label="Close snips sidebar"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Search + Categories */}
        <div className="space-y-2.5 border-b border-zinc-200/80 px-3 py-2.5 dark:border-zinc-800">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search snips, notebooks, tags…"
              className="h-8.5 w-full rounded-lg border border-zinc-200 bg-white pr-8 pl-8 text-xs text-zinc-900 outline-none focus:border-blue-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <button
              onClick={() => setSelectedTab('__all__')}
              className={`shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                selectedTab === '__all__'
                  ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'bg-zinc-200/70 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
              }`}
            >
              All ({snips.length})
            </button>
            <button
              onClick={() => setSelectedTab('__starred__')}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                selectedTab === '__starred__'
                  ? 'bg-amber-500 text-white'
                  : 'bg-zinc-200/70 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
              }`}
            >
              <Star className="h-3 w-3" />
              {starredCount}
            </button>
            {categories.map((cat) => {
              const count = categoryCounts.get(cat) ?? 0;
              const active = selectedTab === cat;
              return (
                <div key={cat} className="flex shrink-0 items-center">
                  <button
                    onClick={() => setSelectedTab(cat)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'bg-blue-800 text-white dark:bg-blue-600'
                        : 'bg-zinc-200/70 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {cat}
                    {count > 0 ? ` (${count})` : ''}
                  </button>
                </div>
              );
            })}
            <button
              onClick={() => setAddingCategory((v) => !v)}
              title="New category"
              aria-label="New category"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-dashed border-zinc-300 text-zinc-500 transition hover:border-blue-600 hover:text-blue-700 dark:border-zinc-600 dark:text-zinc-400 dark:hover:border-blue-400 dark:hover:text-blue-400"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {addingCategory && (
            <form onSubmit={commitCategory} className="flex items-center gap-1.5">
              <input
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Category name (e.g. Biology)"
                maxLength={24}
                autoFocus
                className="h-8 min-w-0 flex-1 rounded-lg border border-blue-600 bg-white px-2.5 text-xs text-zinc-900 outline-none dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                className="h-8 rounded-lg bg-blue-800 px-2.5 text-xs font-medium text-white hover:bg-blue-700 dark:bg-blue-600"
              >
                Add
              </button>
            </form>
          )}

          {selectedTab !== '__all__' &&
            selectedTab !== '__starred__' &&
            isCustomCategory(selectedTab) && (
              <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                <span>Custom category: {selectedTab}</span>
                <button
                  onClick={() => {
                    const target = selectedTab;
                    setSelectedTab('__all__');
                    onDeleteCategory(target);
                  }}
                  className="text-red-600 hover:underline dark:text-red-400"
                >
                  Delete category
                </button>
              </div>
            )}
        </div>

        {/* Scrollable Snips Grid */}
        <div className="flex-1 overflow-y-auto p-3">
          {filteredSnips.length === 0 ? (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-200/70 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                <Scissors className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                  {snips.length === 0
                    ? 'No saved snips yet'
                    : 'No matching cutouts'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {snips.length === 0
                    ? 'Use the Snipping Tool to drag over any PDF, diagram, or note and tap Save.'
                    : 'Try another search term or switch categories.'}
                </p>
              </div>
              {snips.length === 0 && (
                <button
                  onClick={onStartSnipping}
                  className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-blue-800 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <Scissors className="h-3.5 w-3.5" />
                  Open Snipping Tool
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5">
              {filteredSnips.map((snip) => {
                const isEditing = editingId === snip.id;
                const confirmingDelete = confirmDeleteId === snip.id;
                return (
                  <div
                    key={snip.id}
                    className="group overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xs transition hover:border-blue-400/70 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-blue-500/60"
                  >
                    {/* Preview thumbnail (click to insert) */}
                    <button
                      onClick={() => onInsertSnip(snip)}
                      title="Click to insert onto current page"
                      className="relative flex h-32 w-full items-center justify-center overflow-hidden bg-zinc-100/80 p-2 dark:bg-zinc-950/60"
                    >
                      <img
                        src={snip.dataUrl}
                        alt={snip.title}
                        className="max-h-full max-w-full rounded-md object-contain shadow-xs"
                      />
                      <span className="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-lg bg-blue-800/92 px-2 py-1 text-[11px] font-medium text-white opacity-0 shadow-sm transition group-hover:opacity-100 dark:bg-blue-600/95">
                        <Plus className="h-3 w-3" />
                        Insert
                      </span>
                    </button>

                    {/* Metadata & controls */}
                    <div className="space-y-2 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {isEditing ? (
                            <input
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onBlur={() => commitRename(snip.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename(snip.id);
                                if (e.key === 'Escape') setEditingId(null);
                              }}
                              autoFocus
                              className="w-full rounded-md border border-blue-600 bg-white px-1.5 py-0.5 text-xs font-medium text-zinc-900 outline-none dark:bg-zinc-800 dark:text-zinc-100"
                            />
                          ) : (
                            <div className="flex items-center gap-1">
                              <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {snip.title}
                              </span>
                              <button
                                onClick={() => {
                                  setEditingId(snip.id);
                                  setDraftTitle(snip.title);
                                }}
                                title="Rename snip"
                                aria-label="Rename snip"
                                className="shrink-0 text-zinc-400 opacity-0 transition hover:text-zinc-700 group-hover:opacity-100 dark:hover:text-zinc-200"
                              >
                                <PencilLine className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {snip.sourceNotebookTitle} · {snip.sourcePageTitle}
                          </p>
                        </div>

                        <button
                          onClick={() =>
                            onUpdateSnip(snip.id, { isFavorite: !snip.isFavorite })
                          }
                          title={snip.isFavorite ? 'Unstar' : 'Star cutout'}
                          aria-label={snip.isFavorite ? 'Unstar' : 'Star cutout'}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition ${
                            snip.isFavorite
                              ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                              : 'text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200'
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${
                              snip.isFavorite ? 'fill-amber-500' : ''
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <select
                          value={categories.includes(snip.category) ? snip.category : 'General'}
                          onChange={(e) =>
                            onUpdateSnip(snip.id, { category: e.target.value })
                          }
                          aria-label="Category"
                          className="h-7 max-w-[140px] rounded-md border border-zinc-200 bg-zinc-50 px-1.5 text-[11px] font-medium text-zinc-700 outline-none focus:border-blue-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                        >
                          {categories.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-0.5">
                          <button
                            onClick={() => onInsertSnip(snip)}
                            title="Insert onto page"
                            aria-label="Insert onto page"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => onCopySnip(snip)}
                            title="Copy cutout"
                            aria-label="Copy cutout"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleDownload(snip)}
                            title="Save PNG"
                            aria-label="Save PNG"
                            className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-600 transition hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          {confirmingDelete ? (
                            <button
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteSnip(snip.id);
                              }}
                              title="Confirm delete"
                              aria-label="Confirm delete"
                              className="flex h-7 items-center gap-1 rounded-lg bg-red-600 px-2 text-[11px] font-medium text-white hover:bg-red-700"
                            >
                              <Check className="h-3 w-3" />
                              Del
                            </button>
                          ) : (
                            <button
                              onClick={() => setConfirmDeleteId(snip.id)}
                              title="Delete snip"
                              aria-label="Delete snip"
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer quick action */}
        {snips.length > 0 && (
          <div className="border-t border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
            <button
              onClick={onStartSnipping}
              className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Scissors className="h-3.5 w-3.5" />
              Capture New Cutout (X)
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
