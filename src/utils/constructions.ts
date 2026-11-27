import {
  SegmentKind,
  TikzAxes,
  TikzCircle,
  TikzPlotCurve,
  TikzPoint,
  TikzSceneState,
  TikzSegment,
} from '../types/tikz';
import { axesMathToWorld, normalizeUserFunctionExpr, worldToAxesMath } from './functionPlot';
import { distance, formatNum, getCircleRadius, round2 } from './geometry';
import { evalTikzMath } from './tikzMath';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function midpoint2D(a: Vec2, b: Vec2): Vec2 {
  return {
    x: round2((a.x + b.x) / 2),
    y: round2((a.y + b.y) / 2),
  };
}

export function projectPointOntoSegmentKind(
  p: Vec2,
  a: Vec2,
  b: Vec2,
  kind?: SegmentKind
): { x: number; y: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) {
    return { x: round2(a.x), y: round2(a.y), t: 0 };
  }
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  if (!kind || kind === 'segment') {
    t = Math.max(0, Math.min(1, t));
  } else if (kind === 'ray') {
    t = Math.max(0, t);
  }
  return {
    x: round2(a.x + t * dx),
    y: round2(a.y + t * dy),
    t: Math.round(t * 10000) / 10000,
  };
}

export function projectPointOntoCircle(
  p: Vec2,
  center: Vec2,
  radius: number
): { x: number; y: number; angleRad: number } {
  const angleRad = Math.atan2(p.y - center.y, p.x - center.x);
  return {
    x: round2(center.x + radius * Math.cos(angleRad)),
    y: round2(center.y + radius * Math.sin(angleRad)),
    angleRad: Math.round(angleRad * 10000) / 10000,
  };
}

export function evaluatePlotPointAtMathX(
  pl: TikzPlotCurve,
  ax: TikzAxes | undefined,
  mathX: number
): { x: number; y: number; mathX: number } | null {
  const clampedParam = Math.max(pl.domainMin, Math.min(pl.domainMax, mathX));

  if (pl.plotType === 'parametric') {
    if (pl.xExpression && pl.expression) {
      const normX = normalizeUserFunctionExpr(pl.xExpression, 't');
      const normY = normalizeUserFunctionExpr(pl.expression, 't');
      const evalX = evalTikzMath(normX, { t: clampedParam }, true);
      const evalY = evalTikzMath(normY, { t: clampedParam }, true);
      if (Number.isFinite(evalX) && Number.isFinite(evalY)) {
        const w = axesMathToWorld(ax, evalX, evalY);
        return {
          x: round2(w.x),
          y: round2(w.y),
          mathX: round2(clampedParam),
        };
      }
    }
    let best: { x: number; y: number; t?: number } | null = null;
    let bestDist = Infinity;
    for (const branch of pl.samples) {
      for (const pt of branch) {
        const d = pt.t !== undefined ? Math.abs(pt.t - clampedParam) : Math.abs(pt.x - clampedParam);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
    }
    if (!best) return null;
    const w = axesMathToWorld(ax, best.x, best.y);
    return {
      x: round2(w.x),
      y: round2(w.y),
      mathX: round2(best.t ?? clampedParam),
    };
  }

  if (pl.expression) {
    const norm = normalizeUserFunctionExpr(pl.expression, 'x');
    const evalY = evalTikzMath(norm, { x: clampedParam }, true);
    if (Number.isFinite(evalY)) {
      const w = axesMathToWorld(ax, clampedParam, evalY);
      return {
        x: round2(w.x),
        y: round2(w.y),
        mathX: round2(clampedParam),
      };
    }
  }
  // Fallback to closest sample on branches
  let best: { x: number; y: number } | null = null;
  let bestDist = Infinity;
  for (const branch of pl.samples) {
    for (const pt of branch) {
      const d = Math.abs(pt.x - clampedParam);
      if (d < bestDist) {
        bestDist = d;
        best = pt;
      }
    }
  }
  if (!best) return null;
  const w = axesMathToWorld(ax, best.x, best.y);
  return {
    x: round2(w.x),
    y: round2(w.y),
    mathX: round2(best.x),
  };
}

export function projectPointOntoPlot(
  pl: TikzPlotCurve,
  ax: TikzAxes | undefined,
  wx: number,
  wy: number
): { x: number; y: number; mathX: number } | null {
  const m = worldToAxesMath(ax, wx, wy);
  // Check closest sample point in world coords first (helps near vertical slopes/multi-branch & parametric curves)
  let bestSample: { x: number; y: number; t?: number } | null = null;
  let bestWorldDist = Infinity;
  for (const branch of pl.samples) {
    for (const pt of branch) {
      const wPt = axesMathToWorld(ax, pt.x, pt.y);
      const d = Math.hypot(wPt.x - wx, wPt.y - wy);
      if (d < bestWorldDist) {
        bestWorldDist = d;
        bestSample = pt;
      }
    }
  }

  if (pl.plotType === 'parametric') {
    const baseT = bestSample?.t ?? (pl.domainMin + pl.domainMax) / 2;
    let bestT = baseT;
    if (pl.xExpression && pl.expression) {
      const normX = normalizeUserFunctionExpr(pl.xExpression, 't');
      const normY = normalizeUserFunctionExpr(pl.expression, 't');
      const step = Math.max(1e-4, (pl.domainMax - pl.domainMin) / 360);
      let minD = bestWorldDist;
      for (let k = -4; k <= 4; k++) {
        const candT = Math.max(pl.domainMin, Math.min(pl.domainMax, baseT + (step * k) / 4));
        const ex = evalTikzMath(normX, { t: candT }, true);
        const ey = evalTikzMath(normY, { t: candT }, true);
        if (Number.isFinite(ex) && Number.isFinite(ey)) {
          const wPt = axesMathToWorld(ax, ex, ey);
          const d = Math.hypot(wPt.x - wx, wPt.y - wy);
          if (d < minD) {
            minD = d;
            bestT = candT;
          }
        }
      }
    }
    return evaluatePlotPointAtMathX(pl, ax, bestT);
  }

  // Prefer sample mathX if slope is steep (|dy/dx| large) so cursor near steep curve locks cleanly
  const targetMathX =
    bestSample && Math.abs(bestSample.x - m.x) < 0.35
      ? Math.abs(m.y - bestSample.y) > Math.abs(m.x - bestSample.x) * 2
        ? bestSample.x
        : m.x
      : bestSample
      ? bestSample.x
      : m.x;
  return evaluatePlotPointAtMathX(pl, ax, targetMathX);
}

export function projectPointOntoAxis(
  ax: TikzAxes,
  axis: 'x' | 'y',
  wx: number,
  wy: number,
  snapVal?: (v: number) => number
): { x: number; y: number; coord: number } {
  const m = worldToAxesMath(ax, wx, wy);
  const rawCoord = axis === 'x' ? m.x : m.y;
  const minB = axis === 'x' ? ax.xMin : ax.yMin;
  const maxB = axis === 'x' ? ax.xMax : ax.yMax;
  const snapped = snapVal ? snapVal(rawCoord) : round2(rawCoord);
  const coord = round2(Math.max(minB, Math.min(maxB, snapped)));
  const w = axesMathToWorld(ax, axis === 'x' ? coord : 0, axis === 'y' ? coord : 0);
  return { x: round2(w.x), y: round2(w.y), coord };
}

export function lineLineIntersection(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2
): Vec2 | null {
  const dx1 = a2.x - a1.x;
  const dy1 = a2.y - a1.y;
  const dx2 = b2.x - b1.x;
  const dy2 = b2.y - b1.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b1.x - a1.x) * dy2 - (b1.y - a1.y) * dx2) / denom;
  return {
    x: round2(a1.x + t * dx1),
    y: round2(a1.y + t * dy1),
  };
}

export function lineCircleIntersections(
  a: Vec2,
  b: Vec2,
  center: Vec2,
  radius: number
): Vec2[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6 || radius <= 0) return [];
  const ux = dx / len;
  const uy = dy / len;

  const fx = a.x - center.x;
  const fy = a.y - center.y;
  const B = 2 * (fx * ux + fy * uy);
  const C = fx * fx + fy * fy - radius * radius;
  const disc = B * B - 4 * C;
  if (disc < -1e-5) return [];
  if (disc <= 1e-5) {
    const t = -B / 2;
    return [{ x: round2(a.x + t * ux), y: round2(a.y + t * uy) }];
  }
  const sq = Math.sqrt(disc);
  const t1 = (-B - sq) / 2;
  const t2 = (-B + sq) / 2;
  return [
    { x: round2(a.x + t1 * ux), y: round2(a.y + t1 * uy) },
    { x: round2(a.x + t2 * ux), y: round2(a.y + t2 * uy) },
  ];
}

export function circleCircleIntersections(
  c1: Vec2,
  r1: number,
  c2: Vec2,
  r2: number
): Vec2[] {
  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return [];
  if (d > r1 + r2 + 1e-5 || d < Math.abs(r1 - r2) - 1e-5) return [];

  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const hSq = r1 * r1 - a * a;
  const ux = dx / d;
  const uy = dy / d;
  const px = c1.x + a * ux;
  const py = c1.y + a * uy;

  if (hSq <= 1e-5) {
    return [{ x: round2(px), y: round2(py) }];
  }
  const h = Math.sqrt(hSq);
  // Perpendicular (-uy, ux)
  const p1 = { x: round2(px + h * -uy), y: round2(py + h * ux) };
  const p2 = { x: round2(px - h * -uy), y: round2(py - h * ux) };
  return [p1, p2];
}

export function footOfPerpendicular(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-8) return { x: round2(a.x), y: round2(a.y) };
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  return {
    x: round2(a.x + t * dx),
    y: round2(a.y + t * dy),
  };
}

export function parallelOffsetPoint(
  base: Vec2,
  refA: Vec2,
  refB: Vec2,
  length = 2.5
): Vec2 {
  const dx = refB.x - refA.x;
  const dy = refB.y - refA.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: round2(base.x + length), y: round2(base.y) };
  return {
    x: round2(base.x + (dx / len) * length),
    y: round2(base.y + (dy / len) * length),
  };
}

export function perpOffsetPoint(
  base: Vec2,
  refA: Vec2,
  refB: Vec2,
  length = 2.5
): Vec2 {
  const dx = refB.x - refA.x;
  const dy = refB.y - refA.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: round2(base.x), y: round2(base.y + length) };
  return {
    x: round2(base.x + (-dy / len) * length),
    y: round2(base.y + (dx / len) * length),
  };
}

export function angleBisectorPoint(
  a: Vec2,
  vertex: Vec2,
  c: Vec2,
  length = 2.8
): Vec2 {
  const ax = a.x - vertex.x;
  const ay = a.y - vertex.y;
  const cx = c.x - vertex.x;
  const cy = c.y - vertex.y;
  const la = Math.hypot(ax, ay);
  const lc = Math.hypot(cx, cy);
  if (la < 1e-6 || lc < 1e-6) {
    return { x: round2(vertex.x + length), y: round2(vertex.y) };
  }
  const ux = ax / la + cx / lc;
  const uy = ay / la + cy / lc;
  const lu = Math.hypot(ux, uy);
  if (lu < 1e-5) {
    // 180-degree straight angle -> perpendicular bisector ray
    return {
      x: round2(vertex.x + (-ay / la) * length),
      y: round2(vertex.y + (ax / la) * length),
    };
  }
  return {
    x: round2(vertex.x + (ux / lu) * length),
    y: round2(vertex.y + (uy / lu) * length),
  };
}

export function reflectPointAcrossPoint(p: Vec2, center: Vec2): Vec2 {
  return {
    x: round2(2 * center.x - p.x),
    y: round2(2 * center.y - p.y),
  };
}

export function reflectPointAcrossLine(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const h = footOfPerpendicular(p, a, b);
  return {
    x: round2(2 * h.x - p.x),
    y: round2(2 * h.y - p.y),
  };
}

export function translatePointByVector(p: Vec2, from: Vec2, to: Vec2): Vec2 {
  return {
    x: round2(p.x + (to.x - from.x)),
    y: round2(p.y + (to.y - from.y)),
  };
}

export function dilatePointFromCenter(p: Vec2, center: Vec2, k: number): Vec2 {
  return {
    x: round2(center.x + k * (p.x - center.x)),
    y: round2(center.y + k * (p.y - center.y)),
  };
}

export function rotatePointAroundCenter(
  p: Vec2,
  center: Vec2,
  angleDeg: number
): Vec2 {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: round2(center.x + dx * cos - dy * sin),
    y: round2(center.y + dx * sin + dy * cos),
  };
}

export function isoscelesApexPoint(a: Vec2, b: Vec2, height: number): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  if (len < 1e-6) {
    return { x: round2(mx), y: round2(my + height) };
  }
  const nx = -dy / len;
  const ny = dx / len;
  return {
    x: round2(mx + nx * height),
    y: round2(my + ny * height),
  };
}

export function reflectPointAcrossPerpBisector(p: Vec2, a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { x: round2(p.x), y: round2(p.y) };
  const ux = dx / len;
  const uy = dy / len;
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const proj = (p.x - mx) * ux + (p.y - my) * uy;
  return {
    x: round2(p.x - 2 * proj * ux),
    y: round2(p.y - 2 * proj * uy),
  };
}

export function signedPerpDistanceFromLine(
  p: Vec2,
  a: Vec2,
  b: Vec2,
  origin: Vec2 = a
): { h: number; u: Vec2; n: Vec2 } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    return { h: round2(p.y - origin.y), u: { x: 1, y: 0 }, n: { x: 0, y: 1 } };
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const h = (p.x - origin.x) * nx + (p.y - origin.y) * ny;
  return { h, u: { x: ux, y: uy }, n: { x: nx, y: ny } };
}

export function signedParallelOffsetFromBase(
  p: Vec2,
  base: Vec2,
  refA: Vec2,
  refB: Vec2
): number {
  const dx = refB.x - refA.x;
  const dy = refB.y - refA.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return round2(p.x - base.x);
  return ((p.x - base.x) * dx + (p.y - base.y) * dy) / len;
}

export function tangentPointsFromPointToCircle(
  p: Vec2,
  center: Vec2,
  radius: number
): { kind: 'external' | 'on_circle' | 'inside'; points: Vec2[] } {
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  const d = Math.hypot(dx, dy);
  if (radius <= 1e-6 || d < radius - 1e-3) {
    return { kind: 'inside', points: [] };
  }
  if (Math.abs(d - radius) <= 1e-3) {
    // Point is on circle -> return a tangent direction point
    const len = d || 1;
    const tx = -dy / len;
    const ty = dx / len;
    return {
      kind: 'on_circle',
      points: [{ x: round2(p.x + tx * 2.2), y: round2(p.y + ty * 2.2) }],
    };
  }
  const ux = dx / d;
  const uy = dy / d;
  const cosA = radius / d;
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const t1 = {
    x: round2(center.x + radius * (ux * cosA - uy * sinA)),
    y: round2(center.y + radius * (ux * sinA + uy * cosA)),
  };
  const t2 = {
    x: round2(center.x + radius * (ux * cosA + uy * sinA)),
    y: round2(center.y + radius * (-ux * sinA + uy * cosA)),
  };
  return { kind: 'external', points: [t1, t2] };
}

export function regularPolygonVertices(
  p1: Vec2,
  p2: Vec2,
  sides: number
): Vec2[] {
  const n = Math.max(3, Math.min(16, Math.round(sides)));
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const extAngle = (2 * Math.PI) / n;
  const result: Vec2[] = [{ x: round2(p1.x), y: round2(p1.y) }, { x: round2(p2.x), y: round2(p2.y) }];
  let curX = p2.x;
  let curY = p2.y;
  let vx = dx;
  let vy = dy;
  const cos = Math.cos(extAngle);
  const sin = Math.sin(extAngle);
  for (let i = 2; i < n; i++) {
    const nvx = vx * cos - vy * sin;
    const nvy = vx * sin + vy * cos;
    curX += nvx;
    curY += nvy;
    vx = nvx;
    vy = nvy;
    result.push({ x: round2(curX), y: round2(curY) });
  }
  return result;
}

export function computeAngleDegrees(a: Vec2, vertex: Vec2, c: Vec2): number {
  const ux = a.x - vertex.x;
  const uy = a.y - vertex.y;
  const vx = c.x - vertex.x;
  const vy = c.y - vertex.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-6 || lv < 1e-6) return 0;
  const cosVal = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
  return Math.round(((Math.acos(cosVal) * 180) / Math.PI) * 10) / 10;
}

export function distancePointToSegmentScreen(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function getScreenEndpointsForSegmentKind(
  s1: { sx: number; sy: number },
  s2: { sx: number; sy: number },
  kind: SegmentKind | undefined,
  width: number,
  height: number
): { x1: number; y1: number; x2: number; y2: number } {
  if (!kind || kind === 'segment') {
    return { x1: s1.sx, y1: s1.sy, x2: s2.sx, y2: s2.sy };
  }
  const dx = s2.sx - s1.sx;
  const dy = s2.sy - s1.sy;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) {
    return { x1: s1.sx, y1: s1.sy, x2: s2.sx, y2: s2.sy };
  }
  const ux = dx / len;
  const uy = dy / len;
  const span = Math.max(width, height) * 2.5 + 400;
  if (kind === 'ray') {
    return {
      x1: s1.sx,
      y1: s1.sy,
      x2: s1.sx + ux * span,
      y2: s1.sy + uy * span,
    };
  }
  // 'line': extend both ways around midpoint
  return {
    x1: s1.sx - ux * span,
    y1: s1.sy - uy * span,
    x2: s1.sx + ux * span,
    y2: s1.sy + uy * span,
  };
}

export function extendWorldEndpoints(
  p1: Vec2,
  p2: Vec2,
  kind: SegmentKind | undefined,
  ext = 1.6
): { p1: Vec2; p2: Vec2 } {
  if (!kind || kind === 'segment') {
    return { p1, p2 };
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return { p1, p2 };
  const ux = dx / len;
  const uy = dy / len;
  if (kind === 'ray') {
    return {
      p1,
      p2: { x: round2(p2.x + ux * ext), y: round2(p2.y + uy * ext) },
    };
  }
  return {
    p1: { x: round2(p1.x - ux * ext), y: round2(p1.y - uy * ext) },
    p2: { x: round2(p2.x + ux * ext), y: round2(p2.y + uy * ext) },
  };
}

/**
 * Recompute constrained points & dynamic measurement labels after free points move.
 */
export function recomputeConstraints(state: TikzSceneState): TikzSceneState {
  if (state.scene3D) return state;
  const hasConstrained = state.points.some((p) => Boolean(p.constraint));
  const hasMeasuredLabels = state.labels.some((l) => Boolean(l.measure));
  if (!hasConstrained && !hasMeasuredLabels) return state;

  let points = state.points.map((p) => ({ ...p }));
  const circlesMap = new Map<string, TikzCircle>(
    state.circles.map((c) => [c.id, c])
  );
  const segmentsMap = new Map<string, TikzSegment>(
    state.segments.map((s) => [s.id, s])
  );
  const plotsMap = new Map<string, TikzPlotCurve>(
    (state.plots ?? []).map((pl) => [pl.id, pl])
  );
  const axesMap = new Map<string, TikzAxes>(
    (state.axes ?? []).map((ax) => [ax.id, ax])
  );

  for (let pass = 0; pass < 3; pass++) {
    const ptMap = new Map<string, TikzPoint>(points.map((p) => [p.id, p]));
    points = points.map((p) => {
      const c = p.constraint;
      if (!c) return p;

      if (c.kind === 'on_segment') {
        const seg = segmentsMap.get(c.segId);
        if (!seg) return p;
        const a = ptMap.get(seg.from);
        const b = ptMap.get(seg.to);
        if (!a || !b) return p;
        let t = c.t;
        if (!seg.kind || seg.kind === 'segment') {
          t = Math.max(0, Math.min(1, t));
        } else if (seg.kind === 'ray') {
          t = Math.max(0, t);
        }
        return {
          ...p,
          x: round2(a.x + t * (b.x - a.x)),
          y: round2(a.y + t * (b.y - a.y)),
        };
      }
      if (c.kind === 'on_circle') {
        const circ = circlesMap.get(c.circleId);
        if (!circ) return p;
        const center = ptMap.get(circ.centerId);
        if (!center) return p;
        const r = getCircleRadius(circ, ptMap);
        return {
          ...p,
          x: round2(center.x + r * Math.cos(c.angleRad)),
          y: round2(center.y + r * Math.sin(c.angleRad)),
        };
      }
      if (c.kind === 'on_plot') {
        const pl = plotsMap.get(c.plotId);
        if (!pl) return p;
        const ax = pl.axesId ? axesMap.get(pl.axesId) : undefined;
        const ev = evaluatePlotPointAtMathX(pl, ax, c.mathX);
        if (!ev) return p;
        return { ...p, x: ev.x, y: ev.y };
      }
      if (c.kind === 'on_axes') {
        const ax = axesMap.get(c.axesId);
        if (!ax) return p;
        const minB = c.axis === 'x' ? ax.xMin : ax.yMin;
        const maxB = c.axis === 'x' ? ax.xMax : ax.yMax;
        const coord = round2(Math.max(minB, Math.min(maxB, c.coord)));
        const w = axesMathToWorld(ax, c.axis === 'x' ? coord : 0, c.axis === 'y' ? coord : 0);
        return { ...p, x: round2(w.x), y: round2(w.y) };
      }
      if (c.kind === 'axes_proj') {
        const src = ptMap.get(c.pId);
        if (!src) return p;
        const ax = (c.axesId ? axesMap.get(c.axesId) : undefined) ?? state.axes?.[0];
        if (ax) {
          const m = worldToAxesMath(ax, src.x, src.y);
          const w = axesMathToWorld(
            ax,
            c.axis === 'x' ? m.x : 0,
            c.axis === 'y' ? m.y : 0
          );
          const nextLabelPos =
            !p.labelPosLocked && !p.labelOffset && p.labelPos !== 'none'
              ? c.axis === 'x'
                ? m.y >= 0
                  ? 'below'
                  : 'above'
                : m.x >= 0
                ? 'left'
                : 'right'
              : p.labelPos;
          return {
            ...p,
            x: round2(w.x),
            y: round2(w.y),
            labelPos: nextLabelPos,
          };
        }
        const nextLabelPos =
          !p.labelPosLocked && !p.labelOffset && p.labelPos !== 'none'
            ? c.axis === 'x'
              ? src.y >= 0
                ? 'below'
                : 'above'
              : src.x >= 0
              ? 'left'
              : 'right'
            : p.labelPos;
        return {
          ...p,
          x: c.axis === 'x' ? round2(src.x) : 0,
          y: c.axis === 'y' ? round2(src.y) : 0,
          labelPos: nextLabelPos,
        };
      }

      if (c.kind === 'midpoint') {
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        if (!a || !b) return p;
        const m = midpoint2D(a, b);
        return { ...p, x: m.x, y: m.y };
      }
      if (c.kind === 'perp_foot') {
        const src = ptMap.get(c.pId);
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        if (!src || !a || !b) return p;
        const h = footOfPerpendicular(src, a, b);
        return { ...p, x: h.x, y: h.y };
      }
      if (c.kind === 'parallel_offset') {
        const base = ptMap.get(c.baseId);
        const ra = ptMap.get(c.refAId);
        const rb = ptMap.get(c.refBId);
        if (!base || !ra || !rb) return p;
        const q = parallelOffsetPoint(base, ra, rb, c.length ?? 2.5);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'perp_offset') {
        const base = ptMap.get(c.baseId);
        const ra = ptMap.get(c.refAId);
        const rb = ptMap.get(c.refBId);
        if (!base || !ra || !rb) return p;
        const q = perpOffsetPoint(base, ra, rb, c.length ?? 2.5);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'angle_bisector') {
        const a = ptMap.get(c.aId);
        const v = ptMap.get(c.vertexId);
        const cp = ptMap.get(c.cId);
        if (!a || !v || !cp) return p;
        const q = angleBisectorPoint(a, v, cp, c.length ?? 2.8);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'reflect_point') {
        const src = ptMap.get(c.pId);
        const ctr = ptMap.get(c.centerId);
        if (!src || !ctr) return p;
        const q = reflectPointAcrossPoint(src, ctr);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'reflect_line') {
        const src = ptMap.get(c.pId);
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        if (!src || !a || !b) return p;
        const q = reflectPointAcrossLine(src, a, b);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'translate_vector') {
        const src = ptMap.get(c.pId);
        const from = ptMap.get(c.fromId);
        const to = ptMap.get(c.toId);
        if (!src || !from || !to) return p;
        const q = translatePointByVector(src, from, to);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'dilate_point') {
        const src = ptMap.get(c.pId);
        const ctr = ptMap.get(c.centerId);
        if (!src || !ctr) return p;
        const q = dilatePointFromCenter(src, ctr, c.k);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'rotate_point') {
        const src = ptMap.get(c.pId);
        const ctr = ptMap.get(c.centerId);
        if (!src || !ctr) return p;
        const q = rotatePointAroundCenter(src, ctr, c.angleDeg);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'isosceles_apex') {
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        if (!a || !b) return p;
        const q = isoscelesApexPoint(a, b, c.height);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'reflect_perp_bisector') {
        const src = ptMap.get(c.pId);
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        if (!src || !a || !b) return p;
        const q = reflectPointAcrossPerpBisector(src, a, b);
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'intersect_lines') {
        const a1 = ptMap.get(c.a1Id);
        const a2 = ptMap.get(c.a2Id);
        const b1 = ptMap.get(c.b1Id);
        const b2 = ptMap.get(c.b2Id);
        if (!a1 || !a2 || !b1 || !b2) return p;
        const q = lineLineIntersection(a1, a2, b1, b2);
        if (!q) return p;
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'intersect_line_circle') {
        const a = ptMap.get(c.aId);
        const b = ptMap.get(c.bId);
        const circ = circlesMap.get(c.circleId);
        if (!a || !b || !circ) return p;
        const center = ptMap.get(circ.centerId);
        if (!center) return p;
        const r = getCircleRadius(circ, ptMap);
        const pts = lineCircleIntersections(a, b, center, r);
        const q = pts[c.rootIndex] ?? pts[0];
        if (!q) return p;
        return { ...p, x: q.x, y: q.y };
      }
      if (c.kind === 'intersect_circles') {
        const c1 = circlesMap.get(c.c1Id);
        const c2 = circlesMap.get(c.c2Id);
        if (!c1 || !c2) return p;
        const p1 = ptMap.get(c1.centerId);
        const p2 = ptMap.get(c2.centerId);
        if (!p1 || !p2) return p;
        const r1 = getCircleRadius(c1, ptMap);
        const r2 = getCircleRadius(c2, ptMap);
        const pts = circleCircleIntersections(p1, r1, p2, r2);
        const q = pts[c.rootIndex] ?? pts[0];
        if (!q) return p;
        return { ...p, x: q.x, y: q.y };
      }
      return p;
    });
  }

  const finalMap = new Map<string, TikzPoint>(points.map((p) => [p.id, p]));
  const labels = state.labels.map((lbl) => {
    if (!lbl.measure) return lbl;
    if (lbl.measure.kind === 'distance') {
      const a = finalMap.get(lbl.measure.aId);
      const b = finalMap.get(lbl.measure.bId);
      if (!a || !b) return lbl;
      const d = round2(distance(a.x, a.y, b.x, b.y));
      return {
        ...lbl,
        text: `$${a.name}${b.name} = ${formatNum(d)}$`,
        x: round2((a.x + b.x) / 2),
        y: round2((a.y + b.y) / 2 + 0.28),
      };
    }
    const a = finalMap.get(lbl.measure.aId);
    const v = finalMap.get(lbl.measure.vertexId);
    const c = finalMap.get(lbl.measure.cId);
    if (!a || !v || !c) return lbl;
    const deg = computeAngleDegrees(a, v, c);
    return {
      ...lbl,
      text: `$\\widehat{${a.name}${v.name}${c.name}} = ${deg}^\\circ$`,
    };
  });

  return {
    ...state,
    points,
    labels,
  };
}

function makeUniquePointName(desired: string, existing: TikzPoint[]): string {
  const used = new Set(existing.map((p) => p.name));
  if (!used.has(desired)) return desired;
  for (let i = 1; i <= 99; i++) {
    const cand = `${desired}${i}`;
    if (!used.has(cand)) return cand;
  }
  return `${desired}_${Date.now() % 1000}`;
}

/**
 * Adds perpendicular projection feet onto Ox and Oy plus dashed segments from an existing point.
 * Automatically reuses existing projection feet if already present for this point.
 */
export function addAxesPerpendicularsForPoint(
  state: TikzSceneState,
  pointId: string,
  preferredAxesId?: string,
  hidePointLabel = false
): { state: TikzSceneState; xFootId: string; yFootId: string } {
  const pt = state.points.find((p) => p.id === pointId);
  if (!pt) {
    return { state, xFootId: '', yFootId: '' };
  }

  const onPlotConstraint =
    pt.constraint?.kind === 'on_plot' ? pt.constraint : null;
  const ax =
    (preferredAxesId ? (state.axes ?? []).find((a) => a.id === preferredAxesId) : undefined) ??
    (onPlotConstraint
      ? (() => {
          const pl = (state.plots ?? []).find((item) => item.id === onPlotConstraint.plotId);
          return pl?.axesId
            ? (state.axes ?? []).find((a) => a.id === pl.axesId)
            : state.axes?.[0];
        })()
      : state.axes?.[0]);

  const axesId = ax?.id;
  const m = ax ? worldToAxesMath(ax, pt.x, pt.y) : { x: pt.x, y: pt.y };
  const xWorld = ax ? axesMathToWorld(ax, m.x, 0) : { x: pt.x, y: 0 };
  const yWorld = ax ? axesMathToWorld(ax, 0, m.y) : { x: 0, y: pt.y };

  let nextPoints = state.points.map((p) => {
    if (hidePointLabel && p.id === pt.id) {
      return { ...p, labelPos: 'none' as const, labelOffset: undefined, labelPosLocked: true };
    }
    return p;
  });
  let nextSegments = [...state.segments];

  const existingX = nextPoints.find(
    (p) => p.constraint?.kind === 'axes_proj' && p.constraint.pId === pt.id && p.constraint.axis === 'x'
  );
  const existingY = nextPoints.find(
    (p) => p.constraint?.kind === 'axes_proj' && p.constraint.pId === pt.id && p.constraint.axis === 'y'
  );

  if (hidePointLabel && (existingX || existingY)) {
    nextPoints = nextPoints.map((p) => {
      if (p.id === existingX?.id || p.id === existingY?.id) {
        return {
          ...p,
          labelPos: 'none' as const,
          labelOffset: undefined,
          labelPosLocked: true,
          hidden: true,
        };
      }
      return p;
    });
  }

  const now = Date.now();
  let xFootId = existingX?.id ?? '';
  if (!existingX) {
    const xPt: TikzPoint = {
      id: `pt_px_${now}_${Math.floor(Math.random() * 10000)}`,
      name: makeUniquePointName(`x_${pt.name}`, nextPoints),
      x: round2(xWorld.x),
      y: round2(xWorld.y),
      labelPos: 'none',
      labelPosLocked: true,
      hidden: true,
      color: '#475569',
      constraint: { kind: 'axes_proj', pId: pt.id, axesId, axis: 'x' },
    };
    nextPoints.push(xPt);
    xFootId = xPt.id;
  }

  let yFootId = existingY?.id ?? '';
  if (!existingY) {
    const yPt: TikzPoint = {
      id: `pt_py_${now}_${Math.floor(Math.random() * 10000)}`,
      name: makeUniquePointName(`y_${pt.name}`, nextPoints),
      x: round2(yWorld.x),
      y: round2(yWorld.y),
      labelPos: 'none',
      labelPosLocked: true,
      hidden: true,
      color: '#475569',
      constraint: { kind: 'axes_proj', pId: pt.id, axesId, axis: 'y' },
    };
    nextPoints.push(yPt);
    yFootId = yPt.id;
  }

  const hasSeg = (aId: string, bId: string) =>
    nextSegments.some(
      (s) => (s.from === aId && s.to === bId) || (s.from === bId && s.to === aId)
    );

  if (!hasSeg(pt.id, xFootId)) {
    nextSegments.push({
      id: `seg_px_${now}_${Math.floor(Math.random() * 10000)}`,
      from: pt.id,
      to: xFootId,
      style: 'dashed',
      color: '#475569',
      thickness: 'thin',
    });
  }
  if (!hasSeg(pt.id, yFootId)) {
    nextSegments.push({
      id: `seg_py_${now}_${Math.floor(Math.random() * 10000)}`,
      from: pt.id,
      to: yFootId,
      style: 'dashed',
      color: '#475569',
      thickness: 'thin',
    });
  }

  const recomputed = recomputeConstraints({
    ...state,
    points: nextPoints,
    segments: nextSegments,
  });

  return { state: recomputed, xFootId, yFootId };
}

/**
 * Places a point constrained on a function plot at mathX (or param t) and automatically
 * draws dashed perpendicular projection segments down to Ox and across to Oy
 * with point name, abscissa, and ordinate labels hidden by default.
 */
export function addPointOnPlotWithAxesPerp(
  state: TikzSceneState,
  plot: TikzPlotCurve,
  mathX: number,
  pointName?: string
): { state: TikzSceneState; pointId: string; xFootId: string; yFootId: string } | null {
  const ax = plot.axesId
    ? (state.axes ?? []).find((a) => a.id === plot.axesId)
    : state.axes?.[0];
  const ev = evaluatePlotPointAtMathX(plot, ax, mathX);
  if (!ev) return null;

  const preferredName = pointName || makeUniquePointName('M', state.points);
  const ptId = `pt_plot_${Date.now()}_${Math.floor(Math.random() * 10000)}`;

  const plotPt: TikzPoint = {
    id: ptId,
    name: preferredName,
    x: ev.x,
    y: ev.y,
    labelPos: 'none',
    labelPosLocked: true,
    color: '#0284c7',
    constraint: { kind: 'on_plot', plotId: plot.id, mathX: ev.mathX },
  };

  const withPoint: TikzSceneState = {
    ...state,
    points: [...state.points, plotPt],
  };

  const res = addAxesPerpendicularsForPoint(withPoint, ptId, ax?.id, true);
  return {
    state: res.state,
    pointId: ptId,
    xFootId: res.xFootId,
    yFootId: res.yFootId,
  };
}

// ---------- 3D Construction Helpers ----------

export function midpoint3D(a: Vec3, b: Vec3): Vec3 {
  return {
    x: round2((a.x + b.x) / 2),
    y: round2((a.y + b.y) / 2),
    z: round2((a.z + b.z) / 2),
  };
}

export function footOfPerpendicular3D(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dy * dy + dz * dz;
  if (lenSq < 1e-8) return { x: round2(a.x), y: round2(a.y), z: round2(a.z) };
  const t =
    ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / lenSq;
  return {
    x: round2(a.x + t * dx),
    y: round2(a.y + t * dy),
    z: round2(a.z + t * dz),
  };
}

export function parallelPoint3D(p: Vec3, a: Vec3, b: Vec3): Vec3 {
  return {
    x: round2(p.x + (b.x - a.x)),
    y: round2(p.y + (b.y - a.y)),
    z: round2(p.z + (b.z - a.z)),
  };
}

export function reflectPoint3D(p: Vec3, center: Vec3): Vec3 {
  return {
    x: round2(2 * center.x - p.x),
    y: round2(2 * center.y - p.y),
    z: round2(2 * center.z - p.z),
  };
}

export function translatePoint3D(p: Vec3, from: Vec3, to: Vec3): Vec3 {
  return {
    x: round2(p.x + (to.x - from.x)),
    y: round2(p.y + (to.y - from.y)),
    z: round2(p.z + (to.z - from.z)),
  };
}

export function dilatePoint3D(p: Vec3, center: Vec3, k: number): Vec3 {
  return {
    x: round2(center.x + k * (p.x - center.x)),
    y: round2(center.y + k * (p.y - center.y)),
    z: round2(center.z + k * (p.z - center.z)),
  };
}

export function lineLineIntersection3D(
  a1: Vec3,
  a2: Vec3,
  b1: Vec3,
  b2: Vec3
): Vec3 | null {
  const u = { x: a2.x - a1.x, y: a2.y - a1.y, z: a2.z - a1.z };
  const v = { x: b2.x - b1.x, y: b2.y - b1.y, z: b2.z - b1.z };
  const w = { x: a1.x - b1.x, y: a1.y - b1.y, z: a1.z - b1.z };

  const a = u.x * u.x + u.y * u.y + u.z * u.z;
  const b = u.x * v.x + u.y * v.y + u.z * v.z;
  const c = v.x * v.x + v.y * v.y + v.z * v.z;
  const d = u.x * w.x + u.y * w.y + u.z * w.z;
  const e = v.x * w.x + v.y * w.y + v.z * w.z;
  const denom = a * c - b * b;
  if (Math.abs(denom) < 1e-6) return null;

  const sc = (b * e - c * d) / denom;
  const tc = (a * e - b * d) / denom;

  const pA = { x: a1.x + sc * u.x, y: a1.y + sc * u.y, z: a1.z + sc * u.z };
  const pB = { x: b1.x + tc * v.x, y: b1.y + tc * v.y, z: b1.z + tc * v.z };
  const gap = Math.hypot(pA.x - pB.x, pA.y - pB.y, pA.z - pB.z);
  if (gap > 0.15) return null;

  return {
    x: round2((pA.x + pB.x) / 2),
    y: round2((pA.y + pB.y) / 2),
    z: round2((pA.z + pB.z) / 2),
  };
}
