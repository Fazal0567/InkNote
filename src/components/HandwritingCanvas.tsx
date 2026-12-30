import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Copy,
  ClipboardPaste,
  Trash2,
  Files,
  Palette,
  Download,
  Share2,
  PlusSquare,
  X,
  Loader2,
  Sparkles,
  BookmarkPlus,
} from 'lucide-react';
import {
  isDarkHex,
  type BeautifyLevel,
  type Bounds,
  type ClipboardData,
  type EraserMode,
  type ImageElement,
  type NotebookPage,
  type PageElement,
  type PenStyle,
  type ShapeElement,
  type ShapeType,
  type StrokeElement,
  type TextElement,
  type ToolType,
} from '../types/notebook';
import {
  cloneElementsWithNewIds,
  getCombinedBounds,
  hitTestElement,
  isElementInLasso,
  isPointInBounds,
  scaleElement,
  splitStrokeByEraser,
  translateElement,
} from '../lib/geometry';
import { createId } from '../lib/id';
import {
  cropPageRegionToCanvas,
  drawElement,
  drawPaperBackground,
  drawShapeElement,
  drawStrokeElement,
  getCachedImage,
} from '../lib/renderer';
import { getCachedPdfPageCanvas } from '../lib/pdfCache';
import { beautifyStroke } from '../lib/beautify';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export interface HandwritingCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  resetView: () => void;
  fitToWidth: () => void;
  insertImage: (dataUrl: string, natWidth: number, natHeight: number) => void;
  copySelection: () => boolean;
  pasteClipboard: () => boolean;
  deleteSelection: () => boolean;
  selectAll: () => void;
  beautifyAllStrokes: () => void;
  getZoom: () => number;
}

interface HandwritingCanvasProps {
  page: NotebookPage;
  notebookTitle?: string;
  tool: ToolType;
  penColor: string;
  penSize: number;
  penStyle: PenStyle;
  penOpacity: number;
  beautifyLevel: BeautifyLevel;
  autoStraighten: boolean;
  pencilColor: string;
  pencilSize: number;
  highlighterColor: string;
  highlighterSize: number;
  eraserMode: EraserMode;
  eraserSize: number;
  shapeType: ShapeType;
  shapeColor: string;
  shapeSize: number;
  textColor: string;
  textSize: number;
  stylusOnly: boolean;
  isDarkTheme: boolean;
  clipboard: ClipboardData | null;
  onSetClipboard: (data: ClipboardData | null) => void;
  onCommitElements: (next: PageElement[]) => void;
  onZoomChange: (zoom: number) => void;
  onRequestSelectLassoTool: () => void;
  onSaveSnip: (snip: {
    dataUrl: string;
    width: number;
    height: number;
    sourcePageTitle: string;
  }) => void;
  onToast: (message: string) => void;
}

interface EditingTextState {
  id: string | null;
  x: number;
  y: number;
  width: number;
  text: string;
  color: string;
  fontSize: number;
  fontFamily: TextElement['fontFamily'];
}

type DragMode =
  | 'none'
  | 'draw'
  | 'erase'
  | 'shape'
  | 'lasso'
  | 'snip'
  | 'move-selection'
  | 'resize-selection'
  | 'pan'
  | 'pinch';

const QUICK_RECOLOR_SWATCHES = [
  '#18181B',
  '#1E40AF',
  '#B91C1C',
  '#15803D',
  '#B45309',
  '#7E22CE',
  '#F4F4F5',
];

export const HandwritingCanvas = React.forwardRef<
  HandwritingCanvasHandle,
  HandwritingCanvasProps
>(function HandwritingCanvas(
  {
    page,
    notebookTitle = 'InkNote',
    tool,
    penColor,
    penSize,
    penStyle,
    penOpacity,
    beautifyLevel,
    autoStraighten,
    pencilColor,
    pencilSize,
    highlighterColor,
    highlighterSize,
    eraserMode,
    eraserSize,
    shapeType,
    shapeColor,
    shapeSize,
    textColor,
    textSize,
    stylusOnly,
    isDarkTheme,
    clipboard,
    onSetClipboard,
    onCommitElements,
    onZoomChange,
    onRequestSelectLassoTool,
    onSaveSnip,
    onToast,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);

  const [viewport, setViewport] = useState({ width: 1024, height: 768 });
  const [camera, setCamera] = useState<CameraState>({ x: 0, y: 0, zoom: 1 });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingText, setEditingText] = useState<EditingTextState | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [showRecolorMenu, setShowRecolorMenu] = useState(false);
  const [isDraggingSelection, setIsDraggingSelection] = useState(false);
  const [snipRect, setSnipRect] = useState<Bounds | null>(null);
  const [isDraggingSnip, setIsDraggingSnip] = useState(false);
  const [snipBusy, setSnipBusy] = useState(false);

  // Refs for zero-latency pointer loop
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const elementsRef = useRef(page.elements);
  elementsRef.current = page.elements;
  const pageRef = useRef(page);
  pageRef.current = page;
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const dragModeRef = useRef<DragMode>('none');
  const activePointersRef = useRef(new Map<number, { x: number; y: number; type: string }>());
  const lastPenTimeRef = useRef(0);
  const primaryPointerIdRef = useRef<number | null>(null);
  const activeStrokeRef = useRef<StrokeElement | null>(null);
  const activeShapeRef = useRef<ShapeElement | null>(null);
  const lassoPointsRef = useRef<{ x: number; y: number }[]>([]);
  const snipRectRef = useRef<Bounds | null>(null);
  snipRectRef.current = snipRect;
  const snipStartRef = useRef<{ x: number; y: number } | null>(null);
  const eraserCursorRef = useRef<{ x: number; y: number } | null>(null);
  const eraserDirtyRef = useRef(false);
  const workingElementsRef = useRef<PageElement[] | null>(null);
  const dragOriginWorldRef = useRef({ x: 0, y: 0 });
  const selectionSnapshotRef = useRef<PageElement[]>([]);
  const selectionBoundsSnapshotRef = useRef<Bounds | null>(null);
  const panStartRef = useRef({ sx: 0, sy: 0, cx: 0, cy: 0 });
  const pinchStartRef = useRef({
    dist: 1,
    zoom: 1,
    midX: 0,
    midY: 0,
    worldX: 0,
    worldY: 0,
  });
  const liveRafRef = useRef<number | null>(null);
  const lastPageIdRef = useRef<string | null>(null);
  const lastCanvasModeRef = useRef(page.canvasMode);

  const clampZoom = (z: number) => Math.max(0.25, Math.min(4.0, z));

  const updateCamera = useCallback(
    (next: CameraState) => {
      const clamped: CameraState = {
        x: next.x,
        y: next.y,
        zoom: clampZoom(next.zoom),
      };
      cameraRef.current = clamped;
      setCamera(clamped);
      onZoomChange(clamped.zoom);
    },
    [onZoomChange]
  );

  const computeFitCamera = useCallback(
    (vw: number, vh: number, p: NotebookPage): CameraState => {
      const padX = vw < 640 ? 20 : 64;
      const padY = vw < 640 ? 24 : 44;
      if (p.canvasMode === 'infinite') {
        return {
          x: Math.round((vw - p.width) / 2),
          y: Math.round(padY),
          zoom: 1,
        };
      }
      const scaleW = Math.max(0.35, (vw - padX * 2) / p.width);
      const zoom = vw < 640 ? clampZoom(scaleW) : clampZoom(Math.min(1.05, scaleW));
      const x = Math.round((vw - p.width * zoom) / 2);
      const y = Math.round(Math.max(20, Math.min(padY, (vh - p.height * zoom) / 2)));
      return { x, y, zoom };
    },
    []
  );

  // Resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewport({ width: rect.width, height: rect.height });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-center only on page switch or canvas mode change
  useEffect(() => {
    if (viewport.width <= 0 || viewport.height <= 0) return;
    if (
      lastPageIdRef.current !== page.id ||
      lastCanvasModeRef.current !== page.canvasMode
    ) {
      lastPageIdRef.current = page.id;
      lastCanvasModeRef.current = page.canvasMode;
      setSelectedIds([]);
      setShowRecolorMenu(false);
      setSnipRect(null);
      setIsDraggingSnip(false);
      setEditingText(null);
      const fit = computeFitCamera(viewport.width, viewport.height, page);
      updateCamera(fit);
    }
  }, [page, viewport.width, viewport.height, computeFitCamera, updateCamera]);

  // Clear selection when leaving lasso tool and snip box when leaving snip tool
  useEffect(() => {
    if (tool !== 'lasso' && selectedIds.length > 0) {
      setSelectedIds([]);
      setShowRecolorMenu(false);
    }
    if (tool !== 'snip' && snipRect !== null) {
      setSnipRect(null);
      setIsDraggingSnip(false);
    }
  }, [tool, selectedIds.length, snipRect]);

  const screenToWorld = useCallback((sx: number, sy: number) => {
    const cam = cameraRef.current;
    return {
      x: (sx - cam.x) / cam.zoom,
      y: (sy - cam.y) / cam.zoom,
    };
  }, []);

  const getLocalPoint = useCallback((clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left, y: clientY - rect.top };
  }, []);

  // Render settled base layer
  const renderBaseCanvas = useCallback(
    (overrideElements?: PageElement[]) => {
      const canvas = baseCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vw = viewportRef.current.width;
      const vh = viewportRef.current.height;
      const targetW = Math.round(vw * dpr);
      const targetH = Math.round(vh * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const cam = cameraRef.current;
      const p = pageRef.current;
      const elements = overrideElements ?? elementsRef.current;
      const paperIsDark = isDarkHex(p.paperColor);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Desk background
      if (p.canvasMode === 'infinite') {
        ctx.fillStyle = p.paperColor;
        ctx.fillRect(0, 0, vw, vh);
      } else {
        ctx.fillStyle = isDarkTheme ? '#131519' : '#EAEAE6';
        ctx.fillRect(0, 0, vw, vh);
      }

      ctx.translate(cam.x, cam.y);
      ctx.scale(cam.zoom, cam.zoom);

      if (p.canvasMode === 'infinite') {
        const minWX = -cam.x / cam.zoom - 40;
        const minWY = -cam.y / cam.zoom - 40;
        const visW = vw / cam.zoom + 80;
        const visH = vh / cam.zoom + 80;
        drawPaperBackground(
          ctx,
          p.paperStyle,
          p.paperColor,
          'infinite',
          minWX,
          minWY,
          visW,
          visH
        );
        // Subtle origin crosshair for infinite canvas orientation
        ctx.save();
        ctx.strokeStyle = paperIsDark
          ? 'rgba(148, 163, 184, 0.25)'
          : 'rgba(30, 41, 59, 0.16)';
        ctx.lineWidth = 1 / cam.zoom;
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.moveTo(0, -14);
        ctx.lineTo(0, 14);
        ctx.stroke();
        ctx.restore();
      } else {
        // Physical paper sheet shadow
        ctx.save();
        ctx.shadowColor = isDarkTheme
          ? 'rgba(0, 0, 0, 0.52)'
          : 'rgba(15, 23, 42, 0.12)';
        ctx.shadowBlur = 24;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 8;
        ctx.fillStyle = p.paperColor;
        ctx.fillRect(0, 0, p.width, p.height);
        ctx.restore();

        // Paper crisp edge
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, p.width, p.height);
        ctx.clip();
        drawPaperBackground(
          ctx,
          p.paperStyle,
          p.paperColor,
          'paged',
          0,
          0,
          p.width,
          p.height
        );
        if (p.pdfSource) {
          const pdfCanvas = getCachedPdfPageCanvas(
            p.pdfSource.assetId,
            p.pdfSource.pageNumber,
            () => renderBaseCanvas(),
            'full'
          );
          if (pdfCanvas) {
            ctx.drawImage(pdfCanvas, 0, 0, p.width, p.height);
          }
        } else if (p.backgroundImage) {
          const bgImg = getCachedImage(p.backgroundImage, () => renderBaseCanvas());
          if (bgImg) {
            ctx.drawImage(bgImg, 0, 0, p.width, p.height);
          }
        }
        ctx.restore();

        ctx.strokeStyle = isDarkTheme
          ? 'rgba(255, 255, 255, 0.08)'
          : 'rgba(15, 23, 42, 0.09)';
        ctx.lineWidth = 1 / cam.zoom;
        ctx.strokeRect(0, 0, p.width, p.height);
      }

      // Draw settled vector elements (clip only for paged mode)
      ctx.save();
      if (p.canvasMode === 'paged') {
        ctx.beginPath();
        ctx.rect(0, 0, p.width, p.height);
        ctx.clip();
      }
      const editingId = editingText?.id ?? null;
      for (const el of elements) {
        if (editingId && el.id === editingId) continue;
        drawElement(ctx, el, paperIsDark, () => renderBaseCanvas());
      }
      ctx.restore();

      ctx.restore();
    },
    [isDarkTheme, editingText?.id]
  );

  // Render zero-latency live overlay layer
  const renderLiveCanvas = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vw = viewportRef.current.width;
    const vh = viewportRef.current.height;
    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const cam = cameraRef.current;
    const p = pageRef.current;
    const paperIsDark = isDarkHex(p.paperColor);

    ctx.translate(cam.x, cam.y);
    ctx.scale(cam.zoom, cam.zoom);

    // Active stroke preview
    if (activeStrokeRef.current) {
      drawStrokeElement(ctx, activeStrokeRef.current, paperIsDark);
    }

    // Active shape preview
    if (activeShapeRef.current) {
      drawShapeElement(ctx, activeShapeRef.current);
    }

    // Lasso polygon draw preview
    if (dragModeRef.current === 'lasso' && lassoPointsRef.current.length > 1) {
      const pts = lassoPointsRef.current;
      ctx.save();
      ctx.fillStyle = 'rgba(30, 64, 175, 0.08)';
      ctx.strokeStyle = '#1E40AF';
      ctx.lineWidth = 1.6 / cam.zoom;
      ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Selected bounding box & resize handle
    const selIds = selectedIdsRef.current;
    if (selIds.length > 0) {
      const activeList = workingElementsRef.current ?? elementsRef.current;
      const selected = activeList.filter((el) => selIds.includes(el.id));
      const bounds = getCombinedBounds(selected);
      if (bounds) {
        const pad = 8 / cam.zoom;
        const bx = bounds.minX - pad;
        const by = bounds.minY - pad;
        const bw = bounds.maxX - bounds.minX + pad * 2;
        const bh = bounds.maxY - bounds.minY + pad * 2;
        ctx.save();
        ctx.strokeStyle = '#1E40AF';
        ctx.lineWidth = 1.5 / cam.zoom;
        ctx.setLineDash([5 / cam.zoom, 4 / cam.zoom]);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);
        // Bottom-right resize handle
        const hr = 7 / cam.zoom;
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#1E40AF';
        ctx.lineWidth = 2 / cam.zoom;
        ctx.beginPath();
        ctx.arc(bx + bw, by + bh, hr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Snipping Tool spotlight overlay & cutout frame
    if (tool === 'snip' && snipRectRef.current) {
      const s = snipRectRef.current;
      const sx = s.minX;
      const sy = s.minY;
      const sw = s.maxX - s.minX;
      const sh = s.maxY - s.minY;
      if (sw > 1 && sh > 1) {
        const worldMinX = -cam.x / cam.zoom - 100;
        const worldMinY = -cam.y / cam.zoom - 100;
        const worldW = vw / cam.zoom + 200;
        const worldH = vh / cam.zoom + 200;

        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
        ctx.beginPath();
        ctx.rect(worldMinX, worldMinY, worldW, worldH);
        ctx.rect(sx, sy, sw, sh);
        ctx.fill('evenodd');

        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 2 / cam.zoom;
        ctx.setLineDash([6 / cam.zoom, 4 / cam.zoom]);
        ctx.strokeRect(sx, sy, sw, sh);
        ctx.setLineDash([]);

        // Crisp corner L-brackets
        const cornerLen = Math.min(16 / cam.zoom, sw / 3, sh / 3);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4 / cam.zoom;
        ctx.lineCap = 'square';
        const drawCorners = () => {
          ctx.beginPath();
          // top-left
          ctx.moveTo(sx, sy + cornerLen);
          ctx.lineTo(sx, sy);
          ctx.lineTo(sx + cornerLen, sy);
          // top-right
          ctx.moveTo(sx + sw - cornerLen, sy);
          ctx.lineTo(sx + sw, sy);
          ctx.lineTo(sx + sw, sy + cornerLen);
          // bottom-right
          ctx.moveTo(sx + sw, sy + sh - cornerLen);
          ctx.lineTo(sx + sw, sy + sh);
          ctx.lineTo(sx + sw - cornerLen, sy + sh);
          // bottom-left
          ctx.moveTo(sx + cornerLen, sy + sh);
          ctx.lineTo(sx, sy + sh);
          ctx.lineTo(sx, sy + sh - cornerLen);
          ctx.stroke();
        };
        drawCorners();
        ctx.strokeStyle = '#1D4ED8';
        ctx.lineWidth = 2.2 / cam.zoom;
        drawCorners();

        // Compact dimension tag inside bottom-right of cutout while dragging
        if (dragModeRef.current === 'snip') {
          const label = `${Math.round(sw)} × ${Math.round(sh)}`;
          const fontSize = Math.max(10, 11 / cam.zoom);
          ctx.font = `600 ${fontSize}px 'JetBrains Mono', ui-monospace, monospace`;
          const tw = ctx.measureText(label).width;
          const padX = 6 / cam.zoom;
          const bh = fontSize + 6 / cam.zoom;
          const lx = sx + 6 / cam.zoom;
          const ly = sy + 6 / cam.zoom;
          ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
          ctx.fillRect(lx, ly, tw + padX * 2, bh);
          ctx.fillStyle = '#FFFFFF';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, lx + padX, ly + bh / 2);
        }
        ctx.restore();
      }
    }

    // Eraser cursor ring
    if (eraserCursorRef.current && (dragModeRef.current === 'erase' || tool === 'eraser')) {
      const ec = eraserCursorRef.current;
      ctx.save();
      ctx.strokeStyle = paperIsDark
        ? 'rgba(244, 244, 245, 0.7)'
        : 'rgba(24, 24, 27, 0.55)';
      ctx.fillStyle = paperIsDark
        ? 'rgba(244, 244, 245, 0.08)'
        : 'rgba(24, 24, 27, 0.05)';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.beginPath();
      ctx.arc(ec.x, ec.y, eraserSize, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [tool, eraserSize]);

  const scheduleLiveRender = useCallback(() => {
    if (liveRafRef.current !== null) return;
    liveRafRef.current = requestAnimationFrame(() => {
      liveRafRef.current = null;
      renderLiveCanvas();
    });
  }, [renderLiveCanvas]);

  useEffect(() => {
    renderBaseCanvas();
    renderLiveCanvas();
  }, [
    page.id,
    page.elements,
    page.paperStyle,
    page.paperColor,
    page.canvasMode,
    page.width,
    page.height,
    camera,
    viewport,
    selectedIds,
    isDarkTheme,
    editingText,
    snipRect,
    tool,
    renderBaseCanvas,
    renderLiveCanvas,
  ]);

  // Escape key clears active snip rectangle
  useEffect(() => {
    if (!snipRect) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSnipRect(null);
        setIsDraggingSnip(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [snipRect]);

  // Keyboard spacebar for pan
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Commit edited text box
  const commitEditingText = useCallback(() => {
    if (!editingText) return;
    const trimmed = editingText.text.trimEnd();
    const current = elementsRef.current;
    if (editingText.id) {
      if (!trimmed.trim()) {
        onCommitElements(current.filter((el) => el.id !== editingText.id));
      } else {
        onCommitElements(
          current.map((el) =>
            el.id === editingText.id && el.type === 'text'
              ? {
                  ...el,
                  text: trimmed,
                  width: editingText.width,
                  color: editingText.color,
                  fontSize: editingText.fontSize,
                  fontFamily: editingText.fontFamily,
                }
              : el
          )
        );
      }
    } else if (trimmed.trim()) {
      const newText: TextElement = {
        id: createId('txt'),
        type: 'text',
        x: editingText.x,
        y: editingText.y,
        width: editingText.width,
        text: trimmed,
        color: editingText.color,
        fontSize: editingText.fontSize,
        fontFamily: editingText.fontFamily,
      };
      onCommitElements([...current, newText]);
    }
    setEditingText(null);
  }, [editingText, onCommitElements]);

  useEffect(() => {
    if (editingText) {
      setTimeout(() => textInputRef.current?.focus(), 0);
    }
  }, [editingText?.id, editingText?.x, editingText?.y]);

  // Selection actions
  const copySelection = useCallback(() => {
    const sel = elementsRef.current.filter((el) =>
      selectedIdsRef.current.includes(el.id)
    );
    if (sel.length === 0) return false;
    const bounds = getCombinedBounds(sel);
    if (!bounds) return false;
    onSetClipboard({
      elements: cloneElementsWithNewIds(sel, () => createId('clip')),
      bounds,
    });
    onToast(`Copied ${sel.length} item${sel.length === 1 ? '' : 's'}`);
    return true;
  }, [onSetClipboard, onToast]);

  const pasteClipboard = useCallback(() => {
    if (!clipboard || clipboard.elements.length === 0) return false;
    const pasted = cloneElementsWithNewIds(
      clipboard.elements,
      () => createId('el'),
      28,
      28
    );
    onCommitElements([...elementsRef.current, ...pasted]);
    setSelectedIds(pasted.map((el) => el.id));
    onRequestSelectLassoTool();
    onToast(`Pasted ${pasted.length} item${pasted.length === 1 ? '' : 's'}`);
    return true;
  }, [clipboard, onCommitElements, onRequestSelectLassoTool, onToast]);

  const deleteSelection = useCallback(() => {
    if (selectedIdsRef.current.length === 0) return false;
    const ids = new Set(selectedIdsRef.current);
    onCommitElements(elementsRef.current.filter((el) => !ids.has(el.id)));
    setSelectedIds([]);
    setShowRecolorMenu(false);
    return true;
  }, [onCommitElements]);

  const duplicateSelection = useCallback(() => {
    const sel = elementsRef.current.filter((el) =>
      selectedIdsRef.current.includes(el.id)
    );
    if (sel.length === 0) return;
    const dup = cloneElementsWithNewIds(sel, () => createId('el'), 26, 26);
    onCommitElements([...elementsRef.current, ...dup]);
    setSelectedIds(dup.map((el) => el.id));
  }, [onCommitElements]);

  const recolorSelection = useCallback(
    (color: string) => {
      const ids = new Set(selectedIdsRef.current);
      if (ids.size === 0) return;
      onCommitElements(
        elementsRef.current.map((el) => {
          if (!ids.has(el.id)) return el;
          if (el.type === 'stroke' || el.type === 'shape' || el.type === 'text') {
            return { ...el, color };
          }
          return el;
        })
      );
      setShowRecolorMenu(false);
    },
    [onCommitElements]
  );

  const selectAll = useCallback(() => {
    const allIds = elementsRef.current.map((el) => el.id);
    if (allIds.length > 0) {
      setSelectedIds(allIds);
      onRequestSelectLassoTool();
    }
  }, [onRequestSelectLassoTool]);

  const beautifySelection = useCallback(() => {
    const ids = new Set(selectedIdsRef.current);
    if (ids.size === 0) return;
    const strength: BeautifyLevel = beautifyLevel === 'off' ? 'medium' : beautifyLevel;
    let count = 0;
    const next = elementsRef.current.map((el) => {
      if (!ids.has(el.id) || el.type !== 'stroke') return el;
      count++;
      return beautifyStroke(el, strength, autoStraighten);
    });
    if (count > 0) {
      onCommitElements(next);
      onToast(`Beautified ${count} stroke${count === 1 ? '' : 's'}`);
    }
  }, [beautifyLevel, autoStraighten, onCommitElements, onToast]);

  const beautifyAllStrokes = useCallback(() => {
    const strength: BeautifyLevel = beautifyLevel === 'off' ? 'medium' : beautifyLevel;
    let count = 0;
    const next = elementsRef.current.map((el) => {
      if (el.type !== 'stroke') return el;
      count++;
      return beautifyStroke(el, strength, autoStraighten);
    });
    if (count > 0) {
      onCommitElements(next);
      onToast(`Beautified ${count} stroke${count === 1 ? '' : 's'} on page`);
    } else {
      onToast('No handwritten strokes on this page yet');
    }
  }, [beautifyLevel, autoStraighten, onCommitElements, onToast]);

  const buildSnipFilename = useCallback(() => {
    const safeTitle =
      notebookTitle
        .trim()
        .replace(/[^a-zA-Z0-9_\-\s]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 48) || 'InkNote';
    const safePage =
      pageRef.current.title
        .trim()
        .replace(/[^a-zA-Z0-9_\-\s]/g, '')
        .replace(/\s+/g, '_')
        .slice(0, 24) || 'page';
    return `${safeTitle}_${safePage}_cutout.png`;
  }, [notebookTitle]);

  const runSnipExport = useCallback(
    async (action: 'copy' | 'insert' | 'save' | 'download' | 'share') => {
      const bounds = snipRectRef.current;
      if (!bounds || snipBusy) return;
      const cropW = bounds.maxX - bounds.minX;
      const cropH = bounds.maxY - bounds.minY;
      if (cropW < 10 || cropH < 10) return;

      setSnipBusy(true);
      try {
        const canvas = await cropPageRegionToCanvas(pageRef.current, bounds, 2);
        const dataUrl = canvas.toDataURL('image/png');
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );

        if (action === 'save') {
          onSaveSnip({
            dataUrl,
            width: Math.round(cropW),
            height: Math.round(cropH),
            sourcePageTitle: pageRef.current.title,
          });
          setSnipRect(null);
          return;
        }

        if (action === 'copy') {
          const clipEl: ImageElement = {
            id: createId('clip'),
            type: 'image',
            x: bounds.minX,
            y: bounds.minY,
            width: cropW,
            height: cropH,
            dataUrl,
            opacity: 1,
          };
          onSetClipboard({ elements: [clipEl], bounds });

          let copiedToSystem = false;
          if (
            blob &&
            typeof navigator !== 'undefined' &&
            navigator.clipboard &&
            typeof ClipboardItem !== 'undefined'
          ) {
            try {
              await navigator.clipboard.write([
                new ClipboardItem({ 'image/png': blob }),
              ]);
              copiedToSystem = true;
            } catch {
              // ignore system clipboard permission errors
            }
          }
          setSnipRect(null);
          onToast(
            copiedToSystem
              ? 'Cutout copied — paste on any page or app'
              : 'Cutout copied — paste on any page'
          );
          return;
        }

        if (action === 'insert') {
          const imgEl: ImageElement = {
            id: createId('img'),
            type: 'image',
            x: Math.min(bounds.minX + 20, pageRef.current.width - Math.min(cropW, pageRef.current.width - 20)),
            y: Math.min(bounds.minY + 20, pageRef.current.height - Math.min(cropH, pageRef.current.height - 20)),
            width: cropW,
            height: cropH,
            dataUrl,
            opacity: 1,
          };
          onCommitElements([...elementsRef.current, imgEl]);
          setSnipRect(null);
          setSelectedIds([imgEl.id]);
          onRequestSelectLassoTool();
          onToast('Cutout added — drag to move or resize');
          return;
        }

        const fileName = buildSnipFilename();
        if (action === 'share' && blob) {
          const file = new File([blob], fileName, { type: 'image/png' });
          if (
            typeof navigator !== 'undefined' &&
            typeof navigator.share === 'function' &&
            typeof navigator.canShare === 'function' &&
            navigator.canShare({ files: [file] })
          ) {
            await navigator.share({
              title: `${notebookTitle} cutout`,
              files: [file],
            });
            setSnipRect(null);
            return;
          }
        }

        const url = blob ? URL.createObjectURL(blob) : dataUrl;
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        if (blob) URL.revokeObjectURL(url);
        setSnipRect(null);
        onToast('Cutout saved as PNG');
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          onToast('Could not create cutout.');
        }
      } finally {
        setSnipBusy(false);
      }
    },
    [
      snipBusy,
      onSaveSnip,
      onSetClipboard,
      onCommitElements,
      onRequestSelectLassoTool,
      onToast,
      buildSnipFilename,
      notebookTitle,
    ]
  );

  // Zoom helpers anchored to center of viewport
  const zoomAtCenter = useCallback(
    (factor: number) => {
      const cam = cameraRef.current;
      const vw = viewportRef.current.width;
      const vh = viewportRef.current.height;
      const nextZoom = clampZoom(cam.zoom * factor);
      const wx = (vw / 2 - cam.x) / cam.zoom;
      const wy = (vh / 2 - cam.y) / cam.zoom;
      updateCamera({
        x: vw / 2 - wx * nextZoom,
        y: vh / 2 - wy * nextZoom,
        zoom: nextZoom,
      });
    },
    [updateCamera]
  );

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomAtCenter(1.2),
      zoomOut: () => zoomAtCenter(1 / 1.2),
      resetView: () => {
        const fit = computeFitCamera(
          viewportRef.current.width,
          viewportRef.current.height,
          pageRef.current
        );
        updateCamera({ ...fit, zoom: 1 });
      },
      fitToWidth: () => {
        const fit = computeFitCamera(
          viewportRef.current.width,
          viewportRef.current.height,
          pageRef.current
        );
        updateCamera(fit);
      },
      insertImage: (dataUrl: string, natWidth: number, natHeight: number) => {
        const maxW = Math.min(pageRef.current.width * 0.65, 420);
        const ratio = natHeight > 0 ? natWidth / natHeight : 1;
        const w = Math.max(80, Math.min(maxW, natWidth));
        const h = Math.max(60, Math.round(w / ratio));
        const cam = cameraRef.current;
        const vw = viewportRef.current.width;
        const vh = viewportRef.current.height;
        const cx = (vw / 2 - cam.x) / cam.zoom;
        const cy = (vh / 2 - cam.y) / cam.zoom;
        const x =
          pageRef.current.canvasMode === 'paged'
            ? Math.max(24, Math.min(pageRef.current.width - w - 24, cx - w / 2))
            : cx - w / 2;
        const y =
          pageRef.current.canvasMode === 'paged'
            ? Math.max(24, Math.min(pageRef.current.height - h - 24, cy - h / 2))
            : cy - h / 2;
        const imgEl: ImageElement = {
          id: createId('img'),
          type: 'image',
          x,
          y,
          width: w,
          height: h,
          dataUrl,
          opacity: 1,
        };
        onCommitElements([...elementsRef.current, imgEl]);
        setSelectedIds([imgEl.id]);
        onRequestSelectLassoTool();
        onToast('Image inserted — drag to move or resize');
      },
      copySelection,
      pasteClipboard,
      deleteSelection,
      selectAll,
      beautifyAllStrokes,
      getZoom: () => cameraRef.current.zoom,
    }),
    [
      zoomAtCenter,
      computeFitCamera,
      updateCamera,
      onCommitElements,
      onRequestSelectLassoTool,
      onToast,
      copySelection,
      pasteClipboard,
      deleteSelection,
      selectAll,
      beautifyAllStrokes,
    ]
  );

  // Wheel zoom & pan
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const cam = cameraRef.current;
      if (e.ctrlKey || e.metaKey) {
        const local = getLocalPoint(e.clientX, e.clientY);
        const factor = Math.exp(-e.deltaY * 0.0022);
        const nextZoom = clampZoom(cam.zoom * factor);
        const wx = (local.x - cam.x) / cam.zoom;
        const wy = (local.y - cam.y) / cam.zoom;
        updateCamera({
          x: local.x - wx * nextZoom,
          y: local.y - wy * nextZoom,
          zoom: nextZoom,
        });
      } else {
        updateCamera({
          x: cam.x - e.deltaX,
          y: cam.y - e.deltaY,
          zoom: cam.zoom,
        });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [getLocalPoint, updateCamera]);

  // Erase at world point
  const eraseAtPoint = useCallback(
    (wx: number, wy: number) => {
      const current = workingElementsRef.current ?? elementsRef.current;
      if (eraserMode === 'stroke') {
        const next = current.filter((el) => !hitTestElement(el, wx, wy, eraserSize));
        if (next.length !== current.length) {
          workingElementsRef.current = next;
          eraserDirtyRef.current = true;
          renderBaseCanvas(next);
        }
      } else {
        let changed = false;
        const next: PageElement[] = [];
        for (const el of current) {
          if (el.type === 'stroke') {
            if (hitTestElement(el, wx, wy, eraserSize)) {
              const pieces = splitStrokeByEraser(el, wx, wy, eraserSize, () =>
                createId('el')
              );
              next.push(...pieces);
              changed = true;
            } else {
              next.push(el);
            }
          } else if (hitTestElement(el, wx, wy, eraserSize * 0.7)) {
            changed = true;
          } else {
            next.push(el);
          }
        }
        if (changed) {
          workingElementsRef.current = next;
          eraserDirtyRef.current = true;
          renderBaseCanvas(next);
        }
      }
    },
    [eraserMode, eraserSize, renderBaseCanvas]
  );

  // Start pinch gesture from 2 active pointers
  const startPinch = useCallback(() => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return;
    // Cancel any accidental single-finger stroke
    activeStrokeRef.current = null;
    activeShapeRef.current = null;
    lassoPointsRef.current = [];
    if (eraserDirtyRef.current && workingElementsRef.current) {
      workingElementsRef.current = null;
      eraserDirtyRef.current = false;
      renderBaseCanvas();
    }
    const p0 = pts[0];
    const p1 = pts[1];
    const dist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const midX = (p0.x + p1.x) / 2;
    const midY = (p0.y + p1.y) / 2;
    const cam = cameraRef.current;
    pinchStartRef.current = {
      dist,
      zoom: cam.zoom,
      midX,
      midY,
      worldX: (midX - cam.x) / cam.zoom,
      worldY: (midY - cam.y) / cam.zoom,
    };
    dragModeRef.current = 'pinch';
    scheduleLiveRender();
  }, [renderBaseCanvas, scheduleLiveRender]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (editingText) {
      commitEditingText();
      return;
    }

    const local = getLocalPoint(e.clientX, e.clientY);
    const isPen = e.pointerType === 'pen';
    const isTouch = e.pointerType === 'touch';

    if (isPen) {
      lastPenTimeRef.current = performance.now();
    }

    // Palm rejection: ignore oversized touch blobs when a stylus has been used recently
    if (
      isTouch &&
      (e.width > 42 || e.height > 42) &&
      performance.now() - lastPenTimeRef.current < 4000
    ) {
      return;
    }

    activePointersRef.current.set(e.pointerId, {
      x: local.x,
      y: local.y,
      type: e.pointerType,
    });

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture issues on synthetic events
    }

    // Two-finger pinch zoom & pan always works
    if (activePointersRef.current.size >= 2) {
      startPinch();
      return;
    }

    primaryPointerIdRef.current = e.pointerId;
    const world = screenToWorld(local.x, local.y);

    // Smart palm rejection: if stylus was just active (<1.2s) and a single touch lands, ignore stray palm touch
    if (
      isTouch &&
      !stylusOnly &&
      tool !== 'pan' &&
      performance.now() - lastPenTimeRef.current < 1200
    ) {
      panStartRef.current = {
        sx: local.x,
        sy: local.y,
        cx: cameraRef.current.x,
        cy: cameraRef.current.y,
      };
      dragModeRef.current = 'pan';
      return;
    }

    // Middle mouse button, Spacebar, Pan tool, or single finger in Stylus-Only mode -> Pan
    if (
      e.button === 1 ||
      spacePressed ||
      tool === 'pan' ||
      (stylusOnly && isTouch)
    ) {
      panStartRef.current = {
        sx: local.x,
        sy: local.y,
        cx: cameraRef.current.x,
        cy: cameraRef.current.y,
      };
      dragModeRef.current = 'pan';
      return;
    }

    // Right click ignores draw
    if (e.button === 2) return;

    // Text tool
    if (tool === 'text') {
      // Check if clicking an existing text element to edit it
      const existing = [...elementsRef.current]
        .reverse()
        .find((el): el is TextElement => el.type === 'text' && hitTestElement(el, world.x, world.y, 10));
      if (existing) {
        setEditingText({
          id: existing.id,
          x: existing.x,
          y: existing.y,
          width: existing.width,
          text: existing.text,
          color: existing.color,
          fontSize: existing.fontSize,
          fontFamily: existing.fontFamily,
        });
      } else {
        setEditingText({
          id: null,
          x: world.x,
          y: world.y,
          width: Math.min(360, page.width * 0.55),
          text: '',
          color: textColor,
          fontSize: textSize,
          fontFamily: 'sans',
        });
      }
      dragModeRef.current = 'none';
      return;
    }

    // Lasso selection tool
    if (tool === 'lasso') {
      if (selectedIdsRef.current.length > 0) {
        const selected = elementsRef.current.filter((el) =>
          selectedIdsRef.current.includes(el.id)
        );
        const bounds = getCombinedBounds(selected);
        if (bounds) {
          const pad = 8 / cameraRef.current.zoom;
          const handleX = bounds.maxX + pad;
          const handleY = bounds.maxY + pad;
          if (Math.hypot(world.x - handleX, world.y - handleY) <= 18 / cameraRef.current.zoom) {
            dragModeRef.current = 'resize-selection';
            dragOriginWorldRef.current = world;
            selectionSnapshotRef.current = elementsRef.current;
            selectionBoundsSnapshotRef.current = bounds;
            workingElementsRef.current = elementsRef.current;
            setIsDraggingSelection(true);
            setShowRecolorMenu(false);
            return;
          }
          if (isPointInBounds(world.x, world.y, bounds, pad)) {
            dragModeRef.current = 'move-selection';
            dragOriginWorldRef.current = world;
            selectionSnapshotRef.current = elementsRef.current;
            selectionBoundsSnapshotRef.current = bounds;
            workingElementsRef.current = elementsRef.current;
            setIsDraggingSelection(true);
            setShowRecolorMenu(false);
            return;
          }
        }
      }
      setSelectedIds([]);
      setShowRecolorMenu(false);
      lassoPointsRef.current = [world];
      dragModeRef.current = 'lasso';
      scheduleLiveRender();
      return;
    }

    // Snipping Tool: drag a rectangular cutout anywhere on the page/document
    if (tool === 'snip') {
      snipStartRef.current = world;
      const initial: Bounds = {
        minX: world.x,
        minY: world.y,
        maxX: world.x,
        maxY: world.y,
      };
      snipRectRef.current = initial;
      setSnipRect(initial);
      setIsDraggingSnip(true);
      dragModeRef.current = 'snip';
      scheduleLiveRender();
      return;
    }

    // Shape drawing tool
    if (tool === 'shape') {
      dragModeRef.current = 'shape';
      activeShapeRef.current = {
        id: createId('shp'),
        type: 'shape',
        shape: shapeType,
        x1: world.x,
        y1: world.y,
        x2: world.x,
        y2: world.y,
        color: shapeColor,
        size: shapeSize,
        opacity: 1,
      };
      scheduleLiveRender();
      return;
    }

    // Eraser tool
    if (tool === 'eraser') {
      dragModeRef.current = 'erase';
      eraserCursorRef.current = world;
      eraserDirtyRef.current = false;
      workingElementsRef.current = elementsRef.current;
      eraseAtPoint(world.x, world.y);
      scheduleLiveRender();
      return;
    }

    // Drawing tools (Pen / Pencil / Highlighter)
    const realPressure =
      isPen && e.pressure > 0 && e.pressure !== 0.5;
    const initialPressure = isPen
      ? Math.max(0.08, Math.min(1, e.pressure || 0.5))
      : 0.5;
    const color =
      tool === 'highlighter'
        ? highlighterColor
        : tool === 'pencil'
        ? pencilColor
        : penColor;
    const size =
      tool === 'highlighter'
        ? highlighterSize
        : tool === 'pencil'
        ? pencilSize
        : penSize;
    const opacity =
      tool === 'highlighter'
        ? 0.38
        : tool === 'pencil'
        ? 0.85
        : penOpacity;

    activeStrokeRef.current = {
      id: createId('el'),
      type: 'stroke',
      tool: tool === 'highlighter' ? 'highlighter' : tool === 'pencil' ? 'pencil' : 'pen',
      penStyle: tool === 'pen' ? penStyle : undefined,
      color,
      size,
      opacity,
      points: [world.x, world.y, initialPressure],
      hasRealPressure: realPressure,
    };
    dragModeRef.current = 'draw';
    scheduleLiveRender();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const local = getLocalPoint(e.clientX, e.clientY);
    if (e.pointerType === 'pen') {
      lastPenTimeRef.current = performance.now();
    }

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, {
        x: local.x,
        y: local.y,
        type: e.pointerType,
      });
    }

    if (dragModeRef.current === 'pinch' && activePointersRef.current.size >= 2) {
      const pts = Array.from(activePointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      const dist = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const midX = (p0.x + p1.x) / 2;
      const midY = (p0.y + p1.y) / 2;
      const nextZoom = clampZoom(
        pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)
      );
      updateCamera({
        x: midX - pinchStartRef.current.worldX * nextZoom,
        y: midY - pinchStartRef.current.worldY * nextZoom,
        zoom: nextZoom,
      });
      return;
    }

    // Hover eraser ring
    if (dragModeRef.current === 'none') {
      if (tool === 'eraser') {
        eraserCursorRef.current = screenToWorld(local.x, local.y);
        scheduleLiveRender();
      }
      return;
    }

    if (e.pointerId !== primaryPointerIdRef.current) return;

    if (dragModeRef.current === 'pan') {
      updateCamera({
        x: panStartRef.current.cx + (local.x - panStartRef.current.sx),
        y: panStartRef.current.cy + (local.y - panStartRef.current.sy),
        zoom: cameraRef.current.zoom,
      });
      return;
    }

    if (dragModeRef.current === 'draw' && activeStrokeRef.current) {
      const nativeEvt = e.nativeEvent;
      const events =
        typeof nativeEvt.getCoalescedEvents === 'function'
          ? nativeEvt.getCoalescedEvents()
          : [nativeEvt];
      const stroke = activeStrokeRef.current;
      const pts = stroke.points;

      for (const ce of events) {
        const ptLocal = getLocalPoint(ce.clientX, ce.clientY);
        const w = screenToWorld(ptLocal.x, ptLocal.y);
        const lastX = pts[pts.length - 3];
        const lastY = pts[pts.length - 2];
        if (Math.hypot(w.x - lastX, w.y - lastY) < 0.75) continue;
        const isPen = ce.pointerType === 'pen';
        if (isPen && ce.pressure > 0 && ce.pressure !== 0.5) {
          stroke.hasRealPressure = true;
        }
        const p = isPen ? Math.max(0.08, Math.min(1, ce.pressure || 0.5)) : 0.5;
        pts.push(w.x, w.y, p);
      }
      scheduleLiveRender();
      return;
    }

    const world = screenToWorld(local.x, local.y);

    if (dragModeRef.current === 'erase') {
      eraserCursorRef.current = world;
      eraseAtPoint(world.x, world.y);
      scheduleLiveRender();
      return;
    }

    if (dragModeRef.current === 'shape' && activeShapeRef.current) {
      if (e.shiftKey) {
        const dx = world.x - activeShapeRef.current.x1;
        const dy = world.y - activeShapeRef.current.y1;
        const size = Math.max(Math.abs(dx), Math.abs(dy));
        activeShapeRef.current = {
          ...activeShapeRef.current,
          x2: activeShapeRef.current.x1 + Math.sign(dx || 1) * size,
          y2: activeShapeRef.current.y1 + Math.sign(dy || 1) * size,
        };
      } else {
        activeShapeRef.current = {
          ...activeShapeRef.current,
          x2: world.x,
          y2: world.y,
        };
      }
      scheduleLiveRender();
      return;
    }

    if (dragModeRef.current === 'lasso') {
      const pts = lassoPointsRef.current;
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(world.x - last.x, world.y - last.y) >= 3) {
        pts.push(world);
        scheduleLiveRender();
      }
      return;
    }

    if (dragModeRef.current === 'snip' && snipStartRef.current) {
      const start = snipStartRef.current;
      const next: Bounds = {
        minX: Math.min(start.x, world.x),
        minY: Math.min(start.y, world.y),
        maxX: Math.max(start.x, world.x),
        maxY: Math.max(start.y, world.y),
      };
      snipRectRef.current = next;
      setSnipRect(next);
      scheduleLiveRender();
      return;
    }

    if (dragModeRef.current === 'move-selection') {
      const dx = world.x - dragOriginWorldRef.current.x;
      const dy = world.y - dragOriginWorldRef.current.y;
      const idSet = new Set(selectedIdsRef.current);
      const next = selectionSnapshotRef.current.map((el) =>
        idSet.has(el.id) ? translateElement(el, dx, dy) : el
      );
      workingElementsRef.current = next;
      renderBaseCanvas(next);
      scheduleLiveRender();
      return;
    }

    if (
      dragModeRef.current === 'resize-selection' &&
      selectionBoundsSnapshotRef.current
    ) {
      const b = selectionBoundsSnapshotRef.current;
      const origW = Math.max(20, b.maxX - b.minX);
      const origH = Math.max(20, b.maxY - b.minY);
      const newW = Math.max(24, world.x - b.minX);
      const newH = Math.max(24, world.y - b.minY);
      let sx = newW / origW;
      let sy = newH / origH;
      if (e.shiftKey || selectedIdsRef.current.length > 1) {
        const uniform = Math.max(sx, sy);
        sx = uniform;
        sy = uniform;
      }
      const idSet = new Set(selectedIdsRef.current);
      const next = selectionSnapshotRef.current.map((el) =>
        idSet.has(el.id) ? scaleElement(el, b.minX, b.minY, sx, sy) : el
      );
      workingElementsRef.current = next;
      renderBaseCanvas(next);
      scheduleLiveRender();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (dragModeRef.current === 'pinch') {
      if (activePointersRef.current.size < 2) {
        dragModeRef.current = 'none';
        primaryPointerIdRef.current = null;
      }
      return;
    }

    if (e.pointerId !== primaryPointerIdRef.current) return;
    primaryPointerIdRef.current = null;

    const mode = dragModeRef.current;
    dragModeRef.current = 'none';

    if (mode === 'draw' && activeStrokeRef.current) {
      const rawStroke = activeStrokeRef.current;
      activeStrokeRef.current = null;
      const finished =
        beautifyLevel !== 'off' || autoStraighten
          ? beautifyStroke(rawStroke, beautifyLevel, autoStraighten)
          : rawStroke;
      onCommitElements([...elementsRef.current, finished]);
      scheduleLiveRender();
      return;
    }

    if (mode === 'erase') {
      if (eraserDirtyRef.current && workingElementsRef.current) {
        onCommitElements(workingElementsRef.current);
      }
      workingElementsRef.current = null;
      eraserDirtyRef.current = false;
      scheduleLiveRender();
      return;
    }

    if (mode === 'shape' && activeShapeRef.current) {
      const shp = activeShapeRef.current;
      activeShapeRef.current = null;
      if (Math.hypot(shp.x2 - shp.x1, shp.y2 - shp.y1) > 4) {
        onCommitElements([...elementsRef.current, shp]);
      }
      scheduleLiveRender();
      return;
    }

    if (mode === 'lasso') {
      const poly = lassoPointsRef.current;
      lassoPointsRef.current = [];
      if (poly.length >= 3) {
        const matched = elementsRef.current
          .filter((el) => isElementInLasso(el, poly))
          .map((el) => el.id);
        setSelectedIds(matched);
      } else if (poly.length > 0) {
        // Quick tap selection in Lasso mode
        const pt = poly[0];
        const hit = [...elementsRef.current]
          .reverse()
          .find((el) => hitTestElement(el, pt.x, pt.y, 12 / cameraRef.current.zoom));
        setSelectedIds(hit ? [hit.id] : []);
      }
      scheduleLiveRender();
      return;
    }

    if (mode === 'snip') {
      setIsDraggingSnip(false);
      snipStartRef.current = null;
      const s = snipRectRef.current;
      if (!s || s.maxX - s.minX < 14 || s.maxY - s.minY < 14) {
        snipRectRef.current = null;
        setSnipRect(null);
      }
      scheduleLiveRender();
      return;
    }

    if (mode === 'move-selection' || mode === 'resize-selection') {
      setIsDraggingSelection(false);
      if (workingElementsRef.current) {
        onCommitElements(workingElementsRef.current);
      }
      workingElementsRef.current = null;
      selectionSnapshotRef.current = [];
      selectionBoundsSnapshotRef.current = null;
      scheduleLiveRender();
    }
  };

  const handlePointerLeave = () => {
    if (dragModeRef.current === 'none') {
      eraserCursorRef.current = null;
      scheduleLiveRender();
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const local = getLocalPoint(e.clientX, e.clientY);
    const world = screenToWorld(local.x, local.y);
    const hit = [...elementsRef.current]
      .reverse()
      .find((el): el is TextElement => el.type === 'text' && hitTestElement(el, world.x, world.y, 8));
    if (hit) {
      setSelectedIds([]);
      setEditingText({
        id: hit.id,
        x: hit.x,
        y: hit.y,
        width: hit.width,
        text: hit.text,
        color: hit.color,
        fontSize: hit.fontSize,
        fontFamily: hit.fontFamily,
      });
    }
  };

  // Screen coordinates for selection floating bar
  let selectionBarPos: { left: number; top: number } | null = null;
  if (selectedIds.length > 0 && !isDraggingSelection) {
    const selEls = page.elements.filter((el) => selectedIds.includes(el.id));
    const bounds = getCombinedBounds(selEls);
    if (bounds) {
      const centerX = ((bounds.minX + bounds.maxX) / 2) * camera.zoom + camera.x;
      const topY = bounds.minY * camera.zoom + camera.y - 58;
      selectionBarPos = {
        left: Math.max(140, Math.min(viewport.width - 140, centerX)),
        top: Math.max(66, Math.min(viewport.height - 110, topY)),
      };
    }
  }

  // Screen coordinates for Snipping Tool floating action bar
  let snipBarPos: { left: number; top: number } | null = null;
  if (tool === 'snip' && snipRect && !isDraggingSnip) {
    const sw = snipRect.maxX - snipRect.minX;
    const sh = snipRect.maxY - snipRect.minY;
    if (sw >= 14 && sh >= 14) {
      const centerX = ((snipRect.minX + snipRect.maxX) / 2) * camera.zoom + camera.x;
      const bottomY = snipRect.maxY * camera.zoom + camera.y + 12;
      const topFallback = snipRect.minY * camera.zoom + camera.y - 58;
      const preferredTop = bottomY < viewport.height - 120 ? bottomY : topFallback;
      snipBarPos = {
        left: Math.max(175, Math.min(viewport.width - 175, centerX)),
        top: Math.max(66, Math.min(viewport.height - 118, preferredTop)),
      };
    }
  }

  const cursorClass = spacePressed || tool === 'pan'
    ? 'cursor-grab active:cursor-grabbing'
    : tool === 'eraser'
    ? 'cursor-none'
    : tool === 'text'
    ? 'cursor-text'
    : tool === 'lasso'
    ? 'cursor-default'
    : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      className="ink-canvas-surface relative h-full w-full overflow-hidden select-none"
    >
      <canvas
        ref={baseCanvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />
      <canvas
        ref={liveCanvasRef}
        className={`absolute inset-0 h-full w-full ${cursorClass}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerLeave}
        onDoubleClick={handleDoubleClick}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Contextual Floating Action Bar for Lasso Selection */}
      {selectionBarPos && (
        <div
          className="animate-modal-in absolute z-30 -translate-x-1/2"
          style={{ left: selectionBarPos.left, top: selectionBarPos.top }}
        >
          <div className="flex items-center gap-1 rounded-2xl border border-zinc-200 bg-white/95 p-1.5 shadow-lg backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/95">
            <button
              onClick={copySelection}
              title="Copy selection"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Copy className="h-4 w-4" />
            </button>
            {clipboard && (
              <button
                onClick={pasteClipboard}
                title="Paste"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <ClipboardPaste className="h-4 w-4" />
              </button>
            )}
            <button
              onClick={duplicateSelection}
              title="Duplicate"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Files className="h-4 w-4" />
            </button>
            <button
              onClick={beautifySelection}
              title="Beautify selected handwriting"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
            >
              <Sparkles className="h-4 w-4" />
            </button>
            {selectedIds.length === 1 && (() => {
              const target = page.elements.find((el) => el.id === selectedIds[0]);
              if (!target || target.type !== 'image') return null;
              return (
                <button
                  onClick={() =>
                    onSaveSnip({
                      dataUrl: target.dataUrl,
                      width: Math.round(target.width),
                      height: Math.round(target.height),
                      sourcePageTitle: page.title,
                    })
                  }
                  title="Save image to Snips library"
                  aria-label="Save image to Snips library"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                >
                  <BookmarkPlus className="h-4 w-4" />
                </button>
              );
            })()}
            <div className="relative">
              <button
                onClick={() => setShowRecolorMenu((v) => !v)}
                title="Change color"
                className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Palette className="h-4 w-4" />
              </button>
              {showRecolorMenu && (
                <div className="absolute top-11 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white p-2 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
                  {QUICK_RECOLOR_SWATCHES.map((sw) => (
                    <button
                      key={sw}
                      onClick={() => recolorSelection(sw)}
                      aria-label={`Recolor to ${sw}`}
                      className="h-6 w-6 rounded-full border border-zinc-300 transition hover:scale-110 dark:border-zinc-600"
                      style={{ backgroundColor: sw }}
                    />
                  ))}
                </div>
              )}
            </div>
            <div className="mx-0.5 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
            <button
              onClick={deleteSelection}
              title="Delete"
              className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Quiet Snip Mode Hint */}
      {tool === 'snip' && !snipRect && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-20 -translate-x-1/2 rounded-xl border border-zinc-200/90 bg-white/92 px-3.5 py-1.5 text-xs font-medium text-zinc-700 shadow-sm backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/92 dark:text-zinc-200">
          Drag over any area to snip a cutout
        </div>
      )}

      {/* Contextual Floating Action Bar for Snipping Tool */}
      {snipBarPos && snipRect && (
        <div
          className="animate-modal-in absolute z-30 -translate-x-1/2"
          style={{ left: snipBarPos.left, top: snipBarPos.top }}
        >
          <div className="flex items-center gap-1 rounded-2xl border border-zinc-200 bg-white/96 p-1.5 shadow-xl backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/96">
            {snipBusy ? (
              <div className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                Preparing cutout…
              </div>
            ) : (
              <>
                <button
                  onClick={() => void runSnipExport('copy')}
                  title="Copy cutout (paste onto any page or notebook)"
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-blue-800 px-3 text-xs font-medium text-white transition hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
                <button
                  onClick={() => void runSnipExport('save')}
                  title="Save cutout to Snips sidebar"
                  aria-label="Save cutout to Snips sidebar"
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-blue-700 transition hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Save</span>
                </button>
                <button
                  onClick={() => void runSnipExport('insert')}
                  title="Add cutout onto this page"
                  className="flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <PlusSquare className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Add</span>
                </button>
                <button
                  onClick={() => void runSnipExport('download')}
                  title="Save cutout as PNG"
                  aria-label="Save cutout as PNG"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  onClick={() => void runSnipExport('share')}
                  title="Share cutout"
                  aria-label="Share cutout"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-700 transition hover:bg-zinc-100 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Share2 className="h-4 w-4" />
                </button>
                <div className="mx-0.5 h-5 w-px bg-zinc-200 dark:bg-zinc-700" />
                <button
                  onClick={() => setSnipRect(null)}
                  title="Cancel cutout"
                  aria-label="Cancel cutout"
                  className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Inline Text Editor Overlay */}
      {editingText && (
        <div
          className="absolute z-40"
          style={{
            left: editingText.x * camera.zoom + camera.x,
            top: editingText.y * camera.zoom + camera.y,
            width: Math.max(180, editingText.width * camera.zoom),
          }}
        >
          <textarea
            ref={textInputRef}
            value={editingText.text}
            onChange={(e) =>
              setEditingText((prev) =>
                prev ? { ...prev, text: e.target.value } : prev
              )
            }
            onBlur={commitEditingText}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                commitEditingText();
              } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                commitEditingText();
              }
            }}
            placeholder="Type note…"
            rows={3}
            className="w-full resize-x rounded-lg border border-blue-600 bg-white/85 px-2 py-1 leading-[1.4] outline-none backdrop-blur-xs dark:bg-zinc-900/85"
            style={{
              color: editingText.color,
              fontSize: Math.max(12, editingText.fontSize * camera.zoom),
              fontFamily:
                editingText.fontFamily === 'serif'
                  ? "Georgia, 'Times New Roman', serif"
                  : editingText.fontFamily === 'mono'
                  ? "'JetBrains Mono', ui-monospace, monospace"
                  : "'DM Sans', system-ui, sans-serif",
            }}
          />
          <div className="mt-1 flex items-center gap-1 rounded-lg border border-zinc-200 bg-white/95 px-2 py-1 text-xs shadow-sm dark:border-zinc-700 dark:bg-zinc-900/95">
            {(['sans', 'serif', 'mono'] as const).map((ff) => (
              <button
                key={ff}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setEditingText((prev) =>
                    prev ? { ...prev, fontFamily: ff } : prev
                  )
                }
                className={`rounded px-1.5 py-0.5 capitalize transition ${
                  editingText.fontFamily === ff
                    ? 'bg-blue-800 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                {ff}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-zinc-400">
              Esc to finish
            </span>
          </div>
        </div>
      )}
    </div>
  );
});
