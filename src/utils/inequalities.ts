import {
  InequalityOperator,
  InequalityShadeMode,
  TikzAxes,
  TikzInequality,
  TikzSceneState,
} from '../types/tikz';
import { round2 } from './geometry';
import { createDefaultTikzAxes, ensureOxyAxesInState } from './functionPlot';

export type Pt = { x: number; y: number };

const EPS = 1e-9;

/** Evaluate ax + by + c */
export function evalIneq(a: number, b: number, c: number, x: number, y: number): number {
  return a * x + b * y + c;
}

/** Does (x,y) satisfy the inequality? */
export function pointSatisfies(
  ineq: Pick<TikzInequality, 'a' | 'b' | 'c' | 'operator'>,
  x: number,
  y: number
): boolean {
  const v = evalIneq(ineq.a, ineq.b, ineq.c, x, y);
  switch (ineq.operator) {
    case '>=':
      return v >= -EPS;
    case '<=':
      return v <= EPS;
    case '>':
      return v > EPS;
    case '<':
      return v < -EPS;
    default:
      return false;
  }
}

/** Normalize so max(|a|,|b|,|c|) ≈ scale, keep orientation */
export function normalizeCoeff(a: number, b: number, c: number, scale = 1): { a: number; b: number; c: number } {
  const m = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (m < EPS) return { a: 0, b: 0, c: 0 };
  const k = scale / m;
  return { a: round2(a * k), b: round2(b * k), c: round2(c * k) };
}

/** Line through two points → ax+by+c=0 */
export function lineFromTwoPoints(p1: Pt, p2: Pt): { a: number; b: number; c: number } {
  const a = p1.y - p2.y;
  const b = p2.x - p1.x;
  const c = p1.x * p2.y - p2.x * p1.y;
  return normalizeCoeff(a, b, c, 1);
}

/** Clip ax+by+c=0 to axis box; return up to 2 endpoints of the visible segment */
export function clipLineToBox(
  a: number,
  b: number,
  c: number,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number
): Pt[] {
  const pts: Pt[] = [];
  const add = (x: number, y: number) => {
    if (x < xMin - EPS || x > xMax + EPS || y < yMin - EPS || y > yMax + EPS) return;
    if (pts.some((p) => Math.abs(p.x - x) < 1e-6 && Math.abs(p.y - y) < 1e-6)) return;
    pts.push({ x: round2(x), y: round2(y) });
  };

  // Intersect with vertical edges x = xMin / xMax
  if (Math.abs(b) > EPS) {
    add(xMin, (-c - a * xMin) / b);
    add(xMax, (-c - a * xMax) / b);
  }
  // Horizontal edges y = yMin / yMax
  if (Math.abs(a) > EPS) {
    add((-c - b * yMin) / a, yMin);
    add((-c - b * yMax) / a, yMax);
  }

  if (pts.length <= 2) return pts;
  // Keep the two farthest points (stable segment ends)
  let bestI = 0;
  let bestJ = 1;
  let bestD = -1;
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const d = (pts[i].x - pts[j].x) ** 2 + (pts[i].y - pts[j].y) ** 2;
      if (d > bestD) {
        bestD = d;
        bestI = i;
        bestJ = j;
      }
    }
  }
  return [pts[bestI], pts[bestJ]];
}

/** Default handles: 20% and 80% along clipped boundary segment */
export function defaultHandles(
  ineq: Pick<TikzInequality, 'a' | 'b' | 'c' | 'handle1' | 'handle2'>,
  ax: { xMin: number; xMax: number; yMin: number; yMax: number }
): [Pt, Pt] {
  if (ineq.handle1 && ineq.handle2) {
    return [ineq.handle1, ineq.handle2];
  }
  const ends = clipLineToBox(ineq.a, ineq.b, ineq.c, ax.xMin, ax.xMax, ax.yMin, ax.yMax);
  if (ends.length >= 2) {
    const p0 = ends[0];
    const p1 = ends[1];
    const lerp = (t: number): Pt => ({
      x: round2(p0.x + (p1.x - p0.x) * t),
      y: round2(p0.y + (p1.y - p0.y) * t),
    });
    return [lerp(0.2), lerp(0.8)];
  }
  // Degenerate: vertical-ish fallback
  const midX = (ax.xMin + ax.xMax) / 2;
  const midY = (ax.yMin + ax.yMax) / 2;
  if (Math.abs(ineq.b) > EPS) {
    return [
      { x: midX - 1, y: round2((-ineq.c - ineq.a * (midX - 1)) / ineq.b) },
      { x: midX + 1, y: round2((-ineq.c - ineq.a * (midX + 1)) / ineq.b) },
    ];
  }
  if (Math.abs(ineq.a) > EPS) {
    const x0 = round2(-ineq.c / ineq.a);
    return [
      { x: x0, y: midY - 1 },
      { x: x0, y: midY + 1 },
    ];
  }
  return [
    { x: ax.xMin, y: midY },
    { x: ax.xMax, y: midY },
  ];
}

/**
 * Split axis box by the line into two polygons; return the polygon that should be shaded
 * according to shadeMode (exclude = non-solution, include = solution).
 */
export function shadePolygonForInequality(
  ineq: Pick<TikzInequality, 'a' | 'b' | 'c' | 'operator' | 'shadeMode'>,
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number
): Pt[] {
  const corners: Pt[] = [
    { x: xMin, y: yMin },
    { x: xMax, y: yMin },
    { x: xMax, y: yMax },
    { x: xMin, y: yMax },
  ];
  const ends = clipLineToBox(ineq.a, ineq.b, ineq.c, xMin, xMax, yMin, yMax);

  // Collect vertices of one half-plane polygon: walk boundary, insert line intersections
  const wantSolution = ineq.shadeMode === 'include';
  const keep = (x: number, y: number) => {
    const sat = pointSatisfies(ineq, x, y);
    return wantSolution ? sat : !sat;
  };

  // Sutherland-style: for each edge of the box, keep points that belong to the shaded side
  // and add intersection points when edge crosses the line.
  const result: Pt[] = [];
  for (let i = 0; i < 4; i++) {
    const cur = corners[i];
    const next = corners[(i + 1) % 4];
    const curIn = keep(cur.x, cur.y);
    const nextIn = keep(next.x, next.y);
    if (curIn) result.push(cur);
    if (curIn !== nextIn) {
      // Edge crosses the boundary line: find intersection
      const inter = segmentLineIntersection(cur, next, ineq.a, ineq.b, ineq.c);
      if (inter) result.push(inter);
    }
  }

  // Deduplicate consecutive
  const cleaned: Pt[] = [];
  for (const p of result) {
    const last = cleaned[cleaned.length - 1];
    if (last && Math.abs(last.x - p.x) < 1e-6 && Math.abs(last.y - p.y) < 1e-6) continue;
    cleaned.push(p);
  }
  if (
    cleaned.length > 1 &&
    Math.abs(cleaned[0].x - cleaned[cleaned.length - 1].x) < 1e-6 &&
    Math.abs(cleaned[0].y - cleaned[cleaned.length - 1].y) < 1e-6
  ) {
    cleaned.pop();
  }

  // Fallback if empty but line cuts box: use ends + corners on the right side
  if (cleaned.length < 3 && ends.length >= 2) {
    const poly: Pt[] = [...ends];
    for (const c of corners) {
      if (keep(c.x, c.y)) poly.push(c);
    }
    return orderConvex(poly);
  }

  return cleaned.length >= 3 ? cleaned : [];
}

function segmentLineIntersection(p1: Pt, p2: Pt, a: number, b: number, c: number): Pt | null {
  const v1 = a * p1.x + b * p1.y + c;
  const v2 = a * p2.x + b * p2.y + c;
  if (Math.abs(v1 - v2) < EPS) return null;
  const t = v1 / (v1 - v2);
  if (t < -EPS || t > 1 + EPS) return null;
  return {
    x: round2(p1.x + (p2.x - p1.x) * t),
    y: round2(p1.y + (p2.y - p1.y) * t),
  };
}

function orderConvex(pts: Pt[]): Pt[] {
  if (pts.length < 3) return pts;
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return [...pts].sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
}

export function operatorIsStrict(op: InequalityOperator): boolean {
  return op === '>' || op === '<';
}

export function formatInequalityLabel(ineq: TikzInequality): string {
  if (ineq.label?.trim()) return ineq.label.trim();
  const parts: string[] = [];
  if (Math.abs(ineq.a) > EPS) {
    const coef = Math.abs(ineq.a) === 1 ? (ineq.a < 0 ? '-' : '') : String(round2(ineq.a));
    parts.push(`${coef}x`);
  }
  if (Math.abs(ineq.b) > EPS) {
    const absB = Math.abs(ineq.b);
    const coef = absB === 1 ? '' : String(round2(absB));
    const sign = ineq.b < 0 ? '-' : parts.length ? '+' : '';
    parts.push(`${sign}${coef}y`);
  }
  if (Math.abs(ineq.c) > EPS || parts.length === 0) {
    const sign = ineq.c < 0 ? '-' : parts.length ? '+' : '';
    parts.push(`${sign}${round2(Math.abs(ineq.c))}`);
  }
  const left = parts.join('').replace(/\+-/g, '-').replace(/^\+/, '') || '0';
  return `${left} ${ineq.operator} 0`;
}

export function createInequality(
  partial?: Partial<TikzInequality>
): TikzInequality {
  return {
    id: partial?.id ?? `ineq_${Date.now()}`,
    a: partial?.a ?? 1,
    b: partial?.b ?? 1,
    c: partial?.c ?? -4,
    operator: partial?.operator ?? '<=',
    shadeMode: partial?.shadeMode ?? 'exclude',
    color: partial?.color ?? '#2563eb',
    fillStyle: partial?.fillStyle ?? 'hatch_ne',
    opacity: partial?.opacity,
    axesId: partial?.axesId,
    handle1: partial?.handle1,
    handle2: partial?.handle2,
    label: partial?.label,
    labelVisible: partial?.labelVisible !== false,
    hidden: partial?.hidden,
  };
}

/** TikZ fill/pattern options for inequality shaded regions */
export function inequalityFillTikzOpts(
  fillStyle: string | undefined,
  colorCmd: string,
  opacity: number
): string {
  const op = Math.max(0.05, Math.min(1, opacity));
  const opStr = String(Math.round(op * 100) / 100);
  switch (fillStyle) {
    case 'solid':
      return `${colorCmd}, opacity=${opStr}`;
    case 'hatch_nw':
      return `pattern=north west lines, pattern color=${colorCmd}, opacity=${opStr}`;
    case 'hatch_h':
      return `pattern=horizontal lines, pattern color=${colorCmd}, opacity=${opStr}`;
    case 'hatch_v':
      return `pattern=vertical lines, pattern color=${colorCmd}, opacity=${opStr}`;
    case 'hatch_cross':
      return `pattern=grid, pattern color=${colorCmd}, opacity=${opStr}`;
    case 'dots':
      return `pattern=dots, pattern color=${colorCmd}, opacity=${opStr}`;
    case 'hatch_ne':
    default:
      return `pattern=north east lines, pattern color=${colorCmd}, opacity=${opStr}`;
  }
}

/** Ensure Oxy axes exist (default box) and attach inequality axesId */
export function ensureAxesForInequalities(state: TikzSceneState): TikzSceneState {
  let next = ensureOxyAxesInState(state, -1, 6, -1, 5);
  if (!next.axes?.length) {
    next = { ...next, axes: [createDefaultTikzAxes(-1, 6, -1, 5)] };
  }
  const axId = next.axes![0].id;
  const ineqs = (next.inequalities ?? []).map((iq) =>
    iq.axesId ? iq : { ...iq, axesId: axId }
  );
  return { ...next, inequalities: ineqs };
}

/** Update inequality coefficients from dragged handle (handleIndex 0|1) */
export function inequalityFromHandleDrag(
  ineq: TikzInequality,
  handleIndex: 0 | 1,
  newPos: Pt,
  ax: TikzAxes
): TikzInequality {
  const [h1, h2] = defaultHandles(ineq, ax);
  const p1 = handleIndex === 0 ? newPos : h1;
  const p2 = handleIndex === 1 ? newPos : h2;
  if (Math.abs(p1.x - p2.x) < EPS && Math.abs(p1.y - p2.y) < EPS) return ineq;
  const { a, b, c } = lineFromTwoPoints(p1, p2);
  // Preserve half-plane orientation: pick a test point that was on solution side
  const testX = (ax.xMin + ax.xMax) / 2;
  const testY = (ax.yMin + ax.yMax) / 2;
  const oldSat = pointSatisfies(ineq, testX, testY);
  let next = { ...ineq, a, b, c, handle1: p1, handle2: p2 };
  const newSat = pointSatisfies(next, testX, testY);
  if (oldSat !== newSat) {
    // Flip signs to keep the same half-plane relative to operator
    next = { ...next, a: -a, b: -b, c: -c };
  }
  return next;
}

export function getAxesForInequality(state: TikzSceneState, ineq: TikzInequality): TikzAxes | undefined {
  if (ineq.axesId) {
    return (state.axes ?? []).find((a) => a.id === ineq.axesId) ?? state.axes?.[0];
  }
  return state.axes?.[0];
}
