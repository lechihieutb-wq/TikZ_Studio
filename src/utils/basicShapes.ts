import { DrawingTool } from '../types/tikz';
import {
  isoscelesApexPoint,
  midpoint2D,
  parallelOffsetPoint,
  perpOffsetPoint,
  reflectPointAcrossPerpBisector,
  rotatePointAroundCenter,
  signedParallelOffsetFromBase,
  signedPerpDistanceFromLine,
  translatePointByVector,
  Vec2,
} from './constructions';
import { round2 } from './geometry';

export type TriangleToolId =
  | 'tri_general'
  | 'tri_right'
  | 'tri_isosceles'
  | 'tri_equilateral';

export type QuadToolId =
  | 'quad_general'
  | 'quad_parallelogram'
  | 'quad_square'
  | 'quad_rectangle'
  | 'quad_trapezoid'
  | 'quad_isosceles_trapezoid';

export interface BasicShapeOption<T extends DrawingTool> {
  id: T;
  label: string;
  shortLabel: string;
  description: string;
}

export const TRIANGLE_SHAPE_OPTIONS: BasicShapeOption<TriangleToolId>[] = [
  {
    id: 'tri_general',
    label: 'Tam giác thường',
    shortLabel: 'Thường',
    description: 'Chọn 3 đỉnh A, B, C bất kỳ',
  },
  {
    id: 'tri_right',
    label: 'Tam giác vuông',
    shortLabel: 'Vuông',
    description: 'Đỉnh góc vuông A, cạnh B, chiều cao C',
  },
  {
    id: 'tri_isosceles',
    label: 'Tam giác cân',
    shortLabel: 'Cân',
    description: 'Cạnh đáy AB và đỉnh cân C trên trung trực',
  },
  {
    id: 'tri_equilateral',
    label: 'Tam giác đều',
    shortLabel: 'Đều',
    description: 'Chọn cạnh AB, tự dựng đỉnh C đều',
  },
];

export const QUAD_SHAPE_OPTIONS: BasicShapeOption<QuadToolId>[] = [
  {
    id: 'quad_general',
    label: 'Tứ giác thường',
    shortLabel: 'Thường',
    description: 'Chọn lần lượt 4 đỉnh A, B, C, D',
  },
  {
    id: 'quad_parallelogram',
    label: 'Hình bình hành',
    shortLabel: 'Bình hành',
    description: 'Chọn 3 đỉnh A, B, C, tự dựng đỉnh D',
  },
  {
    id: 'quad_square',
    label: 'Hình vuông',
    shortLabel: 'Hình vuông',
    description: 'Chọn cạnh AB, tự dựng hình vuông ABCD',
  },
  {
    id: 'quad_rectangle',
    label: 'Hình chữ nhật',
    shortLabel: 'Chữ nhật',
    description: 'Chọn cạnh AB và kéo xác định chiều rộng',
  },
  {
    id: 'quad_trapezoid',
    label: 'Hình thang',
    shortLabel: 'Hình thang',
    description: 'Chọn đáy AB, điểm C và đỉnh D trên đáy song song',
  },
  {
    id: 'quad_isosceles_trapezoid',
    label: 'Hình thang cân',
    shortLabel: 'Thang cân',
    description: 'Chọn đáy AB và đỉnh C, tự đối xứng ra đỉnh D',
  },
];

export function isTriangleTool(tool: DrawingTool): tool is TriangleToolId {
  return (
    tool === 'tri_general' ||
    tool === 'tri_right' ||
    tool === 'tri_isosceles' ||
    tool === 'tri_equilateral'
  );
}

export function isQuadTool(tool: DrawingTool): tool is QuadToolId {
  return (
    tool === 'quad_general' ||
    tool === 'quad_parallelogram' ||
    tool === 'quad_square' ||
    tool === 'quad_rectangle' ||
    tool === 'quad_trapezoid' ||
    tool === 'quad_isosceles_trapezoid'
  );
}

export function isBasicShape2DTool(tool: DrawingTool): boolean {
  return isTriangleTool(tool) || isQuadTool(tool);
}

export function snapSignedOffset(raw: number, snapStep: number, minAbs = 0.25): number {
  const s = snapStep > 0 ? Math.round(raw / snapStep) * snapStep : raw;
  const sign = s === 0 ? (raw >= 0 ? 1 : -1) : s > 0 ? 1 : -1;
  const absVal = Math.max(minAbs, Math.abs(s));
  return round2(sign * absVal);
}

export function computeRightTriangleThirdPoint(
  a: Vec2,
  b: Vec2,
  cursor: Vec2,
  snapStep: number
): { c: Vec2; signedHeight: number } {
  const { h } = signedPerpDistanceFromLine(cursor, a, b, a);
  const signedHeight = snapSignedOffset(h, snapStep, 0.25);
  return {
    c: perpOffsetPoint(a, a, b, signedHeight),
    signedHeight,
  };
}

export function computeIsoscelesTriangleApex(
  a: Vec2,
  b: Vec2,
  cursor: Vec2,
  snapStep: number
): { c: Vec2; signedHeight: number; mid: Vec2 } {
  const mid = midpoint2D(a, b);
  const { h } = signedPerpDistanceFromLine(cursor, a, b, mid);
  const signedHeight = snapSignedOffset(h, snapStep, 0.25);
  return {
    c: isoscelesApexPoint(a, b, signedHeight),
    signedHeight,
    mid,
  };
}

export function computeEquilateralTriangleThirdPoint(a: Vec2, b: Vec2): Vec2 {
  return rotatePointAroundCenter(b, a, 60);
}

export function computeParallelogramFourthPoint(a: Vec2, b: Vec2, c: Vec2): Vec2 {
  return translatePointByVector(a, b, c);
}

export function computeSquarePoints(a: Vec2, b: Vec2): { c: Vec2; d: Vec2 } {
  const d = rotatePointAroundCenter(b, a, 90);
  const c = translatePointByVector(d, a, b);
  return { c, d };
}

export function computeRectanglePoints(
  a: Vec2,
  b: Vec2,
  cursor: Vec2,
  snapStep: number
): { c: Vec2; d: Vec2; signedHeight: number } {
  const { h } = signedPerpDistanceFromLine(cursor, a, b, a);
  const signedHeight = snapSignedOffset(h, snapStep, 0.25);
  const d = perpOffsetPoint(a, a, b, signedHeight);
  const c = translatePointByVector(b, a, d);
  return { c, d, signedHeight };
}

export function computeTrapezoidFourthPoint(
  a: Vec2,
  b: Vec2,
  c: Vec2,
  cursor: Vec2,
  snapStep: number
): { d: Vec2; signedOffset: number; flipOrder: boolean } {
  const rawS = signedParallelOffsetFromBase(cursor, c, a, b);
  const signedOffset = snapSignedOffset(rawS, snapStep, 0.35);
  const d = parallelOffsetPoint(c, a, b, signedOffset);
  return {
    d,
    signedOffset,
    flipOrder: signedOffset > 0,
  };
}

export function computeIsoscelesTrapezoidFourthPoint(
  a: Vec2,
  b: Vec2,
  c: Vec2
): { d: Vec2; flipOrder: boolean; mid: Vec2 } {
  const d = reflectPointAcrossPerpBisector(c, a, b);
  const mid = midpoint2D(a, b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const proj = ((c.x - mid.x) * dx + (c.y - mid.y) * dy) / len;
  return {
    d,
    flipOrder: proj < 0,
    mid,
  };
}
