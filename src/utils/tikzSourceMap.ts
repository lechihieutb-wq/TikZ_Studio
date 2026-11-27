import { SelectableTarget, TikzSceneState } from '../types/tikz';
import { extendWorldEndpoints } from './constructions';
import { toTikzPlotExpression } from './functionPlot';
import { formatNum, getCircleRadius } from './geometry';

export type JumpSubPart = 'coord' | 'label' | 'x' | 'y' | 'origin';

export interface CodeJumpTarget {
  startOffset: number;
  endOffset: number;
  startLine: number; // 1-indexed
  endLine: number; // 1-indexed
  label: string;
  nonce: number;
}

interface IndexedLine {
  lineNumber: number; // 1-indexed
  text: string;
  startOffset: number;
  endOffset: number;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function indexCodeLines(code: string): IndexedLine[] {
  const rawLines = code.split('\n');
  const lines: IndexedLine[] = [];
  let offset = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const text = rawLines[i];
    lines.push({
      lineNumber: i + 1,
      text,
      startOffset: offset,
      endOffset: offset + text.length,
    });
    offset += text.length + 1; // +1 for '\n'
  }
  return lines;
}

function makeRangeFromLine(
  line: IndexedLine,
  label: string,
  subMatch?: { index: number; length: number }
): CodeJumpTarget {
  const leadingWs = line.text.length - line.text.trimStart().length;
  const startOffset = subMatch
    ? line.startOffset + subMatch.index
    : line.startOffset + leadingWs;
  const endOffset = subMatch
    ? line.startOffset + subMatch.index + subMatch.length
    : line.endOffset;
  return {
    startOffset,
    endOffset,
    startLine: line.lineNumber,
    endLine: line.lineNumber,
    label,
    nonce: Date.now() + Math.random(),
  };
}

function makeRangeFromLines(
  first: IndexedLine,
  last: IndexedLine,
  label: string
): CodeJumpTarget {
  const leadingWs = first.text.length - first.text.trimStart().length;
  return {
    startOffset: first.startOffset + leadingWs,
    endOffset: last.endOffset,
    startLine: first.lineNumber,
    endLine: last.lineNumber,
    label,
    nonce: Date.now() + Math.random(),
  };
}

function normalizeCompact(str: string): string {
  return str.replace(/\s+/g, '');
}

/**
 * Locate the exact line/character range in TikZ (LaTeX) source code
 * corresponding to a canvas target (point, segment, circle, polygon, plot, axes, label, edgeLabel).
 */
export function findTargetInTikzCode(
  code: string,
  state: TikzSceneState,
  target: SelectableTarget,
  subPart?: JumpSubPart
): CodeJumpTarget | null {
  if (!code.trim()) return null;
  const lines = indexCodeLines(code);
  const ptMap = new Map(state.points.map((p) => [p.id, p]));

  if (target.type === 'point') {
    const pt =
      ptMap.get(target.id) ||
      state.scene3D?.points.find((p) => p.id === target.id);
    if (!pt) return null;
    const label = `Điểm ${pt.name}`;
    const escName = escapeRegex(pt.name);

    // If user Ctrl+double-clicked directly on the point label, prefer its \node line
    if (subPart === 'label') {
      const nodeRe = new RegExp(`\\\\node\\b[^;]*\\bat\\s*\\(\\s*${escName}\\s*\\)`);
      const nodeLine = lines.find((l) => nodeRe.test(l.text));
      if (nodeLine) return makeRangeFromLine(nodeLine, `Nhãn điểm ${pt.name}`);

      // 3D \foreach \p/\anch in {A/below, B/right, ...}
      const foreachRe = new RegExp(`\\b${escName}\\/[a-z ]+`, 'i');
      const foreachLine = lines.find(
        (l) => l.text.includes('\\foreach') && foreachRe.test(l.text)
      );
      if (foreachLine) {
        const m = foreachLine.text.match(foreachRe);
        return makeRangeFromLine(
          foreachLine,
          `Nhãn điểm ${pt.name}`,
          m && m.index !== undefined ? { index: m.index, length: m[0].length } : undefined
        );
      }
    }

    // 1. Exact \coordinate (Name) at (...)
    const coordRe = new RegExp(`\\\\coordinate\\s*\\(\\s*${escName}\\s*\\)\\s*at\\s*\\(`);
    const coordLine = lines.find((l) => coordRe.test(l.text));
    if (coordLine) return makeRangeFromLine(coordLine, label);

    // 2. \fill ... (Name) circle or \node ... at (Name)
    const refRe = new RegExp(`\\(\\s*${escName}\\s*\\)`);
    const fillOrNode = lines.find(
      (l) => (l.text.includes('\\fill') || l.text.includes('\\node')) && refRe.test(l.text)
    );
    if (fillOrNode) return makeRangeFromLine(fillOrNode, label);

    // 3. Fallback: match numeric coordinate pair (x, y)
    const coordPairRe = new RegExp(
      `\\(\\s*${escapeRegex(formatNum(pt.x))}\\s*,\\s*${escapeRegex(formatNum(pt.y))}\\s*\\)`
    );
    const pairLine = lines.find((l) => coordPairRe.test(l.text));
    if (pairLine) return makeRangeFromLine(pairLine, label);

    return null;
  }

  if (target.type === 'segment') {
    const seg = state.segments.find((s) => s.id === target.id);
    if (!seg) return null;
    const p1 = ptMap.get(seg.from);
    const p2 = ptMap.get(seg.to);
    if (!p1 || !p2) return null;

    const kindLabel =
      seg.kind === 'line'
        ? 'Đường thẳng'
        : seg.kind === 'ray'
        ? 'Tia'
        : seg.arrow && seg.arrow !== 'none'
        ? 'Véc-tơ'
        : 'Đoạn thẳng';
    const label = `${kindLabel} ${p1.name}${p2.name}`;

    const n1 = escapeRegex(p1.name);
    const n2 = escapeRegex(p2.name);
    const directRe = new RegExp(
      `\\(\\s*${n1}\\s*\\)\\s*--\\s*\\(\\s*${n2}\\s*\\)|\\(\\s*${n2}\\s*\\)\\s*--\\s*\\(\\s*${n1}\\s*\\)`
    );

    // Prefer non-white-halo \draw line
    const drawMatches = lines.filter(
      (l) => /\\draw\b/.test(l.text) && directRe.test(l.text)
    );
    const primaryDraw =
      drawMatches.find((l) => !/\[[^\]]*\bwhite\b[^\]]*\]/.test(l.text)) || drawMatches[0];
    if (primaryDraw) {
      const m = primaryDraw.text.match(directRe);
      // If it's a single segment line, highlight the full line; if chained, highlight the pair
      const isSingleSeg = (primaryDraw.text.match(/--/g) || []).length <= 1;
      return makeRangeFromLine(
        primaryDraw,
        label,
        !isSingleSeg && m && m.index !== undefined
          ? { index: m.index, length: m[0].length }
          : undefined
      );
    }

    // Extended line / ray serialized with computed endpoints
    if (seg.kind && seg.kind !== 'segment') {
      const ext = extendWorldEndpoints(p1, p2, seg.kind, 1.5);
      const c2Str = `(${formatNum(ext.p2.x)}, ${formatNum(ext.p2.y)})`;
      const extLine = lines.find(
        (l) => /\\draw\b/.test(l.text) && l.text.includes(c2Str)
      );
      if (extLine) return makeRangeFromLine(extLine, label);
    }

    // Fallback: numeric coordinate endpoints
    const c1Re = new RegExp(
      `\\(\\s*${escapeRegex(formatNum(p1.x))}\\s*,\\s*${escapeRegex(formatNum(p1.y))}\\s*\\)`
    );
    const c2Re = new RegExp(
      `\\(\\s*${escapeRegex(formatNum(p2.x))}\\s*,\\s*${escapeRegex(formatNum(p2.y))}\\s*\\)`
    );
    const coordSegLine = lines.find(
      (l) => /\\draw\b/.test(l.text) && c1Re.test(l.text) && c2Re.test(l.text)
    );
    if (coordSegLine) return makeRangeFromLine(coordSegLine, label);

    return null;
  }

  if (target.type === 'circle') {
    const circ = state.circles.find((c) => c.id === target.id);
    if (!circ) return null;
    const ctr = ptMap.get(circ.centerId);
    if (!ctr) return null;
    const r = getCircleRadius(circ, ptMap);
    const rStr = formatNum(r);
    const label = `Đường tròn tâm ${ctr.name}`;

    const ctrRe = new RegExp(`\\(\\s*${escapeRegex(ctr.name)}\\s*\\)`);
    const coordCtrRe = new RegExp(
      `\\(\\s*${escapeRegex(formatNum(ctr.x))}\\s*,\\s*${escapeRegex(formatNum(ctr.y))}\\s*\\)`
    );
    const circleLines = lines.filter(
      (l) =>
        /\\(draw|filldraw|path)\b/.test(l.text) &&
        /\bcircle\b/.test(l.text) &&
        !/circle\s*\(\s*1\.[25]pt\s*\)/.test(l.text) &&
        (ctrRe.test(l.text) || coordCtrRe.test(l.text))
    );
    if (circleLines.length > 0) {
      const exactR = circleLines.find((l) => l.text.includes(rStr));
      return makeRangeFromLine(exactR || circleLines[0], label);
    }
    return null;
  }

  if (target.type === 'polygon') {
    const poly = state.polygons.find((p) => p.id === target.id);
    if (!poly) return null;
    const names = poly.pointIds
      .map((id) => ptMap.get(id)?.name)
      .filter((n): n is string => Boolean(n));
    const label = names.length > 0 ? `Đa giác ${names.join('')}` : 'Đa giác';

    const cycleLines = lines.filter((l) => /\bcycle\b/.test(l.text));
    if (names.length > 0 && cycleLines.length > 0) {
      let bestLine: IndexedLine | null = null;
      let bestScore = 0;
      for (const l of cycleLines) {
        let score = 0;
        for (const n of names) {
          if (new RegExp(`\\(\\s*${escapeRegex(n)}\\s*\\)`).test(l.text)) score++;
        }
        if (score > bestScore) {
          bestScore = score;
          bestLine = l;
        }
      }
      if (bestLine && bestScore >= Math.min(2, names.length)) {
        return makeRangeFromLine(bestLine, label);
      }
    }
    return null;
  }

  if (target.type === 'plot') {
    const pl = (state.plots ?? []).find((p) => p.id === target.id);
    if (!pl) return null;
    const cleanLbl = pl.label?.text?.replace(/\$/g, '').trim();
    const label = `Đồ thị ${cleanLbl || pl.expression || 'hàm số'}`;

    // If user Ctrl+double-clicked on the plot curve label, jump to its \node line
    if (subPart === 'label' && pl.label?.text?.trim()) {
      const lblText = pl.label.text.trim();
      const lblLine = lines.find(
        (l) => /\\node\b/.test(l.text) && l.text.includes(`{${lblText}}`)
      );
      if (lblLine) return makeRangeFromLine(lblLine, `Nhãn đồ thị ${cleanLbl || ''}`.trim());
    }

    const plotLines = lines.filter((l) => /\bplot\b/.test(l.text));
    if (plotLines.length > 0) {
      const exprTarget =
        pl.plotType === 'parametric'
          ? pl.xTikzExpr || toTikzPlotExpression(pl.xExpression || '', 't', '\\t')
          : pl.tikzExpr || toTikzPlotExpression(pl.expression, 'x', '\\x');
      const compactExpr = normalizeCompact(exprTarget);
      const domainStr = `domain=${formatNum(pl.domainMin)}:${formatNum(pl.domainMax)}`;

      const exactBoth = plotLines.find(
        (l) =>
          compactExpr.length > 0 &&
          normalizeCompact(l.text).includes(compactExpr) &&
          l.text.includes(domainStr)
      );
      if (exactBoth) return makeRangeFromLine(exactBoth, label);

      const exactExpr = plotLines.find(
        (l) => compactExpr.length > 0 && normalizeCompact(l.text).includes(compactExpr)
      );
      if (exactExpr) return makeRangeFromLine(exactExpr, label);

      const exactDomain = plotLines.find((l) => l.text.includes(domainStr));
      if (exactDomain) return makeRangeFromLine(exactDomain, label);

      // Fallback by visible plot index
      const visiblePlots = (state.plots ?? []).filter((p) => !p.hidden);
      const idx = visiblePlots.findIndex((p) => p.id === pl.id);
      if (idx >= 0 && plotLines[idx]) {
        return makeRangeFromLine(plotLines[idx], label);
      }
      return makeRangeFromLine(plotLines[0], label);
    }
    return null;
  }

  if (target.type === 'axes') {
    const ax = (state.axes ?? []).find((a) => a.id === target.id);
    if (!ax) return null;

    // Locate the scope window belonging to this axes if multiple axes exist
    const shiftToken = `shift={(${formatNum(ax.originX)}, ${formatNum(ax.originY)})}`;
    const defToken = `\\def\\xmin{${formatNum(ax.xMin)}}`;
    let scopeStartIdx = lines.findIndex((l) => l.text.includes(shiftToken));
    if (scopeStartIdx < 0) {
      scopeStartIdx = lines.findIndex((l) => l.text.includes(defToken));
    }
    const searchLines = scopeStartIdx >= 0 ? lines.slice(scopeStartIdx) : lines;

    if (subPart === 'x') {
      const xLine = searchLines.find(
        (l) =>
          /\\draw\[[^\]]*->/.test(l.text) &&
          (/\\xmin\s*,\s*0/.test(l.text) ||
            (ax.xLabel.text && l.text.includes(`{${ax.xLabel.text}}`)))
      );
      if (xLine) return makeRangeFromLine(xLine, 'Trục Ox');
    }

    if (subPart === 'y') {
      const yLine = searchLines.find(
        (l) =>
          /\\draw\[[^\]]*->/.test(l.text) &&
          (/0\s*,\s*\\ymin/.test(l.text) ||
            (ax.yLabel.text && l.text.includes(`{${ax.yLabel.text}}`)))
      );
      if (yLine) return makeRangeFromLine(yLine, 'Trục Oy');
    }

    if (subPart === 'origin') {
      const oLine = searchLines.find(
        (l) =>
          /\(\s*0\s*,\s*0\s*\)/.test(l.text) &&
          (l.text.includes('\\fill') || l.text.includes('\\node'))
      );
      if (oLine) return makeRangeFromLine(oLine, 'Gốc tọa độ O');
    }

    // Default for axes: highlight both Ox and Oy arrow lines if adjacent, else the scope header
    const xLine = searchLines.find(
      (l) => /\\draw\[[^\]]*->/.test(l.text) && /\\xmin\s*,\s*0/.test(l.text)
    );
    const yLine = searchLines.find(
      (l) => /\\draw\[[^\]]*->/.test(l.text) && /0\s*,\s*\\ymin/.test(l.text)
    );
    if (xLine && yLine && yLine.lineNumber === xLine.lineNumber + 1) {
      return makeRangeFromLines(xLine, yLine, 'Hệ trục Oxy');
    }
    if (xLine) return makeRangeFromLine(xLine, 'Hệ trục Oxy');
    if (scopeStartIdx >= 0) return makeRangeFromLine(lines[scopeStartIdx], 'Hệ trục Oxy');

    // Fallback for custom rich TikZ axes
    const anyArrowAxis = lines.find((l) => /\\draw\[[^\]]*->/.test(l.text));
    if (anyArrowAxis) return makeRangeFromLine(anyArrowAxis, 'Hệ trục Oxy');
    return null;
  }

  if (target.type === 'label') {
    const lbl = state.labels.find((l) => l.id === target.id);
    if (!lbl) return null;
    const displayLbl = `Nhãn ${lbl.text.replace(/\$/g, '').trim().slice(0, 18)}`;
    const coordStr = `(${formatNum(lbl.x)}, ${formatNum(lbl.y)})`;
    const exactBoth = lines.find(
      (l) =>
        /\\node\b/.test(l.text) &&
        l.text.includes(coordStr) &&
        l.text.includes(`{${lbl.text}}`)
    );
    if (exactBoth) return makeRangeFromLine(exactBoth, displayLbl);

    const byText = lines.find(
      (l) => /\\node\b/.test(l.text) && l.text.includes(`{${lbl.text}}`)
    );
    if (byText) return makeRangeFromLine(byText, displayLbl);

    const byCoord = lines.find(
      (l) => /\\node\b/.test(l.text) && l.text.includes(coordStr)
    );
    if (byCoord) return makeRangeFromLine(byCoord, displayLbl);
    return null;
  }

  if (target.type === 'edgeLabel') {
    const elbl = (state.edgeLabels ?? []).find((l) => l.id === target.id);
    if (!elbl) return null;
    const displayLbl = `Nhãn ${elbl.text.replace(/\$/g, '').trim().slice(0, 18)}`;
    const coordStr = `(${formatNum(elbl.x)}, ${formatNum(elbl.y)})`;
    const exactBoth = lines.find(
      (l) =>
        /\\node\b/.test(l.text) &&
        l.text.includes(coordStr) &&
        l.text.includes(`{${elbl.text}}`)
    );
    if (exactBoth) return makeRangeFromLine(exactBoth, displayLbl);

    const byText = lines.find(
      (l) => /\\node\b/.test(l.text) && l.text.includes(`{${elbl.text}}`)
    );
    if (byText) return makeRangeFromLine(byText, displayLbl);

    const byCoord = lines.find(
      (l) => /\\node\b/.test(l.text) && l.text.includes(coordStr)
    );
    if (byCoord) return makeRangeFromLine(byCoord, displayLbl);
    return null;
  }

  return null;
}
