import type {
  Notebook,
  NotebookPage,
  NotebookWithPages,
  PageElement,
  StrokeElement,
} from '../types/notebook';
import { DEFAULT_PAGE_HEIGHT, DEFAULT_PAGE_WIDTH } from '../types/notebook';
import { createId } from './id';

function makeHandStroke(
  coords: [number, number][],
  color: string,
  size: number,
  tool: 'pen' | 'pencil' | 'highlighter' = 'pen',
  opacity = 1
): StrokeElement {
  const points: number[] = [];
  for (let i = 0; i < coords.length; i++) {
    const t = coords.length > 1 ? i / (coords.length - 1) : 0.5;
    const p = Math.min(0.9, Math.max(0.25, 0.45 + Math.sin(t * Math.PI) * 0.3));
    points.push(coords[i][0], coords[i][1], Number(p.toFixed(3)));
  }
  return {
    id: createId('el'),
    type: 'stroke',
    tool,
    color,
    size,
    opacity,
    points,
    hasRealPressure: true,
  };
}

function waveLine(
  x1: number,
  y: number,
  x2: number,
  amp = 2.5,
  steps = 18
): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push([x1 + (x2 - x1) * t, y + Math.sin(t * Math.PI * 3.2) * amp]);
  }
  return pts;
}

export function createSeedNotebooks(): NotebookWithPages[] {
  const now = Date.now();
  const nb1Id = 'nb_welcome_inknote';
  const nb1p1Id = 'pg_welcome_overview';
  const nb1p2Id = 'pg_welcome_sketch';

  const nb1p1Elements: PageElement[] = [
    // Subtle highlighter swath behind heading
    makeHandStroke(
      [
        [92, 132],
        [180, 130],
        [270, 131],
        [365, 133],
      ],
      '#FACC15',
      28,
      'highlighter',
      0.42
    ),
    {
      id: createId('txt'),
      type: 'text',
      x: 92,
      y: 108,
      width: 560,
      text: 'Welcome to InkNote',
      color: '#18181B',
      fontSize: 30,
      fontFamily: 'serif',
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 94,
      y: 170,
      width: 580,
      text: 'A calm digital notebook for handwriting, sketching, and everyday thinking.\nPick up a stylus or use your finger right on the paper below.',
      color: '#3F3F46',
      fontSize: 18,
      fontFamily: 'sans',
    },
    // Handwritten flourish underline
    makeHandStroke(waveLine(94, 248, 340, 2.2, 20), '#1E40AF', 3.2, 'pen', 1),
    // Quick checklist card drawn with vector shapes & ink
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'rectangle',
      x1: 94,
      y1: 294,
      x2: 690,
      y2: 492,
      color: '#1E40AF',
      size: 2,
      opacity: 0.7,
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 122,
      y: 318,
      width: 540,
      text: 'Try these tools from the floating bar:\n  •  Pen, Pencil & Highlighter with pressure curves\n  •  Lasso to select, move, resize, copy & recolor ink\n  •  Ruled, Grid, Dotted or Blank paper styles\n  •  Export entire notebooks to crisp multi-page PDF',
      color: '#18181B',
      fontSize: 17,
      fontFamily: 'sans',
    },
    // Hand-drawn checkmarks in forest green
    makeHandStroke(
      [
        [124, 355],
        [130, 362],
        [141, 347],
      ],
      '#15803D',
      3,
      'pen',
      1
    ),
    // Freehand signature wave & arrow
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'arrow',
      x1: 140,
      y1: 585,
      x2: 330,
      y2: 585,
      color: '#B91C1C',
      size: 2.5,
      opacity: 0.85,
    },
    makeHandStroke(
      [
        [360, 588],
        [374, 560],
        [384, 594],
        [398, 562],
        [410, 592],
        [428, 575],
        [446, 582],
        [478, 572],
        [520, 586],
        [562, 578],
      ],
      '#1E40AF',
      3.5,
      'pen',
      1
    ),
    // Pencil doodle circles
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'ellipse',
      x1: 550,
      y1: 680,
      x2: 675,
      y2: 805,
      color: '#52525B',
      size: 2.4,
      opacity: 0.7,
    },
    makeHandStroke(
      [
        [120, 740],
        [195, 700],
        [270, 752],
        [365, 695],
        [445, 744],
      ],
      '#52525B',
      2.6,
      'pencil',
      0.78
    ),
    {
      id: createId('txt'),
      type: 'text',
      x: 118,
      y: 780,
      width: 400,
      text: 'Sketch space — erase, lasso, or draw right over this.',
      color: '#71717A',
      fontSize: 15,
      fontFamily: 'sans',
    },
  ];

  const nb1p2Elements: PageElement[] = [
    {
      id: createId('txt'),
      type: 'text',
      x: 84,
      y: 86,
      width: 420,
      text: 'Weekly Priorities',
      color: '#18181B',
      fontSize: 26,
      fontFamily: 'serif',
    },
    makeHandStroke(waveLine(84, 132, 310, 1.8, 18), '#0F766E', 2.8, 'pen', 1),
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'rectangle',
      x1: 84,
      y1: 174,
      x2: 380,
      y2: 430,
      color: '#334155',
      size: 2,
      opacity: 0.65,
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'rectangle',
      x1: 410,
      y1: 174,
      x2: 708,
      y2: 430,
      color: '#334155',
      size: 2,
      opacity: 0.65,
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 108,
      y: 196,
      width: 245,
      text: 'Focus\n1. Draft outline notes\n2. Review sketches\n3. Send PDF summary',
      color: '#18181B',
      fontSize: 17,
      fontFamily: 'sans',
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 434,
      y: 196,
      width: 245,
      text: 'Ideas\n• Dark charcoal paper\n• Infinite mind-map page\n• Stylus palm rejection',
      color: '#18181B',
      fontSize: 17,
      fontFamily: 'sans',
    },
  ];

  const nb1: Notebook = {
    id: nb1Id,
    title: 'Field Notes',
    coverColor: '#1E3A8A',
    coverAccent: '#93C5FD',
    defaultPaperStyle: 'ruled',
    defaultPaperColor: '#FAF8F2',
    defaultCanvasMode: 'paged',
    isFavorite: true,
    pageOrder: [nb1p1Id, nb1p2Id],
    createdAt: now - 3600 * 1000 * 24,
    updatedAt: now - 3600 * 1000 * 2,
  };

  const nb1Pages: NotebookPage[] = [
    {
      id: nb1p1Id,
      notebookId: nb1Id,
      title: 'Welcome Page',
      paperStyle: 'ruled',
      paperColor: '#FAF8F2',
      canvasMode: 'paged',
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      elements: nb1p1Elements,
      createdAt: now - 3600 * 1000 * 24,
      updatedAt: now - 3600 * 1000 * 2,
    },
    {
      id: nb1p2Id,
      notebookId: nb1Id,
      title: 'Weekly Priorities',
      paperStyle: 'dotted',
      paperColor: '#FFFFFF',
      canvasMode: 'paged',
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      elements: nb1p2Elements,
      createdAt: now - 3600 * 1000 * 18,
      updatedAt: now - 3600 * 1000 * 4,
    },
  ];

  const nb2Id = 'nb_design_sketchbook';
  const nb2p1Id = 'pg_design_layout';
  const nb2p1Elements: PageElement[] = [
    {
      id: createId('txt'),
      type: 'text',
      x: 78,
      y: 78,
      width: 480,
      text: 'Architecture & Flow',
      color: '#F4F4F5',
      fontSize: 26,
      fontFamily: 'serif',
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'rectangle',
      x1: 92,
      y1: 185,
      x2: 290,
      y2: 295,
      color: '#93C5FD',
      size: 2.5,
      opacity: 0.9,
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'arrow',
      x1: 296,
      y1: 240,
      x2: 430,
      y2: 240,
      color: '#E4E4E7',
      size: 2.2,
      opacity: 0.85,
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'diamond',
      x1: 438,
      y1: 175,
      x2: 632,
      y2: 305,
      color: '#FDE68A',
      size: 2.4,
      opacity: 0.9,
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 122,
      y: 224,
      width: 140,
      text: 'Stylus Input',
      color: '#E0E7FF',
      fontSize: 18,
      fontFamily: 'mono',
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 480,
      y: 224,
      width: 120,
      text: 'Vectors',
      color: '#FEF3C7',
      fontSize: 18,
      fontFamily: 'mono',
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'arrow',
      x1: 535,
      y1: 312,
      x2: 535,
      y2: 435,
      color: '#E4E4E7',
      size: 2.2,
      opacity: 0.85,
    },
    {
      id: createId('shp'),
      type: 'shape',
      shape: 'ellipse',
      x1: 410,
      y1: 444,
      x2: 660,
      y2: 560,
      color: '#86EFAC',
      size: 2.4,
      opacity: 0.9,
    },
    {
      id: createId('txt'),
      type: 'text',
      x: 462,
      y: 486,
      width: 160,
      text: 'Autosave + PDF',
      color: '#DCFCE7',
      fontSize: 17,
      fontFamily: 'mono',
    },
  ];

  const nb2: Notebook = {
    id: nb2Id,
    title: 'Design Sketchbook',
    coverColor: '#222428',
    coverAccent: '#D4D4D8',
    defaultPaperStyle: 'grid',
    defaultPaperColor: '#23262B',
    defaultCanvasMode: 'paged',
    isFavorite: false,
    pageOrder: [nb2p1Id],
    createdAt: now - 3600 * 1000 * 48,
    updatedAt: now - 3600 * 1000 * 6,
  };

  const nb2Pages: NotebookPage[] = [
    {
      id: nb2p1Id,
      notebookId: nb2Id,
      title: 'Flow Diagram',
      paperStyle: 'grid',
      paperColor: '#23262B',
      canvasMode: 'paged',
      width: DEFAULT_PAGE_WIDTH,
      height: DEFAULT_PAGE_HEIGHT,
      elements: nb2p1Elements,
      createdAt: now - 3600 * 1000 * 48,
      updatedAt: now - 3600 * 1000 * 6,
    },
  ];

  return [
    { ...nb1, pages: nb1Pages },
    { ...nb2, pages: nb2Pages },
  ];
}
