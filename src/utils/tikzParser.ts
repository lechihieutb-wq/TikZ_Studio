import {
  LabelPosition,
  SegmentArrow,
  SegmentKind,
  SegmentStyle,
  SegmentThickness,
  Tikz3DEdge,
  Tikz3DPoint,
  Tikz3DScene,
  TikzArc,
  TikzAxes,
  TikzAxesLabelConfig,
  TikzCircle,
  TikzEdgeLabel,
  TikzEllipse,
  TikzLabel,
  PlotFillPattern,
  TikzPic,
  TikzInequality,
  TikzPlotCurve,
  TikzPlotFill,
  TikzPoint,
  TikzPolygon,
  TikzRect,
  TikzSceneState,
  TikzSegment,
  TikzVariationTable,
} from '../types/tikz';
import { extendWorldEndpoints } from './constructions';
import {
  axesMathToWorld,
  createDefaultTikzAxes,
  normalizeUserFunctionExpr,
  parsePlotDomainBound,
  PLOT_FILL_OX_ID,
  sampleFunctionPlot,
  sampleParametricPlot,
  toTikzPlotExpression,
} from './functionPlot';
import { formatNum, getCircleRadius, round2 } from './geometry';
import { inferFacesFrom3D, project3DSceneTo2DState, scene3DToTikz } from './geometry3d';
import { hexToTikzColor, tikzColorToHex } from './tikzColors';
import { evalTikzMath, expandForeachItems, VarEnv } from './tikzMath';
import { buildTikzFontOption, parseTikzFontOption } from './labelTypography';
import {
  clipLineToBox,
  formatInequalityLabel,
  inequalityFillTikzOpts,
  operatorIsStrict,
  shadePolygonForInequality,
} from './inequalities';

const VALID_LABEL_POSITIONS = new Set<LabelPosition>([
  'above',
  'below',
  'left',
  'right',
  'above left',
  'above right',
  'below left',
  'below right',
  'none',
]);

function extractBalancedBraces(str: string, openIdx: number): { content: string; endIdx: number } | null {
  if (str[openIdx] !== '{') return null;
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{') depth++;
    else if (str[i] === '}') {
      depth--;
      if (depth === 0) {
        return { content: str.slice(openIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function splitTopLevelCommas(str: string): string[] {
  const res: string[] = [];
  let cur = '';
  let parenDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '{') braceDepth++;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    if (ch === ',' && parenDepth === 0 && braceDepth === 0) {
      res.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) res.push(cur.trim());
  return res;
}

function parseLabelPosFromOpts(optsStr: string, fallback: LabelPosition = 'above'): LabelPosition {
  const parts = splitTopLevelCommas(optsStr);
  for (const p of parts) {
    const lower = p.trim().toLowerCase();
    if (VALID_LABEL_POSITIONS.has(lower as LabelPosition)) {
      return lower as LabelPosition;
    }
  }
  return fallback;
}

/**
 * Screen-pixel ↔ TikZ pt for short geometric labels (point names, O, ticks).
 * App stores labelOffset in screen pixels (same units as getLabelOffset).
 */
const LABEL_PX_TO_PT = 1;

/**
 * Approx. canvas pixels per math unit at default zoom.
 * Used to convert app pixel offsets → TikZ math-unit shifts so plot equation
 * labels land at the same place in TeXStudio / LuaLaTeX / Overleaf as on canvas.
 * Tuned so standard "above right" (dx=10, dy=-10) ≈ (0.28, 0.28) units.
 */
const LABEL_PX_PER_MATH_UNIT = 36;

/**
 * Resolve app pos/offset (screen px) into a math-unit (dx, dy) shift.
 * TikZ y is up → screen dy is negated.
 */
function labelOffsetToMathShift(
  pos: LabelPosition | undefined,
  offset?: { dx: number; dy: number }
): { dx: number; dy: number } {
  const px =
    offset && (Math.abs(offset.dx) > 0.5 || Math.abs(offset.dy) > 0.5)
      ? offset
      : pos && pos !== 'none'
      ? standardLabelOffsetPx(pos)
      : { dx: 10, dy: -10 };
  return {
    dx: round2(px.dx / LABEL_PX_PER_MATH_UNIT),
    dy: round2(-px.dy / LABEL_PX_PER_MATH_UNIT),
  };
}

/** Standard screen-pixel offsets matching geometry.getLabelOffset (keep in sync). */
function standardLabelOffsetPx(pos: LabelPosition): { dx: number; dy: number } {
  switch (pos) {
    case 'above':
      return { dx: 0, dy: -12 };
    case 'below':
      return { dx: 0, dy: 18 };
    case 'left':
      return { dx: -12, dy: 4 };
    case 'right':
      return { dx: 12, dy: 4 };
    case 'above left':
      return { dx: -10, dy: -10 };
    case 'above right':
      return { dx: 10, dy: -10 };
    case 'below left':
      return { dx: -10, dy: 15 };
    case 'below right':
      return { dx: 10, dy: 15 };
    default:
      return { dx: 0, dy: -12 };
  }
}

function isNearStandardLabelOffset(
  pos: LabelPosition | undefined,
  offset?: { dx: number; dy: number }
): boolean {
  if (!offset) return true;
  if (!pos || pos === 'none') return Math.hypot(offset.dx, offset.dy) < 4;
  const std = standardLabelOffsetPx(pos);
  return Math.hypot(offset.dx - std.dx, offset.dy - std.dy) < 6;
}

function parseShiftOffsetFromOpts(optsStr: string): { dx: number; dy: number } | undefined {
  const xm = optsStr.match(/xshift\s*=\s*([-+]?\d+(?:\.\d+)?)\s*(pt|cm|mm|em|ex)?/i);
  const ym = optsStr.match(/yshift\s*=\s*([-+]?\d+(?:\.\d+)?)\s*(pt|cm|mm|em|ex)?/i);
  if (!xm && !ym) return undefined;
  const toPx = (val: number, unit: string | undefined) => {
    const u = (unit || 'pt').toLowerCase();
    // Convert TikZ length → app screen-px (inverse of LABEL_PX_TO_PT for pt)
    if (u === 'cm') return (val * 28.45276) / LABEL_PX_TO_PT;
    if (u === 'mm') return (val * 2.845276) / LABEL_PX_TO_PT;
    if (u === 'em' || u === 'ex') return (val * 10) / LABEL_PX_TO_PT;
    return val / LABEL_PX_TO_PT; // pt
  };
  const xPt = xm ? toPx(parseFloat(xm[1]), xm[2]) : 0;
  const yPt = ym ? toPx(parseFloat(ym[1]), ym[2]) : 0;
  return {
    dx: Math.round(xPt),
    dy: Math.round(-yPt), // TikZ y up, screen y down
  };
}

function parseColorFromOpts(optsStr: string, fallback = '#0f172a'): string {
  const parts = splitTopLevelCommas(optsStr);
  for (const p of parts) {
    const trimmed = p.trim();
    if (!trimmed) continue;
    if (trimmed.includes('=')) {
      const [k, v] = trimmed.split('=').map((s) => s.trim());
      if (k === 'draw' || k === 'fill' || k === 'color') {
        const hex = tikzColorToHex(v, '');
        if (hex) return hex;
      }
      continue;
    }
    if (
      [
        'dashed',
        'dotted',
        'solid',
        'thin',
        'very thin',
        'thick',
        'very thick',
        'semithick',
        'smooth',
        '->',
        '<-',
        '<->',
      ].includes(trimmed.toLowerCase()) ||
      VALID_LABEL_POSITIONS.has(trimmed.toLowerCase() as LabelPosition)
    ) {
      continue;
    }
    const hex = tikzColorToHex(trimmed, '');
    if (hex) return hex;
  }
  return fallback;
}

function parseLineStyleFromOpts(optsStr: string): SegmentStyle {
  if (/\bdashed\b/i.test(optsStr)) return 'dashed';
  if (/\bdotted\b/i.test(optsStr)) return 'dotted';
  return 'solid';
}

function parseArrowFromOpts(optsStr: string): SegmentArrow {
  if (optsStr.includes('<->')) return '<->';
  if (optsStr.includes('->')) return '->';
  if (optsStr.includes('<-')) return '<-';
  return 'none';
}

function parseThicknessFromOpts(optsStr: string): {
  thickness: SegmentThickness;
  lineWidthPt?: number;
} {
  const lwm = optsStr.match(/line\s+width\s*=\s*(\d+(?:\.\d+)?)\s*pt/i);
  if (lwm) {
    const pt = parseFloat(lwm[1]);
    return {
      thickness: pt >= 2.2 ? 'very thick' : pt <= 0.6 ? 'thin' : 'thick',
      lineWidthPt: pt,
    };
  }
  if (/\bvery\s+thick\b/i.test(optsStr)) return { thickness: 'very thick' };
  if (/\bvery\s+thin\b|\bthin\b/i.test(optsStr)) return { thickness: 'thin' };
  return { thickness: 'thick' };
}

/**
 * Emit TikZ node options so compiled output (TeXStudio / LuaLaTeX / Overleaf)
 * matches the app canvas placement.
 *
 * Rules:
 * - Prefer pure anchors (above, below left, …) when offset ≈ standard — same in every renderer.
 * - Custom drag offset → only xshift/yshift in pt (never combine with named anchor, or labels double-shift).
 * - Screen y is downward; TikZ yshift is upward → negate dy.
 */
function formatNodeOpts(
  pos: LabelPosition,
  offset?: { dx: number; dy: number },
  extra: string[] = []
): string {
  const opts: string[] = [];
  const hasOffset =
    offset != null && (Math.abs(offset.dx) > 0.5 || Math.abs(offset.dy) > 0.5);

  if (hasOffset && !isNearStandardLabelOffset(pos, offset)) {
    const xs = formatNum(round2(offset!.dx * LABEL_PX_TO_PT));
    const ys = formatNum(round2(-offset!.dy * LABEL_PX_TO_PT));
    opts.push(`xshift=${xs}pt`, `yshift=${ys}pt`);
  } else if (pos && pos !== 'none') {
    opts.push(pos);
  } else if (hasOffset) {
    const xs = formatNum(round2(offset!.dx * LABEL_PX_TO_PT));
    const ys = formatNum(round2(-offset!.dy * LABEL_PX_TO_PT));
    opts.push(`xshift=${xs}pt`, `yshift=${ys}pt`);
  }

  for (const ex of extra) {
    if (ex) opts.push(ex);
  }
  return opts.length > 0 ? `[${opts.join(', ')}]` : '';
}

function formatPtNodeOpts(
  pos: LabelPosition,
  offset?: { dx: number; dy: number },
  colorHex?: string
): string {
  const opts: string[] = [];
  const hasOffset =
    offset != null && (Math.abs(offset.dx) > 0.5 || Math.abs(offset.dy) > 0.5);

  if (hasOffset && !isNearStandardLabelOffset(pos, offset)) {
    const xs = formatNum(round2(offset!.dx * LABEL_PX_TO_PT));
    const ys = formatNum(round2(-offset!.dy * LABEL_PX_TO_PT));
    opts.push(`xshift=${xs}pt`, `yshift=${ys}pt`);
  } else if (pos && pos !== 'none') {
    opts.push(pos);
  } else if (hasOffset) {
    const xs = formatNum(round2(offset!.dx * LABEL_PX_TO_PT));
    const ys = formatNum(round2(-offset!.dy * LABEL_PX_TO_PT));
    opts.push(`xshift=${xs}pt`, `yshift=${ys}pt`);
  }

  const col = hexToTikzColor(colorHex || '#0f172a');
  if (col !== 'black') opts.push(col);
  return opts.length > 0 ? `[${opts.join(', ')}]` : '';
}

function extractBalancedGroup(
  str: string,
  openIdx: number,
  openChar = '{',
  closeChar = '}'
): { content: string; endIdx: number } | null {
  if (str[openIdx] !== openChar) return null;
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === openChar) depth++;
    else if (str[i] === closeChar) {
      depth--;
      if (depth === 0) {
        return { content: str.slice(openIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function stripTikzTrigRadians(expr: string): string {
  let out = expr;
  for (const fn of ['sin', 'cos', 'tan', 'cot']) {
    let searchFrom = 0;
    while (searchFrom < out.length) {
      const re = new RegExp(`\\b${fn}\\s*\\(`, 'gi');
      re.lastIndex = searchFrom;
      const m = re.exec(out);
      if (!m) break;
      const openIdx = m.index + m[0].length - 1;
      const grp = extractBalancedGroup(out, openIdx, '(', ')');
      if (!grp) break;
      let inner = stripTikzTrigRadians(grp.content.trim());
      if (/\s+r$/i.test(inner)) {
        inner = inner.replace(/\s+r$/i, '').trim();
        const innerWrap = extractBalancedGroup(inner, 0, '(', ')');
        if (innerWrap && innerWrap.endIdx === inner.length - 1 && !innerWrap.content.includes(',')) {
          inner = innerWrap.content.trim();
        }
      }
      const replacement = `${fn}(${inner})`;
      out = out.slice(0, m.index) + replacement + out.slice(grp.endIdx + 1);
      searchFrom = m.index + replacement.length;
    }
  }
  return out;
}

function parseParametricPlotBody(body: string): { xExpr: string; yExpr: string } | null {
  const trimmed = body.trim();
  if (!trimmed.startsWith('{')) return null;
  const first = extractBalancedGroup(trimmed, 0, '{', '}');
  if (!first) return null;
  const rest = trimmed.slice(first.endIdx + 1).trim();
  if (!rest.startsWith(',')) return null;
  const afterComma = rest.slice(1).trim();
  if (!afterComma.startsWith('{')) return null;
  const second = extractBalancedGroup(afterComma, 0, '{', '}');
  if (!second) return null;
  if (afterComma.slice(second.endIdx + 1).trim().length > 0) return null;
  return { xExpr: first.content.trim(), yExpr: second.content.trim() };
}

function emitPlotLine(pl: TikzPlotCurve, indent = '  '): string {
  const opts: string[] = [];
  const col = hexToTikzColor(pl.color);
  if (col !== 'black') opts.push(col);
  if (pl.style === 'dashed') opts.push('dashed');
  else if (pl.style === 'dotted') opts.push('dotted');
  if (pl.lineWidthPt) opts.push(`line width=${formatNum(pl.lineWidthPt)}pt`);
  else opts.push('thick');

  if (pl.plotType === 'parametric') {
    const fmt4 = (n: number) => {
      const r = Math.round((n + Number.EPSILON) * 10000) / 10000;
      return Object.is(r, -0) || r === 0 ? '0' : String(r);
    };
    opts.push(
      'variable=\\t',
      'smooth',
      'samples=200',
      `domain=${fmt4(pl.domainMin)}:${fmt4(pl.domainMax)}`
    );
    const xExpr = pl.xTikzExpr || toTikzPlotExpression(pl.xExpression || '', 't', '\\t');
    const yExpr = pl.tikzExpr || toTikzPlotExpression(pl.expression, 't', '\\t');
    let line = `${indent}\\draw[${opts.join(', ')}] plot ({${xExpr}}, {${yExpr}});`;
    if (pl.label && pl.label.visible !== false && pl.label.text.trim()) {
      const evalX = evalTikzMath(
        normalizeUserFunctionExpr(pl.xExpression || '', 't'),
        { t: pl.label.atX },
        true
      );
      const evalY = evalTikzMath(
        normalizeUserFunctionExpr(pl.expression, 't'),
        { t: pl.label.atX },
        true
      );
      if (Number.isFinite(evalX) && Number.isFinite(evalY)) {
        // Explicit math-unit shift (not TikZ named anchors) so TeXStudio matches the app
        const sh = labelOffsetToMathShift(pl.label.pos, pl.label.offset);
        const nx = round2(evalX + sh.dx);
        const ny = round2(evalY + sh.dy);
        const colOpts = col !== 'black' ? `[${col}]` : '';
        line += `\n${indent}\\node${colOpts} at (${formatNum(nx)}, ${formatNum(ny)}) {${pl.label.text}};`;
      }
    }
    return line;
  }

  opts.push('smooth', 'samples=200', `domain=${formatNum(pl.domainMin)}:${formatNum(pl.domainMax)}`);
  const expr = pl.tikzExpr || toTikzPlotExpression(pl.expression, 'x', '\\x');
  let line = `${indent}\\draw[${opts.join(', ')}] plot (\\x, {${expr}});`;
  if (pl.label && pl.label.visible !== false && pl.label.text.trim()) {
    const evalY = evalTikzMath(normalizeUserFunctionExpr(pl.expression, 'x'), { x: pl.label.atX }, true);
    if (Number.isFinite(evalY)) {
      // Place label by shifted coordinates — identical in app canvas and TeXStudio/PDF
      const sh = labelOffsetToMathShift(pl.label.pos, pl.label.offset);
      const nx = round2(pl.label.atX + sh.dx);
      const ny = round2(evalY + sh.dy);
      const colOpts = col !== 'black' ? `[${col}]` : '';
      line += `\n${indent}\\node${colOpts} at (${formatNum(nx)}, ${formatNum(ny)}) {${pl.label.text}};`;
    }
  }
  return line;
}

function emitPlotFillLine(
  fill: TikzPlotFill,
  allPlots: TikzPlotCurve[],
  indent = '    '
): string | null {
  const p1 = allPlots.find((p) => p.id === fill.plot1Id);
  if (!p1 || p1.plotType === 'parametric') return null;

  const isOx = fill.plot2Id === PLOT_FILL_OX_ID;
  const p2 = isOx ? null : allPlots.find((p) => p.id === fill.plot2Id) ?? null;
  if (!isOx && (!p2 || p2.plotType === 'parametric')) return null;

  const a = formatNum(Math.min(fill.xMin, fill.xMax));
  const b = formatNum(Math.max(fill.xMin, fill.xMax));
  const expr1 = p1.tikzExpr || toTikzPlotExpression(p1.expression);
  const col = hexToTikzColor(fill.fillColor || '#2563eb');
  // Default opacity tuned to textbook TeXstudio hatch look
  const opStr = formatNum(
    Math.max(0.05, Math.min(1, fill.opacity ?? (fill.pattern === 'hatch' ? 0.55 : 0.28)))
  );
  const styleOpt =
    fill.pattern === 'hatch'
      ? `pattern=north east lines, pattern color=${col}, opacity=${opStr}`
      : `${col}, opacity=${opStr}`;

  if (isOx) {
    return `${indent}\\fill[${styleOpt}] (${a}, 0) -- plot[smooth, samples=100, domain=${a}:${b}] (\\x, {${expr1}}) -- (${b}, 0) -- cycle;`;
  }
  const expr2 = p2!.tikzExpr || toTikzPlotExpression(p2!.expression);
  return `${indent}\\fill[${styleOpt}] plot[smooth, samples=100, domain=${a}:${b}] (\\x, {${expr1}}) -- plot[smooth, samples=100, domain=${b}:${a}] (\\x, {${expr2}}) -- cycle;`;
}

function emitAxesBlock(
  ax: TikzAxes,
  attachedPlots: TikzPlotCurve[],
  attachedFills: TikzPlotFill[],
  allPlots: TikzPlotCurve[]
): string[] {
  const lines: string[] = [];
  const shiftStr = `(${formatNum(ax.originX)}, ${formatNum(ax.originY)})`;
  const scopeOpts = [
    `shift={${shiftStr}}`,
    `x=${formatNum(ax.unitX)}cm`,
    `y=${formatNum(ax.unitY)}cm`,
  ];
  lines.push(`  \\begin{scope}[${scopeOpts.join(', ')}]`);
  lines.push(
    `    \\def\\xmin{${formatNum(ax.xMin)}} \\def\\xmax{${formatNum(ax.xMax)}} \\def\\ymin{${formatNum(ax.yMin)}} \\def\\ymax{${formatNum(ax.yMax)}}`
  );

  if (ax.showGrid) {
    lines.push('    \\draw[gray!30, very thin, step=1] (\\xmin,\\ymin) grid (\\xmax,\\ymax);');
  }

  const xTicks: number[] = [];
  for (let gx = Math.ceil(ax.xMin + 0.05); gx <= Math.floor(ax.xMax - 0.15); gx++) {
    if (gx !== 0) xTicks.push(gx);
  }
  const yTicks: number[] = [];
  for (let gy = Math.ceil(ax.yMin + 0.05); gy <= Math.floor(ax.yMax - 0.15); gy++) {
    if (gy !== 0) yTicks.push(gy);
  }

  if (xTicks.length > 0 || yTicks.length > 0) {
    lines.push('    % Vạch chia đơn vị trên hai trục');
    if (ax.tickStyle === 'all_numbers') {
      if (xTicks.length > 0) {
        lines.push(
          `    \\foreach \\x in {${xTicks.join(',')}} \\draw (\\x, 2pt) -- (\\x, -2pt) node[below, font=\\tiny] {$\\x$};`
        );
      }
      if (yTicks.length > 0) {
        lines.push(
          `    \\foreach \\y in {${yTicks.join(',')}} \\draw (2pt, \\y) -- (-2pt, \\y) node[left, font=\\tiny] {$\\y$};`
        );
      }
    } else {
      if (xTicks.length > 0) {
        lines.push(`    \\foreach \\x in {${xTicks.join(',')}} \\draw (\\x, 2pt) -- (\\x, -2pt);`);
      }
      if (yTicks.length > 0) {
        lines.push(`    \\foreach \\y in {${yTicks.join(',')}} \\draw (2pt, \\y) -- (-2pt, \\y);`);
      }
    }
  }

  const visiblePlots = attachedPlots.filter((pl) => !pl.hidden);
  const visibleFills = attachedFills.filter((pf) => !pf.hidden);
  if (visiblePlots.length > 0 || visibleFills.length > 0) {
    lines.push('    % Đồ thị hàm số');
    const anyClipped =
      visibleFills.length > 0 || visiblePlots.some((p) => p.clipped !== false);
    if (anyClipped) {
      lines.push('    \\begin{scope}');
      lines.push('      \\clip (\\xmin,\\ymin) rectangle (\\xmax,\\ymax);');
      if (visibleFills.length > 0) {
        lines.push('      % Tô màu miền giới hạn bởi đồ thị');
        for (const pf of visibleFills) {
          const fillLine = emitPlotFillLine(pf, allPlots, '      ');
          if (fillLine) lines.push(fillLine);
        }
      }
      for (const pl of visiblePlots) {
        lines.push(emitPlotLine(pl, '      '));
      }
      lines.push('    \\end{scope}');
    } else {
      for (const pl of visiblePlots) {
        lines.push(emitPlotLine(pl, '    '));
      }
    }
  }

  const col = hexToTikzColor(ax.color || '#0f172a');
  const colOpt = col !== 'black' ? `, ${col}` : '';
  lines.push('    % Hệ trục tọa độ Oxy');

  const xLblStr =
    ax.xLabel.visible !== false && ax.xLabel.text.trim()
      ? ` node${formatNodeOpts(ax.xLabel.pos, ax.xLabel.offset)} {${ax.xLabel.text}}`
      : '';
  const yLblStr =
    ax.yLabel.visible !== false && ax.yLabel.text.trim()
      ? ` node${formatNodeOpts(ax.yLabel.pos, ax.yLabel.offset)} {${ax.yLabel.text}}`
      : '';

  lines.push(`    \\draw[->${colOpt}] (\\xmin,0) -- (\\xmax,0)${xLblStr};`);
  lines.push(`    \\draw[->${colOpt}] (0,\\ymin) -- (0,\\ymax)${yLblStr};`);

  if (ax.originLabel.visible !== false && ax.originLabel.text.trim()) {
    const oOpts = formatNodeOpts(ax.originLabel.pos, ax.originLabel.offset);
    if (ax.showUnitDot !== false) {
      lines.push(`    \\fill${col !== 'black' ? `[${col}]` : ''} (0,0) circle (1.5pt) node${oOpts} {${ax.originLabel.text}};`);
    } else {
      lines.push(`    \\node${oOpts} at (0,0) {${ax.originLabel.text}};`);
    }
  } else if (ax.showUnitDot !== false) {
    lines.push(`    \\fill${col !== 'black' ? `[${col}]` : ''} (0,0) circle (1.5pt);`);
  }

  if (ax.tickStyle !== 'all_numbers' && ax.tickStyle !== 'ticks_only' && ax.unitXLabel.visible !== false && ax.unitXLabel.text.trim()) {
    const uOpts = formatNodeOpts(ax.unitXLabel.pos, ax.unitXLabel.offset);
    lines.push(`    \\node${uOpts} at (1,0) {${ax.unitXLabel.text}};`);
  }

  if (ax.tickStyle !== 'all_numbers' && ax.tickStyle !== 'ticks_only' && ax.unitYLabel?.visible && ax.unitYLabel.text.trim()) {
    const uyOpts = formatNodeOpts(ax.unitYLabel.pos, ax.unitYLabel.offset);
    lines.push(`    \\node${uyOpts} at (0,1) {${ax.unitYLabel.text}};`);
  }

  lines.push('  \\end{scope}');
  return lines;
}

function emitInequalitiesBlock(
  ineqs: TikzInequality[],
  axesList: TikzAxes[],
  state: TikzSceneState
): string[] {
  const lines: string[] = [];
  const ax =
    axesList[0] ??
    state.axes?.[0] ??
    createDefaultTikzAxes(-1, 6, -1, 5);
  const xMin = ax.xMin;
  const xMax = ax.xMax;
  const yMin = ax.yMin;
  const yMax = ax.yMax;
  const shiftStr = `(${formatNum(ax.originX)}, ${formatNum(ax.originY)})`;
  lines.push(
    `  \\begin{scope}[shift={${shiftStr}}, x=${formatNum(ax.unitX)}cm, y=${formatNum(ax.unitY)}cm]`
  );
  lines.push(
    `    \\def\\xmin{${formatNum(xMin)}} \\def\\xmax{${formatNum(xMax)}} \\def\\ymin{${formatNum(yMin)}} \\def\\ymax{${formatNum(yMax)}}`
  );
  lines.push('    \\begin{scope}');
  lines.push(
    `      \\clip (\\xmin,\\ymin) rectangle (\\xmax,\\ymax);`
  );

  for (const iq of ineqs) {
    const poly = shadePolygonForInequality(iq, xMin, xMax, yMin, yMax);
    const col = hexToTikzColor(iq.color || '#2563eb');
    if (poly.length >= 3) {
      const path = poly.map((p) => `(${formatNum(p.x)},${formatNum(p.y)})`).join('--');
      const style = iq.fillStyle ?? 'hatch_ne';
      const defOp = style === 'solid' ? 0.28 : 0.55;
      const fillOpts = inequalityFillTikzOpts(style, col, iq.opacity ?? defOp);
      lines.push(`      \\fill[${fillOpts}] ${path}--cycle;`);
    }
    const ends = clipLineToBox(iq.a, iq.b, iq.c, xMin, xMax, yMin, yMax);
    if (ends.length >= 2) {
      const style = operatorIsStrict(iq.operator) ? 'dashed, thick' : 'thick';
      lines.push(
        `      \\draw[${col}, ${style}] (${formatNum(ends[0].x)},${formatNum(ends[0].y)}) -- (${formatNum(ends[1].x)},${formatNum(ends[1].y)});`
      );
    }
  }

  lines.push('    \\end{scope}');
  // Boundary labels outside clip so text is readable
  for (const iq of ineqs) {
    if (iq.labelVisible === false) continue;
    const ends = clipLineToBox(iq.a, iq.b, iq.c, xMin, xMax, yMin, yMax);
    if (ends.length >= 2) {
      const mx = (ends[0].x + ends[1].x) / 2;
      const my = (ends[0].y + ends[1].y) / 2;
      const lbl = formatInequalityLabel(iq).replace(/>=/g, '\\geq ').replace(/<=/g, '\\leq ');
      lines.push(
        `    \\node[font=\\tiny, ${hexToTikzColor(iq.color || '#2563eb')}] at (${formatNum(mx)},${formatNum(my)}) {$${lbl}$};`
      );
    }
  }
  lines.push('  \\end{scope}');
  return lines;
}

export function stateToTikz(state: TikzSceneState): string {
  if (state.scene3D) {
    return scene3DToTikz(state.scene3D, state);
  }

  if (
    (state.variationTables?.length ?? 0) > 0 &&
    state.points.length === 0 &&
    (state.plots?.length ?? 0) === 0 &&
    (state.axes?.length ?? 0) === 0
  ) {
    const tab = state.variationTables![0];
    const lines: string[] = [
      '%!<\\usepackage{tkz-tab}>',
      '\\begin{tikzpicture}',
      `  \\tkzTabInit[lgt=2, espcl=2.5]{${tab.rowHeaders.map((h) => `${h.label} / ${h.height}`).join(', ')}}{${tab.columns.join(', ')}}`,
      `  \\tkzTabLine{${tab.lineEntries.join(', ')}}`,
      `  \\tkzTabVar{${tab.varEntries.join(', ')}}`,
      '\\end{tikzpicture}',
    ];
    return lines.join('\n');
  }

  const directives: string[] = [];
  const hasPics = (state.pics?.length ?? 0) > 0;
  const hasIneq = (state.inequalities ?? []).some((iq) => !iq.hidden);
  const hasHatchFill =
    (state.plotFills ?? []).some((pf) => !pf.hidden && pf.pattern === 'hatch') || hasIneq;
  if (hasPics && hasHatchFill) {
    directives.push('%!<\\usetikzlibrary{angles,quotes,calc,intersections,patterns}>');
  } else if (hasPics) {
    directives.push('%!<\\usetikzlibrary{angles,quotes,calc,intersections}>');
  } else if (hasHatchFill) {
    if (state.rawPreamble?.trim() && !state.rawPreamble.includes('patterns')) {
      directives.push(state.rawPreamble.trim());
    }
    directives.push('%!<\\usetikzlibrary{patterns}>');
  } else if (state.rawPreamble?.trim()) {
    directives.push(state.rawPreamble.trim());
  }

  const lines: string[] = [
    ...directives,
    '\\begin{tikzpicture}[line cap=round, line join=round, >=stealth, font=\\footnotesize, scale=1]',
  ];

  // Rects & grids
  for (const r of state.rects ?? []) {
    if (r.isGrid) {
      const col = hexToTikzColor(r.strokeColor || '#cbd5e1');
      lines.push(
        `  \\draw[${col}!30, very thin, step=${formatNum(r.step || 1)}] (${formatNum(r.x1)}, ${formatNum(r.y1)}) grid (${formatNum(r.x2)}, ${formatNum(r.y2)});`
      );
    } else {
      const opts: string[] = [];
      if (r.fillColor && r.fillColor !== 'none') {
        opts.push(`fill=${hexToTikzColor(r.fillColor)}`);
        if (r.fillOpacity !== undefined) opts.push(`fill opacity=${formatNum(r.fillOpacity)}`);
      }
      if (r.strokeColor && r.strokeColor !== 'none') {
        opts.push(`draw=${hexToTikzColor(r.strokeColor)}`);
      }
      lines.push(
        `  \\draw[${opts.join(', ')}] (${formatNum(r.x1)}, ${formatNum(r.y1)}) rectangle (${formatNum(r.x2)}, ${formatNum(r.y2)});`
      );
    }
  }

  // Interactive Oxy Axes + Attached Plots & Fills
  const visibleAxes = (state.axes ?? []).filter((ax) => !ax.hidden);
  const allPlots = state.plots ?? [];
  const allPlotFills = state.plotFills ?? [];
  const attachedPlotIds = new Set<string>();
  const attachedFillIds = new Set<string>();
  for (const ax of visibleAxes) {
    const attached = allPlots.filter((pl) => pl.axesId === ax.id);
    for (const pl of attached) attachedPlotIds.add(pl.id);
    const attachedFills = allPlotFills.filter((pf) => {
      if (pf.axesId === ax.id) return true;
      if (!pf.axesId) {
        const p1 = allPlots.find((p) => p.id === pf.plot1Id);
        if (p1?.axesId === ax.id) return true;
      }
      return false;
    });
    for (const pf of attachedFills) attachedFillIds.add(pf.id);
    lines.push(...emitAxesBlock(ax, attached, attachedFills, allPlots));
  }

  // Linear inequalities (solution / non-solution hatch regions)
  const visibleIneqs = (state.inequalities ?? []).filter((iq) => !iq.hidden);
  if (visibleIneqs.length > 0) {
    lines.push(...emitInequalitiesBlock(visibleIneqs, visibleAxes, state));
  }

  // Unattached standalone function plots & fills
  const standalonePlots = allPlots.filter(
    (pl) => !pl.hidden && !attachedPlotIds.has(pl.id)
  );
  const standaloneFills = allPlotFills.filter(
    (pf) => !pf.hidden && !attachedFillIds.has(pf.id)
  );
  if (standalonePlots.length > 0 || standaloneFills.length > 0) {
    const anyClipped =
      (standalonePlots.some((p) => p.clipped) || standaloneFills.length > 0) &&
      Boolean(state.clipRect);
    if (anyClipped && state.clipRect) {
      lines.push('  \\begin{scope}');
      lines.push(
        `    \\clip (${formatNum(state.clipRect.x1)}, ${formatNum(state.clipRect.y1)}) rectangle (${formatNum(state.clipRect.x2)}, ${formatNum(state.clipRect.y2)});`
      );
      for (const pf of standaloneFills) {
        const fillLine = emitPlotFillLine(pf, allPlots, '    ');
        if (fillLine) lines.push(fillLine);
      }
      for (const pl of standalonePlots) {
        lines.push(emitPlotLine(pl, '    '));
      }
      lines.push('  \\end{scope}');
    } else {
      for (const pf of standaloneFills) {
        const fillLine = emitPlotFillLine(pf, allPlots, '  ');
        if (fillLine) lines.push(fillLine);
      }
      for (const pl of standalonePlots) {
        lines.push(emitPlotLine(pl, '  '));
      }
    }
  }

  // Ellipses & Arcs
  for (const el of state.ellipses ?? []) {
    const col = hexToTikzColor(el.color);
    const dash = el.style === 'dashed' ? ', dashed' : '';
    lines.push(
      `  \\draw[${col}${dash}] (${formatNum(el.cx)}, ${formatNum(el.cy)}) ellipse [x radius=${formatNum(el.rx)}, y radius=${formatNum(el.ry)}];`
    );
  }
  for (const arc of state.arcs ?? []) {
    const col = hexToTikzColor(arc.color);
    if (arc.isSector) {
      lines.push(
        `  \\filldraw[fill=${hexToTikzColor(arc.fillColor || arc.color)}, draw=white] (${formatNum(arc.cx)}, ${formatNum(arc.cy)}) -- ({${formatNum(arc.startDeg)}}:${formatNum(arc.radius)}) arc (${formatNum(arc.startDeg)}:${formatNum(arc.endDeg)}:${formatNum(arc.radius)}) -- cycle;`
      );
    } else {
      const arrowOpt = arc.arrow && arc.arrow !== 'none' ? `${arc.arrow}, ` : '';
      lines.push(
        `  \\draw[${arrowOpt}${col}] (${formatNum(arc.cx)}, ${formatNum(arc.cy)}) ++(${formatNum(arc.startDeg)}:${formatNum(arc.radius)}) arc (${formatNum(arc.startDeg)}:${formatNum(arc.endDeg)}:${formatNum(arc.radius)});`
      );
    }
  }

  const useScopeTransform =
    state.transform?.mode === 'scope' &&
    (Math.abs(state.transform.rotateDeg) > 0.01 ||
      Math.abs(state.transform.translateX) > 0.01 ||
      Math.abs(state.transform.translateY) > 0.01);

  const innerIndent = useScopeTransform ? '    ' : '  ';
  if (useScopeTransform && state.transform) {
    const scParts: string[] = [];
    if (Math.abs(state.transform.rotateDeg) > 0.01) {
      scParts.push(
        `rotate around={${formatNum(state.transform.rotateDeg)}:(${formatNum(state.transform.pivotX)}, ${formatNum(state.transform.pivotY)})}`
      );
    }
    if (
      Math.abs(state.transform.translateX) > 0.01 ||
      Math.abs(state.transform.translateY) > 0.01
    ) {
      scParts.push(
        `shift={(${formatNum(state.transform.translateX)}, ${formatNum(state.transform.translateY)})}`
      );
    }
    lines.push(`  \\begin{scope}[${scParts.join(', ')}]`);
  }

  const ptMap = new Map(state.points.map((p) => [p.id, p]));
  const visibleSegs = state.segments.filter((s) => !s.hidden);
  const referencedIds = new Set<string>();
  for (const s of visibleSegs) {
    referencedIds.add(s.from);
    referencedIds.add(s.to);
  }
  for (const c of state.circles) {
    if (!c.hidden) {
      referencedIds.add(c.centerId);
      if (c.radiusPointId) referencedIds.add(c.radiusPointId);
    }
  }
  for (const poly of state.polygons) {
    if (!poly.hidden) {
      for (const pid of poly.pointIds) referencedIds.add(pid);
    }
  }

  const coordPts = state.points.filter((p) => !p.hidden || referencedIds.has(p.id));
  if (coordPts.length > 0) {
    lines.push(`${innerIndent}% Định nghĩa tọa độ các điểm`);
    for (const p of coordPts) {
      lines.push(
        `${innerIndent}\\coordinate (${p.name}) at (${formatNum(p.x)}, ${formatNum(p.y)});`
      );
    }
  }

  // Polygons
  const visiblePolys = state.polygons.filter((p) => !p.hidden);
  for (const poly of visiblePolys) {
    const names = poly.pointIds
      .map((id) => ptMap.get(id)?.name)
      .filter((n): n is string => Boolean(n));
    if (names.length >= 3) {
      const col = hexToTikzColor(poly.fillColor);
      lines.push(
        `${innerIndent}\\fill[${col}, opacity=${formatNum(poly.opacity)}] ${names.map((n) => `(${n})`).join(' -- ')} -- cycle;`
      );
    }
  }

  // Circles
  for (const c of state.circles) {
    if (c.hidden) continue;
    const ctr = ptMap.get(c.centerId);
    if (!ctr) continue;
    const r = getCircleRadius(c, ptMap);
    const opts: string[] = [];
    const col = hexToTikzColor(c.color);
    if (col !== 'black') opts.push(col);
    if (c.style === 'dashed') opts.push('dashed');
    const optStr = opts.length > 0 ? `[${opts.join(', ')}]` : '';
    lines.push(`${innerIndent}\\draw${optStr} (${ctr.name}) circle (${formatNum(r)});`);
  }

  // Segments, Lines, Rays
  for (const s of visibleSegs) {
    const p1 = ptMap.get(s.from);
    const p2 = ptMap.get(s.to);
    if (!p1 || !p2) continue;
    const opts: string[] = [];
    if (s.arrow && s.arrow !== 'none') opts.push(s.arrow);
    if (s.style === 'dashed') opts.push('dashed');
    else if (s.style === 'dotted') opts.push('dotted');
    const col = hexToTikzColor(s.color);
    if (col !== 'black') opts.push(col);
    if (s.lineWidthPt) opts.push(`line width=${formatNum(s.lineWidthPt)}pt`);
    else if (s.thickness && s.thickness !== 'thick') opts.push(s.thickness);
    const optStr = opts.length > 0 ? `[${opts.join(', ')}]` : '';

    if (s.kind && s.kind !== 'segment') {
      const ext = extendWorldEndpoints(p1, p2, s.kind, 1.5);
      const c1 = s.kind === 'ray' ? `(${p1.name})` : `(${formatNum(ext.p1.x)}, ${formatNum(ext.p1.y)})`;
      const c2 = `(${formatNum(ext.p2.x)}, ${formatNum(ext.p2.y)})`;
      lines.push(`${innerIndent}\\draw${optStr} ${c1} -- ${c2};`);
    } else {
      lines.push(`${innerIndent}\\draw${optStr} (${p1.name}) -- (${p2.name});`);
    }
  }

  // Angle & Right-Angle Pics — same placement in app canvas and TeXStudio
  for (const pic of state.pics ?? []) {
    const p1 = ptMap.get(pic.p1Id);
    const v = ptMap.get(pic.vertexId);
    const p3 = ptMap.get(pic.p3Id);
    if (!p1 || !v || !p3) continue;
    if (pic.kind === 'right_angle') {
      lines.push(
        `${innerIndent}\\pic[draw, angle radius=4mm] {right angle = ${p1.name}--${v.name}--${p3.name}};`
      );
      const lbl = pic.label?.trim() || '$90^{\\circ}$';
      lines.push(
        `${innerIndent}\\node[font=\\scriptsize] at ($($(${v.name})!0.55cm!(${p1.name})$)!0.5!($(${v.name})!0.55cm!(${p3.name})$)$) {${lbl}};`
      );
    } else {
      const rMm = Math.round((pic.radius ?? 0.55) * 14);
      const lblOpt = pic.label ? `, "${pic.label}"` : '';
      lines.push(
        `${innerIndent}\\pic[draw, angle radius=${rMm}mm${lblOpt}] {angle = ${p1.name}--${v.name}--${p3.name}};`
      );
    }
  }

  // Visible geometric vertices & labels (skip _h helpers)
  const visiblePts = state.points.filter((p) => !p.hidden && !p.name.startsWith('_h'));
  if (visiblePts.length > 0) {
    lines.push(`${innerIndent}% Điểm và nhãn đỉnh`);
    for (const p of visiblePts) {
      const col = hexToTikzColor(p.color || '#0f172a');
      const fillOpt = col !== 'black' ? `[${col}]` : '';
      lines.push(`${innerIndent}\\fill${fillOpt} (${p.name}) circle (1.5pt);`);
      if (p.labelPos !== 'none' || p.labelOffset) {
        const nodeOpts = formatPtNodeOpts(p.labelPos, p.labelOffset, p.color);
        lines.push(`${innerIndent}\\node${nodeOpts} at (${p.name}) {$${p.name}$};`);
      }
    }
  }

  // Independent labels
  for (const lbl of state.labels) {
    if (lbl.hidden) continue;
    const lblOpts: string[] = [];
    const col = hexToTikzColor(lbl.color);
    if (col !== 'black') lblOpts.push(col);
    const fontOpt = buildTikzFontOption(lbl);
    if (fontOpt) lblOpts.push(fontOpt);
    const optStr = lblOpts.length > 0 ? `[${lblOpts.join(', ')}]` : '';
    lines.push(
      `${innerIndent}\\node${optStr} at (${formatNum(lbl.x)}, ${formatNum(lbl.y)}) {${lbl.text}};`
    );
  }

  // Editable edge / curve labels
  for (const elbl of state.edgeLabels ?? []) {
    if (elbl.hidden) continue;
    const col = hexToTikzColor(elbl.color);
    const opts = formatNodeOpts('none', elbl.offset, col !== 'black' ? [col] : []);
    lines.push(
      `${innerIndent}\\node${opts} at (${formatNum(elbl.x)}, ${formatNum(elbl.y)}) {${elbl.text}};`
    );
  }

  if (useScopeTransform) {
    lines.push('  \\end{scope}');
  }

  lines.push('\\end{tikzpicture}');
  return lines.join('\n');
}

function evalPair(xStr: string, yStr: string, env: VarEnv): { x: number; y: number } | null {
  const x = evalTikzMath(xStr, env, false);
  const y = evalTikzMath(yStr, env, false);
  if (Number.isNaN(x) || Number.isNaN(y)) return null;
  return { x: round2(x), y: round2(y) };
}

function parseCoordinateExpr(
  token: string,
  env: VarEnv,
  namedPts: Map<string, TikzPoint>
): { x: number; y: number; namedRef?: string } | null {
  let t = token.trim();
  // Strip outer $...$ (calc syntax)
  if (t.startsWith('$') && t.endsWith('$')) {
    t = t.slice(1, -1).trim();
  }
  // Named point
  if (/^[A-Za-z][A-Za-z0-9_']*$/.test(t)) {
    const existing = namedPts.get(t);
    if (existing) return { x: existing.x, y: existing.y, namedRef: existing.id };
    return null;
  }
  // Polar: angle:radius
  const polar = t.match(/^\{?([^:]+)\}?\s*:\s*(.+)$/);
  if (polar) {
    const deg = evalTikzMath(polar[1], env, false);
    const radVal = evalTikzMath(polar[2], env, false);
    if (!Number.isNaN(deg) && !Number.isNaN(radVal)) {
      const r = (deg * Math.PI) / 180;
      return { x: round2(radVal * Math.cos(r)), y: round2(radVal * Math.sin(r)) };
    }
  }
  // Section / midpoint: (A)!t!(B)   t can be 0.5 or 2/3
  const secM = t.match(
    /^\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\s*!\s*([0-9./]+)\s*!\s*\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)$/
  );
  if (secM) {
    const pa = namedPts.get(secM[1]);
    const pb = namedPts.get(secM[3]);
    if (pa && pb) {
      const tVal = evalTikzMath(secM[2], env, false);
      if (!Number.isNaN(tVal)) {
        return {
          x: round2((1 - tVal) * pa.x + tVal * pb.x),
          y: round2((1 - tVal) * pa.y + tVal * pb.y),
        };
      }
    }
    return null;
  }
  // Intersection of two lines: intersection of A--B and C--D
  const interM = t.match(
    /^intersection\s+of\s+([A-Za-z][A-Za-z0-9_']*)\s*--\s*([A-Za-z][A-Za-z0-9_']*)\s+and\s+([A-Za-z][A-Za-z0-9_']*)\s*--\s*([A-Za-z][A-Za-z0-9_']*)$/i
  );
  if (interM) {
    const pa = namedPts.get(interM[1]);
    const pb = namedPts.get(interM[2]);
    const pc = namedPts.get(interM[3]);
    const pd = namedPts.get(interM[4]);
    if (pa && pb && pc && pd) {
      // 2D line–line intersection
      const d1x = pb.x - pa.x,
        d1y = pb.y - pa.y;
      const d2x = pd.x - pc.x,
        d2y = pd.y - pc.y;
      const denom = d1x * d2y - d1y * d2x;
      if (Math.abs(denom) > 1e-9) {
        const qx = pc.x - pa.x,
          qy = pc.y - pa.y;
        const tt = (qx * d2y - qy * d2x) / denom;
        return {
          x: round2(pa.x + tt * d1x),
          y: round2(pa.y + tt * d1y),
        };
      }
    }
    return null;
  }
  // Vector addition: (A)+(dx,dy) or (A)+(-1.6,0)
  const addM = t.match(
    /^\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\s*\+\s*\(\s*([^,]+)\s*,\s*([^)]+)\s*\)$/
  );
  if (addM) {
    const pa = namedPts.get(addM[1]);
    if (pa) {
      const dx = evalTikzMath(addM[2], env, false);
      const dy = evalTikzMath(addM[3], env, false);
      if (!Number.isNaN(dx) && !Number.isNaN(dy)) {
        return { x: round2(pa.x + dx), y: round2(pa.y + dy) };
      }
    }
    return null;
  }
  // Simple (x,y)
  const parts = splitTopLevelCommas(t);
  if (parts.length === 2) {
    return evalPair(parts[0], parts[1], env);
  }
  return null;
}

function tryParse3DTikz(code: string): TikzSceneState | null {
  const has3dView = /3dview/i.test(code);
  const has3dCoords = /\\coordinate\s*\([^)]+\)\s*at\s*\(\s*[^,)]+\s*,\s*[^,)]+\s*,\s*[^)]+\s*\)/i.test(code);
  if (!has3dView && !has3dCoords) return null;

  let baseVx = { x: 1, y: 0 };
  let baseVy = { x: -0.5, y: -0.35 };
  let baseVz = { x: 0, y: 1 };

  const basisMatch = code.match(
    /x\s*=\s*\{\(\s*([^,]+)\s*,\s*([^)]+)\s*\)\}\s*,\s*y\s*=\s*\{\(\s*([^,]+)\s*,\s*([^)]+)\s*\)\}\s*,\s*z\s*=\s*\{\(\s*([^,]+)\s*,\s*([^)]+)\s*\)\}/i
  );
  if (basisMatch) {
    baseVx = {
      x: evalTikzMath(basisMatch[1], {}, false) || 1,
      y: evalTikzMath(basisMatch[2], {}, false) || 0,
    };
    baseVy = {
      x: evalTikzMath(basisMatch[3], {}, false) || -0.5,
      y: evalTikzMath(basisMatch[4], {}, false) || -0.35,
    };
    baseVz = {
      x: evalTikzMath(basisMatch[5], {}, false) || 0,
      y: evalTikzMath(basisMatch[6], {}, false) || 1,
    };
  }

  let scale = 1;
  const scaleMatch = code.match(/\\begin\{tikzpicture\}\[[^\]]*scale\s*=\s*([0-9.]+)/i);
  if (scaleMatch) {
    scale = parseFloat(scaleMatch[1]) || 1;
  }

  // Collect every \coordinate (Name) at (EXPR);
  // EXPR may be numeric triple, calc form $(P)!t!(Q)$, or intersection of ...
  // Use balanced parentheses so nested ( ) inside $() work.
  type RawCoord = { name: string; expr: string };
  const rawCoords: RawCoord[] = [];
  const coordStartRe = /\\coordinate\s*\(\s*([^)]+)\s*\)\s*at\s*\(/g;
  let cm: RegExpExecArray | null;
  while ((cm = coordStartRe.exec(code)) !== null) {
    const name = cm[1].trim();
    const openIdx = cm.index + cm[0].length - 1; // position of the opening (
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < code.length; i++) {
      if (code[i] === '(') depth++;
      else if (code[i] === ')') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx !== -1) {
      const expr = code.slice(openIdx + 1, endIdx).trim();
      rawCoords.push({ name, expr });
      // Advance lastIndex past the closing );
      coordStartRe.lastIndex = endIdx + 1;
    }
  }
  if (rawCoords.length === 0) return null;

  const points3D: Tikz3DPoint[] = [];
  const ptByName = new Map<string, Tikz3DPoint>();
  let idx = 1;

  const addPoint = (name: string, x: number, y: number, z: number) => {
    if (ptByName.has(name)) return;
    if ([x, y, z].some((v) => Number.isNaN(v))) return;
    const pt: Tikz3DPoint = {
      id: `pt_${idx++}`,
      name,
      x: round2(x),
      y: round2(y),
      z: round2(z),
      labelPos: 'above',
      color: '#0f172a',
    };
    points3D.push(pt);
    ptByName.set(name, pt);
  };

  // Parse pure numeric (x,y,z)
  const numTriple = (expr: string): { x: number; y: number; z: number } | null => {
    // strip outer $ if any
    const e = expr.replace(/^\$|\$$/g, '').trim();
    // must look like a,b,c with no letters (except e in scientific, rare)
    if (/[A-Za-z_$]/.test(e)) return null;
    const parts = splitTopLevelCommas(e);
    if (parts.length !== 3) return null;
    const x = evalTikzMath(parts[0], {}, false);
    const y = evalTikzMath(parts[1], {}, false);
    const z = evalTikzMath(parts[2], {}, false);
    if ([x, y, z].some((v) => Number.isNaN(v))) return null;
    return { x, y, z };
  };

  // Parse calc section: $(P)!t!(Q)$  →  (1-t)*P + t*Q   (t may be 0.5 or 2/3)
  const calcSection = (
    expr: string
  ): { a: string; t: number; b: string } | null => {
    // Accept: $(A)!0.5!(B)$  or  (A)!2/3!(B)  or with spaces
    const m = expr.match(
      /^\$?\s*\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\s*!\s*([0-9./]+)\s*!\s*\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\s*\$?$/
    );
    if (!m) return null;
    const t = evalTikzMath(m[2], {}, false);
    if (Number.isNaN(t)) return null;
    return { a: m[1], t, b: m[3] };
  };

  // Parse "intersection of A--C and B--D" (TikZ calc/intersections syntax)
  const intersectionOf = (
    expr: string
  ): { a: string; b: string; c: string; d: string } | null => {
    // Accept: intersection of A--C and B--D  (with optional spaces, optional outer $)
    const m = expr
      .replace(/^\$|\$$/g, '')
      .trim()
      .match(
        /^intersection\s+of\s+([A-Za-z][A-Za-z0-9_']*)\s*--\s*([A-Za-z][A-Za-z0-9_']*)\s+and\s+([A-Za-z][A-Za-z0-9_']*)\s*--\s*([A-Za-z][A-Za-z0-9_']*)$/i
      );
    if (!m) return null;
    return { a: m[1], b: m[2], c: m[3], d: m[4] };
  };

  // 3D line–line intersection (assumes coplanar non-parallel lines, as in planar faces)
  const lineLineIntersect3D = (
    A: { x: number; y: number; z: number },
    B: { x: number; y: number; z: number },
    C: { x: number; y: number; z: number },
    D: { x: number; y: number; z: number }
  ): { x: number; y: number; z: number } | null => {
    const d1x = B.x - A.x,
      d1y = B.y - A.y,
      d1z = B.z - A.z;
    const d2x = D.x - C.x,
      d2y = D.y - C.y,
      d2z = D.z - C.z;
    // cross(d1, d2)
    const cx = d1y * d2z - d1z * d2y;
    const cy = d1z * d2x - d1x * d2z;
    const cz = d1x * d2y - d1y * d2x;
    const cnorm2 = cx * cx + cy * cy + cz * cz;
    if (cnorm2 < 1e-12) return null; // parallel or coincident
    // (C - A)
    const qx = C.x - A.x,
      qy = C.y - A.y,
      qz = C.z - A.z;
    // t = dot( cross(C-A, d2), cross(d1,d2) ) / |cross(d1,d2)|^2
    const cross_q_d2_x = qy * d2z - qz * d2y;
    const cross_q_d2_y = qz * d2x - qx * d2z;
    const cross_q_d2_z = qx * d2y - qy * d2x;
    const t = (cross_q_d2_x * cx + cross_q_d2_y * cy + cross_q_d2_z * cz) / cnorm2;
    return {
      x: A.x + t * d1x,
      y: A.y + t * d1y,
      z: A.z + t * d1z,
    };
  };

  // First pass: numeric points
  for (const rc of rawCoords) {
    const n = numTriple(rc.expr);
    if (n) addPoint(rc.name, n.x, n.y, n.z);
  }

  // Iterative passes for calc-dependent points (midpoint / section formula / intersections)
  let progress = true;
  let guard = 0;
  while (progress && guard < 20) {
    progress = false;
    guard++;
    for (const rc of rawCoords) {
      if (ptByName.has(rc.name)) continue;

      // Midpoint / section: $(P)!t!(Q)$
      const sec = calcSection(rc.expr);
      if (sec) {
        const pa = ptByName.get(sec.a);
        const pb = ptByName.get(sec.b);
        if (!pa || !pb) continue;
        const t = sec.t;
        addPoint(
          rc.name,
          (1 - t) * pa.x + t * pb.x,
          (1 - t) * pa.y + t * pb.y,
          (1 - t) * pa.z + t * pb.z
        );
        progress = true;
        continue;
      }

      // Intersection of two lines: intersection of A--B and C--D
      const inter = intersectionOf(rc.expr);
      if (inter) {
        const pa = ptByName.get(inter.a);
        const pb = ptByName.get(inter.b);
        const pc = ptByName.get(inter.c);
        const pd = ptByName.get(inter.d);
        if (!pa || !pb || !pc || !pd) continue;
        const pt = lineLineIntersect3D(pa, pb, pc, pd);
        if (!pt) continue;
        addPoint(rc.name, pt.x, pt.y, pt.z);
        progress = true;
      }
    }
  }

  if (points3D.length === 0) return null;

  // Parse node labels from \foreach \p/\anch in {...}
  const foreachMatch = code.match(/\\foreach\s+\\p\/\\anch\s+in\s*\{([^}]+)\}/);
  if (foreachMatch) {
    for (const pair of foreachMatch[1].split(',')) {
      const parts = pair.split('/').map((s) => s.trim());
      if (parts.length < 2) continue;
      const n = parts[0];
      const anch = parts[1];
      const pt = ptByName.get(n);
      if (pt && anch) {
        pt.labelPos = anch as LabelPosition;
      }
    }
  }

  // --- Edges: support multi-chain and multi-point paths ---
  // Match every \draw[...] ... ;  (non-greedy body until semicolon)
  const edges: Tikz3DEdge[] = [];
  const seenEdges = new Set<string>();
  let eIdx = 1;

  const drawCmdRegex = /\\draw\s*(?:\[([^\]]*)\])?\s*([^;]*?);/g;
  let dm: RegExpExecArray | null;
  while ((dm = drawCmdRegex.exec(code)) !== null) {
    const opts = dm[1] || '';
    if (/white/i.test(opts)) continue; // skip white halo strokes
    const body = dm[2] || '';
    const style = parseLineStyleFromOpts(opts);
    const { thickness } = parseThicknessFromOpts(opts);
    const color = parseColorFromOpts(opts, '#0f172a');
    const arrow = parseArrowFromOpts(opts);

    // 1) Extended 3D line: ($(A)!-t!(B)$) -- ($(A)!t2!(B)$)
    const extLineM = body
      .trim()
      .match(
        /^\(\s*\$\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)!\s*-[0-9.]+\s*!\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\$\s*\)\s*--\s*\(\s*\$\(\s*\1\s*\)!\s*[0-9.]+\s*!\(\s*\2\s*\)\$\s*\)$/
      );
    if (extLineM) {
      const p1 = ptByName.get(extLineM[1]);
      const p2 = ptByName.get(extLineM[2]);
      if (p1 && p2) {
        const key = `${[p1.id, p2.id].sort().join('|')}|line`;
        if (!seenEdges.has(key)) {
          seenEdges.add(key);
          edges.push({
            id: `e_${eIdx++}`,
            from: p1.id,
            to: p2.id,
            visibilityMode: style === 'dashed' ? 'dashed' : 'solid',
            color,
            arrow,
            thickness,
            kind: 'line',
          });
        }
      }
      continue;
    }

    // 2) Extended 3D ray: (A) -- ($(A)!t2!(B)$)
    const extRayM = body
      .trim()
      .match(
        /^\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\s*--\s*\(\s*\$\(\s*\1\s*\)!\s*[0-9.]+\s*!\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)\$\s*\)$/
      );
    if (extRayM) {
      const p1 = ptByName.get(extRayM[1]);
      const p2 = ptByName.get(extRayM[2]);
      if (p1 && p2) {
        const key = `${p1.id}|${p2.id}|ray`;
        if (!seenEdges.has(key)) {
          seenEdges.add(key);
          edges.push({
            id: `e_${eIdx++}`,
            from: p1.id,
            to: p2.id,
            visibilityMode: style === 'dashed' ? 'dashed' : 'solid',
            color,
            arrow,
            thickness,
            kind: 'ray',
          });
        }
      }
      continue;
    }

    // Extract all point-name chains: (A)--(B)--(C)  and also juxtaposed (A)--(B) (C)--(D)
    // Find sequences of (Name) connected by --
    const chainRegex = /\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)(?:\s*--\s*\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\))+/g;
    let ch: RegExpExecArray | null;
    while ((ch = chainRegex.exec(body)) !== null) {
      // Re-parse the full matched chain into ordered names
      const names: string[] = [];
      const nameRe = /\(\s*([A-Za-z][A-Za-z0-9_']*)\s*\)/g;
      let nm: RegExpExecArray | null;
      const segment = ch[0];
      while ((nm = nameRe.exec(segment)) !== null) {
        names.push(nm[1]);
      }
      for (let i = 0; i < names.length - 1; i++) {
        const n1 = names[i];
        const n2 = names[i + 1];
        const p1 = ptByName.get(n1);
        const p2 = ptByName.get(n2);
        if (!p1 || !p2) continue;
        const key = `${[p1.id, p2.id].sort().join('|')}|segment`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        edges.push({
          id: `e_${eIdx++}`,
          from: p1.id,
          to: p2.id,
          visibilityMode: style === 'dashed' ? 'dashed' : 'solid',
          color,
          arrow,
          thickness,
          kind: 'segment',
        });
      }
    }
  }

  const scene3D: Tikz3DScene = {
    points: points3D,
    edges,
    faces: inferFacesFrom3D(points3D, edges),
    yawDeg: 0,
    pitchDeg: 0,
    scale,
    baseVx,
    baseVy,
    baseVz,
  };
  return project3DSceneTo2DState(scene3D);
}

function tryParseVariationTable(code: string): TikzVariationTable | null {
  if (!code.includes('\\tkzTabInit')) return null;
  const initIdx = code.indexOf('\\tkzTabInit');
  let cursor = initIdx + '\\tkzTabInit'.length;
  while (cursor < code.length && /\s/.test(code[cursor])) cursor++;
  if (code[cursor] === '[') {
    const closeBr = code.indexOf(']', cursor);
    if (closeBr !== -1) cursor = closeBr + 1;
  }
  while (cursor < code.length && /\s/.test(code[cursor])) cursor++;
  const rowsArg = extractBalancedBraces(code, cursor);
  if (!rowsArg) return null;
  cursor = rowsArg.endIdx + 1;
  while (cursor < code.length && /\s/.test(code[cursor])) cursor++;
  const colsArg = extractBalancedBraces(code, cursor);
  if (!colsArg) return null;

  const rowHeaders = splitTopLevelCommas(rowsArg.content).map((item) => {
    const [lbl, h] = item.split('/').map((s) => s.trim());
    return { label: lbl || 'x', height: parseFloat(h || '1') || 1 };
  });
  const columns = splitTopLevelCommas(colsArg.content);

  let lineEntries: string[] = [];
  const lineIdx = code.indexOf('\\tkzTabLine');
  if (lineIdx !== -1) {
    const bIdx = code.indexOf('{', lineIdx);
    const b = bIdx !== -1 ? extractBalancedBraces(code, bIdx) : null;
    if (b) lineEntries = b.content.split(',').map((s) => s.trim());
  }

  let varEntries: string[] = [];
  const varIdx = code.indexOf('\\tkzTabVar');
  if (varIdx !== -1) {
    const bIdx = code.indexOf('{', varIdx);
    const b = bIdx !== -1 ? extractBalancedBraces(code, bIdx) : null;
    if (b) varEntries = splitTopLevelCommas(b.content);
  }

  return {
    id: `vtab_${Date.now()}`,
    columns,
    rowHeaders,
    lineEntries,
    varEntries,
  };
}

export function tikzToState(code: string): { state: TikzSceneState; warnings: string[] } {
  const warnings: string[] = [];

  // Check 3D first
  const parsed3D = tryParse3DTikz(code);
  if (parsed3D) {
    return { state: parsed3D, warnings };
  }

  // Check Variation Table
  const vtab = tryParseVariationTable(code);
  if (vtab) {
    return {
      state: {
        points: [],
        segments: [],
        circles: [],
        polygons: [],
        labels: [],
        variationTables: [vtab],
        isRichTikz: true,
      },
      warnings,
    };
  }

  const directives = code
    .split('\n')
    .filter((l) => l.trim().startsWith('%!<'))
    .join('\n');

  const points: TikzPoint[] = [];
  const segments: TikzSegment[] = [];
  const circles: TikzCircle[] = [];
  const polygons: TikzPolygon[] = [];
  const labels: TikzLabel[] = [];
  const edgeLabels: TikzEdgeLabel[] = [];
  const rects: TikzRect[] = [];
  const ellipses: TikzEllipse[] = [];
  const arcs: TikzArc[] = [];
  const pics: TikzPic[] = [];
  const axesList: TikzAxes[] = [];
  const plots: TikzPlotCurve[] = [];

  const namedPts = new Map<string, TikzPoint>();
  const env: VarEnv = {};
  let clipRect: TikzSceneState['clipRect'] | undefined;

  // Populate \def\var{val} and \pgfmathsetmacro{\var}{expr}
  const defRegex = /\\def\\([A-Za-z]+)\{([^}]+)\}/g;
  let dm: RegExpExecArray | null;
  while ((dm = defRegex.exec(code)) !== null) {
    const v = evalTikzMath(dm[2], env, false);
    if (!Number.isNaN(v)) {
      env[dm[1]] = v;
      env[`\\${dm[1]}`] = v;
    }
  }
  const pgfRegex = /\\pgfmathsetmacro\{\\([A-Za-z]+)\}\{([^}]+)\}/g;
  while ((dm = pgfRegex.exec(code)) !== null) {
    const v = evalTikzMath(dm[2], env, false);
    if (!Number.isNaN(v)) {
      env[dm[1]] = v;
      env[`\\${dm[1]}`] = v;
    }
  }

  // Detect Oxy axes scope or top-level Oxy axes graph
  const hasPlotCmd = /plot\s*\(\s*\\x\s*,/.test(code);
  const xAxisMatch = code.match(
    /\\draw\s*\[[^\]]*->[^\]]*\]\s*\(\s*([^,)]+)\s*,\s*0\s*\)\s*--\s*\(\s*([^,)]+)\s*,\s*0\s*\)\s*(?:node\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\})?\s*;/
  );
  const yAxisMatch = code.match(
    /\\draw\s*\[[^\]]*->[^\]]*\]\s*\(\s*0\s*,\s*([^)]+)\s*\)\s*--\s*\(\s*0\s*,\s*([^)]+)\s*\)\s*(?:node\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\})?\s*;/
  );

  let detectedAxes: TikzAxes | undefined;
  let consumedAxisLines = false;

  if (xAxisMatch && yAxisMatch) {
    const xminVal = evalTikzMath(xAxisMatch[1], env, false);
    const xmaxVal = evalTikzMath(xAxisMatch[2], env, false);
    const yminVal = evalTikzMath(yAxisMatch[1], env, false);
    const ymaxVal = evalTikzMath(yAxisMatch[2], env, false);

    if (
      Number.isFinite(xminVal) &&
      Number.isFinite(xmaxVal) &&
      Number.isFinite(yminVal) &&
      Number.isFinite(ymaxVal)
    ) {
      let originX = 0;
      let originY = 0;
      let unitX = 1;
      let unitY = 1;

      const scopeOptsMatch = code.match(/\\begin\{scope\}\[([^\]]*shift=[^\]]*)\]/i);
      if (scopeOptsMatch) {
        const sOpts = scopeOptsMatch[1];
        const shiftM = sOpts.match(/shift\s*=\s*\{\(\s*([^,]+)\s*,\s*([^)]+)\s*\)\}/i);
        if (shiftM) {
          const sx = evalTikzMath(shiftM[1], env, false);
          const sy = evalTikzMath(shiftM[2], env, false);
          if (Number.isFinite(sx)) originX = round2(sx);
          if (Number.isFinite(sy)) originY = round2(sy);
        }
        const uxM = sOpts.match(/\bx\s*=\s*([-+]?\d+(?:\.\d+)?)\s*cm/i);
        const uyM = sOpts.match(/\by\s*=\s*([-+]?\d+(?:\.\d+)?)\s*cm/i);
        if (uxM) unitX = round2(Math.max(0.25, parseFloat(uxM[1])));
        if (uyM) unitY = round2(Math.max(0.25, parseFloat(uyM[1])));
      }

      const originNodeM = code.match(
        /(?:\\fill[^;]*\(\s*0\s*,\s*0\s*\)\s*circle\s*\([^)]+\)\s*node|\\node)\s*(?:\[([^\]]*)\])?\s*(?:at\s*\(\s*0\s*,\s*0\s*\)\s*)?\{([^}]+)\}\s*;/
      );
      const unitNodeM = code.match(
        /(?:\\fill[^;]*\(\s*1\s*,\s*0\s*\)\s*circle\s*\([^)]+\)\s*node|\\node)\s*(?:\[([^\]]*)\])?\s*(?:at\s*\(\s*1\s*,\s*0\s*\)\s*)?\{([^}]+)\}\s*;/
      );
      const unitYNodeM = code.match(
        /(?:\\fill[^;]*\(\s*0\s*,\s*1\s*\)\s*circle\s*\([^)]+\)\s*node|\\node)\s*(?:\[([^\]]*)\])?\s*(?:at\s*\(\s*0\s*,\s*1\s*\)\s*)?\{([^}]+)\}\s*;/
      );
      const hasTickNumbers = /\\foreach\s+\\x\s+in\s*\{[^}]+\}\s*\\draw[^\n]*node\[[^\]]*\]\s*\{\$\\x\$\}/.test(code);
      const hasTicks = /\\foreach\s+\\[xy]\s+in/.test(code);

      const xLblCfg: TikzAxesLabelConfig = {
        text: xAxisMatch[4]?.trim() || '$x$',
        pos: parseLabelPosFromOpts(xAxisMatch[3] || '', 'above'),
        offset: parseShiftOffsetFromOpts(xAxisMatch[3] || ''),
        visible: xAxisMatch[4] !== undefined ? Boolean(xAxisMatch[4].trim()) : true,
      };
      const yLblCfg: TikzAxesLabelConfig = {
        text: yAxisMatch[4]?.trim() || '$y$',
        pos: parseLabelPosFromOpts(yAxisMatch[3] || '', 'left'),
        offset: parseShiftOffsetFromOpts(yAxisMatch[3] || ''),
        visible: yAxisMatch[4] !== undefined ? Boolean(yAxisMatch[4].trim()) : true,
      };
      const oLblCfg: TikzAxesLabelConfig = originNodeM
        ? {
            text: originNodeM[2] || '$O$',
            pos: parseLabelPosFromOpts(originNodeM[1] || '', 'below right'),
            offset: parseShiftOffsetFromOpts(originNodeM[1] || ''),
            visible: true,
          }
        : { text: '$O$', pos: 'below right', visible: true };
      const uXLblCfg: TikzAxesLabelConfig = unitNodeM
        ? {
            text: unitNodeM[2] || '$1$',
            pos: parseLabelPosFromOpts(unitNodeM[1] || '', 'below'),
            offset: parseShiftOffsetFromOpts(unitNodeM[1] || ''),
            visible: true,
          }
        : { text: '$1$', pos: 'below', visible: Boolean(hasTicks && !hasTickNumbers) };

      const uYLblCfg: TikzAxesLabelConfig | undefined = unitYNodeM
        ? {
            text: unitYNodeM[2] || '$1$',
            pos: parseLabelPosFromOpts(unitYNodeM[1] || '', 'left'),
            offset: parseShiftOffsetFromOpts(unitYNodeM[1] || ''),
            visible: true,
          }
        : undefined;

      const tickStyle: TikzAxes['tickStyle'] = hasTickNumbers
        ? 'all_numbers'
        : uXLblCfg.visible || hasTicks
        ? 'ticks_and_one'
        : 'ticks_only';

      const hasGridInScope = /grid\s*\(\\xmax,\\ymax\)/.test(code);

      detectedAxes = createDefaultTikzAxes(xminVal, xmaxVal, yminVal, ymaxVal, {
        originX,
        originY,
        unitX,
        unitY,
        tickStyle,
        showUnitDot: /\\fill[^;]*\(\s*0\s*,\s*0\s*\)\s*circle/.test(code) || !hasPlotCmd,
        showGrid: hasGridInScope,
        originLabel: oLblCfg,
        xLabel: xLblCfg,
        yLabel: yLblCfg,
        unitXLabel: uXLblCfg,
        unitYLabel: uYLblCfg,
      });
      axesList.push(detectedAxes);
      consumedAxisLines = true;
    }
  }

  let ptCounter = 1;
  let segCounter = 1;
  let circCounter = 1;
  let polyCounter = 1;
  let lblCounter = 1;
  let elblCounter = 1;
  let plotCounter = 1;
  let plotFillCounter = 1;
  let picCounter = 1;
  const pendingPlotFills: Array<{
    expr1Raw: string;
    expr2Raw: string | typeof PLOT_FILL_OX_ID;
    xMin: number;
    xMax: number;
    fillColor: string;
    opacity: number;
    pattern: PlotFillPattern;
    axesId?: string;
  }> = [];
  const filledPts = new Set<string>();
  const filledWithoutNodePts = new Set<string>();
  const nodeLabeledPts = new Set<string>();

  const findOrCreatePoint = (
    x: number,
    y: number,
    preferredName?: string,
    labelPos: LabelPosition = 'above',
    color = '#0f172a',
    hidden = false
  ): TikzPoint => {
    if (preferredName && namedPts.has(preferredName)) {
      return namedPts.get(preferredName)!;
    }
    const existing = points.find(
      (p) => Math.abs(p.x - x) < 0.01 && Math.abs(p.y - y) < 0.01 && !p.name.startsWith('_h')
    );
    if (existing && !preferredName) return existing;

    const name = preferredName || `_h${ptCounter}`;
    const pt: TikzPoint = {
      id: `pt_${ptCounter++}`,
      name,
      x: round2(x),
      y: round2(y),
      labelPos,
      color,
      hidden: hidden || name.startsWith('_h'),
    };
    points.push(pt);
    namedPts.set(name, pt);
    return pt;
  };

  // Preprocess standalone lines
  const rawLines = code.split('\n');
  let insideClipScope = false;

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (
      !line ||
      line.startsWith('%') ||
      line.startsWith('\\begin{tikzpicture}') ||
      line.startsWith('\\end{tikzpicture}') ||
      line.startsWith('\\def') ||
      line.startsWith('\\pgfmathsetmacro')
    ) {
      continue;
    }

    if (line.startsWith('\\begin{scope}')) {
      if (line.includes('rotate') || line.includes('shift') || line.includes('x=')) {
        // Scope handled via detectedAxes or ignore non-clip scope marker
      }
      continue;
    }
    if (line.startsWith('\\end{scope}')) {
      insideClipScope = false;
      continue;
    }

    // \clip (x1,y1) rectangle (x2,y2);
    const clipM = line.match(
      /^\\clip\s*\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)\s*rectangle\s*\(\s*([^,)]+)\s*,\s*([^)]+)\s*\)\s*;/
    );
    if (clipM) {
      const p1 = evalPair(clipM[1], clipM[2], env);
      const p2 = evalPair(clipM[3], clipM[4], env);
      if (p1 && p2) {
        clipRect = { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
        insideClipScope = true;
      }
      continue;
    }

    // Skip lines already captured into detectedAxes
    if (consumedAxisLines && detectedAxes) {
      if (
        /\\foreach\s+\\[xy]\s+in/.test(line) ||
        /grid\s*\(\\xmax,\\ymax\)/.test(line) ||
        /\\draw\s*\[[^\]]*->[^\]]*\]\s*\(\s*([^,)]+)\s*,\s*0\s*\)\s*--\s*\(\s*([^,)]+)\s*,\s*0\s*\)/.test(line) ||
        /\\draw\s*\[[^\]]*->[^\]]*\]\s*\(\s*0\s*,\s*([^)]+)\s*\)\s*--\s*\(\s*0\s*,\s*([^)]+)\s*\)/.test(line) ||
        /(?:\\fill[^;]*\(\s*0\s*,\s*0\s*\)|\\node[^;]*at\s*\(\s*0\s*,\s*0\s*\))[^;]*\{[^}]+\}/.test(line) ||
        /(?:\\fill[^;]*\(\s*1\s*,\s*0\s*\)|\\node[^;]*at\s*\(\s*1\s*,\s*0\s*\))[^;]*\{[^}]+\}/.test(line) ||
        /(?:\\fill[^;]*\(\s*0\s*,\s*1\s*\)|\\node[^;]*at\s*\(\s*0\s*,\s*1\s*\))[^;]*\{[^}]+\}/.test(line)
      ) {
        continue;
      }
    }

    // Plot fill between two function curves:
    // \fill[opts] plot[...domain=a:b] (\x, {expr1}) -- plot[...domain=b:a] (\x, {expr2}) -- cycle;
    const twoPlotFillM = line.match(
      /^\\fill(?:draw)?\s*(?:\[([^\]]*)\])?\s*plot\s*(?:\[([^\]]*)\])?\s*\(\s*\\x\s*,\s*\{([\s\S]+?)\}\s*\)\s*--\s*plot\s*(?:\[([^\]]*)\])?\s*\(\s*\\x\s*,\s*\{([\s\S]+?)\}\s*\)\s*--\s*cycle\s*;/
    );
    if (twoPlotFillM) {
      const opts = twoPlotFillM[1] || '';
      const p1Opts = twoPlotFillM[2] || '';
      const domM =
        p1Opts.match(/domain\s*=\s*([^:,\]]+)\s*:\s*([^,\]]+)/i) ??
        opts.match(/domain\s*=\s*([^:,\]]+)\s*:\s*([^,\]]+)/i);
      const d1 = domM ? evalTikzMath(domM[1], env, false) : detectedAxes?.xMin ?? -2;
      const d2 = domM ? evalTikzMath(domM[2], env, false) : detectedAxes?.xMax ?? 2;
      const isHatch = /pattern\s*=/i.test(opts);
      const patColM = opts.match(/pattern\s+color\s*=\s*([^,\]]+)/i);
      const fillColor = patColM
        ? tikzColorToHex(patColM[1].trim(), '#2563eb')
        : parseColorFromOpts(opts, '#2563eb');
      const opM = opts.match(/(?:fill\s+)?opacity\s*=\s*([0-9.]+)/i);
      if (Number.isFinite(d1) && Number.isFinite(d2)) {
        pendingPlotFills.push({
          expr1Raw: twoPlotFillM[3].trim(),
          expr2Raw: twoPlotFillM[5].trim(),
          xMin: round2(Math.min(d1, d2)),
          xMax: round2(Math.max(d1, d2)),
          fillColor,
          opacity: opM ? parseFloat(opM[1]) : 0.28,
          pattern: isHatch ? 'hatch' : 'solid',
          axesId: detectedAxes?.id,
        });
      }
      continue;
    }

    // Plot fill between function curve and Ox axis (y = 0):
    // \fill[opts] (a, 0) -- plot[...domain=a:b] (\x, {expr1}) -- (b, 0) -- cycle;
    const oxPlotFillM = line.match(
      /^\\fill(?:draw)?\s*(?:\[([^\]]*)\])?\s*\(\s*([^,)]+)\s*,\s*0\s*\)\s*--\s*plot\s*(?:\[([^\]]*)\])?\s*\(\s*\\x\s*,\s*\{([\s\S]+?)\}\s*\)\s*--\s*\(\s*([^,)]+)\s*,\s*0\s*\)\s*--\s*cycle\s*;/
    );
    if (oxPlotFillM) {
      const opts = oxPlotFillM[1] || '';
      const p1Opts = oxPlotFillM[3] || '';
      const domM = p1Opts.match(/domain\s*=\s*([^:,\]]+)\s*:\s*([^,\]]+)/i);
      const d1 = domM
        ? evalTikzMath(domM[1], env, false)
        : evalTikzMath(oxPlotFillM[2], env, false);
      const d2 = domM
        ? evalTikzMath(domM[2], env, false)
        : evalTikzMath(oxPlotFillM[5], env, false);
      const isHatch = /pattern\s*=/i.test(opts);
      const patColM = opts.match(/pattern\s+color\s*=\s*([^,\]]+)/i);
      const fillColor = patColM
        ? tikzColorToHex(patColM[1].trim(), '#2563eb')
        : parseColorFromOpts(opts, '#2563eb');
      const opM = opts.match(/(?:fill\s+)?opacity\s*=\s*([0-9.]+)/i);
      if (Number.isFinite(d1) && Number.isFinite(d2)) {
        pendingPlotFills.push({
          expr1Raw: oxPlotFillM[4].trim(),
          expr2Raw: PLOT_FILL_OX_ID,
          xMin: round2(Math.min(d1, d2)),
          xMax: round2(Math.max(d1, d2)),
          fillColor,
          opacity: opM ? parseFloat(opM[1]) : 0.28,
          pattern: isHatch ? 'hatch' : 'solid',
          axesId: detectedAxes?.id,
        });
      }
      continue;
    }

    // Parametric plot: \draw[opts] plot ({xExpr}, {yExpr});
    const paramPlotM = line.match(
      /^\\draw\s*(?:\[([^\]]*)\])?\s*plot\s*\(([\s\S]+)\)\s*;/
    );
    if (paramPlotM && !/^\s*\\x\s*,/.test(paramPlotM[2])) {
      const tuple = parseParametricPlotBody(paramPlotM[2]);
      if (tuple) {
        const opts = paramPlotM[1] || '';
        const domM = opts.match(/domain\s*=\s*([^:,\]]+)\s*:\s*([^,\]]+)/i);
        const dMin = domM ? parsePlotDomainBound(domM[1]) : 0;
        const dMax = domM ? parsePlotDomainBound(domM[2]) : Math.PI * 2;
        const varM = opts.match(/variable\s*=\s*\\?([a-zA-Z])/i);
        const varName = varM ? varM[1] : tuple.xExpr.includes('\\t') || tuple.yExpr.includes('\\t') ? 't' : 'x';
        const varRegex = new RegExp(`\\\\${varName}\\b`, 'g');
        const cleanTikzToParam = (raw: string) =>
          normalizeUserFunctionExpr(
            stripTikzTrigRadians(raw.replace(varRegex, 't')),
            't'
          );
        const normX = cleanTikzToParam(tuple.xExpr);
        const normY = cleanTikzToParam(tuple.yExpr);
        const clipBounds = detectedAxes
          ? {
              xMin: detectedAxes.xMin,
              xMax: detectedAxes.xMax,
              yMin: detectedAxes.yMin,
              yMax: detectedAxes.yMax,
            }
          : clipRect
          ? {
              xMin: Math.min(clipRect.x1, clipRect.x2),
              xMax: Math.max(clipRect.x1, clipRect.x2),
              yMin: Math.min(clipRect.y1, clipRect.y2),
              yMax: Math.max(clipRect.y1, clipRect.y2),
            }
          : undefined;
        const sampled = sampleParametricPlot(
          normX,
          normY,
          Number.isFinite(dMin) ? dMin : 0,
          Number.isFinite(dMax) ? dMax : Math.PI * 2,
          clipBounds
        );
        const { lineWidthPt } = parseThicknessFromOpts(opts);
        const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;
        plots.push({
          id: `plot_${plotCounter++}`,
          axesId: detectedAxes?.id,
          plotType: 'parametric',
          xExpression: sampled.normXExpr || normX,
          xTikzExpr: tuple.xExpr,
          expression: sampled.normYExpr || normY,
          tikzExpr: tuple.yExpr,
          domainMin: round4(Number.isFinite(dMin) ? dMin : 0),
          domainMax: round4(Number.isFinite(dMax) ? dMax : Math.PI * 2),
          samples: sampled.branches,
          color: parseColorFromOpts(opts, '#2563eb'),
          style: parseLineStyleFromOpts(opts),
          lineWidthPt,
          clipped: insideClipScope || Boolean(detectedAxes),
        });
        continue;
      }
    }

    // Function plot: \draw[opts] plot (\x, {expr});
    const plotM = line.match(
      /^\\draw\s*(?:\[([^\]]*)\])?\s*plot\s*\(\s*\\x\s*,\s*\{([\s\S]+)\}\s*\)\s*;/
    );
    if (plotM) {
      const opts = plotM[1] || '';
      const rawTikzExpr = plotM[2].trim();
      const domM = opts.match(/domain\s*=\s*([^:,\]]+)\s*:\s*([^,\]]+)/i);
      const dMin = domM
        ? evalTikzMath(domM[1], env, false)
        : detectedAxes?.xMin ?? clipRect?.x1 ?? -4;
      const dMax = domM
        ? evalTikzMath(domM[2], env, false)
        : detectedAxes?.xMax ?? clipRect?.x2 ?? 4;

      const normJsExpr = normalizeUserFunctionExpr(
        stripTikzTrigRadians(rawTikzExpr.replace(/\\x/g, 'x')),
        'x'
      );
      const clipBox = detectedAxes
        ? { min: detectedAxes.yMin, max: detectedAxes.yMax }
        : clipRect
        ? { min: Math.min(clipRect.y1, clipRect.y2), max: Math.max(clipRect.y1, clipRect.y2) }
        : undefined;

      const sampled = sampleFunctionPlot(
        normJsExpr,
        Number.isFinite(dMin) ? dMin : -4,
        Number.isFinite(dMax) ? dMax : 4,
        clipBox
      );
      const { lineWidthPt } = parseThicknessFromOpts(opts);
      plots.push({
        id: `plot_${plotCounter++}`,
        axesId: detectedAxes?.id,
        plotType: 'cartesian',
        expression: sampled.normExpr || normJsExpr,
        tikzExpr: rawTikzExpr,
        domainMin: round2(Number.isFinite(dMin) ? dMin : -4),
        domainMax: round2(Number.isFinite(dMax) ? dMax : 4),
        samples: sampled.branches,
        verticalAsymptotes: sampled.verticalAsymptotes ?? [],
        horizontalAsymptotes: sampled.horizontalAsymptotes ?? [],
        obliqueAsymptotes: sampled.obliqueAsymptotes ?? [],
        color: parseColorFromOpts(opts, '#2563eb'),
        style: parseLineStyleFromOpts(opts),
        lineWidthPt,
        clipped: insideClipScope || Boolean(detectedAxes),
      });
      continue;
    }

    // \coordinate (A) at (EXPR);  — EXPR may contain nested parentheses / calc
    if (/^\\coordinate\s*\(/.test(line)) {
      // Extract name: \coordinate (Name)
      const nameM = line.match(/^\\coordinate\s*\(\s*([^)]+)\s*\)/);
      if (nameM) {
        const name = nameM[1].trim();
        // Find the keyword " at " (with spaces) after the name to avoid matching inside "coordinate"
        const afterName = line.slice(nameM.index! + nameM[0].length);
        const atMatch = afterName.match(/\bat\s*\(/);
        if (atMatch && atMatch.index !== undefined) {
          const openParen = nameM.index! + nameM[0].length + atMatch.index + atMatch[0].length - 1;
          let depth = 0;
          let endIdx = -1;
          for (let i = openParen; i < line.length; i++) {
            if (line[i] === '(') depth++;
            else if (line[i] === ')') {
              depth--;
              if (depth === 0) {
                endIdx = i;
                break;
              }
            }
          }
          if (endIdx !== -1) {
            const expr = line.slice(openParen + 1, endIdx).trim();
            const xy = parseCoordinateExpr(expr, env, namedPts);
            if (xy) {
              const ax = detectedAxes;
              const w = ax ? axesMathToWorld(ax, xy.x, xy.y) : xy;
              findOrCreatePoint(w.x, w.y, name, 'above', '#0f172a', false);
            }
          }
        }
      }
      continue;
    }

    // \pic[...]{right angle = A--B--C}; or {angle = A--B--C};
    const picM = line.match(
      /^\\pic\s*(?:\[([^\]]*)\])?\s*\{\s*(right angle|angle)\s*=\s*([^-}]+)--([^-}]+)--([^}]+)\}\s*;/
    );
    if (picM) {
      const opts = picM[1] || '';
      const kind = picM[2] === 'right angle' ? 'right_angle' : 'angle';
      const p1 = namedPts.get(picM[3].trim());
      const v = namedPts.get(picM[4].trim());
      const p3 = namedPts.get(picM[5].trim());
      if (p1 && v && p3) {
        const lblM = opts.match(/"([^"]+)"/);
        const rM = opts.match(/angle\s+radius\s*=\s*(\d+(?:\.\d+)?)\s*mm/i);
        pics.push({
          id: `pic_${picCounter++}`,
          kind,
          p1Id: p1.id,
          vertexId: v.id,
          p3Id: p3.id,
          radius: rM ? round2(parseFloat(rM[1]) / 14) : 0.55,
          label: lblM ? lblM[1] : undefined,
          color: parseColorFromOpts(opts, '#0f172a'),
        });
      }
      continue;
    }

    // \fill[col] (A) circle (1.5pt);
    const fillPtM = line.match(
      /^\\fill\s*(?:\[([^\]]*)\])?\s*\(\s*([^)]+)\s*\)\s*circle\s*\(\s*[^)]+\s*\)\s*(?:node\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\})?\s*;/
    );
    if (fillPtM) {
      const col = parseColorFromOpts(fillPtM[1] || '', '#0f172a');
      const target = fillPtM[2].trim();
      const existingPt = namedPts.get(target);
      if (existingPt) {
        existingPt.color = col;
        existingPt.hidden = false;
        filledPts.add(existingPt.name);
        if (fillPtM[4]) {
          nodeLabeledPts.add(existingPt.name);
        } else {
          filledWithoutNodePts.add(existingPt.name);
        }
        if (fillPtM[3]) {
          existingPt.labelPos = parseLabelPosFromOpts(fillPtM[3], existingPt.labelPos);
          const off = parseShiftOffsetFromOpts(fillPtM[3]);
          if (off) existingPt.labelOffset = off;
        }
      } else {
        const xy = parseCoordinateExpr(target, env, namedPts);
        if (xy) {
          const w = detectedAxes ? axesMathToWorld(detectedAxes, xy.x, xy.y) : xy;
          const rawLbl = fillPtM[4]?.replace(/^\$|\$$/g, '').trim();
          const pt = findOrCreatePoint(
            w.x,
            w.y,
            rawLbl && /^[A-Za-z0-9_']+$/.test(rawLbl) ? rawLbl : undefined,
            parseLabelPosFromOpts(fillPtM[3] || '', 'above'),
            col,
            false
          );
          const off = fillPtM[3] ? parseShiftOffsetFromOpts(fillPtM[3]) : undefined;
          if (off) pt.labelOffset = off;
        }
      }
      continue;
    }

    // \node[opts] at (target) {text};
    const nodeM = line.match(
      /^\\node\s*(?:\[([^\]]*)\])?\s*at\s*\(\s*([^)]+)\s*\)\s*\{([\s\S]*)\}\s*;/
    );
    if (nodeM) {
      const opts = nodeM[1] || '';
      const target = nodeM[2].trim();
      const text = nodeM[3].trim();
      const col = parseColorFromOpts(opts, '#0f172a');
      const off = parseShiftOffsetFromOpts(opts);
      const existingPt = namedPts.get(target);

      if (existingPt && (text === `$${existingPt.name}$` || text === existingPt.name)) {
        nodeLabeledPts.add(existingPt.name);
        existingPt.labelPos = parseLabelPosFromOpts(opts, existingPt.labelPos);
        if (off) existingPt.labelOffset = off;
        if (col !== '#0f172a') existingPt.color = col;
      } else {
        const xy = parseCoordinateExpr(target, env, namedPts);
        if (xy) {
          const w = detectedAxes ? axesMathToWorld(detectedAxes, xy.x, xy.y) : xy;
          // Associate free nodes near a curve as plot equation labels.
          // Tolerance is wider than before so labels exported with math-unit
          // shifts (≈0.25–0.4) still re-attach on round-trip.
          const curveMatch: {
            param: number | null;
            pt: { x: number; y: number } | null;
          } = { param: null, pt: null };
          const matchedPlot =
            plots.length > 0 &&
            plots.find((pl) => {
              if (pl.plotType === 'parametric') {
                let bestD = Infinity;
                let bestT: number | undefined;
                let bestPt: { x: number; y: number } | null = null;
                for (const br of pl.samples) {
                  for (const pt of br) {
                    const d = Math.hypot(pt.x - xy.x, pt.y - xy.y);
                    if (d < bestD) {
                      bestD = d;
                      bestT = pt.t;
                      bestPt = pt;
                    }
                  }
                }
                if (bestD < 0.55 && bestT !== undefined && bestPt) {
                  curveMatch.param = round2(bestT);
                  curveMatch.pt = bestPt;
                  return true;
                }
                return false;
              }
              // Cartesian: search nearby x samples for closest point on curve
              let bestD = Infinity;
              let bestX = xy.x;
              let bestY = xy.y;
              for (const br of pl.samples) {
                for (const pt of br) {
                  const d = Math.hypot(pt.x - xy.x, pt.y - xy.y);
                  if (d < bestD) {
                    bestD = d;
                    bestX = pt.x;
                    bestY = pt.y;
                  }
                }
              }
              // Also evaluate expression at label x
              const yAtLabelX = evalTikzMath(
                normalizeUserFunctionExpr(pl.expression, 'x'),
                { x: xy.x },
                true
              );
              if (Number.isFinite(yAtLabelX)) {
                const d = Math.abs(yAtLabelX - xy.y);
                if (d < bestD) {
                  bestD = d;
                  bestX = xy.x;
                  bestY = yAtLabelX;
                }
              }
              if (bestD < 0.55) {
                curveMatch.param = round2(bestX);
                curveMatch.pt = { x: bestX, y: bestY };
                return true;
              }
              return false;
            });
          if (matchedPlot && !matchedPlot.label && curveMatch.param !== null) {
            // Recover pixel offset from math-unit gap between node and curve point
            let recoveredOffset = off;
            if (!recoveredOffset && curveMatch.pt) {
              const mdx = xy.x - curveMatch.pt.x;
              const mdy = xy.y - curveMatch.pt.y;
              recoveredOffset = {
                dx: Math.round(mdx * LABEL_PX_PER_MATH_UNIT),
                dy: Math.round(-mdy * LABEL_PX_PER_MATH_UNIT),
              };
            }
            matchedPlot.label = {
              text,
              atX: curveMatch.param,
              pos: parseLabelPosFromOpts(opts, 'above right'),
              offset: recoveredOffset,
              visible: true,
            };
          } else if (off) {
            edgeLabels.push({
              id: `elbl_${elblCounter++}`,
              text,
              x: w.x,
              y: w.y,
              color: col,
              offset: off,
            });
          } else {
            const typo = parseTikzFontOption(opts);
            labels.push({
              id: `lbl_${lblCounter++}`,
              text,
              x: w.x,
              y: w.y,
              color: col,
              ...typo,
            });
          }
        }
      }
      continue;
    }

    // \fill[opts] (A) -- (B) -- (C) -- cycle;
    const polyM = line.match(
      /^\\fill(?:draw)?\s*(?:\[([^\]]*)\])?\s*((?:\([^)]+\)\s*--\s*){2,}\([^)]+\)\s*--\s*cycle)\s*;/
    );
    if (polyM) {
      const opts = polyM[1] || '';
      const verts = [...polyM[2].matchAll(/\(\s*([^)]+)\s*\)/g)].map((m) => m[1].trim());
      const pids: string[] = [];
      for (const v of verts) {
        const existing = namedPts.get(v);
        if (existing) {
          pids.push(existing.id);
        } else {
          const xy = parseCoordinateExpr(v, env, namedPts);
          if (xy) {
            const w = detectedAxes ? axesMathToWorld(detectedAxes, xy.x, xy.y) : xy;
            pids.push(findOrCreatePoint(w.x, w.y, undefined, 'above', '#0f172a', true).id);
          }
        }
      }
      if (pids.length >= 3) {
        const opM = opts.match(/(?:fill\s+)?opacity\s*=\s*([0-9.]+)/i);
        polygons.push({
          id: `poly_${polyCounter++}`,
          pointIds: pids,
          fillColor: parseColorFromOpts(opts, '#2563eb'),
          opacity: opM ? parseFloat(opM[1]) : 0.16,
        });
      }
      continue;
    }

    // \draw[opts] (x1,y1) grid/rectangle (x2,y2);
    const rectM = line.match(
      /^\\(?:draw|fill|filldraw)\s*(?:\[([^\]]*)\])?\s*\(\s*([^)]+)\s*\)\s*(grid|rectangle)\s*\(\s*([^)]+)\s*\)\s*;/
    );
    if (rectM) {
      const opts = rectM[1] || '';
      const p1 = parseCoordinateExpr(rectM[2], env, namedPts);
      const p2 = parseCoordinateExpr(rectM[4], env, namedPts);
      if (p1 && p2) {
        const w1 = detectedAxes ? axesMathToWorld(detectedAxes, p1.x, p1.y) : p1;
        const w2 = detectedAxes ? axesMathToWorld(detectedAxes, p2.x, p2.y) : p2;
        const isGrid = rectM[3] === 'grid';
        const stepM = opts.match(/step\s*=\s*([0-9.]+)/i);
        const opM = opts.match(/(?:fill\s+)?opacity\s*=\s*([0-9.]+)/i);
        rects.push({
          id: `rect_${rects.length + 1}`,
          x1: w1.x,
          y1: w1.y,
          x2: w2.x,
          y2: w2.y,
          isGrid,
          step: stepM ? parseFloat(stepM[1]) : 1,
          fillColor: line.startsWith('\\fill') ? parseColorFromOpts(opts, '#2563eb') : 'none',
          fillOpacity: opM ? parseFloat(opM[1]) : 0.4,
          strokeColor: parseColorFromOpts(opts, '#0f172a'),
          clipped: insideClipScope,
        });
      }
      continue;
    }

    // \draw[opts] (cx, cy) circle (R);
    const circM = line.match(
      /^\\draw\s*(?:\[([^\]]*)\])?\s*\(\s*([^)]+)\s*\)\s*circle\s*\(\s*([^)]+)\s*\)\s*;/
    );
    if (circM) {
      const opts = circM[1] || '';
      const ctr = parseCoordinateExpr(circM[2], env, namedPts);
      const rVal = evalTikzMath(circM[3], env, false);
      if (ctr && !Number.isNaN(rVal) && rVal > 0) {
        const ctrPt = ctr.namedRef
          ? points.find((p) => p.id === ctr.namedRef)!
          : findOrCreatePoint(
              detectedAxes ? axesMathToWorld(detectedAxes, ctr.x, ctr.y).x : ctr.x,
              detectedAxes ? axesMathToWorld(detectedAxes, ctr.x, ctr.y).y : ctr.y,
              undefined,
              'above',
              '#0f172a',
              true
            );
        circles.push({
          id: `circ_${circCounter++}`,
          centerId: ctrPt.id,
          radiusValue: round2(rVal * (detectedAxes?.unitX ?? 1)),
          style: parseLineStyleFromOpts(opts),
          color: parseColorFromOpts(opts, '#2563eb'),
        });
      }
      continue;
    }

    // \draw[opts] (cx, cy) ellipse [x radius=rx, y radius=ry];
    const ellM = line.match(
      /^\\draw\s*(?:\[([^\]]*)\])?\s*\(\s*([^)]+)\s*\)\s*ellipse\s*(?:\[([^\]]*)\]|\(\s*([^)]+)\s*\))\s*;/
    );
    if (ellM) {
      const opts = ellM[1] || '';
      const ctr = parseCoordinateExpr(ellM[2], env, namedPts);
      if (ctr) {
        let rx = 1;
        let ry = 0.5;
        if (ellM[3]) {
          const rxM = ellM[3].match(/x\s+radius\s*=\s*([^,\]]+)/i);
          const ryM = ellM[3].match(/y\s+radius\s*=\s*([^,\]]+)/i);
          if (rxM) rx = evalTikzMath(rxM[1], env, false) || 1;
          if (ryM) ry = evalTikzMath(ryM[1], env, false) || 0.5;
        } else if (ellM[4]) {
          const [rxs, rys] = ellM[4].split(/\s+and\s+/i);
          rx = evalTikzMath(rxs || '1', env, false) || 1;
          ry = evalTikzMath(rys || '0.5', env, false) || 0.5;
        }
        ellipses.push({
          id: `ell_${ellipses.length + 1}`,
          cx: ctr.x,
          cy: ctr.y,
          rx: round2(rx),
          ry: round2(ry),
          color: parseColorFromOpts(opts, '#0f172a'),
          style: parseLineStyleFromOpts(opts),
        });
      }
      continue;
    }

    // \draw[opts]  one or more chains of the form (P)--(Q)--(R)  or  ($(S)+(...)$)--(...)
    // Also accepts multiple independent chains on the same line, and optional node{...}
    if (/^\\draw\b/.test(line) && line.includes('--')) {
      // Extract options
      let opts = '';
      let bodyStart = 5; // after \draw
      if (line[bodyStart] === '[') {
        let depth = 0;
        for (let i = bodyStart; i < line.length; i++) {
          if (line[i] === '[') depth++;
          else if (line[i] === ']') {
            depth--;
            if (depth === 0) {
              opts = line.slice(bodyStart + 1, i);
              bodyStart = i + 1;
              break;
            }
          }
        }
      }
      const body = line.slice(bodyStart).replace(/;\s*$/, '').trim();
      // Optional trailing node[...]{text}
      let nodeOpts = '';
      let nodeText = '';
      const nodeMatch = body.match(/\s*node\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}\s*$/);
      let pathBody = body;
      if (nodeMatch) {
        nodeOpts = nodeMatch[1] || '';
        nodeText = nodeMatch[2] || '';
        pathBody = body.slice(0, nodeMatch.index).trim();
      }

      const style = parseLineStyleFromOpts(opts);
      const color = parseColorFromOpts(opts, '#0f172a');
      const arrow = parseArrowFromOpts(opts);
      const { thickness, lineWidthPt } = parseThicknessFromOpts(opts);

      // Find all chains: sequences of (EXPR)--(EXPR)--...
      // EXPR can be a name or a full calc expression; we extract balanced (...)
      const extractBalancedGroups = (s: string): { start: number; end: number; content: string }[] => {
        const groups: { start: number; end: number; content: string }[] = [];
        let i = 0;
        while (i < s.length) {
          if (s[i] === '(') {
            let depth = 0;
            const start = i;
            for (; i < s.length; i++) {
              if (s[i] === '(') depth++;
              else if (s[i] === ')') {
                depth--;
                if (depth === 0) {
                  groups.push({ start, end: i, content: s.slice(start + 1, i).trim() });
                  i++;
                  break;
                }
              }
            }
          } else {
            i++;
          }
        }
        return groups;
      };

      const groups = extractBalancedGroups(pathBody);
      // Build chains by looking at text between groups: if connected by -- then same chain
      const chains: string[][] = [];
      let current: string[] = [];
      for (let g = 0; g < groups.length; g++) {
        current.push(groups[g].content);
        // Look at text after this group until next group
        if (g + 1 < groups.length) {
          const between = pathBody.slice(groups[g].end + 1, groups[g + 1].start);
          if (!/--/.test(between)) {
            // independent next segment
            if (current.length >= 2) chains.push(current);
            current = [];
          }
        }
      }
      if (current.length >= 2) chains.push(current);

      for (const verts of chains) {
        const resolvedPts: TikzPoint[] = [];
        for (const v of verts) {
          const existing = namedPts.get(v);
          if (existing) {
            resolvedPts.push(existing);
          } else {
            const xy = parseCoordinateExpr(v, env, namedPts);
            if (xy) {
              const w = detectedAxes ? axesMathToWorld(detectedAxes, xy.x, xy.y) : xy;
              resolvedPts.push(findOrCreatePoint(w.x, w.y, undefined, 'above', '#0f172a', true));
            }
          }
        }
        for (let i = 0; i < resolvedPts.length - 1; i++) {
          segments.push({
            id: `seg_${segCounter++}`,
            from: resolvedPts[i].id,
            to: resolvedPts[i + 1].id,
            style,
            color,
            arrow: i === resolvedPts.length - 2 ? arrow : 'none',
            thickness,
            lineWidthPt,
            kind: 'segment' as SegmentKind,
          });
        }
        if (nodeText && resolvedPts.length >= 2) {
          const a = resolvedPts[0];
          const b = resolvedPts[resolvedPts.length - 1];
          edgeLabels.push({
            id: `elbl_${elblCounter++}`,
            text: nodeText.trim(),
            x: round2((a.x + b.x) / 2),
            y: round2((a.y + b.y) / 2),
            color,
            offset: nodeOpts ? parseShiftOffsetFromOpts(nodeOpts) : undefined,
          });
        }
      }
      continue;
    }

    // \foreach expansion for simple ticks or points
    if (line.startsWith('\\foreach')) {
      const listM = line.match(/\\foreach\s+\\([A-Za-z]+)\s+in\s*\{([^}]+)\}/);
      if (listM) {
        expandForeachItems(listM[2].split(','));
      }
      continue;
    }

    if (!line.startsWith('%')) {
      warnings.push(line);
    }
  }

  // Support common educational pattern:
  // \foreach \p/\anch in {S/above left, A/left, ...}{ \fill (\p) circle ...; \node[\anch] at (\p) {$\p$}; }
  // Apply label positions and ensure points are visible.
  // Allow flexible whitespace and optional trailing commas inside the list.
  const foreachLabelMatch = code.match(
    /\\foreach\s+\\p\s*\/\s*\\anch\s+in\s*\{([\s\S]*?)\}/
  );
  if (foreachLabelMatch) {
    for (const pair of foreachLabelMatch[1].split(',')) {
      const cleaned = pair.replace(/%.*$/, '').trim(); // strip inline comments
      if (!cleaned) continue;
      const parts = cleaned.split('/').map((s) => s.trim());
      if (parts.length < 2) continue;
      const n = parts[0];
      const anch = parts[1].replace(/,$/, '').trim();
      const pt = namedPts.get(n);
      if (pt && anch && VALID_LABEL_POSITIONS.has(anch as LabelPosition)) {
        pt.labelPos = anch as LabelPosition;
        pt.hidden = false;
        filledPts.add(pt.name);
        nodeLabeledPts.add(pt.name);
      } else if (pt && anch) {
        // still force visible even if anchor string is unusual
        pt.labelPos = (anch as LabelPosition) || 'above';
        pt.hidden = false;
        filledPts.add(pt.name);
        nodeLabeledPts.add(pt.name);
      }
    }
  }

  // Safety: any named point that appears in a segment must stay visible
  const endpointIds = new Set<string>();
  for (const s of segments) {
    endpointIds.add(s.from);
    endpointIds.add(s.to);
  }
  for (const pt of points) {
    if (endpointIds.has(pt.id) && pt.name && !pt.name.startsWith('_h')) {
      pt.hidden = false;
    }
  }

  const hasExplicitPointFills = filledPts.size > 0;
  for (const pt of points) {
    if (filledWithoutNodePts.has(pt.name) && !nodeLabeledPts.has(pt.name)) {
      pt.labelPos = 'none';
    } else if (
      hasExplicitPointFills &&
      !filledPts.has(pt.name) &&
      !nodeLabeledPts.has(pt.name)
    ) {
      pt.hidden = true;
      pt.labelPos = 'none';
    }
  }

  const plotFills: TikzPlotFill[] = [];
  const resolvePlotByExpr = (rawTikzExpr: string, dMin: number, dMax: number, axesId?: string): string => {
    const normJs = normalizeUserFunctionExpr(
      stripTikzTrigRadians(rawTikzExpr.replace(/\\x/g, 'x')),
      'x'
    );
    const existing = plots.find(
      (pl) =>
        pl.plotType !== 'parametric' &&
        (pl.expression === normJs ||
          normalizeUserFunctionExpr(pl.expression, 'x') === normJs ||
          (pl.tikzExpr && pl.tikzExpr.replace(/\s+/g, '') === rawTikzExpr.replace(/\s+/g, '')))
    );
    if (existing) return existing.id;
    const sampled = sampleFunctionPlot(normJs, dMin, dMax);
    const hiddenPlot: TikzPlotCurve = {
      id: `plot_${plotCounter++}`,
      axesId,
      plotType: 'cartesian',
      expression: sampled.normExpr || normJs,
      tikzExpr: rawTikzExpr,
      domainMin: dMin,
      domainMax: dMax,
      samples: sampled.branches,
      verticalAsymptotes: sampled.verticalAsymptotes ?? [],
      horizontalAsymptotes: sampled.horizontalAsymptotes ?? [],
      obliqueAsymptotes: sampled.obliqueAsymptotes ?? [],
      color: '#2563eb',
      style: 'solid',
      clipped: Boolean(axesId),
      hidden: true,
    };
    plots.push(hiddenPlot);
    return hiddenPlot.id;
  };

  for (const pf of pendingPlotFills) {
    const p1Id = resolvePlotByExpr(pf.expr1Raw, pf.xMin, pf.xMax, pf.axesId);
    const p2Id =
      pf.expr2Raw === PLOT_FILL_OX_ID
        ? PLOT_FILL_OX_ID
        : resolvePlotByExpr(pf.expr2Raw, pf.xMin, pf.xMax, pf.axesId);
    plotFills.push({
      id: `pfill_${plotFillCounter++}`,
      plot1Id: p1Id,
      plot2Id: p2Id,
      axesId: pf.axesId,
      xMin: pf.xMin,
      xMax: pf.xMax,
      fillColor: pf.fillColor,
      opacity: pf.opacity,
      pattern: pf.pattern,
    });
  }

  return {
    state: {
      points,
      segments,
      circles,
      polygons,
      labels,
      edgeLabels: edgeLabels.length > 0 ? edgeLabels : undefined,
      rects: rects.length > 0 ? rects : undefined,
      ellipses: ellipses.length > 0 ? ellipses : undefined,
      arcs: arcs.length > 0 ? arcs : undefined,
      pics: pics.length > 0 ? pics : undefined,
      axes: axesList.length > 0 ? axesList : undefined,
      plots: plots.length > 0 ? plots : undefined,
      plotFills: plotFills.length > 0 ? plotFills : undefined,
      clipRect,
      rawPreamble: directives || undefined,
      // Treat any successfully parsed named-coordinate figure as "rich" so that
      // dragging points on the canvas patches the original TikZ source instead of
      // blindly regenerating a simplified version.
      isRichTikz:
        warnings.length > 0 ||
        rects.length > 0 ||
        ellipses.length > 0 ||
        pics.length > 0 ||
        namedPts.size > 0,
    },
    warnings,
  };
}

/**
 * Patch a \coordinate (Name) at (EXPR); in the original TikZ source so the
 * left-hand code stays in sync when the user drags a point on the canvas.
 * Handles both simple (x,y) and rich EXPR (intersection, $(A)!t!(B)$, …)
 * by rewriting the whole "at (...)" to numeric coordinates.
 */
export function updateCoordinateInRichTikz(
  code: string,
  pointName: string,
  x: number,
  y: number
): string | null {
  if (!pointName || pointName.startsWith('_h')) return null;
  const escaped = pointName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Prefer balanced rewrite: \coordinate (Name) at (ANYTHING);
  const startRe = new RegExp(
    `\\\\coordinate\\s*\\(\\s*${escaped}\\s*\\)\\s*at\\s*\\(`,
    'g'
  );
  let match: RegExpExecArray | null;
  let result = code;
  let replaced = false;
  while ((match = startRe.exec(code)) !== null) {
    const openIdx = match.index + match[0].length - 1; // index of '('
    let depth = 0;
    let endIdx = -1;
    for (let i = openIdx; i < code.length; i++) {
      if (code[i] === '(') depth++;
      else if (code[i] === ')') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx === -1) continue;
    // Replace content inside the parentheses with numeric x, y
    const before = result.slice(0, openIdx + 1);
    const after = result.slice(endIdx);
    // Need to map indices: result may already have been mutated if multiple matches;
    // for safety only replace the first occurrence of this point name.
    const originalBefore = code.slice(0, openIdx + 1);
    const originalAfter = code.slice(endIdx);
    result = originalBefore + `${formatNum(x)}, ${formatNum(y)}` + originalAfter;
    replaced = true;
    break;
  }
  if (replaced) return result;

  // Fallback: simple (x,y) form without nested parens
  const simpleRe = new RegExp(
    `(\\\\coordinate\\s*\\(\\s*${escaped}\\s*\\)\\s*at\\s*\\(\\s*)([^,)]+)(\\s*,\\s*)([^)]+)(\\s*\\)\\s*;)`,
    'g'
  );
  if (simpleRe.test(code)) {
    return code.replace(simpleRe, `$1${formatNum(x)}$3${formatNum(y)}$5`);
  }
  return null;
}
