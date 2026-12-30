import type { BeautifyLevel, StrokeElement } from '../types/notebook';

interface Point3 {
  x: number;
  y: number;
  p: number;
}

function unpackPoints(flat: number[]): Point3[] {
  const out: Point3[] = [];
  for (let i = 0; i < flat.length; i += 3) {
    out.push({ x: flat[i], y: flat[i + 1], p: flat[i + 2] });
  }
  return out;
}

function packPoints(pts: Point3[]): number[] {
  const out: number[] = [];
  for (const pt of pts) {
    out.push(pt.x, pt.y, pt.p);
  }
  return out;
}

/**
 * Remove ultra-close jitter points while always preserving start and end.
 */
function deduplicateJitter(pts: Point3[], minDist: number): Point3[] {
  if (pts.length <= 2) return pts;
  const out: Point3[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = out[out.length - 1];
    if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) >= minDist) {
      out.push(pts[i]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Detect intentional sharp corners so letters like A, M, W, Z, 7 remain crisp.
 */
function findCornerFlags(pts: Point3[], cosThreshold = -0.35): boolean[] {
  const flags = new Array<boolean>(pts.length).fill(false);
  if (pts.length < 3) return flags;
  flags[0] = true;
  flags[pts.length - 1] = true;

  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const v1x = b.x - a.x;
    const v1y = b.y - a.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-3 || len2 < 1e-3) continue;
    const cosAngle = (v1x * v2x + v1y * v2y) / (len1 * len2);
    // Sharp bend when cosAngle falls below threshold (~110 deg or sharper)
    if (cosAngle < cosThreshold) {
      flags[i] = true;
    }
  }
  return flags;
}

/**
 * Smooth spatial coordinates and stylus pressure while keeping corners anchored.
 */
function smoothPass(pts: Point3[], corners: boolean[], weight: number): Point3[] {
  if (pts.length < 3) return pts;
  const out: Point3[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const curr = pts[i];
    if (corners[i]) {
      out.push({ ...curr });
      continue;
    }
    const prev = pts[i - 1];
    const next = pts[i + 1];
    const avgX = (prev.x + curr.x * 2 + next.x) * 0.25;
    const avgY = (prev.y + curr.y * 2 + next.y) * 0.25;
    const avgP = (prev.p + curr.p * 2 + next.p) * 0.25;
    out.push({
      x: curr.x + (avgX - curr.x) * weight,
      y: curr.y + (avgY - curr.y) * weight,
      p: curr.p + (avgP - curr.p) * Math.min(1, weight + 0.15),
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Gentle corner-preserving Chaikin subdivision for silky pen curves on Strong mode.
 */
function refineCurves(pts: Point3[], corners: boolean[]): Point3[] {
  if (pts.length < 3 || pts.length > 180) return pts;
  const out: Point3[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (corners[i] || corners[i + 1]) {
      out.push({ x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5, p: (a.p + b.p) * 0.5 });
      if (i + 1 < pts.length - 1) out.push(b);
      continue;
    }
    out.push({
      x: a.x * 0.75 + b.x * 0.25,
      y: a.y * 0.75 + b.y * 0.25,
      p: a.p * 0.75 + b.p * 0.25,
    });
    out.push({
      x: a.x * 0.25 + b.x * 0.75,
      y: a.y * 0.25 + b.y * 0.75,
      p: a.p * 0.25 + b.p * 0.75,
    });
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Snap nearly-straight underlines, dividers, or strokes into clean lines.
 */
function tryStraightenLine(pts: Point3[], strokeSize: number): Point3[] | null {
  if (pts.length < 3) return null;
  const start = pts[0];
  const end = pts[pts.length - 1];
  const chordDist = Math.hypot(end.x - start.x, end.y - start.y);
  if (chordDist < 32) return null;

  let pathLen = 0;
  let maxDev = 0;
  let sumP = pts[0].p;
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  for (let i = 1; i < pts.length; i++) {
    pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    sumP += pts[i].p;
    // Perpendicular distance from point to chord line
    const area2 = Math.abs(dy * pts[i].x - dx * pts[i].y + end.x * start.y - end.y * start.x);
    const dev = area2 / chordDist;
    if (dev > maxDev) maxDev = dev;
  }

  const ratio = pathLen / chordDist;
  const maxAllowedDev = Math.max(4.5, strokeSize * 1.45, chordDist * 0.032);
  if (ratio > 1.075 || maxDev > maxAllowedDev) {
    return null;
  }

  // Gently level almost-horizontal or almost-vertical lines within ~5 degrees
  let x2 = end.x;
  let y2 = end.y;
  const angle = Math.abs(Math.atan2(y2 - start.y, x2 - start.x) * (180 / Math.PI));
  if (angle < 5 || angle > 175) {
    y2 = start.y;
  } else if (Math.abs(angle - 90) < 5) {
    x2 = start.x;
  }

  const avgP = Math.max(0.25, Math.min(0.85, sumP / pts.length));
  const steps = Math.max(4, Math.min(20, Math.round(chordDist / 28)));
  const clean: Point3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    clean.push({
      x: start.x + (x2 - start.x) * t,
      y: start.y + (y2 - start.y) * t,
      p: avgP,
    });
  }
  return clean;
}

export function beautifyStroke(
  stroke: StrokeElement,
  level: BeautifyLevel,
  autoStraighten = true
): StrokeElement {
  if (stroke.points.length < 9) return stroke;

  let pts = unpackPoints(stroke.points);

  if (autoStraighten) {
    const straightened = tryStraightenLine(pts, stroke.size);
    if (straightened) {
      return {
        ...stroke,
        points: packPoints(straightened),
        hasRealPressure: stroke.hasRealPressure,
      };
    }
  }

  if (level === 'off') return stroke;

  // Highlighters benefit from light wobble removal without distorting text coverage
  if (stroke.tool === 'highlighter') {
    const clean = deduplicateJitter(pts, 2.2);
    const corners = findCornerFlags(clean, -0.4);
    const smoothed = smoothPass(clean, corners, 0.45);
    return { ...stroke, points: packPoints(smoothed) };
  }

  const minDist = level === 'strong' ? 2.4 : level === 'medium' ? 1.8 : 1.2;
  pts = deduplicateJitter(pts, minDist);
  const corners = findCornerFlags(
    pts,
    level === 'strong' ? -0.25 : level === 'medium' ? -0.35 : -0.45
  );

  const passes = level === 'strong' ? 3 : level === 'medium' ? 2 : 1;
  const weight = level === 'strong' ? 0.68 : level === 'medium' ? 0.54 : 0.36;

  for (let p = 0; p < passes; p++) {
    pts = smoothPass(pts, corners, weight);
  }

  if (level === 'strong') {
    pts = refineCurves(pts, corners);
  }

  return {
    ...stroke,
    points: packPoints(pts),
  };
}
