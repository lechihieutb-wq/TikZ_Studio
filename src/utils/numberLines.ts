import {
  NumberLineArrowStyle,
  NumberLineDisplayMode,
  NumberLineInterval,
  NumberLineOperation,
  NumberLineSet,
  TikzNumberLineProblem,
} from '../types/tikz';
import { formatNum, round2 } from './geometry';

export interface NumberLineArrowOption {
  value: NumberLineArrowStyle;
  label: string;
  tikzOpt: string;
  hasLeftArrow: boolean;
  hasRightArrow: boolean;
  requiresArrowsMeta: boolean;
}

export const NUMBER_LINE_ARROW_OPTIONS: NumberLineArrowOption[] = [
  {
    value: 'stealth',
    label: 'Stealth',
    tikzOpt: '-{Stealth[length=3mm]}',
    hasLeftArrow: false,
    hasRightArrow: true,
    requiresArrowsMeta: true,
  },
  {
    value: 'latex',
    label: 'Latex',
    tikzOpt: '-{Latex[length=3mm]}',
    hasLeftArrow: false,
    hasRightArrow: true,
    requiresArrowsMeta: true,
  },
  {
    value: 'triangle',
    label: 'Tam giác',
    tikzOpt: '-{Triangle[length=3mm, width=2.2mm]}',
    hasLeftArrow: false,
    hasRightArrow: true,
    requiresArrowsMeta: true,
  },
  {
    value: 'to',
    label: 'Nét mảnh',
    tikzOpt: '->',
    hasLeftArrow: false,
    hasRightArrow: true,
    requiresArrowsMeta: false,
  },
  {
    value: 'straight_barb',
    label: 'Chữ V',
    tikzOpt: '-{Straight Barb[length=2.8mm]}',
    hasLeftArrow: false,
    hasRightArrow: true,
    requiresArrowsMeta: true,
  },
  {
    value: 'double_stealth',
    label: 'Hai đầu',
    tikzOpt: '{Stealth[length=3mm]}-{Stealth[length=3mm]}',
    hasLeftArrow: true,
    hasRightArrow: true,
    requiresArrowsMeta: true,
  },
  {
    value: 'none',
    label: 'Không',
    tikzOpt: '',
    hasLeftArrow: false,
    hasRightArrow: false,
    requiresArrowsMeta: false,
  },
];

export function getNumberLineArrowOption(
  style?: NumberLineArrowStyle
): NumberLineArrowOption {
  return (
    NUMBER_LINE_ARROW_OPTIONS.find((o) => o.value === style) ??
    NUMBER_LINE_ARROW_OPTIONS[0]
  );
}

function formatSetNameLatex(name: string): string {
  return name
    .replace(/∩/g, '\\cap ')
    .replace(/∪/g, '\\cup ')
    .replace(/ℝ/g, '\\mathbb{R}')
    .replace(/\s*\\\s*(?![a-zA-Z])/g, ' \\setminus ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EPS = 1e-9;

export function isFiniteEndpoint(v: number): boolean {
  return Number.isFinite(v);
}

function isSingletonInterval(iv: NumberLineInterval): boolean {
  return (
    Number.isFinite(iv.left) &&
    Number.isFinite(iv.right) &&
    Math.abs(iv.left - iv.right) < EPS &&
    iv.leftClosed &&
    iv.rightClosed
  );
}

function parseUnionExpr(expr: string): NumberLineInterval[] | null {
  const s = expr
    .trim()
    .replace(/\s+/g, '')
    .replace(/∞/g, 'oo')
    .replace(/\+oo/gi, '+Infinity')
    .replace(/-oo/gi, '-Infinity')
    .replace(/\boo\b/gi, 'Infinity');

  if (!s) return null;
  if (/^(R|ℝ|RR)$/i.test(s)) {
    return [{ left: -Infinity, leftClosed: false, right: Infinity, rightClosed: false }];
  }
  if (/^(empty|∅|emptyset|rỗng)$/i.test(s)) {
    return [];
  }

  // Union of pieces: [-2;1)∪(2;5] or {1;2;3}
  const parts = s.split(/∪|U/i).map((p) => p.trim()).filter(Boolean);
  const out: NumberLineInterval[] = [];
  for (const part of parts) {
    if (/^(R|ℝ|RR)$/i.test(part)) {
      out.push({ left: -Infinity, leftClosed: false, right: Infinity, rightClosed: false });
      continue;
    }
    if (/^(empty|∅|emptyset|rỗng)$/i.test(part)) {
      continue;
    }
    // Discrete element set: {1; 2; 3} or {1, 2, 3}
    const braceMatch = part.match(/^\{([^}]*)\}$/);
    if (braceMatch) {
      const inner = braceMatch[1].trim();
      if (!inner) continue;
      const sep = inner.includes(';') ? ';' : ',';
      const tokens = inner.split(sep).map((t) => t.trim()).filter(Boolean);
      for (const tok of tokens) {
        const v = parseEndpoint(tok);
        if (!Number.isFinite(v)) return null;
        out.push({ left: v, leftClosed: true, right: v, rightClosed: true });
      }
      continue;
    }
    const m = part.match(/^([\(\[])\s*([^;,\]]+)[,;]\s*([^\)\]]+)\s*([\)\]])$/);
    if (!m) return null;
    const leftClosed = m[1] === '[';
    const rightClosed = m[4] === ']';
    const left = parseEndpoint(m[2]);
    const right = parseEndpoint(m[3]);
    if (Number.isNaN(left) || Number.isNaN(right)) return null;
    if (left > right + EPS) return null;
    if (Math.abs(left - right) < EPS && !(leftClosed && rightClosed)) {
      // empty open singleton
      continue;
    }
    out.push({ left, leftClosed, right, rightClosed });
  }
  return normalizeIntervals(out);
}

/** Parse Vietnamese/SGK interval & set notation: [-2; 1), {1; 2; 3}, R \ {0}, (-oo; 2), [1; +oo), R, ∅ */
export function parseIntervalNotation(raw: string): NumberLineInterval[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('\\')) {
    const segs = trimmed.split('\\');
    if (segs.some((seg) => !seg.trim())) return null;
    let acc = parseUnionExpr(segs[0]);
    if (!acc) return null;
    for (let i = 1; i < segs.length; i++) {
      const sub = parseUnionExpr(segs[i]);
      if (!sub) return null;
      acc = differenceLists(acc, sub);
    }
    return acc;
  }
  return parseUnionExpr(trimmed);
}

function parseEndpoint(tok: string): number {
  const t = tok.trim().toLowerCase();
  if (t === '+infinity' || t === 'infinity' || t === '+inf' || t === 'inf') return Infinity;
  if (t === '-infinity' || t === '-inf') return -Infinity;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
}

export function formatEndpoint(v: number): string {
  if (v === Infinity) return '+\\infty';
  if (v === -Infinity) return '-\\infty';
  return formatNum(v);
}

export function formatInterval(iv: NumberLineInterval): string {
  if (isSingletonInterval(iv)) {
    return `\\{${formatEndpoint(iv.left)}\\}`;
  }
  const l = iv.leftClosed ? '[' : '(';
  const r = iv.rightClosed ? ']' : ')';
  return `${l}${formatEndpoint(iv.left)}; ${formatEndpoint(iv.right)}${r}`;
}

export function formatIntervals(ivs: NumberLineInterval[]): string {
  if (!ivs.length) return '\\emptyset';
  const parts: string[] = [];
  let singletons: string[] = [];
  const flushSingletons = () => {
    if (singletons.length) {
      parts.push(`\\{${singletons.join('; ')}\\}`);
      singletons = [];
    }
  };
  for (const iv of ivs) {
    if (isSingletonInterval(iv)) {
      singletons.push(formatEndpoint(iv.left));
    } else {
      flushSingletons();
      parts.push(formatInterval(iv));
    }
  }
  flushSingletons();
  return parts.join(' \\cup ');
}

export function formatIntervalsPlain(ivs: NumberLineInterval[]): string {
  if (!ivs.length) return '∅';
  const parts: string[] = [];
  let singletons: string[] = [];
  const flushSingletons = () => {
    if (singletons.length) {
      parts.push(`{${singletons.join('; ')}}`);
      singletons = [];
    }
  };
  for (const iv of ivs) {
    if (isSingletonInterval(iv)) {
      singletons.push(String(round2(iv.left)));
    } else {
      flushSingletons();
      const l = iv.leftClosed ? '[' : '(';
      const r = iv.rightClosed ? ']' : ')';
      const left = iv.left === -Infinity ? '-∞' : iv.left === Infinity ? '+∞' : String(round2(iv.left));
      const right = iv.right === Infinity ? '+∞' : iv.right === -Infinity ? '-∞' : String(round2(iv.right));
      parts.push(`${l}${left}; ${right}${r}`);
    }
  }
  flushSingletons();
  return parts.join(' ∪ ');
}

/** Sort & merge overlapping intervals (respecting open/closed endpoints). */
export function normalizeIntervals(ivs: NumberLineInterval[]): NumberLineInterval[] {
  const valid = ivs
    .filter((iv) => iv.left < iv.right - EPS || (Math.abs(iv.left - iv.right) < EPS && iv.leftClosed && iv.rightClosed))
    .map((iv) => ({ ...iv }));
  if (!valid.length) return [];
  valid.sort((a, b) => a.left - b.left || Number(b.leftClosed) - Number(a.leftClosed));
  const merged: NumberLineInterval[] = [];
  for (const iv of valid) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push({ ...iv });
      continue;
    }
    // Can merge if overlap or touch with at least one closed side at contact
    const gap = iv.left - last.right;
    const touching =
      Math.abs(gap) < EPS && (last.rightClosed || iv.leftClosed);
    const overlapping = iv.left < last.right - EPS;
    if (overlapping || touching) {
      if (iv.right > last.right + EPS) {
        last.right = iv.right;
        last.rightClosed = iv.rightClosed;
      } else if (Math.abs(iv.right - last.right) < EPS) {
        last.rightClosed = last.rightClosed || iv.rightClosed;
      }
      if (Math.abs(iv.left - last.left) < EPS) {
        last.leftClosed = last.leftClosed || iv.leftClosed;
      }
    } else {
      merged.push({ ...iv });
    }
  }
  return merged;
}

export function complementIntervals(ivs: NumberLineInterval[]): NumberLineInterval[] {
  const norm = normalizeIntervals(ivs);
  if (!norm.length) {
    return [{ left: -Infinity, leftClosed: false, right: Infinity, rightClosed: false }];
  }
  const out: NumberLineInterval[] = [];
  // Before first
  const first = norm[0];
  if (first.left > -Infinity) {
    out.push({
      left: -Infinity,
      leftClosed: false,
      right: first.left,
      rightClosed: !first.leftClosed,
    });
  } else if (!first.leftClosed && first.left === -Infinity) {
    // starts open at -∞ — nothing before
  } else if (first.left === -Infinity && first.leftClosed) {
    // unusual closed at -∞ — nothing before
  }

  for (let i = 0; i < norm.length - 1; i++) {
    const a = norm[i];
    const b = norm[i + 1];
    const left = a.right;
    const leftClosed = !a.rightClosed;
    const right = b.left;
    const rightClosed = !b.leftClosed;
    if (left < right - EPS || (Math.abs(left - right) < EPS && leftClosed && rightClosed)) {
      out.push({ left, leftClosed, right, rightClosed });
    }
  }

  const last = norm[norm.length - 1];
  if (last.right < Infinity) {
    out.push({
      left: last.right,
      leftClosed: !last.rightClosed,
      right: Infinity,
      rightClosed: false,
    });
  }
  return normalizeIntervals(out);
}

function intersectTwo(a: NumberLineInterval, b: NumberLineInterval): NumberLineInterval | null {
  const left = Math.max(a.left, b.left);
  const right = Math.min(a.right, b.right);
  if (right < left - EPS) return null;
  const leftClosed =
    (Math.abs(left - a.left) < EPS ? a.leftClosed : true) &&
    (Math.abs(left - b.left) < EPS ? b.leftClosed : true) &&
    (left > a.left + EPS || a.leftClosed || Math.abs(left - a.left) >= EPS) &&
    (left > b.left + EPS || b.leftClosed || Math.abs(left - b.left) >= EPS);
  // cleaner:
  const lc =
    (left > a.left + EPS || a.leftClosed) && (left > b.left + EPS || b.leftClosed);
  const rc =
    (right < a.right - EPS || a.rightClosed) && (right < b.right - EPS || b.rightClosed);
  if (Math.abs(left - right) < EPS && !(lc && rc)) return null;
  return { left, leftClosed: lc, right, rightClosed: rc };
}

function intersectLists(A: NumberLineInterval[], B: NumberLineInterval[]): NumberLineInterval[] {
  const out: NumberLineInterval[] = [];
  for (const a of A) {
    for (const b of B) {
      const iv = intersectTwo(a, b);
      if (iv) out.push(iv);
    }
  }
  return normalizeIntervals(out);
}

function unionLists(A: NumberLineInterval[], B: NumberLineInterval[]): NumberLineInterval[] {
  return normalizeIntervals([...A, ...B]);
}

function differenceLists(A: NumberLineInterval[], B: NumberLineInterval[]): NumberLineInterval[] {
  // A \ B = A ∩ complement(B)
  return intersectLists(A, complementIntervals(B));
}

export function computeOperation(
  sets: NumberLineSet[],
  operation: NumberLineOperation
): NumberLineInterval[] {
  if (!sets.length) return [];
  if (operation === 'single') return normalizeIntervals(sets[0]?.intervals ?? []);
  if (operation === 'complement') return complementIntervals(sets[0]?.intervals ?? []);
  if (operation === 'complement_b') {
    return complementIntervals((sets[1] ?? sets[0])?.intervals ?? []);
  }
  const A = normalizeIntervals(sets[0]?.intervals ?? []);
  const B = normalizeIntervals(sets[1]?.intervals ?? []);
  if (operation === 'intersection') return intersectLists(A, B);
  if (operation === 'union') return unionLists(A, B);
  if (operation === 'difference') return differenceLists(A, B);
  if (operation === 'difference_ba') return differenceLists(B, A);
  if (operation === 'sym_diff') {
    return normalizeIntervals([...differenceLists(A, B), ...differenceLists(B, A)]);
  }
  return [];
}

export function operationSymbol(op: NumberLineOperation): string {
  switch (op) {
    case 'intersection':
      return '\\cap';
    case 'union':
      return '\\cup';
    case 'difference':
    case 'difference_ba':
      return '\\setminus';
    case 'complement':
    case 'complement_b':
      return 'C_{\\mathbb{R}}';
    case 'sym_diff':
      return '\\triangle';
    default:
      return '';
  }
}

export function operationLabelPlain(op: NumberLineOperation): string {
  switch (op) {
    case 'intersection':
      return 'Giao ∩';
    case 'union':
      return 'Hợp ∪';
    case 'difference':
      return 'Hiệu A \\ B';
    case 'difference_ba':
      return 'Hiệu B \\ A';
    case 'complement':
      return 'Phần bù ℝ \\ A';
    case 'complement_b':
      return 'Phần bù ℝ \\ B';
    case 'sym_diff':
      return 'Đối xứng A △ B';
    default:
      return 'Tập hợp';
  }
}

export function defaultResultName(sets: NumberLineSet[], op: NumberLineOperation): string {
  const a = sets[0]?.name || 'A';
  const b = sets[1]?.name || 'B';
  switch (op) {
    case 'intersection':
      return `${a} ∩ ${b}`;
    case 'union':
      return `${a} ∪ ${b}`;
    case 'difference':
      return `${a} \\ ${b}`;
    case 'difference_ba':
      return `${b} \\ ${a}`;
    case 'complement':
      return `ℝ \\ ${a}`;
    case 'complement_b':
      return `ℝ \\ ${(sets[1] ?? sets[0])?.name || 'B'}`;
    case 'sym_diff':
      return `(${a} \\ ${b}) ∪ (${b} \\ ${a})`;
    default:
      return a;
  }
}

export function createNumberLineProblem(
  partial?: Partial<TikzNumberLineProblem>
): TikzNumberLineProblem {
  const sets: NumberLineSet[] = partial?.sets ?? [
    {
      id: `set_${Date.now()}_A`,
      name: 'A',
      intervals: [{ left: -2, leftClosed: true, right: 1, rightClosed: false }],
      color: '#2563eb',
    },
    {
      id: `set_${Date.now()}_B`,
      name: 'B',
      intervals: [{ left: 0, leftClosed: false, right: 3, rightClosed: true }],
      color: '#dc2626',
    },
  ];
  const operation: NumberLineOperation = partial?.operation ?? 'intersection';
  const resultIntervals = computeOperation(sets, operation);
  return {
    id: partial?.id ?? `nline_${Date.now()}`,
    sets,
    operation,
    resultName: partial?.resultName ?? defaultResultName(sets, operation),
    resultIntervals,
    displayMode: partial?.displayMode ?? 'stacked',
    arrowStyle: partial?.arrowStyle ?? 'stealth',
    showSetNames: partial?.showSetNames ?? true,
    showResultName: partial?.showResultName ?? true,
    resultDetailMode: partial?.resultDetailMode ?? 'full',
    originX: partial?.originX ?? 0,
    originY: partial?.originY ?? 0,
    xMin: partial?.xMin ?? -5,
    xMax: partial?.xMax ?? 5,
    rowGap: partial?.rowGap ?? 1.4,
    hidden: false,
  };
}

export function recomputeNumberLineProblem(p: TikzNumberLineProblem): TikzNumberLineProblem {
  return {
    ...p,
    resultIntervals: computeOperation(p.sets, p.operation),
    resultName: p.resultName || defaultResultName(p.sets, p.operation),
  };
}

/** Collect finite tick values from a single list of intervals. */
export function collectIntervalTicks(intervals: NumberLineInterval[]): number[] {
  const vals = new Set<number>();
  const add = (v: number) => {
    if (Number.isFinite(v)) vals.add(round2(v));
  };
  for (const iv of intervals) {
    add(iv.left);
    add(iv.right);
  }
  return Array.from(vals).sort((a, b) => a - b);
}

/** Collect finite tick values from all endpoints in a problem. */
export function collectTicks(p: TikzNumberLineProblem): number[] {
  const vals = new Set<number>();
  const add = (v: number) => {
    if (Number.isFinite(v)) vals.add(round2(v));
  };
  for (const s of p.sets) {
    for (const iv of s.intervals) {
      add(iv.left);
      add(iv.right);
    }
  }
  for (const iv of p.resultIntervals ?? []) {
    add(iv.left);
    add(iv.right);
  }
  return Array.from(vals).sort((a, b) => a - b);
}

export function suggestAxisRange(p: TikzNumberLineProblem): { xMin: number; xMax: number } {
  const ticks = collectTicks(p);
  if (!ticks.length) return { xMin: -5, xMax: 5 };
  const lo = ticks[0];
  const hi = ticks[ticks.length - 1];
  const pad = Math.max(1, (hi - lo) * 0.25);
  return { xMin: round2(lo - pad), xMax: round2(hi + pad) };
}

export interface SecondaryNumberLineMarker {
  x: number;
  kind: 'left_open' | 'left_closed' | 'right_open' | 'right_closed' | 'singleton';
  sharedSide?: 'left' | 'right';
}

/** Collect brackets/singletons from input sets at finite endpoints NOT already in resultIntervals. */
export function collectSecondarySetMarkers(
  p: TikzNumberLineProblem
): SecondaryNumberLineMarker[] {
  if (p.operation === 'single') return [];
  const res = p.resultIntervals ?? [];
  const resXs = new Set<number>();
  for (const iv of res) {
    if (Number.isFinite(iv.left)) resXs.add(round2(iv.left));
    if (Number.isFinite(iv.right)) resXs.add(round2(iv.right));
  }
  const raw: SecondaryNumberLineMarker[] = [];
  const seen = new Set<string>();
  const add = (x: number, kind: SecondaryNumberLineMarker['kind']) => {
    if (!Number.isFinite(x)) return;
    const rx = round2(x);
    if (resXs.has(rx)) return;
    const key = `${rx}:${kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    raw.push({ x: rx, kind });
  };
  p.sets.forEach((s, idx) => {
    const isSubtracted =
      (p.operation === 'difference' && idx === 1) ||
      (p.operation === 'difference_ba' && idx === 0);
    const sourceIntervals = isSubtracted
      ? complementIntervals(s.intervals)
      : s.intervals;
    for (const iv of sourceIntervals) {
      if (isSingletonInterval(iv)) {
        add(iv.left, 'singleton');
      } else {
        if (Number.isFinite(iv.left)) add(iv.left, iv.leftClosed ? 'left_closed' : 'left_open');
        if (Number.isFinite(iv.right)) add(iv.right, iv.rightClosed ? 'right_closed' : 'right_open');
      }
    }
  });
  const hasLeftAt = new Set(
    raw.filter((m) => m.kind === 'left_open' || m.kind === 'left_closed').map((m) => m.x)
  );
  const hasRightAt = new Set(
    raw.filter((m) => m.kind === 'right_open' || m.kind === 'right_closed').map((m) => m.x)
  );
  return raw.map((m) => {
    if ((m.kind === 'left_open' || m.kind === 'left_closed') && hasRightAt.has(m.x)) {
      return { ...m, sharedSide: 'right' };
    }
    if ((m.kind === 'right_open' || m.kind === 'right_closed') && hasLeftAt.has(m.x)) {
      return { ...m, sharedSide: 'left' };
    }
    return m;
  });
}

/**
 * Emit TikZ for one number-line problem (SGK style: hatched exterior, brackets, labels).
 */
export function numberLineProblemToTikz(p: TikzNumberLineProblem): string[] {
  const lines: string[] = [];
  const xMin = p.xMin;
  const xMax = p.xMax;
  const ox = p.originX ?? 0;
  const oy = p.originY ?? 0;
  const gap = p.rowGap ?? 1.4;
  const allTicks = collectTicks(p);
  const arrowOpt = getNumberLineArrowOption(p.arrowStyle);
  const showAllNames = p.showSetNames !== false;
  const isFullResult = (p.resultDetailMode ?? 'full') === 'full';
  const secondaryMarkers = isFullResult ? collectSecondarySetMarkers(p) : [];

  const rows: {
    name: string;
    intervals: NumberLineInterval[];
    color: string;
    showName: boolean;
    isResult: boolean;
  }[] = [];
  if (p.displayMode === 'stacked') {
    for (const s of p.sets) {
      rows.push({
        name: s.name,
        intervals: s.intervals,
        color: s.color || '#0f172a',
        showName: showAllNames && s.showName !== false,
        isResult: false,
      });
    }
    if (p.operation !== 'single') {
      rows.push({
        name: p.resultName || defaultResultName(p.sets, p.operation),
        intervals: p.resultIntervals ?? [],
        color: '#059669',
        showName: showAllNames && p.showResultName !== false,
        isResult: true,
      });
    }
  } else {
    // merged: only result (or single set)
    if (p.operation === 'single' && p.sets[0]) {
      rows.push({
        name: p.sets[0].name,
        intervals: p.sets[0].intervals,
        color: p.sets[0].color || '#0f172a',
        showName: showAllNames && p.sets[0].showName !== false,
        isResult: false,
      });
    } else {
      rows.push({
        name: p.resultName || defaultResultName(p.sets, p.operation),
        intervals: p.resultIntervals ?? [],
        color: '#059669',
        showName: showAllNames && p.showResultName !== false,
        isResult: true,
      });
    }
  }

  lines.push('% Trục số & tập hợp');
  if (arrowOpt.requiresArrowsMeta) {
    lines.push('%!<\\usetikzlibrary{arrows.meta}');
  }

  // Keep diagonal hatch slashes close to arrow without touching (3mm ≈ 0.30cm + 0.06 half-width + 0.03 clearance)
  const hatchLeftLimit = xMin + (arrowOpt.hasLeftArrow ? 0.39 : 0.06);
  const hatchRightLimit = xMax - (arrowOpt.hasRightArrow ? 0.39 : 0.06);
  const drawOpts = arrowOpt.tikzOpt ? `${arrowOpt.tikzOpt}, thick` : 'thick';

  let curY = oy;
  rows.forEach((row) => {
    const y = curY;
    const yStr = formatNum(y);
    const useFullTicks = row.isResult && isFullResult;
    const rowTicks = (useFullTicks ? allTicks : collectIntervalTicks(row.intervals)).filter(
      (t) => t >= xMin - EPS && t <= xMax + EPS
    );
    const laneRightEdge: number[] = [];
    const tickPlacements = rowTicks.map((t) => {
      const lbl = formatNum(t);
      const estW = Math.max(0.28, lbl.length * 0.22 + 0.14);
      const halfW = estW / 2;
      let lane = 0;
      while (laneRightEdge[lane] !== undefined && t - halfW < laneRightEdge[lane] + 0.1) {
        lane += 1;
      }
      laneRightEdge[lane] = t + halfW;
      return { t, lbl, lane };
    });
    const maxLane = tickPlacements.reduce((m, tp) => Math.max(m, tp.lane), 0);

    lines.push(`  % --- ${row.name} ---`);
    // axis with chosen arrow style
    lines.push(
      `  \\draw[${drawOpts}] (${formatNum(ox + xMin)}, ${yStr}) -- (${formatNum(ox + xMax)}, ${yStr});`
    );
    // value labels (non-overlapping lanes, \large ≈ 12-14pt, clear of \LARGE brackets)
    for (const tp of tickPlacements) {
      const xStr = formatNum(ox + tp.t);
      if (tp.lane > 0) {
        lines.push(
          `  \\draw[thin, densely dashed, black!45] (${xStr}, ${yStr}) -- (${xStr}, ${formatNum(y - (0.28 + tp.lane * 0.45))});`
        );
      }
      lines.push(
        `  \\node[below=${7 + tp.lane * 14}pt, font=\\large] at (${xStr}, ${yStr}) {$${tp.lbl}$};`
      );
    }
    // Hatch regions NOT in the set (SGK style), never touching arrowheads
    const exterior = complementIntervals(row.intervals);
    for (const iv of exterior) {
      const a = Number.isFinite(iv.left)
        ? Math.max(iv.left + 0.06, hatchLeftLimit)
        : hatchLeftLimit;
      const b = Number.isFinite(iv.right)
        ? Math.min(iv.right - 0.06, hatchRightLimit)
        : hatchRightLimit;
      if (!(b > a + 0.02)) continue;
      if (b - a < 0.16) {
        const mid = ox + (a + b) / 2;
        lines.push(
          `  \\draw[thin, black!70] (${formatNum(mid - 0.06)}, ${formatNum(y - 0.12)}) -- (${formatNum(mid + 0.06)}, ${formatNum(y + 0.12)});`
        );
      } else {
        // dense diagonal ticks at 60°
        lines.push(
          `  \\foreach \\x in {${formatNum(ox + a)},${formatNum(ox + a + 0.15)},...,${formatNum(ox + b)}} {`
        );
        lines.push(
          `    \\draw[thin, black!70] (\\x-0.06, ${formatNum(y - 0.12)}) -- (\\x+0.06, ${formatNum(y + 0.12)});`
        );
        lines.push(`  }`);
        const steps = Math.floor((b - a) / 0.15);
        const lastX = a + steps * 0.15;
        if (!Number.isFinite(iv.right) && b - lastX > 0.075) {
          lines.push(
            `  \\draw[thin, black!70] (${formatNum(ox + b - 0.06)}, ${formatNum(y - 0.12)}) -- (${formatNum(ox + b + 0.06)}, ${formatNum(y + 0.12)});`
          );
        }
      }
    }
    // Brackets (\LARGE, ~2/3 of \Huge) or singleton dots at finite endpoints of the set
    row.intervals.forEach((iv, ii) => {
      if (isSingletonInterval(iv)) {
        if (iv.left >= xMin - EPS && iv.left <= xMax + EPS) {
          lines.push(
            `  \\fill (${formatNum(ox + iv.left)}, ${yStr}) circle (2.6pt);`
          );
        }
        return;
      }
      const prevIv = ii > 0 ? row.intervals[ii - 1] : null;
      const nextIv = ii < row.intervals.length - 1 ? row.intervals[ii + 1] : null;
      const leftShared =
        prevIv !== null &&
        !isSingletonInterval(prevIv) &&
        Math.abs(iv.left - prevIv.right) < EPS;
      const rightShared =
        nextIv !== null &&
        !isSingletonInterval(nextIv) &&
        Math.abs(iv.right - nextIv.left) < EPS;
      if (Number.isFinite(iv.left) && iv.left >= xMin - EPS && iv.left <= xMax + EPS) {
        const br = iv.leftClosed ? '[' : '(';
        const bx = ox + iv.left + (leftShared ? 0.06 : 0);
        lines.push(
          `  \\node[font=\\LARGE, yshift=1pt] at (${formatNum(bx)}, ${yStr}) {$${br}$};`
        );
      }
      if (Number.isFinite(iv.right) && iv.right >= xMin - EPS && iv.right <= xMax + EPS) {
        const br = iv.rightClosed ? ']' : ')';
        const bx = ox + iv.right - (rightShared ? 0.06 : 0);
        lines.push(
          `  \\node[font=\\LARGE, yshift=1pt] at (${formatNum(bx)}, ${yStr}) {$${br}$};`
        );
      }
    });
    // In 'full' mode on result row, also draw brackets/dots on excluded/hatched endpoints from input sets
    if (useFullTicks) {
      for (const m of secondaryMarkers) {
        if (m.x < xMin - EPS || m.x > xMax + EPS) continue;
        if (m.kind === 'singleton') {
          lines.push(
            `  \\draw[thick, black!65, fill=white] (${formatNum(ox + m.x)}, ${yStr}) circle (2.4pt);`
          );
        } else {
          const br =
            m.kind === 'left_closed'
              ? '['
              : m.kind === 'left_open'
              ? '('
              : m.kind === 'right_closed'
              ? ']'
              : ')';
          const shift = m.sharedSide === 'right' ? 0.06 : m.sharedSide === 'left' ? -0.06 : 0;
          lines.push(
            `  \\node[font=\\LARGE, black!70, yshift=1pt] at (${formatNum(ox + m.x + shift)}, ${yStr}) {$${br}$};`
          );
        }
      }
    }
    // set name above left (optional)
    if (row.showName && row.name.trim()) {
      lines.push(
        `  \\node[above left, font=\\footnotesize] at (${formatNum(ox + xMin)}, ${yStr}) {$${formatSetNameLatex(row.name)}$};`
      );
    }

    curY -= Math.max(gap, 1.45 + maxLane * 0.45);
  });

  return lines;
}

/** Try parse a Vietnamese natural-language prompt into a number-line problem. */
export function parseNumberLinePrompt(prompt: string): TikzNumberLineProblem | null {
  const text = prompt.trim();
  if (!text) return null;

  let operation: NumberLineOperation | null = null;
  if (/giao|\\cap|∩|intersection/i.test(text)) operation = 'intersection';
  else if (/hợp|hop|\\cup|∪|union/i.test(text)) operation = 'union';
  else if (/B\s*(?:\\|bỏ|trừ)\s*A/i.test(text)) operation = 'difference_ba';
  else if (/hiệu|hieu|\\setminus|\\\\|difference/i.test(text)) operation = 'difference';
  else if (/phần bù|phan bu|bù|complement/i.test(text)) operation = 'complement';
  else if (/biểu diễn|bieu dien|trục số|truc so/i.test(text)) operation = 'single';

  if (!operation) return null;

  // Extract interval literals
  const intervalRe = /[\[\(]\s*[^,;\]\)]+\s*[,;]\s*[^,;\]\)]+\s*[\]\)]/g;
  const found = text.match(intervalRe) ?? [];
  const intervals: NumberLineInterval[][] = [];
  for (const f of found) {
    const parsed = parseIntervalNotation(f);
    if (parsed) intervals.push(parsed);
  }

  // A = ... B = ...
  const aMatch = text.match(/\bA\s*=\s*([\[\(][^\]\)]+[\]\)])/i);
  const bMatch = text.match(/\bB\s*=\s*([\[\(][^\]\)]+[\]\)])/i);
  if (aMatch) {
    const p = parseIntervalNotation(aMatch[1]);
    if (p) intervals[0] = p;
  }
  if (bMatch) {
    const p = parseIntervalNotation(bMatch[1]);
    if (p) intervals[1] = p;
  }

  if (operation === 'single' && intervals.length >= 1) {
    const sets: NumberLineSet[] = [
      { id: 'set_A', name: 'A', intervals: intervals[0], color: '#2563eb' },
    ];
    const problem = createNumberLineProblem({ sets, operation: 'single' });
    const range = suggestAxisRange(problem);
    return { ...problem, ...range };
  }

  if (intervals.length < 1) return null;
  if ((operation === 'intersection' || operation === 'union' || operation === 'difference') && intervals.length < 2) {
    // need two sets
    if (intervals.length === 1) return null;
  }

  const sets: NumberLineSet[] = [
    { id: 'set_A', name: 'A', intervals: intervals[0] ?? [], color: '#2563eb' },
  ];
  if (operation !== 'complement' && operation !== 'single') {
    sets.push({ id: 'set_B', name: 'B', intervals: intervals[1] ?? [], color: '#dc2626' });
  }
  const problem = createNumberLineProblem({ sets, operation });
  const range = suggestAxisRange(problem);
  return { ...problem, ...range };
}
