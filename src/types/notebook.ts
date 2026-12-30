export type PaperStyle = 'blank' | 'ruled' | 'grid' | 'dotted';
export type CanvasMode = 'paged' | 'infinite';
export type ToolType =
  | 'pen'
  | 'pencil'
  | 'highlighter'
  | 'eraser'
  | 'lasso'
  | 'snip'
  | 'shape'
  | 'text'
  | 'pan';

export type ShapeType =
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'triangle'
  | 'diamond'
  | 'star';

export type EraserMode = 'stroke' | 'precision';

export type ToolbarDock = 'bottom' | 'top';

export type AppTheme = 'light' | 'dark';

export interface StrokePoint {
  x: number;
  y: number;
  /** Pressure in [0, 1]. */
  p: number;
}

export type PenStyle =
  | 'fountain'
  | 'ballpoint'
  | 'gel'
  | 'brush'
  | 'calligraphy'
  | 'fineliner'
  | 'dashed';

export type BeautifyLevel = 'off' | 'light' | 'medium' | 'strong';

export interface StrokeElement {
  id: string;
  type: 'stroke';
  tool: 'pen' | 'pencil' | 'highlighter';
  penStyle?: PenStyle;
  color: string;
  size: number;
  opacity: number;
  /** Flat array [x0, y0, p0, x1, y1, p1, ...] for compact storage and fast serialization */
  points: number[];
  /** Whether real device pressure was captured (affects perfect-freehand simulatePressure) */
  hasRealPressure: boolean;
}

export interface ShapeElement {
  id: string;
  type: 'shape';
  shape: ShapeType;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  size: number;
  opacity: number;
  fillColor?: string;
}

export interface TextElement {
  id: string;
  type: 'text';
  x: number;
  y: number;
  width: number;
  text: string;
  color: string;
  fontSize: number;
  fontFamily: 'sans' | 'serif' | 'mono';
}

export interface ImageElement {
  id: string;
  type: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  opacity: number;
}

export type PageElement =
  | StrokeElement
  | ShapeElement
  | TextElement
  | ImageElement;

export interface PdfPageSource {
  assetId: string;
  /** 1-based page number inside the stored PDF binary */
  pageNumber: number;
}

export interface NotebookPage {
  id: string;
  notebookId: string;
  title: string;
  paperStyle: PaperStyle;
  paperColor: string;
  canvasMode: CanvasMode;
  /** Logical page dimensions in CSS px (standard A4-ish ratio at 96dpi) */
  width: number;
  height: number;
  /** Optional locked page backdrop (e.g., legacy imported PDF page data URL) */
  backgroundImage?: string;
  /** Optional reference to a raw PDF binary stored in IndexedDB for lazy crisp rendering */
  pdfSource?: PdfPageSource;
  elements: PageElement[];
  createdAt: number;
  updatedAt: number;
}

export interface Notebook {
  id: string;
  title: string;
  coverColor: string;
  coverAccent: string;
  defaultPaperStyle: PaperStyle;
  defaultPaperColor: string;
  defaultCanvasMode: CanvasMode;
  isFavorite: boolean;
  pageOrder: string[];
  createdAt: number;
  updatedAt: number;
}

export interface NotebookWithPages extends Notebook {
  pages: NotebookPage[];
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ClipboardData {
  elements: PageElement[];
  bounds: Bounds;
}

export interface InkSettings {
  theme: AppTheme;
  toolbarDock: ToolbarDock;
  stylusOnly: boolean;
  lastBackupAt: number | null;
}

export interface SavedSnip {
  id: string;
  title: string;
  category: string;
  dataUrl: string;
  width: number;
  height: number;
  sourceNotebookId: string;
  sourceNotebookTitle: string;
  sourcePageTitle: string;
  isFavorite?: boolean;
  createdAt: number;
}

export const DEFAULT_SNIP_CATEGORIES = [
  'General',
  'Diagrams',
  'Formulas',
  'Quotes',
  'Notes',
];

export const DEFAULT_PAGE_WIDTH = 794;
export const DEFAULT_PAGE_HEIGHT = 1123;

export const PAPER_COLORS: { name: string; value: string; isDark: boolean }[] = [
  { name: 'Pure White', value: '#FFFFFF', isDark: false },
  { name: 'Warm Ivory', value: '#FAF8F2', isDark: false },
  { name: 'Soft Cream', value: '#F5EFE0', isDark: false },
  { name: 'Pale Sage', value: '#EDF3EE', isDark: false },
  { name: 'Sky Mist', value: '#EEF4FA', isDark: false },
  { name: 'Blush Note', value: '#FAF0F0', isDark: false },
  { name: 'Charcoal', value: '#23262B', isDark: true },
  { name: 'Deep Slate', value: '#1A222E', isDark: true },
  { name: 'Midnight', value: '#141720', isDark: true },
];

export const COVER_PALETTES: { name: string; color: string; accent: string }[] = [
  { name: 'Oxford Blue', color: '#1E3A8A', accent: '#93C5FD' },
  { name: 'Forest', color: '#1E4635', accent: '#86EFAC' },
  { name: 'Obsidian', color: '#222428', accent: '#D4D4D8' },
  { name: 'Burgundy', color: '#6E2233', accent: '#FDA4AF' },
  { name: 'Espresso', color: '#4B3629', accent: '#E7C8A6' },
  { name: 'Slate', color: '#334155', accent: '#CBD5E1' },
  { name: 'Teal Ink', color: '#155E75', accent: '#67E8F9' },
  { name: 'Ochre', color: '#8A5A19', accent: '#FDE68A' },
];

export const INK_COLORS: { name: string; value: string }[] = [
  { name: 'Carbon Black', value: '#18181B' },
  { name: 'Fountain Blue', value: '#1E40AF' },
  { name: 'Slate Gray', value: '#52525B' },
  { name: 'Crimson Ink', value: '#B91C1C' },
  { name: 'Forest Green', value: '#15803D' },
  { name: 'Royal Teal', value: '#0F766E' },
  { name: 'Amber Gold', value: '#B45309' },
  { name: 'Plum', value: '#7E22CE' },
  { name: 'Chalk White', value: '#F4F4F5' },
];

export const PEN_STYLES: { id: PenStyle; label: string; hint: string }[] = [
  { id: 'fountain', label: 'Fountain', hint: 'Expressive taper' },
  { id: 'ballpoint', label: 'Ballpoint', hint: 'Crisp everyday' },
  { id: 'gel', label: 'Gel', hint: 'Bold & smooth' },
  { id: 'brush', label: 'Brush', hint: 'Thick to thin' },
  { id: 'calligraphy', label: 'Calligraphy', hint: 'Angled chisel nib' },
  { id: 'fineliner', label: 'Fineliner', hint: 'Even technical' },
  { id: 'dashed', label: 'Dashed', hint: 'Dotted divider' },
];

export const HIGHLIGHTER_COLORS: { name: string; value: string }[] = [
  { name: 'Sun Yellow', value: '#FACC15' },
  { name: 'Mint Green', value: '#4ADE80' },
  { name: 'Sky Blue', value: '#38BDF8' },
  { name: 'Coral Pink', value: '#FB7185' },
  { name: 'Apricot', value: '#FB923C' },
  { name: 'Lavender', value: '#C084FC' },
];

export function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance < 0.45;
}
