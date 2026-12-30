import React, { useEffect, useState } from 'react';
import { X, FileText, Infinity as InfinityIcon } from 'lucide-react';
import {
  COVER_PALETTES,
  PAPER_COLORS,
  type CanvasMode,
  type NotebookWithPages,
  type PaperStyle,
} from '../types/notebook';
import { PaperSwatchPreview } from './PaperSettingsPopover';

interface CreateNotebookModalProps {
  open: boolean;
  editingNotebook: NotebookWithPages | null;
  onClose: () => void;
  onSave: (payload: {
    id?: string;
    title: string;
    coverColor: string;
    coverAccent: string;
    defaultPaperStyle: PaperStyle;
    defaultPaperColor: string;
    defaultCanvasMode: CanvasMode;
  }) => void;
}

export const CreateNotebookModal: React.FC<CreateNotebookModalProps> = ({
  open,
  editingNotebook,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [coverIdx, setCoverIdx] = useState(0);
  const [paperStyle, setPaperStyle] = useState<PaperStyle>('ruled');
  const [paperColor, setPaperColor] = useState('#FAF8F2');
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('paged');

  useEffect(() => {
    if (!open) return;
    if (editingNotebook) {
      setTitle(editingNotebook.title);
      const found = COVER_PALETTES.findIndex(
        (c) => c.color.toLowerCase() === editingNotebook.coverColor.toLowerCase()
      );
      setCoverIdx(found >= 0 ? found : 0);
      setPaperStyle(editingNotebook.defaultPaperStyle);
      setPaperColor(editingNotebook.defaultPaperColor);
      setCanvasMode(editingNotebook.defaultCanvasMode);
    } else {
      setTitle('');
      setCoverIdx(0);
      setPaperStyle('ruled');
      setPaperColor('#FAF8F2');
      setCanvasMode('paged');
    }
  }, [open, editingNotebook]);

  if (!open) return null;

  const palette = COVER_PALETTES[coverIdx] ?? COVER_PALETTES[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      id: editingNotebook?.id,
      title: title.trim() || 'Untitled Notebook',
      coverColor: palette.color,
      coverAccent: palette.accent,
      defaultPaperStyle: paperStyle,
      defaultPaperColor: paperColor,
      defaultCanvasMode: canvasMode,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <form
        onSubmit={handleSubmit}
        className="animate-modal-in relative z-10 w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
      >
        <div className="flex items-center justify-between pb-4">
          <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            {editingNotebook ? 'Edit Notebook' : 'New Notebook'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <label className="block">
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Title
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
            autoFocus
            placeholder="Meeting Notes, Study Guide, Sketchbook…"
            className="mt-1.5 w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-blue-700 focus:bg-white dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-100 dark:focus:border-blue-500 dark:focus:bg-zinc-900"
          />
        </label>

        {/* Cover Color */}
        <div className="mt-4">
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Cover Color
          </span>
          <div className="mt-2 grid grid-cols-8 gap-2">
            {COVER_PALETTES.map((c, idx) => (
              <button
                key={c.color}
                type="button"
                title={c.name}
                onClick={() => setCoverIdx(idx)}
                className={`h-8 w-full rounded-lg transition hover:scale-105 ${
                  idx === coverIdx
                    ? 'ring-2 ring-blue-700 ring-offset-2 dark:ring-blue-400 dark:ring-offset-zinc-900'
                    : ''
                }`}
                style={{ backgroundColor: c.color }}
              />
            ))}
          </div>
        </div>

        {/* Paper Style */}
        <div className="mt-4">
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Default Paper
          </span>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {(['blank', 'ruled', 'grid', 'dotted'] as const).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => setPaperStyle(style)}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition ${
                  paperStyle === style
                    ? 'border-blue-700 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                    : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800'
                }`}
              >
                <PaperSwatchPreview style={style} color={paperColor} />
                <span className="text-[11px] font-medium capitalize text-zinc-700 dark:text-zinc-200">
                  {style}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Paper Background Color */}
        <div className="mt-4">
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Paper Background
          </span>
          <div className="mt-2 flex flex-wrap gap-2">
            {PAPER_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                title={c.name}
                onClick={() => setPaperColor(c.value)}
                className={`h-7 w-7 rounded-full border transition hover:scale-110 ${
                  paperColor.toLowerCase() === c.value.toLowerCase()
                    ? 'border-blue-700 ring-2 ring-blue-600/35 dark:border-blue-400'
                    : 'border-zinc-300 dark:border-zinc-600'
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>
        </div>

        {/* Canvas Mode */}
        <div className="mt-4">
          <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Page Format
          </span>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCanvasMode('paged')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                canvasMode === 'paged'
                  ? 'border-blue-700 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-200'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Standard Pages
            </button>
            <button
              type="button"
              onClick={() => setCanvasMode('infinite')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                canvasMode === 'infinite'
                  ? 'border-blue-700 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-200'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <InfinityIcon className="h-3.5 w-3.5" />
              Infinite Canvas
            </button>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl px-4 text-sm font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[42px] rounded-xl bg-blue-800 px-5 text-sm font-medium text-white shadow-sm transition hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {editingNotebook ? 'Save Changes' : 'Create Notebook'}
          </button>
        </div>
      </form>
    </div>
  );
};
