import React, { useEffect, useRef, useState } from 'react';
import {
  PenTool,
  Highlighter,
  Eraser,
  Lasso,
  Scissors,
  Shapes,
  Type,
  ImagePlus,
  Hand,
  Undo2,
  Redo2,
  Square,
  Circle,
  Minus,
  MoveUpRight,
  Triangle,
  Diamond,
  Star,
  PanelBottom,
  PanelTop,
  ClipboardPaste,
  Pen,
  Sparkles,
} from 'lucide-react';
import {
  HIGHLIGHTER_COLORS,
  INK_COLORS,
  PEN_STYLES,
  type BeautifyLevel,
  type EraserMode,
  type PenStyle,
  type ShapeType,
  type ToolbarDock,
  type ToolType,
} from '../types/notebook';
import { drawPenSamplePreview } from '../lib/renderer';

interface FloatingToolbarProps {
  tool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  penColor: string;
  onPenColor: (c: string) => void;
  penSize: number;
  onPenSize: (s: number) => void;
  penStyle: PenStyle;
  onPenStyle: (s: PenStyle) => void;
  penOpacity: number;
  onPenOpacity: (o: number) => void;
  beautifyLevel: BeautifyLevel;
  onBeautifyLevel: (l: BeautifyLevel) => void;
  autoStraighten: boolean;
  onToggleAutoStraighten: () => void;
  onBeautifyPage: () => void;
  pencilColor: string;
  onPencilColor: (c: string) => void;
  pencilSize: number;
  onPencilSize: (s: number) => void;
  highlighterColor: string;
  onHighlighterColor: (c: string) => void;
  highlighterSize: number;
  onHighlighterSize: (s: number) => void;
  eraserMode: EraserMode;
  onEraserMode: (m: EraserMode) => void;
  eraserSize: number;
  onEraserSize: (s: number) => void;
  shapeType: ShapeType;
  onShapeType: (s: ShapeType) => void;
  shapeColor: string;
  onShapeColor: (c: string) => void;
  shapeSize: number;
  onShapeSize: (s: number) => void;
  textColor: string;
  onTextColor: (c: string) => void;
  textSize: number;
  onTextSize: (s: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  hasClipboard: boolean;
  onPaste: () => void;
  onInsertImageFile: (file: File) => void;
  stylusOnly: boolean;
  onToggleStylusOnly: () => void;
  dock: ToolbarDock;
  onToggleDock: () => void;
}

const SHAPE_OPTIONS: { id: ShapeType; label: string; icon: React.ReactNode }[] = [
  { id: 'rectangle', label: 'Rectangle', icon: <Square className="h-4 w-4" /> },
  { id: 'ellipse', label: 'Ellipse', icon: <Circle className="h-4 w-4" /> },
  { id: 'line', label: 'Line', icon: <Minus className="h-4 w-4" /> },
  { id: 'arrow', label: 'Arrow', icon: <MoveUpRight className="h-4 w-4" /> },
  { id: 'triangle', label: 'Triangle', icon: <Triangle className="h-4 w-4" /> },
  { id: 'diamond', label: 'Diamond', icon: <Diamond className="h-4 w-4" /> },
  { id: 'star', label: 'Star', icon: <Star className="h-4 w-4" /> },
];

export const FloatingToolbar: React.FC<FloatingToolbarProps> = (props) => {
  const {
    tool,
    onSelectTool,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    hasClipboard,
    onPaste,
    onInsertImageFile,
    stylusOnly,
    onToggleStylusOnly,
    dock,
    onToggleDock,
  } = props;

  const [openPopover, setOpenPopover] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!openPopover || tool !== 'pen') return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    drawPenSamplePreview(
      canvas,
      props.penStyle,
      props.penColor,
      props.penSize,
      props.penOpacity
    );
  }, [
    openPopover,
    tool,
    props.penStyle,
    props.penColor,
    props.penSize,
    props.penOpacity,
  ]);

  const handleToolClick = (next: ToolType) => {
    if (next === tool && next !== 'pan' && next !== 'lasso' && next !== 'snip') {
      setOpenPopover((v) => !v);
    } else {
      onSelectTool(next);
      setOpenPopover(
        next === 'pen' ||
          next === 'pencil' ||
          next === 'highlighter' ||
          next === 'eraser' ||
          next === 'shape' ||
          next === 'text'
      );
    }
  };

  const activeColor =
    tool === 'highlighter'
      ? props.highlighterColor
      : tool === 'pencil'
      ? props.pencilColor
      : tool === 'shape'
      ? props.shapeColor
      : tool === 'text'
      ? props.textColor
      : props.penColor;

  const toolItems: { id: ToolType; label: string; icon: React.ReactNode; dotColor?: string }[] = [
    { id: 'pen', label: 'Pen', icon: <PenTool className="h-[18px] w-[18px]" />, dotColor: props.penColor },
    { id: 'highlighter', label: 'Highlighter', icon: <Highlighter className="h-[18px] w-[18px]" />, dotColor: props.highlighterColor },
    { id: 'eraser', label: 'Eraser', icon: <Eraser className="h-[18px] w-[18px]" /> },
    { id: 'lasso', label: 'Lasso', icon: <Lasso className="h-[18px] w-[18px]" /> },
    { id: 'snip', label: 'Snip cutout (X)', icon: <Scissors className="h-[18px] w-[18px]" /> },
    { id: 'shape', label: 'Shapes', icon: <Shapes className="h-[18px] w-[18px]" /> },
    { id: 'text', label: 'Text', icon: <Type className="h-[18px] w-[18px]" /> },
    { id: 'pan', label: 'Pan', icon: <Hand className="h-[18px] w-[18px]" /> },
  ];

  const setColorForActiveTool = (color: string) => {
    if (tool === 'pen') props.onPenColor(color);
    else if (tool === 'pencil') props.onPencilColor(color);
    else if (tool === 'highlighter') props.onHighlighterColor(color);
    else if (tool === 'shape') props.onShapeColor(color);
    else if (tool === 'text') props.onTextColor(color);
  };

  const renderPopoverContent = () => {
    if (tool === 'eraser') {
      return (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
              Eraser Mode
            </span>
            <div className="flex rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
              {(['stroke', 'precision'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => props.onEraserMode(m)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition ${
                    props.eraserMode === m
                      ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-zinc-100'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {m === 'stroke' ? 'Whole Stroke' : 'Partial'}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Size</span>
            <input
              type="range"
              min={6}
              max={48}
              value={props.eraserSize}
              onChange={(e) => props.onEraserSize(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-blue-700"
            />
            <span className="font-mono-num w-8 text-right text-xs text-zinc-600 dark:text-zinc-300">
              {props.eraserSize}
            </span>
          </div>
        </div>
      );
    }

    if (tool === 'shape') {
      return (
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-7 gap-1">
            {SHAPE_OPTIONS.map((s) => (
              <button
                key={s.id}
                onClick={() => props.onShapeType(s.id)}
                title={s.label}
                className={`flex h-9 w-9 items-center justify-center rounded-lg transition ${
                  props.shapeType === s.id
                    ? 'bg-blue-800 text-white dark:bg-blue-600'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {s.icon}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {INK_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => props.onShapeColor(c.value)}
                title={c.name}
                className={`h-6 w-6 rounded-full border transition hover:scale-110 ${
                  props.shapeColor === c.value
                    ? 'scale-110 border-blue-600 ring-2 ring-blue-500/35'
                    : 'border-zinc-300 dark:border-zinc-600'
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}
            <label className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-zinc-400 text-[10px] font-bold text-zinc-500 dark:border-zinc-500">
              +
              <input
                type="color"
                value={props.shapeColor}
                onChange={(e) => props.onShapeColor(e.target.value)}
                className="absolute inset-0 cursor-pointer opacity-0"
              />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Stroke</span>
            <input
              type="range"
              min={1}
              max={12}
              step={0.5}
              value={props.shapeSize}
              onChange={(e) => props.onShapeSize(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-blue-700"
            />
            <span className="font-mono-num w-8 text-right text-xs text-zinc-600 dark:text-zinc-300">
              {props.shapeSize}
            </span>
          </div>
        </div>
      );
    }

    if (tool === 'text') {
      return (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {INK_COLORS.map((c) => (
              <button
                key={c.value}
                onClick={() => props.onTextColor(c.value)}
                title={c.name}
                className={`h-6 w-6 rounded-full border transition hover:scale-110 ${
                  props.textColor === c.value
                    ? 'scale-110 border-blue-600 ring-2 ring-blue-500/35'
                    : 'border-zinc-300 dark:border-zinc-600'
                }`}
                style={{ backgroundColor: c.value }}
              />
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Font</span>
            <input
              type="range"
              min={12}
              max={48}
              value={props.textSize}
              onChange={(e) => props.onTextSize(Number(e.target.value))}
              className="h-1.5 flex-1 cursor-pointer accent-blue-700"
            />
            <span className="font-mono-num w-9 text-right text-xs text-zinc-600 dark:text-zinc-300">
              {props.textSize}px
            </span>
          </div>
        </div>
      );
    }

    const swatches = tool === 'highlighter' ? HIGHLIGHTER_COLORS : INK_COLORS;
    const size =
      tool === 'highlighter'
        ? props.highlighterSize
        : tool === 'pencil'
        ? props.pencilSize
        : props.penSize;
    const onSize =
      tool === 'highlighter'
        ? props.onHighlighterSize
        : tool === 'pencil'
        ? props.onPencilSize
        : props.onPenSize;
    const min = tool === 'highlighter' ? 10 : 1;
    const max = tool === 'highlighter' ? 44 : 18;
    const step = tool === 'highlighter' ? 1 : 0.5;

    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {swatches.map((c) => (
            <button
              key={c.value}
              onClick={() => setColorForActiveTool(c.value)}
              title={c.name}
              className={`h-6 w-6 rounded-full border transition hover:scale-110 ${
                activeColor === c.value
                  ? 'scale-110 border-blue-600 ring-2 ring-blue-500/35'
                  : 'border-zinc-300 dark:border-zinc-600'
              }`}
              style={{ backgroundColor: c.value }}
            />
          ))}
          <label
            title="Custom color"
            className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-zinc-400 text-[10px] font-bold text-zinc-600 dark:border-zinc-500 dark:text-zinc-300"
          >
            +
            <input
              type="color"
              value={activeColor}
              onChange={(e) => setColorForActiveTool(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-100 dark:bg-zinc-800">
            <span
              className="rounded-full"
              style={{
                width: Math.max(3, Math.min(20, tool === 'highlighter' ? size * 0.45 : size * 1.4)),
                height: Math.max(3, Math.min(20, tool === 'highlighter' ? size * 0.45 : size * 1.4)),
                backgroundColor: activeColor,
                opacity:
                  tool === 'highlighter'
                    ? 0.55
                    : tool === 'pencil'
                    ? 0.8
                    : props.penOpacity,
              }}
            />
          </div>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={size}
            onChange={(e) => onSize(Number(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer accent-blue-700"
          />
          <span className="font-mono-num w-8 text-right text-xs text-zinc-600 dark:text-zinc-300">
            {size}
          </span>
        </div>

        {tool === 'pen' && (
          <>
            {/* Live Pen Stroke Preview */}
            <div className="overflow-hidden rounded-xl border border-zinc-200/80 bg-[#FAFAF7] dark:border-zinc-700 dark:bg-zinc-800/70">
              <canvas
                ref={previewCanvasRef}
                className="block h-[44px] w-full"
              />
            </div>

            {/* Physical Pen Style Selector */}
            <div className="grid grid-cols-4 gap-1">
              {PEN_STYLES.map((st) => {
                const selected = props.penStyle === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => props.onPenStyle(st.id)}
                    title={st.hint}
                    className={`rounded-lg border px-1.5 py-1.5 text-[11px] font-medium transition ${
                      selected
                        ? 'border-blue-700 bg-blue-800 text-white shadow-xs dark:border-blue-500 dark:bg-blue-600'
                        : 'border-zinc-200/80 bg-zinc-50 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-800/70 dark:text-zinc-200 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {st.label}
                  </button>
                );
              })}
            </div>

            {/* Quick Thickness Presets + Opacity Slider */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Tip</span>
              <div className="flex items-center gap-1">
                {[
                  { label: 'F', val: 2 },
                  { label: 'M', val: 3.5 },
                  { label: 'B', val: 6 },
                  { label: 'XL', val: 10 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => props.onPenSize(preset.val)}
                    className={`min-w-[30px] rounded-md px-1.5 py-1 text-[11px] font-medium transition ${
                      Math.abs(props.penSize - preset.val) < 0.3
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5 flex-1">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Ink</span>
                <input
                  type="range"
                  min={0.25}
                  max={1}
                  step={0.05}
                  value={props.penOpacity}
                  onChange={(e) => props.onPenOpacity(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-blue-700"
                />
                <span className="font-mono-num w-8 text-right text-[11px] text-zinc-600 dark:text-zinc-300">
                  {Math.round(props.penOpacity * 100)}%
                </span>
              </div>
            </div>

            {/* Handwriting Beautification Section */}
            <div className="space-y-2 border-t border-zinc-100 pt-2.5 dark:border-zinc-800">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                  <Sparkles className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  Handwriting Beautify
                </span>
                <button
                  type="button"
                  onClick={props.onBeautifyPage}
                  className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-800 transition hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/50"
                >
                  Beautify Page
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
                {(['off', 'light', 'medium', 'strong'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => props.onBeautifyLevel(lvl)}
                    className={`rounded-md py-1 text-[11px] font-medium capitalize transition ${
                      props.beautifyLevel === lvl
                        ? 'bg-white text-zinc-900 shadow-xs dark:bg-zinc-700 dark:text-zinc-100'
                        : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <label className="flex cursor-pointer items-center justify-between gap-2 text-[11px] text-zinc-600 dark:text-zinc-300">
                <span>Auto-straighten lines</span>
                <input
                  type="checkbox"
                  checked={props.autoStraighten}
                  onChange={props.onToggleAutoStraighten}
                  className="h-3.5 w-3.5 accent-blue-700"
                />
              </label>
            </div>
          </>
        )}

        <div className="flex items-center justify-between border-t border-zinc-100 pt-2 dark:border-zinc-800">
          <button
            onClick={onToggleStylusOnly}
            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition ${
              stylusOnly
                ? 'bg-blue-800/10 text-blue-800 dark:bg-blue-500/20 dark:text-blue-300'
                : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
            }`}
          >
            <Pen className="h-3.5 w-3.5" />
            {stylusOnly ? 'Stylus only (palm lock)' : 'Stylus & finger'}
          </button>
          <span className="text-[11px] text-zinc-400">
            Pressure active
          </span>
        </div>
      </div>
    );
  };

  const dockClass =
    dock === 'top'
      ? 'top-[58px] left-1/2 -translate-x-1/2'
      : 'bottom-4 left-1/2 -translate-x-1/2 pb-safe';

  const popoverPosClass =
    dock === 'top' ? 'top-full mt-2' : 'bottom-full mb-2';

  return (
    <div className={`pointer-events-none fixed z-30 flex max-w-[calc(100vw-16px)] flex-col items-center ${dockClass}`}>
      <div className="pointer-events-auto relative flex flex-col items-center">
        {/* Contextual Tool Options Popover */}
        {openPopover &&
          (tool === 'pen' ||
            tool === 'pencil' ||
            tool === 'highlighter' ||
            tool === 'eraser' ||
            tool === 'shape' ||
            tool === 'text') && (
            <div
              className={`animate-modal-in absolute ${popoverPosClass} left-1/2 w-[318px] -translate-x-1/2 rounded-2xl border border-zinc-200 bg-white/96 p-3.5 shadow-xl backdrop-blur-md dark:border-zinc-700/80 dark:bg-zinc-900/96`}
            >
              {renderPopoverContent()}
            </div>
          )}

        {/* Main Floating Toolbar Capsule */}
        <div className="flex max-w-[calc(100vw-16px)] items-center gap-0.5 overflow-x-auto rounded-2xl border border-zinc-200/90 bg-white/92 p-1.5 shadow-[0_8px_30px_rgba(15,23,42,0.12)] backdrop-blur-md dark:border-zinc-700/80 dark:bg-zinc-900/92 dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
          {toolItems.map((item) => {
            const active = tool === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleToolClick(item.id)}
                title={item.label}
                aria-label={item.label}
                aria-pressed={active}
                className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-all duration-150 ${
                  active
                    ? 'bg-blue-800 text-white shadow-sm dark:bg-blue-600'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'
                }`}
              >
                {item.icon}
                {item.dotColor && (
                  <span
                    className="absolute right-1.5 bottom-1.5 h-2 w-2 rounded-full border border-white dark:border-zinc-900"
                    style={{ backgroundColor: item.dotColor }}
                  />
                )}
              </button>
            );
          })}

          <button
            onClick={() => fileInputRef.current?.click()}
            title="Insert image"
            aria-label="Insert image"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            <ImagePlus className="h-[18px] w-[18px]" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onInsertImageFile(file);
              e.target.value = '';
            }}
          />

          {hasClipboard && (
            <button
              onClick={onPaste}
              title="Paste copied content"
              aria-label="Paste copied content"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
            >
              <ClipboardPaste className="h-[18px] w-[18px]" />
            </button>
          )}

          <div className="mx-1 h-6 w-px shrink-0 bg-zinc-200 dark:bg-zinc-700" />

          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Undo2 className="h-[18px] w-[18px]" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Shift+Z)"
            aria-label="Redo"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-600 transition hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <Redo2 className="h-[18px] w-[18px]" />
          </button>

          <button
            onClick={onToggleDock}
            title={dock === 'bottom' ? 'Dock toolbar to top' : 'Dock toolbar to bottom'}
            aria-label={dock === 'bottom' ? 'Dock toolbar to top' : 'Dock toolbar to bottom'}
            className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-800 sm:flex dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            {dock === 'bottom' ? (
              <PanelTop className="h-4 w-4" />
            ) : (
              <PanelBottom className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
