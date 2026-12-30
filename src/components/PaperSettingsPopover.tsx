import React from 'react';
import { X, Infinity as InfinityIcon, FileText } from 'lucide-react';
import {
  PAPER_COLORS,
  type CanvasMode,
  type PaperStyle,
} from '../types/notebook';

interface PaperSettingsPopoverProps {
  open: boolean;
  paperStyle: PaperStyle;
  paperColor: string;
  canvasMode: CanvasMode;
  onClose: () => void;
  onChangeStyle: (style: PaperStyle) => void;
  onChangeColor: (color: string) => void;
  onChangeCanvasMode: (mode: CanvasMode) => void;
  onApplyToAll: () => void;
}

const PAPER_STYLE_OPTIONS: { id: PaperStyle; label: string }[] = [
  { id: 'blank', label: 'Blank' },
  { id: 'ruled', label: 'Ruled' },
  { id: 'grid', label: 'Grid' },
  { id: 'dotted', label: 'Dotted' },
];

export const PaperSettingsPopover: React.FC<PaperSettingsPopoverProps> = ({
  open,
  paperStyle,
  paperColor,
  canvasMode,
  onClose,
  onChangeStyle,
  onChangeColor,
  onChangeCanvasMode,
  onApplyToAll,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-end p-3 pt-16 sm:p-4 sm:pt-14">
      <div className="absolute inset-0 bg-black/10" onClick={onClose} />
      <div className="animate-modal-in relative z-10 w-full max-w-[320px] rounded-2xl border border-zinc-200 bg-white p-4 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
        <div className="flex items-center justify-between pb-3">
          <h3 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Paper & Canvas
          </h3>
          <button
            onClick={onClose}
            aria-label="Close paper settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Paper Style */}
        <div>
          <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Paper Template
          </p>
          <div className="grid grid-cols-4 gap-2">
            {PAPER_STYLE_OPTIONS.map((opt) => {
              const active = paperStyle === opt.id;
              return (
                <button
                  key={opt.id}
                  onClick={() => onChangeStyle(opt.id)}
                  className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 transition ${
                    active
                      ? 'border-blue-700 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                      : 'border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800'
                  }`}
                >
                  <PaperSwatchPreview style={opt.id} color={paperColor} />
                  <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-200">
                    {opt.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Paper Background Color */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Paper Color
          </p>
          <div className="grid grid-cols-5 gap-2">
            {PAPER_COLORS.map((c) => {
              const active = paperColor.toLowerCase() === c.value.toLowerCase();
              return (
                <button
                  key={c.value}
                  onClick={() => onChangeColor(c.value)}
                  title={c.name}
                  className={`h-9 rounded-xl border transition hover:scale-105 ${
                    active
                      ? 'border-blue-700 ring-2 ring-blue-600/35 dark:border-blue-400'
                      : 'border-zinc-300 dark:border-zinc-600'
                  }`}
                  style={{ backgroundColor: c.value }}
                />
              );
            })}
            <label
              title="Custom paper color"
              className="relative flex h-9 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-dashed border-zinc-400 text-xs font-semibold text-zinc-500 dark:border-zinc-500 dark:text-zinc-400"
            >
              +
              <input
                type="color"
                value={paperColor}
                onChange={(e) => onChangeColor(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
        </div>

        {/* Canvas Mode */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Canvas Layout
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={() => onChangeCanvasMode('paged')}
              className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                canvasMode === 'paged'
                  ? 'border-blue-700 bg-blue-50/70 text-blue-900 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-200'
                  : 'border-zinc-200 text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Standard Page
            </button>
            <button
              onClick={() => onChangeCanvasMode('infinite')}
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

        <button
          onClick={onApplyToAll}
          className="mt-4 flex min-h-[40px] w-full items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
        >
          Apply Style to All Pages
        </button>
      </div>
    </div>
  );
};

export const PaperSwatchPreview: React.FC<{ style: PaperStyle; color: string }> = ({
  style,
  color,
}) => {
  const isDark =
    color.toLowerCase() === '#23262b' ||
    color.toLowerCase() === '#1a222e' ||
    color.toLowerCase() === '#141720';
  const stroke = isDark ? 'rgba(226,232,240,0.35)' : 'rgba(15,23,42,0.28)';

  return (
    <svg
      viewBox="0 0 36 44"
      className="h-10 w-8 rounded border border-zinc-300/70 dark:border-zinc-600"
      style={{ backgroundColor: color }}
    >
      {style === 'ruled' &&
        [10, 17, 24, 31, 38].map((y) => (
          <line key={y} x1="4" y1={y} x2="32" y2={y} stroke={stroke} strokeWidth="1" />
        ))}
      {style === 'grid' && (
        <>
          {[9, 18, 27].map((x) => (
            <line key={`v${x}`} x1={x} y1="2" x2={x} y2="42" stroke={stroke} strokeWidth="0.9" />
          ))}
          {[10, 19, 28, 37].map((y) => (
            <line key={`h${y}`} x1="2" y1={y} x2="34" y2={y} stroke={stroke} strokeWidth="0.9" />
          ))}
        </>
      )}
      {style === 'dotted' &&
        [9, 18, 27].map((x) =>
          [10, 19, 28, 37].map((y) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" fill={stroke} />
          ))
        )}
    </svg>
  );
};
