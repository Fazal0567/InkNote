import { getStroke } from 'perfect-freehand';
import {
  isDarkHex,
  type Bounds,
  type CanvasMode,
  type ImageElement,
  type NotebookPage,
  type PageElement,
  type PaperStyle,
  type ShapeElement,
  type StrokeElement,
  type TextElement,
} from '../types/notebook';
import { renderPdfPageToCanvas } from './pdfCache';

const imageCache = new Map<string, HTMLImageElement>();
const pendingListeners = new Map<string, Set<() => void>>();

export function getCachedImage(
  dataUrl: string,
  onLoad?: () => void
): HTMLImageElement | null {
  const existing = imageCache.get(dataUrl);
  if (existing) {
    if (existing.complete && existing.naturalWidth > 0) return existing;
    if (onLoad) {
      let set = pendingListeners.get(dataUrl);
      if (!set) {
        set = new Set();
        pendingListeners.set(dataUrl, set);
      }
      set.add(onLoad);
    }
    return null;
  }

  const img = new Image();
  if (onLoad) {
    pendingListeners.set(dataUrl, new Set([onLoad]));
  }
  img.onload = () => {
    const callbacks = pendingListeners.get(dataUrl);
    pendingListeners.delete(dataUrl);
    if (callbacks) {
      callbacks.forEach((cb) => cb());
    }
  };
  img.onerror = () => {
    pendingListeners.delete(dataUrl);
  };
  img.src = dataUrl;
  imageCache.set(dataUrl, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

export function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const existing = imageCache.get(dataUrl);
    if (existing && existing.complete && existing.naturalWidth > 0) {
      resolve(existing);
      return;
    }
    const img = new Image();
    img.onload = () => {
      imageCache.set(dataUrl, img);
      resolve(img);
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

function getSvgPathFromStroke(points: number[][], closed = true): string {
  const len = points.length;
  if (len < 2) return '';
  if (len === 2) {
    const [a, b] = points;
    return `M ${a[0].toFixed(2)} ${a[1].toFixed(2)} L ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
  }

  const d: string[] = [];
  d.push(`M ${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`);
  d.push('Q');
  for (let i = 0; i < len - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    d.push(`${p0[0].toFixed(2)} ${p0[1].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)}`);
  }
  if (closed) {
    const last = points[len - 1];
    const first = points[0];
    const mx = (last[0] + first[0]) / 2;
    const my = (last[1] + first[1]) / 2;
    d.push(`${last[0].toFixed(2)} ${last[1].toFixed(2)} ${mx.toFixed(2)} ${my.toFixed(2)} Z`);
  }
  return d.join(' ');
}

function strokePointsToInput(points: number[]): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < points.length; i += 3) {
    out.push([points[i], points[i + 1], points[i + 2]]);
  }
  return out;
}

function drawCalligraphyStroke(
  ctx: CanvasRenderingContext2D,
  el: StrokeElement
): void {
  const pts = el.points;
  // Classic 38° oblique chisel nib vector
  const nibAngle = -38 * (Math.PI / 180);
  const halfLen = Math.max(2, el.size * 0.85);
  const nx = Math.cos(nibAngle) * halfLen;
  const ny = Math.sin(nibAngle) * halfLen;

  ctx.save();
  ctx.fillStyle = el.color;
  ctx.globalAlpha = el.opacity;

  for (let i = 0; i < pts.length - 3; i += 3) {
    const x1 = pts[i];
    const y1 = pts[i + 1];
    const p1 = el.hasRealPressure ? Math.max(0.55, Math.min(1.25, pts[i + 2] * 1.35)) : 1;
    const x2 = pts[i + 3];
    const y2 = pts[i + 4];
    const p2 = el.hasRealPressure ? Math.max(0.55, Math.min(1.25, pts[i + 5] * 1.35)) : 1;

    ctx.beginPath();
    ctx.moveTo(x1 - nx * p1, y1 - ny * p1);
    ctx.lineTo(x1 + nx * p1, y1 + ny * p1);
    ctx.lineTo(x2 + nx * p2, y2 + ny * p2);
    ctx.lineTo(x2 - nx * p2, y2 - ny * p2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawDashedStroke(
  ctx: CanvasRenderingContext2D,
  el: StrokeElement
): void {
  const pts = el.points;
  ctx.save();
  ctx.strokeStyle = el.color;
  ctx.globalAlpha = el.opacity;
  ctx.lineWidth = Math.max(1.2, el.size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([Math.max(4, el.size * 2.4), Math.max(4, el.size * 2.1)]);
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let i = 3; i < pts.length - 3; i += 3) {
    const mx = (pts[i] + pts[i + 3]) * 0.5;
    const my = (pts[i + 1] + pts[i + 4]) * 0.5;
    ctx.quadraticCurveTo(pts[i], pts[i + 1], mx, my);
  }
  ctx.lineTo(pts[pts.length - 3], pts[pts.length - 2]);
  ctx.stroke();
  ctx.restore();
}

export function drawStrokeElement(
  ctx: CanvasRenderingContext2D,
  el: StrokeElement,
  paperIsDark = false
): void {
  if (el.points.length < 3) return;

  const isHighlighter = el.tool === 'highlighter';
  const isPencil = el.tool === 'pencil';
  const penStyle = el.penStyle ?? 'fountain';

  // Single tap dot
  if (el.points.length === 3) {
    ctx.save();
    ctx.globalAlpha = el.opacity;
    ctx.fillStyle = el.color;
    if (isHighlighter && !paperIsDark) {
      ctx.globalCompositeOperation = 'multiply';
    }
    ctx.beginPath();
    ctx.arc(el.points[0], el.points[1], Math.max(0.8, el.size * 0.5), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Specialized physical pen renderers
  if (!isHighlighter && !isPencil) {
    if (penStyle === 'calligraphy') {
      drawCalligraphyStroke(ctx, el);
      return;
    }
    if (penStyle === 'dashed') {
      drawDashedStroke(ctx, el);
      return;
    }
  }

  const inputPts = strokePointsToInput(el.points);

  let thinning = 0.55;
  let smoothing = 0.55;
  let streamline = 0.5;
  let startTaper = Math.min(el.size * 0.9, 10);
  let endTaper = Math.min(el.size * 1.1, 14);
  let alphaMultiplier = 1;
  let strokeSize = el.size;

  if (isHighlighter) {
    thinning = 0;
    smoothing = 0.35;
    streamline = 0.45;
    startTaper = 0;
    endTaper = 0;
  } else if (isPencil) {
    thinning = 0.32;
    smoothing = 0.4;
    streamline = 0.35;
    startTaper = Math.min(el.size * 0.9, 10);
    endTaper = Math.min(el.size * 1.1, 14);
  } else if (penStyle === 'ballpoint') {
    thinning = 0.18;
    smoothing = 0.45;
    streamline = 0.4;
    startTaper = Math.min(el.size * 0.45, 5);
    endTaper = Math.min(el.size * 0.55, 6);
    alphaMultiplier = 0.92;
  } else if (penStyle === 'gel') {
    thinning = 0.08;
    smoothing = 0.65;
    streamline = 0.6;
    startTaper = 0;
    endTaper = 0;
    strokeSize = el.size * 1.12;
  } else if (penStyle === 'brush') {
    thinning = 0.78;
    smoothing = 0.62;
    streamline = 0.55;
    startTaper = Math.min(el.size * 1.9, 22);
    endTaper = Math.min(el.size * 2.2, 26);
    strokeSize = el.size * 1.35;
  } else if (penStyle === 'fineliner') {
    thinning = 0;
    smoothing = 0.35;
    streamline = 0.4;
    startTaper = 0;
    endTaper = 0;
    strokeSize = Math.max(1, el.size * 0.85);
  }

  const outline = getStroke(inputPts, {
    size: strokeSize,
    thinning,
    smoothing,
    streamline,
    easing: (t) => t,
    start: {
      taper: startTaper,
      cap: true,
    },
    end: {
      taper: endTaper,
      cap: true,
    },
    simulatePressure:
      !el.hasRealPressure &&
      !isHighlighter &&
      penStyle !== 'fineliner' &&
      penStyle !== 'gel',
  });

  if (outline.length === 0) return;

  const pathData = getSvgPathFromStroke(outline);
  const path = new Path2D(pathData);

  ctx.save();
  ctx.fillStyle = el.color;
  if (isHighlighter) {
    ctx.globalAlpha = Math.min(0.42, el.opacity);
    ctx.globalCompositeOperation = paperIsDark ? 'screen' : 'multiply';
  } else if (isPencil) {
    ctx.globalAlpha = Math.min(0.85, el.opacity * 0.82);
  } else {
    ctx.globalAlpha = el.opacity * alphaMultiplier;
  }
  ctx.fill(path);

  // Subtle graphite grain pass for pencil strokes
  if (isPencil && el.points.length >= 6) {
    ctx.globalAlpha = Math.min(0.32, el.opacity * 0.28);
    ctx.strokeStyle = el.color;
    ctx.lineWidth = Math.max(0.6, el.size * 0.22);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([1.5, 2.2]);
    ctx.beginPath();
    ctx.moveTo(el.points[0] + 0.4, el.points[1] - 0.3);
    for (let i = 3; i < el.points.length; i += 3) {
      ctx.lineTo(el.points[i] + ((i % 2 === 0 ? 0.45 : -0.35)), el.points[i + 1] + 0.25);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPenSamplePreview(
  canvas: HTMLCanvasElement,
  penStyle: NonNullable<StrokeElement['penStyle']>,
  color: string,
  size: number,
  opacity: number,
  isDark = false
): void {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = 264;
  const h = 44;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // Smooth calligraphic wave sample
  const pts: number[] = [];
  const count = 34;
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const x = 18 + t * (w - 36);
    const y = h / 2 + Math.sin(t * Math.PI * 2.4) * 10;
    const p = 0.25 + 0.65 * Math.sin(t * Math.PI);
    pts.push(x, y, p);
  }

  drawStrokeElement(
    ctx,
    {
      id: 'preview',
      type: 'stroke',
      tool: 'pen',
      penStyle,
      color,
      size: Math.max(1.2, Math.min(14, size)),
      opacity,
      points: pts,
      hasRealPressure: true,
    },
    isDark
  );
  ctx.restore();
}

export function drawShapeElement(
  ctx: CanvasRenderingContext2D,
  el: ShapeElement
): void {
  const { x1, y1, x2, y2, shape } = el;
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const w = Math.abs(x2 - x1);
  const h = Math.abs(y2 - y1);
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;

  ctx.save();
  ctx.strokeStyle = el.color;
  ctx.lineWidth = el.size;
  ctx.globalAlpha = el.opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (el.fillColor) {
    ctx.fillStyle = el.fillColor;
  }

  ctx.beginPath();
  if (shape === 'rectangle') {
    const r = Math.min(8, w * 0.12, h * 0.12);
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(minX, minY, w, h, r);
    } else {
      ctx.rect(minX, minY, w, h);
    }
  } else if (shape === 'ellipse') {
    ctx.ellipse(cx, cy, Math.max(1, w / 2), Math.max(1, h / 2), 0, 0, Math.PI * 2);
  } else if (shape === 'line') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  } else if (shape === 'arrow') {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const headLen = Math.max(12, el.size * 4.5);
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - Math.PI / 6.5),
      y2 - headLen * Math.sin(angle - Math.PI / 6.5)
    );
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + Math.PI / 6.5),
      y2 - headLen * Math.sin(angle + Math.PI / 6.5)
    );
  } else if (shape === 'triangle') {
    ctx.moveTo(cx, minY);
    ctx.lineTo(minX + w, minY + h);
    ctx.lineTo(minX, minY + h);
    ctx.closePath();
  } else if (shape === 'diamond') {
    ctx.moveTo(cx, minY);
    ctx.lineTo(minX + w, cy);
    ctx.lineTo(cx, minY + h);
    ctx.lineTo(minX, cy);
    ctx.closePath();
  } else if (shape === 'star') {
    const outerR = Math.max(4, Math.min(w, h) / 2);
    const innerR = outerR * 0.44;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  if (el.fillColor && shape !== 'line' && shape !== 'arrow') {
    ctx.fill();
  }
  ctx.stroke();
  ctx.restore();
}

function getFontCss(family: TextElement['fontFamily'], size: number): string {
  if (family === 'serif') return `${size}px Georgia, 'Times New Roman', serif`;
  if (family === 'mono') return `${size}px 'JetBrains Mono', ui-monospace, monospace`;
  return `${size}px 'DM Sans', system-ui, -apple-system, sans-serif`;
}

export function drawTextElement(
  ctx: CanvasRenderingContext2D,
  el: TextElement
): void {
  if (!el.text) return;
  ctx.save();
  ctx.fillStyle = el.color;
  ctx.font = getFontCss(el.fontFamily, el.fontSize);
  ctx.textBaseline = 'top';

  const lineHeight = el.fontSize * 1.4;
  const maxW = Math.max(40, el.width);
  const paragraphs = el.text.split('\n');
  let cursorY = el.y;

  for (const para of paragraphs) {
    if (para.length === 0) {
      cursorY += lineHeight;
      continue;
    }
    const words = para.split(' ');
    let line = '';
    for (let i = 0; i < words.length; i++) {
      const test = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, el.x, cursorY);
        line = words[i];
        cursorY += lineHeight;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, el.x, cursorY);
      cursorY += lineHeight;
    }
  }
  ctx.restore();
}

export function drawImageElement(
  ctx: CanvasRenderingContext2D,
  el: ImageElement,
  onImageLoad?: () => void
): void {
  const img = getCachedImage(el.dataUrl, onImageLoad);
  ctx.save();
  ctx.globalAlpha = el.opacity;
  if (img) {
    ctx.drawImage(img, el.x, el.y, el.width, el.height);
  } else {
    ctx.fillStyle = 'rgba(113,113,122,0.14)';
    ctx.fillRect(el.x, el.y, el.width, el.height);
  }
  ctx.restore();
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  el: PageElement,
  paperIsDark: boolean,
  onImageLoad?: () => void
): void {
  if (el.type === 'stroke') {
    drawStrokeElement(ctx, el, paperIsDark);
  } else if (el.type === 'shape') {
    drawShapeElement(ctx, el);
  } else if (el.type === 'text') {
    drawTextElement(ctx, el);
  } else {
    drawImageElement(ctx, el, onImageLoad);
  }
}

export function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  style: PaperStyle,
  paperColor: string,
  canvasMode: CanvasMode,
  x: number,
  y: number,
  width: number,
  height: number
): void {
  const dark = isDarkHex(paperColor);
  ctx.save();
  ctx.fillStyle = paperColor;
  ctx.fillRect(x, y, width, height);

  if (style === 'blank') {
    ctx.restore();
    return;
  }

  const lineColor = dark ? 'rgba(226, 232, 240, 0.13)' : 'rgba(15, 23, 42, 0.1)';
  const majorColor = dark ? 'rgba(226, 232, 240, 0.22)' : 'rgba(15, 23, 42, 0.17)';
  const marginColor = dark ? 'rgba(248, 113, 113, 0.24)' : 'rgba(220, 38, 38, 0.22)';
  const dotColor = dark ? 'rgba(226, 232, 240, 0.22)' : 'rgba(30, 41, 59, 0.2)';

  if (style === 'ruled') {
    const spacing = 36;
    const startY = canvasMode === 'paged' ? Math.max(y + 84, Math.ceil(y / spacing) * spacing) : Math.ceil(y / spacing) * spacing;
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let ly = startY; ly < y + height - (canvasMode === 'paged' ? 28 : 0); ly += spacing) {
      ctx.moveTo(x, ly + 0.5);
      ctx.lineTo(x + width, ly + 0.5);
    }
    ctx.stroke();

    if (canvasMode === 'paged') {
      // Subtle top header double line + left vertical margin line
      ctx.strokeStyle = majorColor;
      ctx.beginPath();
      ctx.moveTo(x, y + 60.5);
      ctx.lineTo(x + width, y + 60.5);
      ctx.stroke();

      ctx.strokeStyle = marginColor;
      ctx.beginPath();
      ctx.moveTo(x + 74.5, y);
      ctx.lineTo(x + 74.5, y + height);
      ctx.stroke();
    }
  } else if (style === 'grid') {
    const spacing = 28;
    const startX = Math.floor(x / spacing) * spacing;
    const startY = Math.floor(y / spacing) * spacing;
    ctx.lineWidth = 1;

    ctx.strokeStyle = lineColor;
    ctx.beginPath();
    for (let gx = startX; gx <= x + width; gx += spacing) {
      if (Math.round(gx / spacing) % 4 === 0) continue;
      ctx.moveTo(gx + 0.5, y);
      ctx.lineTo(gx + 0.5, y + height);
    }
    for (let gy = startY; gy <= y + height; gy += spacing) {
      if (Math.round(gy / spacing) % 4 === 0) continue;
      ctx.moveTo(x, gy + 0.5);
      ctx.lineTo(x + width, gy + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = majorColor;
    ctx.beginPath();
    for (let gx = startX; gx <= x + width; gx += spacing) {
      if (Math.round(gx / spacing) % 4 !== 0) continue;
      ctx.moveTo(gx + 0.5, y);
      ctx.lineTo(gx + 0.5, y + height);
    }
    for (let gy = startY; gy <= y + height; gy += spacing) {
      if (Math.round(gy / spacing) % 4 !== 0) continue;
      ctx.moveTo(x, gy + 0.5);
      ctx.lineTo(x + width, gy + 0.5);
    }
    ctx.stroke();
  } else if (style === 'dotted') {
    const spacing = 28;
    const startX = Math.ceil(x / spacing) * spacing;
    const startY = Math.ceil(y / spacing) * spacing;
    ctx.fillStyle = dotColor;
    const radius = 1.4;
    for (let gx = startX; gx <= x + width; gx += spacing) {
      for (let gy = startY; gy <= y + height; gy += spacing) {
        ctx.beginPath();
        ctx.arc(gx, gy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

export async function renderPageToCanvas(
  page: NotebookPage,
  scale = 1,
  targetCanvas?: HTMLCanvasElement
): Promise<HTMLCanvasElement> {
  const w = Math.max(1, Math.round(page.width * scale));
  const h = Math.max(1, Math.round(page.height * scale));
  const canvas = targetCanvas ?? document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.scale(scale, scale);

  drawPaperBackground(
    ctx,
    page.paperStyle,
    page.paperColor,
    page.canvasMode,
    0,
    0,
    page.width,
    page.height
  );

  if (page.pdfSource) {
    const tier = scale <= 0.45 ? 'thumb' : 'full';
    const pdfCanvas = await renderPdfPageToCanvas(
      page.pdfSource.assetId,
      page.pdfSource.pageNumber,
      tier
    ).catch(() => null);
    if (pdfCanvas) {
      ctx.drawImage(pdfCanvas, 0, 0, page.width, page.height);
    }
  } else if (page.backgroundImage) {
    const bgImg = await loadImageElement(page.backgroundImage).catch(() => null);
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, page.width, page.height);
    }
  }

  // Preload all image elements before drawing for crisp PDF/PNG exports
  const imgUrls = page.elements
    .filter((el): el is ImageElement => el.type === 'image')
    .map((el) => el.dataUrl);
  await Promise.all(imgUrls.map((u) => loadImageElement(u).catch(() => null)));

  const dark = isDarkHex(page.paperColor);
  for (const el of page.elements) {
    drawElement(ctx, el, dark);
  }
  ctx.restore();
  return canvas;
}

export async function cropPageRegionToCanvas(
  page: NotebookPage,
  bounds: Bounds,
  preferredScale = 2
): Promise<HTMLCanvasElement> {
  const cropW = Math.max(8, bounds.maxX - bounds.minX);
  const cropH = Math.max(8, bounds.maxY - bounds.minY);

  // Keep output sharp while capping max dimension so pasted cutouts stay compact in IndexedDB
  const maxOutputDim = 1600;
  const maxSide = Math.max(cropW, cropH);
  const scale = Math.min(preferredScale, Math.max(0.5, maxOutputDim / maxSide));

  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-bounds.minX, -bounds.minY);

  // Draw paper background across the cropped region
  drawPaperBackground(
    ctx,
    page.paperStyle,
    page.paperColor,
    page.canvasMode,
    bounds.minX,
    bounds.minY,
    cropW,
    cropH
  );

  // Draw locked PDF page or legacy background image underneath annotations
  if (page.pdfSource) {
    const pdfCanvas = await renderPdfPageToCanvas(
      page.pdfSource.assetId,
      page.pdfSource.pageNumber,
      'full'
    ).catch(() => null);
    if (pdfCanvas) {
      ctx.drawImage(pdfCanvas, 0, 0, page.width, page.height);
    }
  } else if (page.backgroundImage) {
    const bgImg = await loadImageElement(page.backgroundImage).catch(() => null);
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, page.width, page.height);
    }
  }

  // Preload image elements before drawing annotations
  const imgUrls = page.elements
    .filter((el): el is ImageElement => el.type === 'image')
    .map((el) => el.dataUrl);
  await Promise.all(imgUrls.map((u) => loadImageElement(u).catch(() => null)));

  const dark = isDarkHex(page.paperColor);
  for (const el of page.elements) {
    drawElement(ctx, el, dark);
  }

  ctx.restore();
  return canvas;
}
