import { TikzAxesLabelConfig, TikzPoint, TikzSceneState, TikzVariationTable } from '../types/tikz';
import { extendWorldEndpoints } from './constructions';
import { axesMathToWorld, buildPlotFillPolygons, findPlotLabelWorldPos } from './functionPlot';
import {
  applyTransform,
  buildSvgArcPath,
  formatLatexMathLabel,
  getCircleRadius,
  getEffectiveLabelPosition,
  getLabelOffset,
} from './geometry';
import { resolveLabelTypography } from './labelTypography';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildVariationTableExportXml(
  table: TikzVariationTable,
  width: number,
  height: number
): string {
  const numCols = Math.max(2, table.columns.length);
  const labelColW = 76;
  const colW = 104;
  const totalW = labelColW + (numCols - 1) * colW + 48;
  const rowH1 = 42;
  const rowH2 = 42;
  const rowH3 = 112;
  const totalH = rowH1 + rowH2 + rowH3;

  const left = (width - totalW) / 2;
  const top = (height - totalH) / 2;
  const colXs = table.columns.map((_, i) =>
    i === 0 ? left + labelColW + 24 : left + labelColW + 24 + i * colW
  );

  const parsedVars = table.varEntries.map((entry) => {
    const parts = entry.trim().split('/');
    const dirToken = parts[0] || '';
    const isDouble = dirToken.includes('D');
    if (isDouble) {
      const [leftDir, rightDir] = dirToken.split('D');
      return {
        isDouble: true,
        leftDir: leftDir?.includes('+') ? 'top' : 'bottom',
        rightDir: rightDir?.includes('+') ? 'top' : 'bottom',
        leftVal: parts[1] ?? '',
        rightVal: parts[2] ?? parts[1] ?? '',
      };
    }
    return {
      isDouble: false,
      leftDir: dirToken.includes('+') ? 'top' : 'bottom',
      rightDir: dirToken.includes('+') ? 'top' : 'bottom',
      leftVal: parts[1] ?? '',
      rightVal: parts[1] ?? '',
    };
  });

  const row3Top = top + rowH1 + rowH2;
  const row3Bottom = row3Top + rowH3;
  const parts: string[] = [];

  parts.push(
    `<rect x="${left}" y="${top}" width="${totalW}" height="${totalH}" fill="#ffffff" stroke="#0f172a" stroke-width="1.5" />`
  );
  parts.push(
    `<line x1="${left + labelColW}" y1="${top}" x2="${left + labelColW}" y2="${top + totalH}" stroke="#0f172a" stroke-width="1.5" />`
  );
  parts.push(
    `<line x1="${left}" y1="${top + rowH1}" x2="${left + totalW}" y2="${top + rowH1}" stroke="#0f172a" stroke-width="1.25" />`
  );
  parts.push(
    `<line x1="${left}" y1="${row3Top}" x2="${left + totalW}" y2="${row3Top}" stroke="#0f172a" stroke-width="1.25" />`
  );

  parts.push(
    `<text x="${left + labelColW / 2}" y="${top + rowH1 / 2 + 4}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="14" fill="#0f172a">${escapeXml(formatLatexMathLabel(table.rowHeaders[0]?.label || 'x'))}</text>`
  );
  parts.push(
    `<text x="${left + labelColW / 2}" y="${top + rowH1 + rowH2 / 2 + 4}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="14" fill="#0f172a">${escapeXml(formatLatexMathLabel(table.rowHeaders[1]?.label || "f'(x)"))}</text>`
  );
  parts.push(
    `<text x="${left + labelColW / 2}" y="${row3Top + rowH3 / 2 + 4}" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="14" fill="#0f172a">${escapeXml(formatLatexMathLabel(table.rowHeaders[2]?.label || 'f(x)'))}</text>`
  );

  table.columns.forEach((col, idx) => {
    parts.push(
      `<text x="${colXs[idx]}" y="${top + rowH1 / 2 + 4}" text-anchor="middle" font-family="Georgia, serif" font-size="13" fill="#0f172a">${escapeXml(formatLatexMathLabel(col))}</text>`
    );
  });

  table.lineEntries.forEach((entry, idx) => {
    const isBoundary = idx % 2 === 0;
    const colIdx = Math.floor(idx / 2);
    const yMid = top + rowH1 + rowH2 / 2;
    if (isBoundary) {
      const cx = colXs[colIdx];
      if (cx === undefined) return;
      if (entry === 'z') {
        parts.push(
          `<text x="${cx}" y="${yMid + 4}" text-anchor="middle" font-size="13" font-weight="600" fill="#0f172a">0</text>`
        );
      } else if (entry === 't' || entry === 'd') {
        parts.push(
          `<line x1="${cx - 2}" y1="${top + rowH1}" x2="${cx - 2}" y2="${row3Top}" stroke="#0f172a" stroke-width="1.2" />`
        );
        parts.push(
          `<line x1="${cx + 2}" y1="${top + rowH1}" x2="${cx + 2}" y2="${row3Top}" stroke="#0f172a" stroke-width="1.2" />`
        );
      }
    } else {
      const xLeft = colXs[colIdx];
      const xRight = colXs[colIdx + 1];
      if (xLeft === undefined || xRight === undefined) return;
      parts.push(
        `<text x="${(xLeft + xRight) / 2}" y="${yMid + 5}" text-anchor="middle" font-size="15" font-weight="600" fill="#0f172a">${escapeXml(entry)}</text>`
      );
    }
  });

  parsedVars.forEach((pv, idx) => {
    const cx = colXs[idx];
    if (cx === undefined) return;
    const yTopVal = row3Top + 20;
    const yBotVal = row3Bottom - 12;

    if (pv.isDouble) {
      parts.push(
        `<line x1="${cx - 2}" y1="${row3Top}" x2="${cx - 2}" y2="${row3Bottom}" stroke="#0f172a" stroke-width="1.2" />`
      );
      parts.push(
        `<line x1="${cx + 2}" y1="${row3Top}" x2="${cx + 2}" y2="${row3Bottom}" stroke="#0f172a" stroke-width="1.2" />`
      );
      parts.push(
        `<text x="${cx - 10}" y="${pv.leftDir === 'top' ? yTopVal : yBotVal}" text-anchor="end" font-family="Georgia, serif" font-size="13" fill="#0f172a">${escapeXml(formatLatexMathLabel(pv.leftVal))}</text>`
      );
      parts.push(
        `<text x="${cx + 10}" y="${pv.rightDir === 'top' ? yTopVal : yBotVal}" text-anchor="start" font-family="Georgia, serif" font-size="13" fill="#0f172a">${escapeXml(formatLatexMathLabel(pv.rightVal))}</text>`
      );
    } else {
      parts.push(
        `<text x="${cx}" y="${pv.leftDir === 'top' ? yTopVal : yBotVal}" text-anchor="middle" font-family="Georgia, serif" font-size="13" fill="#0f172a">${escapeXml(formatLatexMathLabel(pv.leftVal))}</text>`
      );
    }

    if (idx < parsedVars.length - 1) {
      const nextPv = parsedVars[idx + 1];
      const nx = colXs[idx + 1];
      if (nx === undefined) return;
      const x1 = cx + (pv.isDouble ? 24 : 18);
      const x2 = nx - (nextPv.isDouble ? 24 : 18);
      const y1 = pv.rightDir === 'top' ? yTopVal + 4 : yBotVal - 8;
      const y2 = nextPv.leftDir === 'top' ? yTopVal + 4 : yBotVal - 8;
      parts.push(
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#0f172a" stroke-width="1.4" marker-end="url(#arrow-end-0f172a)" />`
      );
    }
  });

  return parts.join('\n  ');
}

export function buildExportSvgString(state: TikzSceneState): string {
  // Dedicated variation table export when only variationTables are present
  if (
    (state.variationTables?.length ?? 0) > 0 &&
    state.points.length === 0 &&
    (state.plots?.length ?? 0) === 0 &&
    (state.axes?.length ?? 0) === 0
  ) {
    const tab = state.variationTables![0];
    const w = Math.max(460, 76 + (tab.columns.length - 1) * 104 + 96);
    const h = 244;
    return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <marker id="arrow-end-0f172a" viewBox="0 0 16 12" refX="11.2" refY="6" markerWidth="6.4" markerHeight="4.8" orient="auto"><path d="M 1.2 1.4 L 15.2 6 L 1.2 10.6 L 4.8 6 z" fill="#0f172a" /></marker>
  </defs>
  ${buildVariationTableExportXml(tab, w, h)}
</svg>`;
  }

  const scale = 60;
  const padding = 56;

  const transformedPoints = new Map<string, TikzPoint>();
  for (const p of state.points) {
    const t = applyTransform(p.x, p.y, state.transform);
    transformedPoints.set(p.id, { ...p, x: t.x, y: t.y });
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const includeXY = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  transformedPoints.forEach((p) => {
    if (!p.hidden) includeXY(p.x, p.y);
  });

  for (const seg of state.segments) {
    if (seg.hidden) continue;
    if (seg.kind && seg.kind !== 'segment') {
      const p1 = transformedPoints.get(seg.from);
      const p2 = transformedPoints.get(seg.to);
      if (p1 && p2) {
        const ext = extendWorldEndpoints(p1, p2, seg.kind, 1.5);
        includeXY(ext.p1.x, ext.p1.y);
        includeXY(ext.p2.x, ext.p2.y);
      }
    }
  }

  for (const c of state.circles) {
    if (c.hidden) continue;
    const center = transformedPoints.get(c.centerId);
    if (!center) continue;
    const r = getCircleRadius(c, transformedPoints);
    includeXY(center.x - r, center.y - r);
    includeXY(center.x + r, center.y + r);
  }

  for (const r of state.rects ?? []) {
    includeXY(r.x1, r.y1);
    includeXY(r.x2, r.y2);
  }

  for (const el of state.ellipses ?? []) {
    includeXY(el.cx - el.rx, el.cy - el.ry);
    includeXY(el.cx + el.rx, el.cy + el.ry);
  }

  for (const a of state.arcs ?? []) {
    includeXY(a.cx - a.radius, a.cy - a.radius);
    includeXY(a.cx + a.radius, a.cy + a.radius);
  }

  for (const ax of state.axes ?? []) {
    if (ax.hidden) continue;
    includeXY(ax.originX + ax.xMin * ax.unitX, ax.originY + ax.yMin * ax.unitY);
    includeXY(ax.originX + ax.xMax * ax.unitX, ax.originY + ax.yMax * ax.unitY);
  }

  for (const pl of state.plots ?? []) {
    if (pl.hidden) continue;
    const ax = pl.axesId ? state.axes?.find((a) => a.id === pl.axesId) : undefined;
    if (!ax && !state.clipRect) {
      for (const br of pl.samples) {
        for (const pt of br) includeXY(pt.x, pt.y);
      }
    }
  }

  if (state.clipRect) {
    includeXY(state.clipRect.x1, state.clipRect.y1);
    includeXY(state.clipRect.x2, state.clipRect.y2);
  }

  for (const lbl of state.labels) {
    if (lbl.hidden) continue;
    const t = applyTransform(lbl.x, lbl.y, state.transform);
    includeXY(t.x, t.y);
  }

  for (const elbl of state.edgeLabels ?? []) {
    if (elbl.hidden) continue;
    includeXY(elbl.x, elbl.y);
  }

  if (!Number.isFinite(minX)) {
    minX = -3;
    maxX = 3;
    minY = -2;
    maxY = 2;
  }

  const width = Math.max(240, Math.ceil((maxX - minX) * scale + padding * 2));
  const height = Math.max(200, Math.ceil((maxY - minY) * scale + padding * 2));

  const toSvgX = (wx: number) => (wx - minX) * scale + padding;
  const toSvgY = (wy: number) => (maxY - wy) * scale + padding;
  const toScreen = (wx: number, wy: number) => ({
    sx: toSvgX(wx),
    sy: toSvgY(wy),
  });

  const defsParts: string[] = [];
  const usedColors = new Set<string>(['#0f172a']);
  for (const seg of state.segments) {
    if (seg.arrow && seg.arrow !== 'none') {
      usedColors.add(seg.color || '#0f172a');
    }
  }
  for (const arc of state.arcs ?? []) {
    if (arc.arrow && arc.arrow !== 'none') {
      usedColors.add(arc.color || '#0f172a');
    }
  }
  for (const ax of state.axes ?? []) {
    if (!ax.hidden) usedColors.add(ax.color || '#0f172a');
  }
  usedColors.forEach((col) => {
    const safeId = col.replace(/[^a-zA-Z0-9]/g, '');
    const escCol = escapeXml(col);
    defsParts.push(
      `<marker id="arrow-end-${safeId}" viewBox="0 0 16 12" refX="11.2" refY="6" markerWidth="6.4" markerHeight="4.8" orient="auto"><path d="M 1.2 1.4 L 15.2 6 L 1.2 10.6 L 4.8 6 z" fill="${escCol}" /></marker>`,
      `<marker id="arrow-start-${safeId}" viewBox="0 0 16 12" refX="4.8" refY="6" markerWidth="6.4" markerHeight="4.8" orient="auto"><path d="M 14.8 1.4 L 0.8 6 L 14.8 10.6 L 11.2 6 z" fill="${escCol}" /></marker>`
    );
  });

  if (state.clipRect) {
    const cx1 = toSvgX(Math.min(state.clipRect.x1, state.clipRect.x2));
    const cy1 = toSvgY(Math.max(state.clipRect.y1, state.clipRect.y2));
    const cw = Math.abs(state.clipRect.x2 - state.clipRect.x1) * scale;
    const ch = Math.abs(state.clipRect.y2 - state.clipRect.y1) * scale;
    defsParts.push(
      `<clipPath id="export-clip"><rect x="${cx1.toFixed(2)}" y="${cy1.toFixed(2)}" width="${cw.toFixed(2)}" height="${ch.toFixed(2)}" /></clipPath>`
    );
  }

  for (const ax of state.axes ?? []) {
    if (ax.hidden) continue;
    const xA = toSvgX(ax.originX + ax.xMin * ax.unitX);
    const xB = toSvgX(ax.originX + ax.xMax * ax.unitX);
    const yA = toSvgY(ax.originY + ax.yMin * ax.unitY);
    const yB = toSvgY(ax.originY + ax.yMax * ax.unitY);
    const rx = Math.min(xA, xB);
    const ry = Math.min(yA, yB);
    const rw = Math.abs(xB - xA);
    const rh = Math.abs(yB - yA);
    defsParts.push(
      `<clipPath id="export-axes-clip-${escapeXml(ax.id)}"><rect x="${rx.toFixed(2)}" y="${ry.toFixed(2)}" width="${rw.toFixed(2)}" height="${rh.toFixed(2)}" /></clipPath>`
    );
  }

  const bodyParts: string[] = [];

  const renderLabelSvg = (
    wx: number,
    wy: number,
    cfg: TikzAxesLabelConfig,
    color: string,
    fontSize = 14
  ) => {
    if (cfg.visible === false || !cfg.text.trim()) return;
    const sx = toSvgX(wx);
    const sy = toSvgY(wy);
    const base = getLabelOffset(cfg.pos);
    const dx = cfg.offset ? cfg.offset.dx : base.dx;
    const dy = cfg.offset ? cfg.offset.dy : base.dy;
    const anchor = cfg.offset ? 'middle' : base.anchor;
    const baselineAttr = cfg.offset ? ' dominant-baseline="middle"' : '';
    bodyParts.push(
      `<text x="${(sx + dx).toFixed(2)}" y="${(sy + dy).toFixed(2)}" text-anchor="${anchor}"${baselineAttr} font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="${fontSize}" fill="${escapeXml(color)}">${escapeXml(formatLatexMathLabel(cfg.text))}</text>`
    );
  };

  // Rects & Grids
  for (const r of state.rects ?? []) {
    const xMin = Math.min(r.x1, r.x2);
    const xMax = Math.max(r.x1, r.x2);
    const yMin = Math.min(r.y1, r.y2);
    const yMax = Math.max(r.y1, r.y2);
    const x = toSvgX(xMin);
    const y = toSvgY(yMax);
    const w = Math.max(1, (xMax - xMin) * scale);
    const h = Math.max(1, (yMax - yMin) * scale);

    if (r.isGrid) {
      const step = r.step || 1;
      for (let gx = Math.ceil(xMin); gx <= Math.floor(xMax); gx += step) {
        const sx = toSvgX(gx);
        bodyParts.push(
          `<line x1="${sx.toFixed(2)}" y1="${y.toFixed(2)}" x2="${sx.toFixed(2)}" y2="${(y + h).toFixed(2)}" stroke="${escapeXml(r.strokeColor || '#cbd5e1')}" stroke-width="0.8" />`
        );
      }
      for (let gy = Math.ceil(yMin); gy <= Math.floor(yMax); gy += step) {
        const sy = toSvgY(gy);
        bodyParts.push(
          `<line x1="${x.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${(x + w).toFixed(2)}" y2="${sy.toFixed(2)}" stroke="${escapeXml(r.strokeColor || '#cbd5e1')}" stroke-width="0.8" />`
        );
      }
    } else {
      const clipAttr = r.clipped && state.clipRect ? ' clip-path="url(#export-clip)"' : '';
      bodyParts.push(
        `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${escapeXml(r.fillColor || 'none')}" fill-opacity="${r.fillOpacity ?? 0.5}" stroke="${escapeXml(r.strokeColor || 'none')}" stroke-width="${r.lineWidthPt ? r.lineWidthPt * 1.2 : r.strokeColor ? 1.5 : 0}"${clipAttr} />`
      );
    }
  }

  // Interactive Oxy Axes (grid + lines + ticks + unit dots + labels)
  for (const ax of state.axes ?? []) {
    if (ax.hidden) continue;
    const col = ax.color || '#0f172a';
    const safeId = col.replace(/[^a-zA-Z0-9]/g, '');
    const xLeft = toSvgX(ax.originX + ax.xMin * ax.unitX);
    const xRight = toSvgX(ax.originX + ax.xMax * ax.unitX);
    const yBot = toSvgY(ax.originY + ax.yMin * ax.unitY);
    const yTop = toSvgY(ax.originY + ax.yMax * ax.unitY);
    const oSvgX = toSvgX(ax.originX);
    const oSvgY = toSvgY(ax.originY);

    if (ax.showGrid) {
      for (let gx = Math.ceil(ax.xMin); gx <= Math.floor(ax.xMax); gx++) {
        const sx = toSvgX(ax.originX + gx * ax.unitX);
        bodyParts.push(
          `<line x1="${sx.toFixed(2)}" y1="${yTop.toFixed(2)}" x2="${sx.toFixed(2)}" y2="${yBot.toFixed(2)}" stroke="#e2e8f0" stroke-width="0.8" />`
        );
      }
      for (let gy = Math.ceil(ax.yMin); gy <= Math.floor(ax.yMax); gy++) {
        const sy = toSvgY(ax.originY + gy * ax.unitY);
        bodyParts.push(
          `<line x1="${xLeft.toFixed(2)}" y1="${sy.toFixed(2)}" x2="${xRight.toFixed(2)}" y2="${sy.toFixed(2)}" stroke="#e2e8f0" stroke-width="0.8" />`
        );
      }
    }

    // X & Y Axis lines with arrow tips
    bodyParts.push(
      `<line x1="${xLeft.toFixed(2)}" y1="${oSvgY.toFixed(2)}" x2="${xRight.toFixed(2)}" y2="${oSvgY.toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="1.4" marker-end="url(#arrow-end-${safeId})" />`
    );
    bodyParts.push(
      `<line x1="${oSvgX.toFixed(2)}" y1="${yBot.toFixed(2)}" x2="${oSvgX.toFixed(2)}" y2="${yTop.toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="1.4" marker-end="url(#arrow-end-${safeId})" />`
    );

    // Tick marks along X and Y axes
    for (let gx = Math.ceil(ax.xMin + 0.05); gx <= Math.floor(ax.xMax - 0.15); gx++) {
      if (gx === 0) continue;
      const sx = toSvgX(ax.originX + gx * ax.unitX);
      bodyParts.push(
        `<line x1="${sx.toFixed(2)}" y1="${(oSvgY - 3).toFixed(2)}" x2="${sx.toFixed(2)}" y2="${(oSvgY + 3).toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="1.1" />`
      );
      if (ax.tickStyle === 'all_numbers') {
        bodyParts.push(
          `<text x="${sx.toFixed(2)}" y="${(oSvgY + 14).toFixed(2)}" text-anchor="middle" font-family="Georgia, serif" font-size="11" fill="${escapeXml(col)}">${gx}</text>`
        );
      }
    }
    for (let gy = Math.ceil(ax.yMin + 0.05); gy <= Math.floor(ax.yMax - 0.15); gy++) {
      if (gy === 0) continue;
      const sy = toSvgY(ax.originY + gy * ax.unitY);
      bodyParts.push(
        `<line x1="${(oSvgX - 3).toFixed(2)}" y1="${sy.toFixed(2)}" x2="${(oSvgX + 3).toFixed(2)}" y2="${sy.toFixed(2)}" stroke="${escapeXml(col)}" stroke-width="1.1" />`
      );
      if (ax.tickStyle === 'all_numbers') {
        bodyParts.push(
          `<text x="${(oSvgX - 8).toFixed(2)}" y="${(sy + 3.5).toFixed(2)}" text-anchor="end" font-family="Georgia, serif" font-size="11" fill="${escapeXml(col)}">${gy}</text>`
        );
      }
    }

    // Origin dot + Axis/Unit labels
    if (ax.showUnitDot !== false) {
      bodyParts.push(
        `<circle cx="${oSvgX.toFixed(2)}" cy="${oSvgY.toFixed(2)}" r="2.2" fill="${escapeXml(col)}" />`
      );
    }

    renderLabelSvg(ax.originX, ax.originY, ax.originLabel, col, 15);
    renderLabelSvg(ax.originX + ax.xMax * ax.unitX, ax.originY, ax.xLabel, col, 15);
    renderLabelSvg(ax.originX, ax.originY + ax.yMax * ax.unitY, ax.yLabel, col, 15);
    if (ax.tickStyle === 'ticks_and_one' && ax.xMax >= 1) {
      renderLabelSvg(ax.originX + 1 * ax.unitX, ax.originY, ax.unitXLabel, col, 13);
    }
    if (ax.tickStyle === 'ticks_and_one' && ax.unitYLabel?.visible && ax.yMax >= 1) {
      renderLabelSvg(ax.originX, ax.originY + 1 * ax.unitY, ax.unitYLabel, col, 13);
    }
  }

  // Plot Fills (shaded regions between two function curves or curve & Ox)
  for (const pf of state.plotFills ?? []) {
    if (pf.hidden) continue;
    const polys = buildPlotFillPolygons(pf, state.plots ?? [], state.axes);
    if (polys.length === 0) continue;
    const p1 = (state.plots ?? []).find((p) => p.id === pf.plot1Id);
    const axId = pf.axesId ?? p1?.axesId;
    const ax = axId ? state.axes?.find((a) => a.id === axId) : state.axes?.[0];
    const clipAttr = ax
      ? ` clip-path="url(#export-axes-clip-${escapeXml(ax.id)})"`
      : state.clipRect
      ? ' clip-path="url(#export-clip)"'
      : '';
    const fillCol = pf.fillColor || '#2563eb';
    const fillOp = Math.max(0.05, Math.min(1, pf.opacity ?? 0.45));
    let fillAttr = `fill="${escapeXml(fillCol)}" fill-opacity="${fillOp.toFixed(2)}"`;
    if (pf.pattern === 'hatch') {
      const patId = `export-plot-hatch-${escapeXml(String(pf.id).replace(/[^a-zA-Z0-9_-]/g, ''))}`;
      const hatchOp = Math.min(1, Math.max(0.5, fillOp + 0.25)).toFixed(2);
      defsParts.push(
        `<pattern id="${patId}" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="${escapeXml(fillCol)}" stroke-width="1.35" stroke-opacity="${hatchOp}" /></pattern>`
      );
      fillAttr = `fill="url(#${patId})"`;
    }
    for (const poly of polys) {
      const ptsAttr = poly
        .map((w) => `${toSvgX(w.x).toFixed(2)},${toSvgY(w.y).toFixed(2)}`)
        .join(' ');
      bodyParts.push(`<polygon points="${ptsAttr}" ${fillAttr} stroke="none"${clipAttr} />`);
    }
  }

  // Plots (mapped through linked TikzAxes if present)
  for (const pl of state.plots ?? []) {
    if (pl.hidden) continue;
    const ax = pl.axesId ? state.axes?.find((a) => a.id === pl.axesId) : undefined;
    const clipAttr =
      ax && pl.clipped !== false
        ? ` clip-path="url(#export-axes-clip-${escapeXml(ax.id)})"`
        : pl.clipped && state.clipRect
        ? ' clip-path="url(#export-clip)"'
        : '';
    const dash =
      pl.style === 'dashed'
        ? ' stroke-dasharray="6,4"'
        : pl.style === 'dotted'
        ? ' stroke-dasharray="2,4"'
        : '';
    for (const branch of pl.samples) {
      const ptsAttr = branch
        .map((pt) => {
          const w = axesMathToWorld(ax, pt.x, pt.y);
          return `${toSvgX(w.x).toFixed(2)},${toSvgY(w.y).toFixed(2)}`;
        })
        .join(' ');
      bodyParts.push(
        `<polyline points="${ptsAttr}" fill="none" stroke="${escapeXml(pl.color)}" stroke-width="${pl.lineWidthPt ? pl.lineWidthPt * 1.3 : 2.2}" stroke-linecap="round" stroke-linejoin="round"${dash}${clipAttr} />`
      );
    }
    const lblW = findPlotLabelWorldPos(pl, ax);
    if (lblW && pl.label) {
      renderLabelSvg(
        lblW.x,
        lblW.y,
        {
          text: pl.label.text,
          pos: pl.label.pos,
          offset: pl.label.offset,
          visible: pl.label.visible,
        },
        pl.color || '#0f172a',
        14
      );
    }
  }

  // Ellipses
  for (const el of state.ellipses ?? []) {
    const dash = el.style === 'dashed' ? ' stroke-dasharray="6,4"' : '';
    bodyParts.push(
      `<ellipse cx="${toSvgX(el.cx).toFixed(2)}" cy="${toSvgY(el.cy).toFixed(2)}" rx="${(Math.abs(el.rx) * scale).toFixed(2)}" ry="${(Math.abs(el.ry) * scale).toFixed(2)}" fill="none" stroke="${escapeXml(el.color)}" stroke-width="${el.lineWidthPt ? el.lineWidthPt * 1.3 : 2}"${dash} />`
    );
  }

  // Arcs & Sectors
  for (const arc of state.arcs ?? []) {
    const d = buildSvgArcPath(
      arc.cx,
      arc.cy,
      arc.radius,
      arc.startDeg,
      arc.endDeg,
      Boolean(arc.isSector),
      toScreen
    );
    const safeId = (arc.color || '#0f172a').replace(/[^a-zA-Z0-9]/g, '');
    const mEnd =
      !arc.isSector && (arc.arrow === '->' || arc.arrow === '<->')
        ? ` marker-end="url(#arrow-end-${safeId})"`
        : '';
    const mStart =
      !arc.isSector && (arc.arrow === '<-' || arc.arrow === '<->')
        ? ` marker-start="url(#arrow-start-${safeId})"`
        : '';
    bodyParts.push(
      `<path d="${d}" fill="${arc.isSector ? escapeXml(arc.fillColor || arc.color) : 'none'}" fill-opacity="${arc.isSector ? arc.fillOpacity ?? 0.7 : 0}" stroke="${arc.isSector ? '#ffffff' : escapeXml(arc.color)}" stroke-width="${arc.isSector ? 1.5 : 2}"${mStart}${mEnd} />`
    );
  }

  // Angle & Right-Angle Pics
  for (const pic of state.pics ?? []) {
    const p1 = transformedPoints.get(pic.p1Id);
    const v = transformedPoints.get(pic.vertexId);
    const p3 = transformedPoints.get(pic.p3Id);
    if (!p1 || !v || !p3) continue;
    const s1 = toScreen(p1.x, p1.y);
    const sv = toScreen(v.x, v.y);
    const s3 = toScreen(p3.x, p3.y);

    if (pic.kind === 'right_angle') {
      const len1 = Math.hypot(s1.sx - sv.sx, s1.sy - sv.sy) || 1;
      const len3 = Math.hypot(s3.sx - sv.sx, s3.sy - sv.sy) || 1;
      const sz = 14;
      const u1x = ((s1.sx - sv.sx) / len1) * sz;
      const u1y = ((s1.sy - sv.sy) / len1) * sz;
      const u3x = ((s3.sx - sv.sx) / len3) * sz;
      const u3y = ((s3.sy - sv.sy) / len3) * sz;
      const pts = `${(sv.sx + u1x).toFixed(2)},${(sv.sy + u1y).toFixed(2)} ${(sv.sx + u1x + u3x).toFixed(2)},${(sv.sy + u1y + u3y).toFixed(2)} ${(sv.sx + u3x).toFixed(2)},${(sv.sy + u3y).toFixed(2)}`;
      bodyParts.push(
        `<polyline points="${pts}" fill="none" stroke="${escapeXml(pic.color || '#0f172a')}" stroke-width="1.5" />`
      );
    } else {
      const a1 = (Math.atan2(p1.y - v.y, p1.x - v.x) * 180) / Math.PI;
      const a3 = (Math.atan2(p3.y - v.y, p3.x - v.x) * 180) / Math.PI;
      let diff = a3 - a1;
      while (diff > 180) diff -= 360;
      while (diff < -180) diff += 360;
      const rWorld = pic.radius || 0.55;
      const d = buildSvgArcPath(v.x, v.y, rWorld, a1, a1 + diff, false, toScreen);
      bodyParts.push(
        `<path d="${d}" fill="none" stroke="${escapeXml(pic.color || '#0f172a')}" stroke-width="1.5" />`
      );
      if (pic.label) {
        const midRad = ((a1 + diff / 2) * Math.PI) / 180;
        const lblPos = toScreen(
          v.x + (rWorld + 0.25) * Math.cos(midRad),
          v.y + (rWorld + 0.25) * Math.sin(midRad)
        );
        bodyParts.push(
          `<text x="${lblPos.sx.toFixed(2)}" y="${lblPos.sy.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-family="Georgia, serif" font-style="italic" font-size="13" fill="${escapeXml(pic.color || '#0f172a')}">${escapeXml(formatLatexMathLabel(pic.label))}</text>`
        );
      }
    }
  }

  // Polygons
  for (const poly of state.polygons) {
    if (poly.hidden) continue;
    const pts = poly.pointIds
      .map((id) => transformedPoints.get(id))
      .filter((p): p is TikzPoint => Boolean(p));
    if (pts.length >= 3) {
      const ptsAttr = pts
        .map((p) => `${toSvgX(p.x).toFixed(2)},${toSvgY(p.y).toFixed(2)}`)
        .join(' ');
      bodyParts.push(
        `<polygon points="${ptsAttr}" fill="${escapeXml(poly.fillColor)}" fill-opacity="${poly.opacity}" />`
      );
    }
  }

  // Circles
  for (const circ of state.circles) {
    if (circ.hidden) continue;
    const center = transformedPoints.get(circ.centerId);
    if (!center) continue;
    const rPx = getCircleRadius(circ, transformedPoints) * scale;
    const dash = circ.style === 'dashed' ? ' stroke-dasharray="6,4"' : '';
    bodyParts.push(
      `<circle cx="${toSvgX(center.x).toFixed(2)}" cy="${toSvgY(center.y).toFixed(2)}" r="${rPx.toFixed(2)}" fill="none" stroke="${escapeXml(circ.color)}" stroke-width="2"${dash} />`
    );
  }

  // Segments
  for (const seg of state.segments) {
    if (seg.hidden) continue;
    const p1 = transformedPoints.get(seg.from);
    const p2 = transformedPoints.get(seg.to);
    if (!p1 || !p2) continue;
    const ext = extendWorldEndpoints(p1, p2, seg.kind, 1.5);
    const sw = seg.lineWidthPt
      ? seg.lineWidthPt * 1.35
      : seg.thickness === 'very thick'
      ? 3
      : seg.thickness === 'thin'
      ? 1.25
      : 2;
    const dash =
      seg.style === 'dashed'
        ? ' stroke-dasharray="6,4"'
        : seg.style === 'dotted'
        ? ' stroke-dasharray="2,4"'
        : '';
    const safeId = (seg.color || '#0f172a').replace(/[^a-zA-Z0-9]/g, '');
    const mEnd =
      seg.arrow === '->' || seg.arrow === '<->'
        ? ` marker-end="url(#arrow-end-${safeId})"`
        : '';
    const mStart =
      seg.arrow === '<-' || seg.arrow === '<->'
        ? ` marker-start="url(#arrow-start-${safeId})"`
        : '';
    const cap = seg.arrow && seg.arrow !== 'none' ? 'butt' : 'round';
    bodyParts.push(
      `<line x1="${toSvgX(ext.p1.x).toFixed(2)}" y1="${toSvgY(ext.p1.y).toFixed(2)}" x2="${toSvgX(ext.p2.x).toFixed(2)}" y2="${toSvgY(ext.p2.y).toFixed(2)}" stroke="${escapeXml(seg.color)}" stroke-width="${sw}" stroke-linecap="${cap}"${dash}${mStart}${mEnd} />`
    );
  }

  // Clean geometric vertices & labels (omit internal _h helper nodes, hidden points, and blue editor halos)
  transformedPoints.forEach((pt) => {
    if (pt.name.startsWith('_h') || pt.hidden) return;
    const sx = toSvgX(pt.x);
    const sy = toSvgY(pt.y);
    const col = pt.color || '#0f172a';
    const eff = getEffectiveLabelPosition(pt);
    const baselineAttr = eff.baseline === 'middle' ? ' dominant-baseline="middle"' : '';
    bodyParts.push(
      `<circle cx="${sx.toFixed(2)}" cy="${sy.toFixed(2)}" r="2.2" fill="${escapeXml(col)}" stroke="${escapeXml(col)}" stroke-width="0.4" />`
    );
    if (pt.labelPos !== 'none' || pt.labelOffset) {
      bodyParts.push(
        `<text x="${(sx + eff.dx).toFixed(2)}" y="${(sy + eff.dy).toFixed(2)}" text-anchor="${eff.anchor}"${baselineAttr} font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="16" font-weight="600" fill="${escapeXml(col)}">${escapeXml(pt.name)}</text>`
      );
    }
  });

  // Independent labels
  for (const lbl of state.labels) {
    if (lbl.hidden) continue;
    const t = applyTransform(lbl.x, lbl.y, state.transform);
    const sx = toSvgX(t.x);
    const sy = toSvgY(t.y);
    const col = lbl.color || '#0f172a';
    const typo = resolveLabelTypography(lbl);
    bodyParts.push(
      `<text x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-family="${escapeXml(typo.fontFamilyCss)}" font-style="${typo.fontStyle}" font-weight="${typo.fontWeight}" font-size="${typo.fontSize}" fill="${escapeXml(col)}">${escapeXml(formatLatexMathLabel(lbl.text))}</text>`
    );
  }

  // Edge & Curve Labels
  for (const elbl of state.edgeLabels ?? []) {
    if (elbl.hidden) continue;
    const sx = toSvgX(elbl.x) + (elbl.offset?.dx ?? 0);
    const sy = toSvgY(elbl.y) + (elbl.offset?.dy ?? 0);
    bodyParts.push(
      `<text x="${sx.toFixed(2)}" y="${sy.toFixed(2)}" text-anchor="middle" dominant-baseline="middle" font-family="Georgia, 'Times New Roman', serif" font-style="italic" font-size="13" fill="${escapeXml(elbl.color || '#0f172a')}">${escapeXml(formatLatexMathLabel(elbl.text))}</text>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    ${defsParts.join('\n    ')}
  </defs>
  ${bodyParts.join('\n  ')}
</svg>`;
}

export function downloadSvgFile(state: TikzSceneState, filename = 'tikz-figure.svg') {
  const svgStr = buildExportSvgString(state);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadPngFile(
  state: TikzSceneState,
  filename = 'tikz-figure.png'
): Promise<void> {
  const svgStr = buildExportSvgString(state);
  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const dpr = 2;
        const canvas = document.createElement('canvas');
        canvas.width = img.width * dpr;
        canvas.height = img.height * dpr;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(svgUrl);
          reject(new Error('Không thể khởi tạo Canvas 2D'));
          return;
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.scale(dpr, dpr);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(svgUrl);

        canvas.toBlob((pngBlob) => {
          if (!pngBlob) {
            reject(new Error('Không thể tạo file PNG'));
            return;
          }
          const pngUrl = URL.createObjectURL(pngBlob);
          const link = document.createElement('a');
          link.href = pngUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(pngUrl);
          resolve();
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(svgUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(svgUrl);
      reject(new Error('Lỗi khi chuyển đổi SVG sang PNG'));
    };
    img.src = svgUrl;
  });
}
