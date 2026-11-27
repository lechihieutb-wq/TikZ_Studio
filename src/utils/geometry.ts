import { TikzPoint, TikzSceneState, TikzTransformConfig } from '../types/tikz';

export function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function formatNum(value: number): string {
  const r = round2(value);
  if (Object.is(r, -0) || r === 0) return '0';
  return Number.isInteger(r) ? String(r) : String(r);
}

export function distance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

export function rotatePointAround(
  x: number,
  y: number,
  deg: number,
  px: number,
  py: number
): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - px;
  const dy = y - py;
  return {
    x: round2(px + dx * cos - dy * sin),
    y: round2(py + dx * sin + dy * cos),
  };
}

export function applyTransform(
  x: number,
  y: number,
  transform?: TikzTransformConfig
): { x: number; y: number } {
  if (!transform || transform.mode !== 'scope') {
    return { x, y };
  }
  const rotated = rotatePointAround(
    x,
    y,
    transform.rotateDeg,
    transform.pivotX,
    transform.pivotY
  );
  return {
    x: round2(rotated.x + transform.translateX),
    y: round2(rotated.y + transform.translateY),
  };
}

export function inverseTransform(
  wx: number,
  wy: number,
  transform?: TikzTransformConfig
): { x: number; y: number } {
  if (!transform || transform.mode !== 'scope') {
    return { x: wx, y: wy };
  }
  const ux = wx - transform.translateX;
  const uy = wy - transform.translateY;
  return rotatePointAround(
    ux,
    uy,
    -transform.rotateDeg,
    transform.pivotX,
    transform.pivotY
  );
}

export function computeCentroid(points: TikzPoint[]): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return {
    x: round2(sx / points.length),
    y: round2(sy / points.length),
  };
}

export function getNextPointName(existingPoints: TikzPoint[]): string {
  const used = new Set(existingPoints.map((p) => p.name));
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (let i = 0; i < letters.length; i++) {
    if (!used.has(letters[i])) return letters[i];
  }
  let idx = 1;
  while (used.has(`P${idx}`)) {
    idx++;
  }
  return `P${idx}`;
}

export function getCircleRadius(
  circle: { centerId: string; radiusPointId?: string; radiusValue?: number },
  pointsMap: Map<string, TikzPoint>
): number {
  const center = pointsMap.get(circle.centerId);
  if (!center) return circle.radiusValue ?? 1;
  if (circle.radiusPointId) {
    const rp = pointsMap.get(circle.radiusPointId);
    if (rp) {
      return round2(Math.max(0.05, distance(center.x, center.y, rp.x, rp.y)));
    }
  }
  return round2(Math.max(0.05, circle.radiusValue ?? 1));
}

export function createBakedTransformedScene(
  baseScene: TikzSceneState,
  deg: number,
  dx: number,
  dy: number,
  pivotX: number,
  pivotY: number
): TikzSceneState {
  return {
    ...baseScene,
    points: baseScene.points.map((p) => {
      const r = rotatePointAround(p.x, p.y, deg, pivotX, pivotY);
      return {
        ...p,
        x: round2(r.x + dx),
        y: round2(r.y + dy),
      };
    }),
    labels: baseScene.labels.map((l) => {
      const r = rotatePointAround(l.x, l.y, deg, pivotX, pivotY);
      return {
        ...l,
        x: round2(r.x + dx),
        y: round2(r.y + dy),
      };
    }),
    transform: {
      mode: 'bake',
      rotateDeg: round2(deg),
      translateX: round2(dx),
      translateY: round2(dy),
      pivotX: round2(pivotX),
      pivotY: round2(pivotY),
    },
  };
}

export function getLabelOffset(labelPos: TikzPoint['labelPos']): { dx: number; dy: number; anchor: 'start' | 'middle' | 'end' } {
  switch (labelPos) {
    case 'above':
      return { dx: 0, dy: -12, anchor: 'middle' };
    case 'below':
      return { dx: 0, dy: 18, anchor: 'middle' };
    case 'left':
      return { dx: -12, dy: 4, anchor: 'end' };
    case 'right':
      return { dx: 12, dy: 4, anchor: 'start' };
    case 'above left':
      return { dx: -10, dy: -10, anchor: 'end' };
    case 'above right':
      return { dx: 10, dy: -10, anchor: 'start' };
    case 'below left':
      return { dx: -10, dy: 15, anchor: 'end' };
    case 'below right':
      return { dx: 10, dy: 15, anchor: 'start' };
    default:
      return { dx: 0, dy: -12, anchor: 'middle' };
  }
}

export function getEffectiveLabelPosition(pt: TikzPoint): {
  dx: number;
  dy: number;
  anchor: 'start' | 'middle' | 'end';
  baseline: 'middle' | 'auto';
} {
  if (pt.labelOffset) {
    return {
      dx: pt.labelOffset.dx,
      dy: pt.labelOffset.dy,
      anchor: 'middle',
      baseline: 'middle',
    };
  }
  const base = getLabelOffset(pt.labelPos);
  return { ...base, baseline: 'auto' };
}

export function directionFromDelta(dxScreen: number, dyScreen: number): TikzPoint['labelPos'] {
  // Screen Y is downward, so math Y = -dyScreen
  const ang = (Math.atan2(-dyScreen, dxScreen) * 180) / Math.PI;
  if (ang >= 67.5 && ang < 112.5) return 'above';
  if (ang >= 22.5 && ang < 67.5) return 'above right';
  if (ang >= -22.5 && ang < 22.5) return 'right';
  if (ang >= -67.5 && ang < -22.5) return 'below right';
  if (ang >= -112.5 && ang < -67.5) return 'below';
  if (ang >= -157.5 && ang < -112.5) return 'below left';
  if (ang >= 157.5 || ang < -157.5) return 'left';
  return 'above left';
}

export function buildSvgArcPath(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number,
  isSector: boolean,
  toScreen: (wx: number, wy: number) => { sx: number; sy: number }
): string {
  const sRad = (startDeg * Math.PI) / 180;
  const eRad = (endDeg * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(sRad);
  const y1 = cy + radius * Math.sin(sRad);
  const x2 = cx + radius * Math.cos(eRad);
  const y2 = cy + radius * Math.sin(eRad);

  const cScreen = toScreen(cx, cy);
  const p1Screen = toScreen(x1, y1);
  const p2Screen = toScreen(x2, y2);
  const rPx = Math.hypot(p1Screen.sx - cScreen.sx, p1Screen.sy - cScreen.sy);

  let delta = endDeg - startDeg;
  while (delta > 360) delta -= 360;
  while (delta < -360) delta += 360;
  const largeArc = Math.abs(delta) > 180 ? 1 : 0;
  // Because screen Y is flipped (Y-down), counter-clockwise positive math angle maps to sweep=0
  const sweep = delta >= 0 ? 0 : 1;

  if (isSector) {
    return `M ${cScreen.sx.toFixed(2)} ${cScreen.sy.toFixed(2)} L ${p1Screen.sx.toFixed(2)} ${p1Screen.sy.toFixed(2)} A ${rPx.toFixed(2)} ${rPx.toFixed(2)} 0 ${largeArc} ${sweep} ${p2Screen.sx.toFixed(2)} ${p2Screen.sy.toFixed(2)} Z`;
  }
  return `M ${p1Screen.sx.toFixed(2)} ${p1Screen.sy.toFixed(2)} A ${rPx.toFixed(2)} ${rPx.toFixed(2)} 0 ${largeArc} ${sweep} ${p2Screen.sx.toFixed(2)} ${p2Screen.sy.toFixed(2)}`;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  'n': 'ⁿ',
  'i': 'ⁱ',
};

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  'a': 'ₐ',
  'e': 'ₑ',
  'h': 'ₕ',
  'i': 'ᵢ',
  'j': 'ⱼ',
  'k': 'ₖ',
  'm': 'ₘ',
  'n': 'ₙ',
  'o': 'ₒ',
  'p': 'ₚ',
  'r': 'ᵣ',
  's': 'ₛ',
  't': 'ₜ',
  'x': 'ₓ',
};

function toMappedScript(str: string, map: Record<string, string>, fallbackPrefix: string): string {
  const chars = [...str];
  if (chars.every((ch) => Boolean(map[ch]))) {
    return chars.map((ch) => map[ch]).join('');
  }
  return `${fallbackPrefix}${str}`;
}

export function formatLatexMathLabel(raw: string): string {
  return raw
    .replace(/^\$|\$$/g, '')
    .replace(/\\left\(/g, '(')
    .replace(/\\right\)/g, ')')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1/$2')
    .replace(/\\sqrt\{([^}]+)\}/g, '√($1)')
    .replace(/\\overline\{([^}]+)\}/g, '$1̄')
    .replace(/\\vec\{([^}]+)\}/g, '$1⃗')
    .replace(/\\bar\{([^}]+)\}/g, '$1̄')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\^\\circ/g, '°')
    .replace(/\\circ/g, '°')
    .replace(/\\mid\b/g, '|')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\pm\b/g, '±')
    .replace(/\\mp\b/g, '∓')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\varphi\b|\\phi\b/g, 'φ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Omega\b/g, 'Ω')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\sigma\b/g, 'σ')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\perp\b/g, '⊥')
    .replace(/\\parallel\b/g, '∥')
    .replace(/\\triangle\b/g, '△')
    .replace(/\\cong\b/g, '≅')
    .replace(/\\sim\b/g, '∼')
    .replace(/\\leq\b|\\le\b/g, '≤')
    .replace(/\\geq\b|\\ge\b/g, '≥')
    .replace(/\\neq\b|\\ne\b/g, '≠')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\in\b/g, '∈')
    .replace(/\\notin\b/g, '∉')
    .replace(/\\subset\b/g, '⊂')
    .replace(/\\cup\b/g, '∪')
    .replace(/\\cap\b/g, '∩')
    .replace(/\\Leftrightarrow\b/g, '⇔')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\rightarrow\b|\\to\b/g, '→')
    .replace(/\\forall\b/g, '∀')
    .replace(/\\exists\b/g, '∃')
    .replace(/\^\{([^}]+)\}/g, (_, s) => toMappedScript(s, SUPERSCRIPT_MAP, '^'))
    .replace(/_\{([^}]+)\}/g, (_, s) => toMappedScript(s, SUBSCRIPT_MAP, '_'))
    .replace(/\^([0-9ni])/g, (_, s) => SUPERSCRIPT_MAP[s] || `^${s}`)
    .replace(/_([0-9aehijkmnoprstx])/g, (_, s) => SUBSCRIPT_MAP[s] || `_${s}`);
}

export function rectIntersectsRect(
  ax1: number,
  ay1: number,
  ax2: number,
  ay2: number,
  bx1: number,
  by1: number,
  bx2: number,
  by2: number
): boolean {
  const aMinX = Math.min(ax1, ax2);
  const aMaxX = Math.max(ax1, ax2);
  const aMinY = Math.min(ay1, ay2);
  const aMaxY = Math.max(ay1, ay2);
  const bMinX = Math.min(bx1, bx2);
  const bMaxX = Math.max(bx1, bx2);
  const bMinY = Math.min(by1, by2);
  const bMaxY = Math.max(by1, by2);
  return aMinX <= bMaxX && aMaxX >= bMinX && aMinY <= bMaxY && aMaxY >= bMinY;
}

function segmentsIntersect2D(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
    (p3y - p1y) * (p2x - p1x) - (p2y - p1y) * (p3x - p1x);
  const d1 = ccw(cx, cy, dx, dy, ax, ay);
  const d2 = ccw(cx, cy, dx, dy, bx, by);
  const d3 = ccw(ax, ay, bx, by, cx, cy);
  const d4 = ccw(ax, ay, bx, by, dx, dy);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  const onSeg = (px: number, py: number, qx: number, qy: number, rx: number, ry: number) =>
    Math.min(px, rx) - 1e-6 <= qx &&
    qx <= Math.max(px, rx) + 1e-6 &&
    Math.min(py, ry) - 1e-6 <= qy &&
    qy <= Math.max(py, ry) + 1e-6;
  if (Math.abs(d1) < 1e-6 && onSeg(cx, cy, ax, ay, dx, dy)) return true;
  if (Math.abs(d2) < 1e-6 && onSeg(cx, cy, bx, by, dx, dy)) return true;
  if (Math.abs(d3) < 1e-6 && onSeg(ax, ay, cx, cy, bx, by)) return true;
  if (Math.abs(d4) < 1e-6 && onSeg(ax, ay, dx, dy, bx, by)) return true;
  return false;
}

export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  if (
    (x1 >= minX && x1 <= maxX && y1 >= minY && y1 <= maxY) ||
    (x2 >= minX && x2 <= maxX && y2 >= minY && y2 <= maxY)
  ) {
    return true;
  }
  if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX) return false;
  if (Math.max(y1, y2) < minY || Math.min(y1, y2) > maxY) return false;
  return (
    segmentsIntersect2D(x1, y1, x2, y2, minX, minY, maxX, minY) ||
    segmentsIntersect2D(x1, y1, x2, y2, maxX, minY, maxX, maxY) ||
    segmentsIntersect2D(x1, y1, x2, y2, maxX, maxY, minX, maxY) ||
    segmentsIntersect2D(x1, y1, x2, y2, minX, maxY, minX, minY)
  );
}

export function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const closestX = Math.max(minX, Math.min(cx, maxX));
  const closestY = Math.max(minY, Math.min(cy, maxY));
  const minDistSq = (cx - closestX) ** 2 + (cy - closestY) ** 2;
  if (minDistSq > r * r) return false;

  const farX = Math.abs(cx - minX) > Math.abs(cx - maxX) ? minX : maxX;
  const farY = Math.abs(cy - minY) > Math.abs(cy - maxY) ? minY : maxY;
  const maxDistSq = (cx - farX) ** 2 + (cy - farY) ** 2;
  return maxDistSq >= r * r;
}


