import React from 'react';
import { TikzVariationTable } from '../types/tikz';
import { formatLatexMathLabel } from '../utils/geometry';

interface VariationTableSvgProps {
  table: TikzVariationTable;
  centerX: number;
  centerY: number;
}

export const VariationTableSvg: React.FC<VariationTableSvgProps> = ({
  table,
  centerX,
  centerY,
}) => {
  const numCols = Math.max(2, table.columns.length);
  const labelColW = 76;
  const colW = 104;
  const totalW = labelColW + (numCols - 1) * colW + 48;
  const rowH1 = 42;
  const rowH2 = 42;
  const rowH3 = 112;
  const totalH = rowH1 + rowH2 + rowH3;

  const left = centerX - totalW / 2;
  const top = centerY - totalH / 2;

  const colXs = table.columns.map((_, i) =>
    i === 0 ? left + labelColW + 24 : left + labelColW + 24 + i * colW
  );

  // Parse varEntries like "-/$-\infty$", "+/$f(x_1)$", "-D+/$-\infty$/$+\infty$"
  const parsedVars = table.varEntries.map((entry) => {
    const trimmed = entry.trim();
    const parts = trimmed.split('/');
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

  return (
    <g>
      <rect
        x={left}
        y={top}
        width={totalW}
        height={totalH}
        fill="#ffffff"
        stroke="#0f172a"
        strokeWidth={1.5}
      />
      {/* Vertical divider after row headers */}
      <line
        x1={left + labelColW}
        y1={top}
        x2={left + labelColW}
        y2={top + totalH}
        stroke="#0f172a"
        strokeWidth={1.5}
      />
      {/* Horizontal row dividers */}
      <line
        x1={left}
        y1={top + rowH1}
        x2={left + totalW}
        y2={top + rowH1}
        stroke="#0f172a"
        strokeWidth={1.25}
      />
      <line
        x1={left}
        y1={top + rowH1 + rowH2}
        x2={left + totalW}
        y2={top + rowH1 + rowH2}
        stroke="#0f172a"
        strokeWidth={1.25}
      />

      {/* Row Headers */}
      <text
        x={left + labelColW / 2}
        y={top + rowH1 / 2 + 4}
        textAnchor="middle"
        fontFamily="Georgia, serif"
        fontStyle="italic"
        fontSize={14}
        fill="#0f172a"
      >
        {formatLatexMathLabel(table.rowHeaders[0]?.label || 'x')}
      </text>
      <text
        x={left + labelColW / 2}
        y={top + rowH1 + rowH2 / 2 + 4}
        textAnchor="middle"
        fontFamily="Georgia, serif"
        fontStyle="italic"
        fontSize={14}
        fill="#0f172a"
      >
        {formatLatexMathLabel(table.rowHeaders[1]?.label || "f'(x)")}
      </text>
      <text
        x={left + labelColW / 2}
        y={row3Top + rowH3 / 2 + 4}
        textAnchor="middle"
        fontFamily="Georgia, serif"
        fontStyle="italic"
        fontSize={14}
        fill="#0f172a"
      >
        {formatLatexMathLabel(table.rowHeaders[2]?.label || 'f(x)')}
      </text>

      {/* Column x values */}
      {table.columns.map((col, idx) => (
        <text
          key={`col_${idx}`}
          x={colXs[idx]}
          y={top + rowH1 / 2 + 4}
          textAnchor="middle"
          fontFamily="Georgia, serif"
          fontSize={13}
          fill="#0f172a"
        >
          {formatLatexMathLabel(col)}
        </text>
      ))}

      {/* Derivative line entries (alternating boundary marker & interval sign) */}
      {table.lineEntries.map((entry, idx) => {
        const isBoundary = idx % 2 === 0;
        const colIdx = Math.floor(idx / 2);
        const yMid = top + rowH1 + rowH2 / 2;

        if (isBoundary) {
          const cx = colXs[colIdx];
          if (cx === undefined) return null;
          if (entry === 'z') {
            return (
              <text
                key={`line_${idx}`}
                x={cx}
                y={yMid + 4}
                textAnchor="middle"
                fontSize={13}
                fontWeight={600}
                fill="#0f172a"
              >
                0
              </text>
            );
          }
          if (entry === 't' || entry === 'd') {
            return (
              <g key={`line_${idx}`}>
                <line x1={cx - 2} y1={top + rowH1} x2={cx - 2} y2={top + rowH1 + rowH2} stroke="#0f172a" strokeWidth={1.2} />
                <line x1={cx + 2} y1={top + rowH1} x2={cx + 2} y2={top + rowH1 + rowH2} stroke="#0f172a" strokeWidth={1.2} />
              </g>
            );
          }
          return null;
        } else {
          const xLeft = colXs[colIdx];
          const xRight = colXs[colIdx + 1];
          if (xLeft === undefined || xRight === undefined) return null;
          return (
            <text
              key={`line_${idx}`}
              x={(xLeft + xRight) / 2}
              y={yMid + 5}
              textAnchor="middle"
              fontSize={15}
              fontWeight={600}
              fill="#0f172a"
            >
              {entry}
            </text>
          );
        }
      })}

      {/* Variation row: double bars, endpoint values, and arrows */}
      {parsedVars.map((pv, idx) => {
        const cx = colXs[idx];
        if (cx === undefined) return null;
        const yTopVal = row3Top + 20;
        const yBotVal = row3Bottom - 12;

        return (
          <g key={`var_${idx}`}>
            {pv.isDouble ? (
              <>
                <line x1={cx - 2} y1={row3Top} x2={cx - 2} y2={row3Bottom} stroke="#0f172a" strokeWidth={1.2} />
                <line x1={cx + 2} y1={row3Top} x2={cx + 2} y2={row3Bottom} stroke="#0f172a" strokeWidth={1.2} />
                <text
                  x={cx - 10}
                  y={pv.leftDir === 'top' ? yTopVal : yBotVal}
                  textAnchor="end"
                  fontFamily="Georgia, serif"
                  fontSize={13}
                  fill="#0f172a"
                >
                  {formatLatexMathLabel(pv.leftVal)}
                </text>
                <text
                  x={cx + 10}
                  y={pv.rightDir === 'top' ? yTopVal : yBotVal}
                  textAnchor="start"
                  fontFamily="Georgia, serif"
                  fontSize={13}
                  fill="#0f172a"
                >
                  {formatLatexMathLabel(pv.rightVal)}
                </text>
              </>
            ) : (
              <text
                x={cx}
                y={pv.leftDir === 'top' ? yTopVal : yBotVal}
                textAnchor="middle"
                fontFamily="Georgia, serif"
                fontSize={13}
                fill="#0f172a"
              >
                {formatLatexMathLabel(pv.leftVal)}
              </text>
            )}

            {/* Arrow to next column */}
            {idx < parsedVars.length - 1 && (() => {
              const nextPv = parsedVars[idx + 1];
              const nx = colXs[idx + 1];
              if (nx === undefined) return null;
              const x1 = cx + (pv.isDouble ? 24 : 18);
              const x2 = nx - (nextPv.isDouble ? 24 : 18);
              const y1 = pv.rightDir === 'top' ? yTopVal + 4 : yBotVal - 8;
              const y2 = nextPv.leftDir === 'top' ? yTopVal + 4 : yBotVal - 8;
              return (
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="#0f172a"
                  strokeWidth={1.4}
                  markerEnd="url(#canvas-arrow-end-0f172a)"
                />
              );
            })()}
          </g>
        );
      })}
    </g>
  );
};
