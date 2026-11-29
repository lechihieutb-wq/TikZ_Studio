export type LabelPosition =
  | 'above'
  | 'below'
  | 'left'
  | 'right'
  | 'above left'
  | 'above right'
  | 'below left'
  | 'below right'
  | 'none';

export type SegmentStyle = 'solid' | 'dashed' | 'dotted';
export type LineStyle = SegmentStyle;
export type SegmentArrow = 'none' | '->' | '<-' | '<->';
export type SegmentThickness = 'thin' | 'thick' | 'very thick';
export type SegmentKind = 'segment' | 'line' | 'ray';

export type DrawingTool =
  | 'select'
  | 'pan'
  | 'point'
  | 'point_on_object'
  | 'midpoint'
  | 'intersect'
  | 'reflect'
  | 'translate'
  | 'dilate'
  | 'rotate'
  | 'segment_solid'
  | 'segment_dashed'
  | 'line'
  | 'ray'
  | 'vector'
  | 'circle'
  | 'circle_compass'
  | 'polygon'
  | 'regular_polygon'
  | 'tri_general'
  | 'tri_right'
  | 'tri_isosceles'
  | 'tri_equilateral'
  | 'quad_general'
  | 'quad_parallelogram'
  | 'quad_square'
  | 'quad_rectangle'
  | 'quad_trapezoid'
  | 'quad_isosceles_trapezoid'
  | 'axes'
  | 'plot'
  | 'plot_point_perp'
  | 'inequality'
  | 'number_line'
  | 'label'
  | 'perpendicular'
  | 'parallel'
  | 'perp_bisector'
  | 'angle_bisector'
  | 'tangent'
  | 'angle_mark'
  | 'measure'
  | 'transform';

export type SelectableTarget =
  | { type: 'point'; id: string }
  | { type: 'segment'; id: string }
  | { type: 'circle'; id: string }
  | { type: 'polygon'; id: string }
  | { type: 'label'; id: string }
  | { type: 'edgeLabel'; id: string }
  | { type: 'axes'; id: string }
  | { type: 'plot'; id: string }
  | { type: 'inequality'; id: string }
  | { type: 'number_line'; id: string };

export type SelectionTarget = SelectableTarget | null;

export type PointConstraint =
  | { kind: 'midpoint'; aId: string; bId: string }
  | { kind: 'perp_foot'; pId: string; aId: string; bId: string }
  | { kind: 'parallel_offset'; baseId: string; refAId: string; refBId: string; length?: number }
  | { kind: 'perp_offset'; baseId: string; refAId: string; refBId: string; length?: number }
  | { kind: 'angle_bisector'; aId: string; vertexId: string; cId: string; length?: number }
  | { kind: 'reflect_point'; pId: string; centerId: string }
  | { kind: 'reflect_line'; pId: string; aId: string; bId: string }
  | { kind: 'translate_vector'; pId: string; fromId: string; toId: string }
  | { kind: 'dilate_point'; pId: string; centerId: string; k: number }
  | { kind: 'rotate_point'; pId: string; centerId: string; angleDeg: number }
  | { kind: 'isosceles_apex'; aId: string; bId: string; height: number }
  | { kind: 'reflect_perp_bisector'; pId: string; aId: string; bId: string }
  | { kind: 'intersect_lines'; a1Id: string; a2Id: string; b1Id: string; b2Id: string }
  | { kind: 'intersect_line_circle'; aId: string; bId: string; circleId: string; rootIndex: number }
  | { kind: 'intersect_circles'; c1Id: string; c2Id: string; rootIndex: number }
  | { kind: 'on_segment'; segId: string; t: number }
  | { kind: 'on_circle'; circleId: string; angleRad: number }
  | { kind: 'on_plot'; plotId: string; mathX: number }
  | { kind: 'on_axes'; axesId: string; axis: 'x' | 'y'; coord: number }
  | { kind: 'axes_proj'; pId: string; axesId?: string; axis: 'x' | 'y' };

export interface TikzPoint {
  id: string;
  name: string;
  x: number;
  y: number;
  labelPos: LabelPosition;
  labelOffset?: { dx: number; dy: number };
  labelPosLocked?: boolean;
  color?: string;
  hidden?: boolean;
  constraint?: PointConstraint;
}

export interface TikzSegment {
  id: string;
  from: string;
  to: string;
  style: SegmentStyle;
  color: string;
  arrow?: SegmentArrow;
  thickness?: SegmentThickness;
  lineWidthPt?: number;
  kind?: SegmentKind;
  hidden?: boolean;
}

export interface TikzCircle {
  id: string;
  centerId: string;
  radiusPointId?: string;
  radiusValue?: number;
  style: SegmentStyle;
  color: string;
  hidden?: boolean;
}

export interface TikzPolygon {
  id: string;
  pointIds: string[];
  fillColor: string;
  opacity: number;
  hidden?: boolean;
}

export type LabelFontFamily = 'math' | 'serif' | 'sans' | 'mono';

export interface TikzLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  color?: string;
  fontSize?: number;
  fontFamily?: LabelFontFamily;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  hidden?: boolean;
  measure?:
    | { kind: 'distance'; aId: string; bId: string }
    | { kind: 'angle'; aId: string; vertexId: string; cId: string };
}

export interface TikzEdgeLabel {
  id: string;
  text: string;
  x: number;
  y: number;
  color?: string;
  offset?: { dx: number; dy: number };
  hidden?: boolean;
}

export interface TikzRect {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isGrid?: boolean;
  step?: number;
  fillColor?: string;
  fillOpacity?: number;
  strokeColor?: string;
  lineWidthPt?: number;
  clipped?: boolean;
}

export interface TikzEllipse {
  id: string;
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color: string;
  style: SegmentStyle;
  lineWidthPt?: number;
}

export interface TikzArc {
  id: string;
  cx: number;
  cy: number;
  radius: number;
  startDeg: number;
  endDeg: number;
  color: string;
  arrow?: SegmentArrow;
  isSector?: boolean;
  fillColor?: string;
  fillOpacity?: number;
}

export interface TikzPic {
  id: string;
  kind: 'right_angle' | 'angle';
  p1Id: string;
  vertexId: string;
  p3Id: string;
  radius?: number;
  label?: string;
  color?: string;
}

export interface TikzAxesLabelConfig {
  text: string;
  pos: LabelPosition;
  offset?: { dx: number; dy: number };
  visible?: boolean;
}

export interface TikzAxes {
  id: string;
  originX: number;
  originY: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  unitX: number;
  unitY: number;
  lockUnitRatio?: boolean;
  tickStyle: 'ticks_and_one' | 'all_numbers' | 'ticks_only';
  showUnitDot?: boolean;
  showGrid?: boolean;
  color: string;
  originLabel: TikzAxesLabelConfig;
  xLabel: TikzAxesLabelConfig;
  yLabel: TikzAxesLabelConfig;
  unitXLabel: TikzAxesLabelConfig;
  unitYLabel?: TikzAxesLabelConfig;
  hidden?: boolean;
}

export interface TikzPlotCurve {
  id: string;
  axesId?: string;
  plotType?: 'cartesian' | 'parametric';
  xExpression?: string;
  xTikzExpr?: string;
  expression: string;
  tikzExpr: string;
  domainMin: number;
  domainMax: number;
  samples: { x: number; y: number; t?: number }[][];
  /** Math-x positions of vertical asymptotes (x = a) */
  verticalAsymptotes?: number[];
  /** Horizontal asymptotes y = b */
  horizontalAsymptotes?: number[];
  /** Oblique asymptotes y = mx + q */
  obliqueAsymptotes?: { m: number; q: number }[];
  color: string;
  style: SegmentStyle;
  lineWidthPt?: number;
  clipped?: boolean;
  hidden?: boolean;
  label?: {
    text: string;
    atX: number;
    pos: LabelPosition;
    offset?: { dx: number; dy: number };
    visible?: boolean;
  };
}

export type PlotFillPattern = 'solid' | 'hatch';

export interface TikzPlotFill {
  id: string;
  plot1Id: string;
  plot2Id: string; // TikzPlotCurve id or '__ox__' for Ox axis (y = 0)
  axesId?: string;
  xMin: number;
  xMax: number;
  fillColor: string;
  opacity: number;
  pattern?: PlotFillPattern;
  hidden?: boolean;
}

/** Linear inequality ax + by + c ? 0 (2 variables) for solution-region shading */
export type InequalityOperator = '>=' | '<=' | '>' | '<';
/** exclude = hatch non-solution (VN textbook default); include = hatch solution region */
export type InequalityShadeMode = 'exclude' | 'include';
/** How the shaded region is drawn */
export type InequalityFillStyle =
  | 'solid'
  | 'hatch_ne'
  | 'hatch_nw'
  | 'hatch_h'
  | 'hatch_v'
  | 'hatch_cross'
  | 'dots';

export interface TikzInequality {
  id: string;
  a: number;
  b: number;
  c: number;
  operator: InequalityOperator;
  shadeMode: InequalityShadeMode;
  color: string;
  /** solid fill or a hatch/dot pattern (default hatch_ne) */
  fillStyle?: InequalityFillStyle;
  /** Fill / pattern opacity 0–1 (default ~0.35 solid, ~0.55 hatch) */
  opacity?: number;
  axesId?: string;
  /** Optional control handles on the boundary line (math coords); auto-derived if omitted */
  handle1?: { x: number; y: number };
  handle2?: { x: number; y: number };
  label?: string;
  /** Show equation text next to the boundary line (default true) */
  labelVisible?: boolean;
  hidden?: boolean;
}

export interface TikzVariationTable {
  id: string;
  columns: string[];
  rowHeaders: { label: string; height: number }[];
  lineEntries: string[];
  varEntries: string[];
}

export interface TikzTransformConfig {
  mode: 'bake' | 'scope';
  rotateDeg: number;
  translateX: number;
  translateY: number;
  pivotX: number;
  pivotY: number;
}

export interface Tikz3DPoint {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  labelPos: LabelPosition;
  labelOffset?: { dx: number; dy: number };
  labelPosLocked?: boolean;
  color?: string;
  hidden?: boolean;
}

export interface Tikz3DEdge {
  id: string;
  from: string;
  to: string;
  visibilityMode: 'auto' | 'solid' | 'dashed';
  isInternal?: boolean;
  color: string;
  arrow?: SegmentArrow;
  thickness?: SegmentThickness;
  /** Match 2D: infinite line / ray / segment when projecting to canvas */
  kind?: SegmentKind;
  hidden?: boolean;
}

export interface Tikz3DFace {
  id: string;
  pointIds: string[];
}

export interface Tikz3DScene {
  points: Tikz3DPoint[];
  edges: Tikz3DEdge[];
  faces: Tikz3DFace[];
  yawDeg: number;
  pitchDeg: number;
  scale: number;
  baseVx: { x: number; y: number };
  baseVy: { x: number; y: number };
  baseVz: { x: number; y: number };
}

/** One interval/ray/segment on the real line. Infinity endpoints use ±Infinity. */
export interface NumberLineInterval {
  left: number;
  leftClosed: boolean;
  right: number;
  rightClosed: boolean;
}

export type NumberLineOperation =
  | 'single'
  | 'intersection'
  | 'union'
  | 'difference'
  | 'difference_ba'
  | 'complement'
  | 'complement_b'
  | 'sym_diff';

export type NumberLineDisplayMode = 'stacked' | 'merged';

export type NumberLineArrowStyle =
  | 'stealth'
  | 'latex'
  | 'triangle'
  | 'to'
  | 'straight_barb'
  | 'double_stealth'
  | 'none';

/** A named set made of one or more intervals (union of pieces). */
export interface NumberLineSet {
  id: string;
  name: string; // "A", "B", …
  intervals: NumberLineInterval[];
  color?: string;
  showName?: boolean;
}

/**
 * Number-line set problem (SGK Toán 10 style):
 * stacked = one axis per set + result; merged = all on one axis.
 */
export interface TikzNumberLineProblem {
  id: string;
  sets: NumberLineSet[];
  operation: NumberLineOperation;
  /** Result set name, e.g. "A ∩ B" */
  resultName?: string;
  resultIntervals?: NumberLineInterval[];
  displayMode: NumberLineDisplayMode;
  /** Arrow tip style for the number line axis */
  arrowStyle?: NumberLineArrowStyle;
  /** Whether set names (A, B, result) are visible */
  showSetNames?: boolean;
  /** Whether the result row name is visible */
  showResultName?: boolean;
  /** Result detail display: 'full' shows all numbers & excluded brackets; 'result_only' hides unrelated numbers */
  resultDetailMode?: 'full' | 'result_only';
  /** Position offset in world units (for dragging on canvas) */
  originX?: number;
  originY?: number;
  /** Visible axis range (finite ticks) */
  xMin: number;
  xMax: number;
  /** Vertical spacing between stacked axes (world units) */
  rowGap?: number;
  hidden?: boolean;
}

export interface TikzSceneState {
  points: TikzPoint[];
  segments: TikzSegment[];
  circles: TikzCircle[];
  polygons: TikzPolygon[];
  labels: TikzLabel[];
  transform?: TikzTransformConfig;
  isRichTikz?: boolean;
  rawPreamble?: string;
  clipRect?: { x1: number; y1: number; x2: number; y2: number };
  rects?: TikzRect[];
  ellipses?: TikzEllipse[];
  arcs?: TikzArc[];
  pics?: TikzPic[];
  edgeLabels?: TikzEdgeLabel[];
  axes?: TikzAxes[];
  plots?: TikzPlotCurve[];
  plotFills?: TikzPlotFill[];
  /** Linear inequalities ax+by+c ? 0 for solution-region shading (systems supported) */
  inequalities?: TikzInequality[];
  variationTables?: TikzVariationTable[];
  /** Number-line set problems (intersection, union, difference, complement) */
  numberLines?: TikzNumberLineProblem[];
  scene3D?: Tikz3DScene;
}
