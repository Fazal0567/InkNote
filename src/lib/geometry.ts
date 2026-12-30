import type {
  Bounds,
  ImageElement,
  PageElement,
  ShapeElement,
  StrokeElement,
  TextElement,
} from '../types/notebook';

export function getElementBounds(el: PageElement): Bounds {
  if (el.type === 'stroke') {
    const pts = el.points;
    if (pts.length < 3) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i];
      const y = pts[i + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    const pad = Math.max(4, el.size * 0.6);
    return {
      minX: minX - pad,
      minY: minY - pad,
      maxX: maxX + pad,
      maxY: maxY + pad,
    };
  }

  if (el.type === 'shape') {
    const pad = Math.max(4, el.size);
    return {
      minX: Math.min(el.x1, el.x2) - pad,
      minY: Math.min(el.y1, el.y2) - pad,
      maxX: Math.max(el.x1, el.x2) + pad,
      maxY: Math.max(el.y1, el.y2) + pad,
    };
  }

  if (el.type === 'text') {
    const lines = Math.max(1, el.text.split('\n').length);
    const approxHeight = lines * el.fontSize * 1.4 + 12;
    return {
      minX: el.x,
      minY: el.y,
      maxX: el.x + Math.max(60, el.width),
      maxY: el.y + approxHeight,
    };
  }

  return {
    minX: el.x,
    minY: el.y,
    maxX: el.x + el.width,
    maxY: el.y + el.height,
  };
}

export function getCombinedBounds(elements: PageElement[]): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = getElementBounds(el);
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

export function distPointToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointInPolygon(
  x: number,
  y: number,
  polygon: { x: number; y: number }[]
): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isElementInLasso(
  el: PageElement,
  polygon: { x: number; y: number }[]
): boolean {
  if (polygon.length < 3) return false;

  if (el.type === 'stroke') {
    const pts = el.points;
    let insideCount = 0;
    const total = Math.max(1, Math.floor(pts.length / 3));
    const step = Math.max(1, Math.floor(total / 24));
    let sampled = 0;
    for (let i = 0; i < pts.length; i += 3 * step) {
      sampled++;
      if (pointInPolygon(pts[i], pts[i + 1], polygon)) {
        insideCount++;
      }
    }
    return insideCount > 0 && insideCount / Math.max(1, sampled) >= 0.35;
  }

  const b = getElementBounds(el);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  if (pointInPolygon(cx, cy, polygon)) return true;

  const corners = [
    { x: b.minX, y: b.minY },
    { x: b.maxX, y: b.minY },
    { x: b.maxX, y: b.maxY },
    { x: b.minX, y: b.maxY },
  ];
  return corners.filter((c) => pointInPolygon(c.x, c.y, polygon)).length >= 2;
}

export function hitTestElement(
  el: PageElement,
  x: number,
  y: number,
  radius: number
): boolean {
  const b = getElementBounds(el);
  if (
    x < b.minX - radius ||
    x > b.maxX + radius ||
    y < b.minY - radius ||
    y > b.maxY + radius
  ) {
    return false;
  }

  if (el.type === 'stroke') {
    const pts = el.points;
    const threshold = radius + el.size * 0.55;
    if (pts.length === 3) {
      return Math.hypot(x - pts[0], y - pts[1]) <= threshold;
    }
    for (let i = 0; i < pts.length - 3; i += 3) {
      if (
        distPointToSegment(x, y, pts[i], pts[i + 1], pts[i + 3], pts[i + 4]) <=
        threshold
      ) {
        return true;
      }
    }
    return false;
  }

  if (el.type === 'shape') {
    const threshold = radius + Math.max(6, el.size);
    if (el.shape === 'line' || el.shape === 'arrow') {
      return distPointToSegment(x, y, el.x1, el.y1, el.x2, el.y2) <= threshold;
    }
    if (el.shape === 'ellipse') {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      const rx = Math.max(1, Math.abs(el.x2 - el.x1) / 2);
      const ry = Math.max(1, Math.abs(el.y2 - el.y1) / 2);
      const norm = Math.hypot((x - cx) / rx, (y - cy) / ry);
      return Math.abs(norm - 1) <= Math.max(0.18, threshold / Math.min(rx, ry));
    }
    const minX = Math.min(el.x1, el.x2);
    const maxX = Math.max(el.x1, el.x2);
    const minY = Math.min(el.y1, el.y2);
    const maxY = Math.max(el.y1, el.y2);
    const nearLeft = Math.abs(x - minX) <= threshold && y >= minY - threshold && y <= maxY + threshold;
    const nearRight = Math.abs(x - maxX) <= threshold && y >= minY - threshold && y <= maxY + threshold;
    const nearTop = Math.abs(y - minY) <= threshold && x >= minX - threshold && x <= maxX + threshold;
    const nearBottom = Math.abs(y - maxY) <= threshold && x >= minX - threshold && x <= maxX + threshold;
    return nearLeft || nearRight || nearTop || nearBottom;
  }

  return x >= b.minX - radius && x <= b.maxX + radius && y >= b.minY - radius && y <= b.maxY + radius;
}

/**
 * Splits a vector stroke where an eraser circle intersects its points, preserving
 * remaining pieces as editable vector strokes.
 */
export function splitStrokeByEraser(
  stroke: StrokeElement,
  ex: number,
  ey: number,
  radius: number,
  makeId: () => string
): StrokeElement[] {
  const pts = stroke.points;
  const hitR = radius + stroke.size * 0.4;
  const segments: number[][] = [];
  let current: number[] = [];

  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i];
    const y = pts[i + 1];
    const p = pts[i + 2];
    const isHit = Math.hypot(x - ex, y - ey) <= hitR;
    if (isHit) {
      if (current.length >= 6) {
        segments.push(current);
      }
      current = [];
    } else {
      current.push(x, y, p);
    }
  }
  if (current.length >= 6) {
    segments.push(current);
  }

  if (segments.length === 0) return [];
  return segments.map((seg, idx) => ({
    ...stroke,
    id: idx === 0 ? stroke.id : makeId(),
    points: seg,
  }));
}

export function translateElement(el: PageElement, dx: number, dy: number): PageElement {
  if (el.type === 'stroke') {
    const pts = new Array<number>(el.points.length);
    for (let i = 0; i < el.points.length; i += 3) {
      pts[i] = el.points[i] + dx;
      pts[i + 1] = el.points[i + 1] + dy;
      pts[i + 2] = el.points[i + 2];
    }
    return { ...el, points: pts } satisfies StrokeElement;
  }
  if (el.type === 'shape') {
    return {
      ...el,
      x1: el.x1 + dx,
      y1: el.y1 + dy,
      x2: el.x2 + dx,
      y2: el.y2 + dy,
    } satisfies ShapeElement;
  }
  if (el.type === 'text') {
    return { ...el, x: el.x + dx, y: el.y + dy } satisfies TextElement;
  }
  return { ...el, x: el.x + dx, y: el.y + dy } satisfies ImageElement;
}

export function scaleElement(
  el: PageElement,
  originX: number,
  originY: number,
  scaleX: number,
  scaleY: number
): PageElement {
  const avgScale = (Math.abs(scaleX) + Math.abs(scaleY)) / 2;
  if (el.type === 'stroke') {
    const pts = new Array<number>(el.points.length);
    for (let i = 0; i < el.points.length; i += 3) {
      pts[i] = originX + (el.points[i] - originX) * scaleX;
      pts[i + 1] = originY + (el.points[i + 1] - originY) * scaleY;
      pts[i + 2] = el.points[i + 2];
    }
    return {
      ...el,
      points: pts,
      size: Math.max(0.8, el.size * avgScale),
    } satisfies StrokeElement;
  }
  if (el.type === 'shape') {
    return {
      ...el,
      x1: originX + (el.x1 - originX) * scaleX,
      y1: originY + (el.y1 - originY) * scaleY,
      x2: originX + (el.x2 - originX) * scaleX,
      y2: originY + (el.y2 - originY) * scaleY,
      size: Math.max(1, el.size * avgScale),
    } satisfies ShapeElement;
  }
  if (el.type === 'text') {
    return {
      ...el,
      x: originX + (el.x - originX) * scaleX,
      y: originY + (el.y - originY) * scaleY,
      width: Math.max(60, el.width * Math.abs(scaleX)),
      fontSize: Math.max(10, Math.min(96, Math.round(el.fontSize * avgScale))),
    } satisfies TextElement;
  }
  return {
    ...el,
    x: originX + (el.x - originX) * scaleX,
    y: originY + (el.y - originY) * scaleY,
    width: Math.max(24, el.width * Math.abs(scaleX)),
    height: Math.max(24, el.height * Math.abs(scaleY)),
  } satisfies ImageElement;
}

export function cloneElementsWithNewIds(
  elements: PageElement[],
  makeId: () => string,
  offsetX = 0,
  offsetY = 0
): PageElement[] {
  return elements.map((el) => {
    const moved = offsetX !== 0 || offsetY !== 0 ? translateElement(el, offsetX, offsetY) : el;
    if (moved.type === 'stroke') {
      return { ...moved, id: makeId(), points: [...moved.points] };
    }
    return { ...moved, id: makeId() };
  });
}

export function isPointInBounds(x: number, y: number, b: Bounds, pad = 0): boolean {
  return (
    x >= b.minX - pad &&
    x <= b.maxX + pad &&
    y >= b.minY - pad &&
    y <= b.maxY + pad
  );
}
