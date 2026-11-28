import { TikzAxes, TikzPlotCurve, TikzPlotFill, TikzSceneState } from '../types/tikz';
import { round2 } from './geometry';
import { evalTikzMath } from './tikzMath';

const FUNC_NAMES = [
  'sin',
  'cos',
  'tan',
  'cot',
  'asin',
  'acos',
  'atan',
  'sqrt',
  'abs',
  'exp',
  'ln',
  'log10',
  'log',
  'min',
  'max',
  'round',
  'floor',
  'ceil',
];

function findMatchingParen(str: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '(') depth++;
    else if (str[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const FUNC_PATTERN = FUNC_NAMES.join('|');

/**
 * Normalizes user-typed mathematical expressions like:
 *   "y = x^2 - 2x + 1", "f(x) = (x+1)/(x-1)", "2sin(x) + |x|", "e^x"
 *   or parametric "x(t) = 2cos(t)", "y(t) = 2sin(t)"
 */
export function normalizeUserFunctionExpr(
  raw: string,
  variable: 'x' | 't' = 'x'
): string {
  let expr = raw.trim();
  if (!expr) return '';

  // Strip optional "y =", "x =", "f(x) =", "x(t) =", "y(t) =" prefix
  if (variable === 't') {
    expr = expr.replace(/^(?:[xy]|[a-zA-Z]\s*\(\s*t\s*\))\s*=\s*/i, '');
  } else {
    expr = expr.replace(/^(?:y|[a-zA-Z]\s*\(\s*x\s*\))\s*=\s*/i, '');
  }

  // Replace common Unicode math symbols
  expr = expr
    .replace(/[−–—]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/π/g, 'pi')
    .replace(/√\s*\(/g, 'sqrt(');

  // Fix common power typos from keyboard input:
  //   -^x3  /  -^x^3  →  -x^3
  //   ^x2             →  x^2
  //   x3  (after ^ missing) is NOT rewritten; user should write x^3
  expr = expr.replace(/\^\s*([A-Za-z])\s*\^\s*(\d+)/g, '$1^$2'); // ^x^3 → x^3
  expr = expr.replace(/\^\s*([A-Za-z])(\d+)/g, '$1^$2'); // ^x3 → x^3
  expr = expr.replace(/\^\s*([A-Za-z])\b/g, '$1'); // lone ^x → x (rare)

  // Convert |...| into abs(...)
  while (/\|([^|]+)\|/.test(expr)) {
    expr = expr.replace(/\|([^|]+)\|/g, 'abs($1)');
  }

  // Insert implicit multiplication cleanly (taking care not to break function names like tan/atan/cot)
  expr = expr.replace(/(\d)(?=[A-Za-z(])/g, '$1*');
  expr = expr.replace(/\)(?=[A-Za-z0-9(])/g, ')*');
  expr = expr.replace(
    new RegExp(`(?<![A-Za-z_])(pi|e|${variable})\\s+(?=[A-Za-z(])`, 'gi'),
    '$1*'
  );
  expr = expr.replace(new RegExp(`(?<![A-Za-z_])${variable}(?=\\()`, 'gi'), `${variable}*`);
  expr = expr.replace(
    new RegExp(`(?<![A-Za-z_])${variable}(?=(?:${FUNC_PATTERN}|pi|e)\\b)`, 'gi'),
    `${variable}*`
  );
  if (variable === 'x') {
    expr = expr.replace(/(?<![A-Za-z_])x(?=[A-Za-z])/gi, 'x*');
  }

  return expr.trim();
}

/**
 * Parses a numeric or mathematical domain bound (e.g. "0", "-pi", "2*pi", "2pi").
 */
export function parsePlotDomainBound(raw: string | number): number {
  if (typeof raw === 'number') return raw;
  const trimmed = raw.trim();
  if (!trimmed) return NaN;
  const norm = normalizeUserFunctionExpr(trimmed, 'x');
  return evalTikzMath(norm, {}, true);
}

/**
 * Converts a normalized math expression into a TikZ pgfmath expression using `\x` or `\t`.
 * Wraps trig function arguments in `(... r)` so TikZ plots in radians cleanly.
 */
export function toTikzPlotExpression(
  normExpr: string,
  variable: 'x' | 't' = 'x',
  tikzVar?: string
): string {
  if (!normExpr) return '';
  const targetVar = tikzVar ?? (variable === 't' ? '\\t' : '\\x');
  let out = normExpr.replace(
    new RegExp(`(?<![A-Za-z0-9_\\\\])${variable}(?![A-Za-z0-9_])`, 'g'),
    `(${targetVar})`
  );

  for (const fn of ['sin', 'cos', 'tan', 'cot']) {
    let searchFrom = 0;
    while (searchFrom < out.length) {
      const re = new RegExp(`\\b${fn}\\s*\\(`, 'g');
      re.lastIndex = searchFrom;
      const m = re.exec(out);
      if (!m) break;
      const openIdx = m.index + m[0].length - 1;
      const closeIdx = findMatchingParen(out, openIdx);
      if (closeIdx === -1) break;
      const inner = out.slice(openIdx + 1, closeIdx).trim();
      if (!/\br$/.test(inner)) {
        const replacement = `${fn}(${inner} r)`;
        out = out.slice(0, m.index) + replacement + out.slice(closeIdx + 1);
        searchFrom = m.index + replacement.length;
      } else {
        searchFrom = closeIdx + 1;
      }
    }
  }

  return out;
}

function findUnsupportedTokens(normExpr: string, variable: 'x' | 't'): string {
  return normExpr
    .replace(new RegExp(`\\b(${FUNC_PATTERN}|pi|PI|e|${variable})\\b`, 'g'), '')
    .replace(/[0-9+\-*/^().,\s]/g, '');
}

/**
 * Samples a user function y = f(x) over [domainMin, domainMax], splitting across asymptotes/discontinuities.
 */
export function sampleFunctionPlot(
  exprRaw: string,
  domainMin: number,
  domainMax: number,
  clipY?: { min: number; max: number }
): {
  normExpr: string;
  tikzExpr: string;
  branches: { x: number; y: number }[][];
  verticalAsymptotes: number[];
  horizontalAsymptotes: number[];
  obliqueAsymptotes: { m: number; q: number }[];
  error?: string;
} {
  const normExpr = normalizeUserFunctionExpr(exprRaw, 'x');
  if (!normExpr) {
    return { normExpr: '', tikzExpr: '', branches: [],
      verticalAsymptotes: [],
      horizontalAsymptotes: [],
      obliqueAsymptotes: [], error: 'Vui lòng nhập biểu thức hàm số.' };
  }
  if (!Number.isFinite(domainMin) || !Number.isFinite(domainMax) || domainMin >= domainMax) {
    return {
      normExpr,
      tikzExpr: '',
      branches: [], verticalAsymptotes: [],
      horizontalAsymptotes: [],
      obliqueAsymptotes: [],
      error: 'Miền vẽ không hợp lệ (cần xmin < xmax).',
    };
  }

  const testProbe = evalTikzMath(normExpr, { x: (domainMin + domainMax) / 2 }, true);
  const testProbe2 = evalTikzMath(
    normExpr,
    { x: domainMin + (domainMax - domainMin) * 0.37123 },
    true
  );
  if (Number.isNaN(testProbe) && Number.isNaN(testProbe2)) {
    const stripped = findUnsupportedTokens(normExpr, 'x');
    if (stripped.length > 0) {
      return {
        normExpr,
        tikzExpr: '',
        branches: [],
        verticalAsymptotes: [],
        horizontalAsymptotes: [],
        obliqueAsymptotes: [],
        error: `Biểu thức chứa ký tự/hàm chưa hỗ trợ: "${stripped}"`,
      };
    }
  }

  const totalSamples = 280;
  const maxAbsY = clipY
    ? Math.max(25, Math.max(Math.abs(clipY.min), Math.abs(clipY.max)) * 3.5)
    : 45;
  const jumpThreshold = clipY
    ? Math.max(10, Math.abs(clipY.max - clipY.min) * 1.4)
    : 14;

  const branches: { x: number; y: number }[][] = [];
  let currentBranch: { x: number; y: number }[] = [];
  let prevY: number | null = null;

  for (let i = 0; i <= totalSamples; i++) {
    const xVal = domainMin + ((domainMax - domainMin) * i) / totalSamples;
    const yVal = evalTikzMath(normExpr, { x: xVal }, true);

    if (Number.isNaN(yVal) || !Number.isFinite(yVal) || Math.abs(yVal) > maxAbsY) {
      if (currentBranch.length >= 2) branches.push(currentBranch);
      currentBranch = [];
      prevY = null;
      continue;
    }

    if (prevY !== null && Math.abs(yVal - prevY) > jumpThreshold) {
      if (currentBranch.length >= 2) branches.push(currentBranch);
      currentBranch = [];
    }

    currentBranch.push({ x: xVal, y: yVal });
    prevY = yVal;
  }

  if (currentBranch.length >= 2) {
    branches.push(currentBranch);
  }

  if (branches.length === 0) {
    return {
      normExpr,
      tikzExpr: '',
      branches: [],
      verticalAsymptotes: [],
      horizontalAsymptotes: [],
      obliqueAsymptotes: [],
      error: 'Không có giá trị xác định hợp lệ trên miền [xmin, xmax] đã chọn.',
    };
  }

  return {
    normExpr,
    tikzExpr: toTikzPlotExpression(normExpr, 'x', '\\x'),
    branches,
    verticalAsymptotes: [],
    horizontalAsymptotes: [],
    obliqueAsymptotes: [],
  };
}
export function sampleParametricPlot(
  xExprRaw: string,
  yExprRaw: string,
  tMin: number,
  tMax: number,
  clipBounds?: { xMin?: number; xMax?: number; yMin?: number; yMax?: number }
): {
  normXExpr: string;
  normYExpr: string;
  xTikzExpr: string;
  yTikzExpr: string;
  branches: { x: number; y: number; t: number }[][];
  error?: string;
} {
  const normXExpr = normalizeUserFunctionExpr(xExprRaw, 't');
  const normYExpr = normalizeUserFunctionExpr(yExprRaw, 't');

  if (!normXExpr || !normYExpr) {
    return {
      normXExpr,
      normYExpr,
      xTikzExpr: '',
      yTikzExpr: '',
      branches: [],
      error: 'Vui lòng nhập đầy đủ cả biểu thức x(t) và y(t).',
    };
  }

  if (!Number.isFinite(tMin) || !Number.isFinite(tMax) || tMin >= tMax) {
    return {
      normXExpr,
      normYExpr,
      xTikzExpr: '',
      yTikzExpr: '',
      branches: [],
      error: 'Miền tham số t không hợp lệ (cần tmin < tmax).',
    };
  }

  const probe1 = (tMin + tMax) / 2;
  const probe2 = tMin + (tMax - tMin) * 0.37123;
  const tx1 = evalTikzMath(normXExpr, { t: probe1 }, true);
  const tx2 = evalTikzMath(normXExpr, { t: probe2 }, true);
  if (Number.isNaN(tx1) && Number.isNaN(tx2)) {
    const stripped = findUnsupportedTokens(normXExpr, 't');
    if (stripped.length > 0) {
      return {
        normXExpr,
        normYExpr,
        xTikzExpr: '',
        yTikzExpr: '',
        branches: [],
        error: `Biểu thức x(t) chứa ký tự/hàm chưa hỗ trợ: "${stripped}"`,
      };
    }
  }

  const ty1 = evalTikzMath(normYExpr, { t: probe1 }, true);
  const ty2 = evalTikzMath(normYExpr, { t: probe2 }, true);
  if (Number.isNaN(ty1) && Number.isNaN(ty2)) {
    const stripped = findUnsupportedTokens(normYExpr, 't');
    if (stripped.length > 0) {
      return {
        normXExpr,
        normYExpr,
        xTikzExpr: '',
        yTikzExpr: '',
        branches: [],
        error: `Biểu thức y(t) chứa ký tự/hàm chưa hỗ trợ: "${stripped}"`,
      };
    }
  }

  const totalSamples = 360;
  const maxAbsX =
    clipBounds?.xMin !== undefined && clipBounds?.xMax !== undefined
      ? Math.max(40, Math.max(Math.abs(clipBounds.xMin), Math.abs(clipBounds.xMax)) * 4)
      : 60;
  const maxAbsY =
    clipBounds?.yMin !== undefined && clipBounds?.yMax !== undefined
      ? Math.max(40, Math.max(Math.abs(clipBounds.yMin), Math.abs(clipBounds.yMax)) * 4)
      : 60;
  const spanX =
    clipBounds?.xMin !== undefined && clipBounds?.xMax !== undefined
      ? Math.abs(clipBounds.xMax - clipBounds.xMin)
      : 16;
  const spanY =
    clipBounds?.yMin !== undefined && clipBounds?.yMax !== undefined
      ? Math.abs(clipBounds.yMax - clipBounds.yMin)
      : 16;
  const jumpThreshold = Math.max(18, Math.hypot(spanX, spanY) * 1.35);

  const branches: { x: number; y: number; t: number }[][] = [];
  let currentBranch: { x: number; y: number; t: number }[] = [];
  let prevPt: { x: number; y: number } | null = null;

  for (let i = 0; i <= totalSamples; i++) {
    const tVal = tMin + ((tMax - tMin) * i) / totalSamples;
    const xVal = evalTikzMath(normXExpr, { t: tVal }, true);
    const yVal = evalTikzMath(normYExpr, { t: tVal }, true);

    if (
      Number.isNaN(xVal) ||
      Number.isNaN(yVal) ||
      !Number.isFinite(xVal) ||
      !Number.isFinite(yVal) ||
      Math.abs(xVal) > maxAbsX ||
      Math.abs(yVal) > maxAbsY
    ) {
      if (currentBranch.length >= 2) branches.push(currentBranch);
      currentBranch = [];
      prevPt = null;
      continue;
    }

    if (prevPt !== null && Math.hypot(xVal - prevPt.x, yVal - prevPt.y) > jumpThreshold) {
      if (currentBranch.length >= 2) branches.push(currentBranch);
      currentBranch = [];
    }

    currentBranch.push({ x: xVal, y: yVal, t: tVal });
    prevPt = { x: xVal, y: yVal };
  }

  if (currentBranch.length >= 2) {
    branches.push(currentBranch);
  }

  if (branches.length === 0) {
    return {
      normXExpr,
      normYExpr,
      xTikzExpr: '',
      yTikzExpr: '',
      branches: [],
      error: 'Không có giá trị xác định hợp lệ trên miền t đã chọn.',
    };
  }

  return {
    normXExpr,
    normYExpr,
    xTikzExpr: toTikzPlotExpression(normXExpr, 't', '\\t'),
    yTikzExpr: toTikzPlotExpression(normYExpr, 't', '\\t'),
    branches,
  };
}

export function axesMathToWorld(
  ax: Pick<TikzAxes, 'originX' | 'originY' | 'unitX' | 'unitY'> | undefined,
  mx: number,
  my: number
): { x: number; y: number } {
  if (!ax) return { x: mx, y: my };
  return {
    x: ax.originX + mx * ax.unitX,
    y: ax.originY + my * ax.unitY,
  };
}

export function worldToAxesMath(
  ax: Pick<TikzAxes, 'originX' | 'originY' | 'unitX' | 'unitY'> | undefined,
  wx: number,
  wy: number
): { x: number; y: number } {
  if (!ax) return { x: wx, y: wy };
  const ux = Math.abs(ax.unitX) > 1e-4 ? ax.unitX : 1;
  const uy = Math.abs(ax.unitY) > 1e-4 ? ax.unitY : 1;
  return {
    x: (wx - ax.originX) / ux,
    y: (wy - ax.originY) / uy,
  };
}

export function findPlotLabelWorldPos(
  pl: TikzPlotCurve,
  ax: TikzAxes | undefined
): { x: number; y: number } | null {
  if (!pl.label || pl.label.visible === false) return null;
  const targetParam = pl.label.atX;
  let bestPt: { x: number; y: number } | null = null;
  let bestDist = Infinity;

  if (pl.plotType === 'parametric') {
    if (pl.xExpression && pl.expression) {
      const evalX = evalTikzMath(normalizeUserFunctionExpr(pl.xExpression, 't'), { t: targetParam }, true);
      const evalY = evalTikzMath(normalizeUserFunctionExpr(pl.expression, 't'), { t: targetParam }, true);
      if (Number.isFinite(evalX) && Number.isFinite(evalY)) {
        bestPt = { x: evalX, y: evalY };
      }
    }
    if (!bestPt) {
      for (const branch of pl.samples) {
        for (const pt of branch) {
          const d = pt.t !== undefined ? Math.abs(pt.t - targetParam) : Math.abs(pt.x - targetParam);
          if (d < bestDist) {
            bestDist = d;
            bestPt = pt;
          }
        }
      }
    }
  } else {
    // Prefer evaluating exact math expression if valid
    if (pl.expression) {
      const evalY = evalTikzMath(normalizeUserFunctionExpr(pl.expression, 'x'), { x: targetParam }, true);
      if (Number.isFinite(evalY)) {
        bestPt = { x: targetParam, y: evalY };
      }
    }

    if (!bestPt) {
      for (const branch of pl.samples) {
        for (const pt of branch) {
          const d = Math.abs(pt.x - targetParam);
          if (d < bestDist) {
            bestDist = d;
            bestPt = pt;
          }
        }
      }
    }
  }

  if (!bestPt) return null;
  return axesMathToWorld(ax, bestPt.x, bestPt.y);
}

export function createDefaultTikzAxes(
  xmin = -4,
  xmax = 4.5,
  ymin = -1.8,
  ymax = 4,
  overrides?: Partial<TikzAxes>
): TikzAxes {
  const id = overrides?.id ?? `axes_${Date.now()}`;
  return {
    id,
    originX: 0,
    originY: 0,
    xMin: round2(xmin),
    xMax: round2(xmax),
    yMin: round2(ymin),
    yMax: round2(ymax),
    unitX: 1,
    unitY: 1,
    lockUnitRatio: false,
    tickStyle: 'ticks_and_one',
    showUnitDot: true,
    showGrid: false,
    color: '#0f172a',
    originLabel: { text: '$O$', pos: 'below right', visible: true },
    xLabel: { text: '$x$', pos: 'above', visible: true },
    yLabel: { text: '$y$', pos: 'left', visible: true },
    unitXLabel: { text: '$1$', pos: 'below', visible: true },
    unitYLabel: { text: '$1$', pos: 'left', visible: false },
    ...overrides,
  };
}

/**
 * Creates a clean coordinate-plane scene with interactive Oxy axes, unit ticks, and adjustable origin & scale.
 */
export function createPlotCoordinateState(
  xmin = -4,
  xmax = 4.5,
  ymin = -1.8,
  ymax = 4
): TikzSceneState {
  const ax = createDefaultTikzAxes(xmin, xmax, ymin, ymax);
  return {
    points: [],
    segments: [],
    circles: [],
    polygons: [],
    labels: [],
    axes: [ax],
    plots: [],
  };
}

/**
 * Ensures the scene has an interactive TikzAxes if requested, without overriding dragged origin/unit scaling.
 */
export function ensureOxyAxesInState(
  state: TikzSceneState,
  xmin: number,
  xmax: number,
  ymin: number,
  ymax: number
): TikzSceneState {
  if (state.axes && state.axes.length > 0) {
    return state;
  }

  // Upgrade legacy auto-axes if present without destroying user objects
  const hasLegacyAutoAxes = state.points.some((p) => p.id.startsWith('pt_ax_x1_'));
  if (hasLegacyAutoAxes) {
    const cleanPoints = state.points.filter((p) => !p.id.startsWith('pt_ax_'));
    const cleanSegs = state.segments.filter((s) => !s.id.startsWith('seg_ax_'));
    const cleanLabels = state.labels.filter((l) => !l.id.startsWith('lbl_ax_'));
    const ax = createDefaultTikzAxes(xmin, xmax, ymin, ymax);
    return {
      ...state,
      points: cleanPoints,
      segments: cleanSegs,
      labels: cleanLabels,
      axes: [ax],
      plots: (state.plots ?? []).map((pl) => ({ ...pl, axesId: pl.axesId ?? ax.id })),
    };
  }

  const ax = createDefaultTikzAxes(xmin, xmax, ymin, ymax);
  return {
    ...state,
    axes: [ax],
    plots: (state.plots ?? []).map((pl) => ({ ...pl, axesId: pl.axesId ?? ax.id })),
  };
}

export const PLOT_FILL_OX_ID = '__ox__' as const;

function cleanIntersectionRoot(val: number): number {
  const r2 = round2(val);
  if (Math.abs(val - r2) < 1e-3) return Object.is(r2, -0) ? 0 : r2;
  const r3 = Math.round(val * 1000) / 1000;
  return Object.is(r3, -0) ? 0 : r3;
}

/**
 * Finds real intersection x-coordinates between two Cartesian function plots
 * (or between a function plot and the Ox axis y = 0 when plot2 === PLOT_FILL_OX_ID).
 */
export function findFunctionPlotIntersections(
  plot1: TikzPlotCurve,
  plot2: TikzPlotCurve | typeof PLOT_FILL_OX_ID,
  ax?: TikzAxes
): number[] {
  if (plot1.plotType === 'parametric') return [];
  if (plot2 !== PLOT_FILL_OX_ID && plot2.plotType === 'parametric') return [];

  const expr1 = normalizeUserFunctionExpr(plot1.expression, 'x');
  const expr2 =
    plot2 === PLOT_FILL_OX_ID
      ? null
      : normalizeUserFunctionExpr(plot2.expression, 'x');

  const evalF1 = (x: number): number => evalTikzMath(expr1, { x }, true);
  const evalF2 = (x: number): number =>
    expr2 === null ? 0 : evalTikzMath(expr2, { x }, true);
  const evalDiff = (x: number): number => {
    const y1 = evalF1(x);
    const y2 = evalF2(x);
    if (!Number.isFinite(y1) || !Number.isFinite(y2)) return Number.NaN;
    return y1 - y2;
  };

  let dMin = Math.max(
    plot1.domainMin,
    plot2 === PLOT_FILL_OX_ID ? -Infinity : plot2.domainMin,
    ax ? ax.xMin : -Infinity
  );
  let dMax = Math.min(
    plot1.domainMax,
    plot2 === PLOT_FILL_OX_ID ? Infinity : plot2.domainMax,
    ax ? ax.xMax : Infinity
  );

  if (!Number.isFinite(dMin) || !Number.isFinite(dMax) || dMin >= dMax - 1e-6) {
    dMin = ax?.xMin ?? -6;
    dMax = ax?.xMax ?? 6;
  }

  const N = 400;
  const step = (dMax - dMin) / N;
  const xs: number[] = [];
  const ds: number[] = [];

  for (let i = 0; i <= N; i++) {
    const x = dMin + i * step;
    xs.push(x);
    ds.push(evalDiff(x));
  }

  const rawRoots: number[] = [];

  for (let i = 0; i <= N; i++) {
    const di = ds[i];
    if (!Number.isFinite(di)) continue;
    if (Math.abs(di) < 1e-6) {
      rawRoots.push(xs[i]);
    }
    if (i < N) {
      const dj = ds[i + 1];
      if (Number.isFinite(dj) && di * dj < 0) {
        // Bisection refinement
        let lo = xs[i];
        let hi = xs[i + 1];
        let fLo = di;
        let valid = true;
        for (let iter = 0; iter < 34; iter++) {
          const mid = 0.5 * (lo + hi);
          const fMid = evalDiff(mid);
          if (!Number.isFinite(fMid)) {
            valid = false;
            break;
          }
          if (Math.abs(fMid) < 1e-10) {
            lo = hi = mid;
            break;
          }
          if (fLo * fMid <= 0) {
            hi = mid;
          } else {
            lo = mid;
            fLo = fMid;
          }
        }
        if (valid) {
          const root = 0.5 * (lo + hi);
          const fRoot = evalDiff(root);
          // Reject vertical asymptotes (where f changes sign across an infinite jump)
          const fLeft = evalDiff(Math.max(dMin, root - 1e-5));
          const fRight = evalDiff(Math.min(dMax, root + 1e-5));
          if (
            Number.isFinite(fRoot) &&
            Math.abs(fRoot) < 1e-2 &&
            (!Number.isFinite(fLeft) || !Number.isFinite(fRight) || Math.abs(fLeft - fRight) < 5)
          ) {
            rawRoots.push(root);
          }
        }
      }
    }

    // Check tangent touch (local minimum of |d(x)| without sign change)
    if (i > 0 && i < N) {
      const dPrev = ds[i - 1];
      const dNext = ds[i + 1];
      if (
        Number.isFinite(dPrev) &&
        Number.isFinite(dNext) &&
        Math.abs(di) <= Math.abs(dPrev) &&
        Math.abs(di) <= Math.abs(dNext) &&
        Math.abs(di) < 0.08
      ) {
        let a = xs[i - 1];
        let b = xs[i + 1];
        const phi = (Math.sqrt(5) - 1) / 2;
        for (let iter = 0; iter < 26; iter++) {
          const c = b - phi * (b - a);
          const d = a + phi * (b - a);
          const fc = Math.abs(evalDiff(c));
          const fd = Math.abs(evalDiff(d));
          if (!Number.isFinite(fc) || !Number.isFinite(fd)) break;
          if (fc < fd) b = d;
          else a = c;
        }
        const best = 0.5 * (a + b);
        const fBest = evalDiff(best);
        if (Number.isFinite(fBest) && Math.abs(fBest) < 1e-3) {
          rawRoots.push(best);
        }
      }
    }
  }

  rawRoots.sort((a, b) => a - b);
  const deduped: number[] = [];
  for (const r of rawRoots) {
    if (deduped.length === 0 || Math.abs(r - deduped[deduped.length - 1]) > 1e-2) {
      deduped.push(r);
    }
  }

  return deduped.map(cleanIntersectionRoot);
}

/**
 * Samples the enclosed region(s) between two Cartesian function plots (or a plot and Ox)
 * over [fill.xMin, fill.xMax], returning closed world-coordinate polygons ready for SVG rendering.
 */
export function buildPlotFillPolygons(
  fill: TikzPlotFill,
  plots: TikzPlotCurve[],
  axesList?: TikzAxes[]
): Array<Array<{ x: number; y: number }>> {
  const p1 = plots.find((p) => p.id === fill.plot1Id);
  const p2 =
    fill.plot2Id === PLOT_FILL_OX_ID
      ? PLOT_FILL_OX_ID
      : plots.find((p) => p.id === fill.plot2Id);

  if (!p1 || !p2) return [];
  if (p1.plotType === 'parametric') return [];
  if (p2 !== PLOT_FILL_OX_ID && p2.plotType === 'parametric') return [];

  const a = Math.min(fill.xMin, fill.xMax);
  const b = Math.max(fill.xMin, fill.xMax);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < 1e-6) return [];

  const targetAxesId =
    fill.axesId ?? p1.axesId ?? (p2 !== PLOT_FILL_OX_ID ? p2.axesId : undefined);
  const ax = targetAxesId
    ? axesList?.find((item) => item.id === targetAxesId)
    : axesList?.[0];

  const expr1 = normalizeUserFunctionExpr(p1.expression, 'x');
  const expr2 =
    p2 === PLOT_FILL_OX_ID ? null : normalizeUserFunctionExpr(p2.expression, 'x');

  const maxAbsY = ax
    ? Math.max(Math.abs(ax.yMin), Math.abs(ax.yMax), 10) * 6
    : 120;
  const maxJump = ax
    ? Math.max(Math.abs(ax.yMax - ax.yMin), 10) * 3
    : 60;

  const steps = 160;
  const dx = (b - a) / steps;

  const runs: Array<Array<{ x: number; y1: number; y2: number }>> = [];
  let current: Array<{ x: number; y1: number; y2: number }> = [];

  for (let i = 0; i <= steps; i++) {
    const x = i === steps ? b : a + i * dx;
    const y1 = evalTikzMath(expr1, { x }, true);
    const y2 = expr2 === null ? 0 : evalTikzMath(expr2, { x }, true);
    const valid =
      Number.isFinite(y1) &&
      Number.isFinite(y2) &&
      Math.abs(y1) <= maxAbsY &&
      Math.abs(y2) <= maxAbsY;

    if (!valid) {
      if (current.length >= 2) runs.push(current);
      current = [];
      continue;
    }

    if (current.length > 0) {
      const prev = current[current.length - 1];
      if (Math.abs(y1 - prev.y1) > maxJump || Math.abs(y2 - prev.y2) > maxJump) {
        if (current.length >= 2) runs.push(current);
        current = [];
      }
    }

    current.push({ x, y1, y2 });
  }

  if (current.length >= 2) runs.push(current);

  return runs.map((run) => {
    const topPts = run.map((pt) => axesMathToWorld(ax, pt.x, pt.y1));
    const botPts = run
      .slice()
      .reverse()
      .map((pt) => axesMathToWorld(ax, pt.x, pt.y2));
    return [...topPts, ...botPts];
  });
}

