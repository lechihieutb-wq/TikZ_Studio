import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Eye, EyeOff, GripHorizontal, LineChart, Maximize2, RotateCw, Ruler, Shapes, ZoomIn, ZoomOut } from 'lucide-react';
import {
  DrawingTool,
  LabelFontFamily,
  PointConstraint,
  SelectableTarget,
  SelectionTarget,
  Tikz3DEdge,
  Tikz3DPoint,
  TikzAxes,
  TikzAxesLabelConfig,
  TikzPoint,
  TikzSceneState,
} from '../types/tikz';
import {
  addAxesPerpendicularsForPoint,
  addPointOnPlotWithAxesPerp,
  angleBisectorPoint,
  circleCircleIntersections,
  computeAngleDegrees,
  dilatePoint3D,
  dilatePointFromCenter,
  distancePointToSegmentScreen,
  footOfPerpendicular,
  footOfPerpendicular3D,
  getScreenEndpointsForSegmentKind,
  lineCircleIntersections,
  lineLineIntersection,
  lineLineIntersection3D,
  midpoint2D,
  midpoint3D,
  parallelOffsetPoint,
  parallelPoint3D,
  perpOffsetPoint,
  projectPointOntoAxis,
  projectPointOntoCircle,
  projectPointOntoPlot,
  projectPointOntoSegmentKind,
  recomputeConstraints,
  reflectPoint3D,
  reflectPointAcrossLine,
  reflectPointAcrossPoint,
  regularPolygonVertices,
  rotatePointAroundCenter,
  signedPerpDistanceFromLine,
  tangentPointsFromPointToCircle,
  translatePoint3D,
  translatePointByVector,
} from '../utils/constructions';
import {
  computeEquilateralTriangleThirdPoint,
  computeIsoscelesTrapezoidFourthPoint,
  computeIsoscelesTriangleApex,
  computeParallelogramFourthPoint,
  computeRectanglePoints,
  computeRightTriangleThirdPoint,
  computeSquarePoints,
  computeTrapezoidFourthPoint,
  isBasicShape2DTool,
  isQuadTool,
  isTriangleTool,
  QUAD_SHAPE_OPTIONS,
  QuadToolId,
  TRIANGLE_SHAPE_OPTIONS,
  TriangleToolId,
} from '../utils/basicShapes';
import {
  axesMathToWorld,
  buildPlotFillPolygons,
  createDefaultTikzAxes,
  findPlotLabelWorldPos,
  worldToAxesMath,
} from '../utils/functionPlot';
import {
  applyTransform,
  buildSvgArcPath,
  circleIntersectsRect,
  computeCentroid,
  createBakedTransformedScene,
  directionFromDelta,
  distance,
  formatLatexMathLabel,
  formatNum,
  getCircleRadius,
  getEffectiveLabelPosition,
  getLabelOffset,
  getNextPointName,
  inverseTransform,
  rectIntersectsRect,
  round2,
  segmentIntersectsRect,
} from '../utils/geometry';
import {
  inferFacesFrom3D,
  project3DSceneTo2DState,
  world2DTo3DAtZ,
} from '../utils/geometry3d';
import { ContextMenu, ContextMenuState, ContextMenuTarget } from './ContextMenu';
import { FunctionPlotPanel } from './FunctionPlotPanel';
import { InequalityPanel } from './InequalityPanel';
import { NumberLinePanel } from './NumberLinePanel';
import { InspectorPanel } from './InspectorPanel';
import {
  collectIntervalTicks,
  collectSecondarySetMarkers,
  collectTicks,
  complementIntervals,
  defaultResultName,
  getNumberLineArrowOption,
  recomputeNumberLineProblem,
} from '../utils/numberLines';
import {
  clipLineToBox,
  formatInequalityLabel,
  inequalityFromHandleDrag,
  operatorIsStrict,
  shadePolygonForInequality,
} from '../utils/inequalities';
import { Panel2D } from './Panel2D';
import { Panel3D, SolidPreset3DKey } from './Panel3D';
import { TransformPanel } from './TransformPanel';
import { VariationTableSvg } from './VariationTableSvg';
import { usePanelDrag } from '../utils/usePanelDrag';
import {
  countHiddenObjects,
  hasTarget,
  mergeTargetSelections,
  unhideAllObjects,
} from '../utils/visibility';
import { JumpSubPart } from '../utils/tikzSourceMap';
import {
  COMMON_MATH_SYMBOLS,
  insertMathSymbolInText,
  LABEL_FONT_FAMILIES,
  LABEL_FONT_SIZES,
  resolveLabelTypography,
} from '../utils/labelTypography';
import { TIKZ_PALETTE } from '../utils/tikzColors';

interface InteractiveCanvasProps {
  state: TikzSceneState;
  onChangeState: (next: TikzSceneState, recordHistory?: boolean) => void;
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  showGrid: boolean;
  snapStep: number;
  selection: SelectionTarget;
  selectedTargets: SelectableTarget[];
  onSelectTarget: (target: SelectionTarget, additive?: boolean) => void;
  onSelectTargets: (targets: SelectableTarget[]) => void;
  is3DMode: boolean;
  isPlotMode?: boolean;
  panel2DOpenNonce?: number;
  onSpawn3DPreset?: (key: SolidPreset3DKey) => void;
  onJumpToCode?: (target: SelectableTarget, subPart?: JumpSubPart) => void;
}

function formatMathPreview(raw: string): string {
  return formatLatexMathLabel(raw);
}

export const InteractiveCanvas: React.FC<InteractiveCanvasProps> = ({
  state,
  onChangeState,
  activeTool,
  onSelectTool,
  showGrid,
  snapStep,
  selection,
  selectedTargets,
  onSelectTarget,
  onSelectTargets,
  is3DMode,
  isPlotMode = false,
  panel2DOpenNonce = 0,
  onSpawn3DPreset,
  onJumpToCode,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });

  // Viewport camera: scale = pixels per 1 TikZ unit, pan = world offset of canvas center
  const [zoom, setZoom] = useState(64);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cursorWorld, setCursorWorld] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [placeZ, setPlaceZ] = useState<number>(0);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(false);
  const [showHiddenPreview, setShowHiddenPreview] = useState<boolean>(false);
  const [isPanel2DOpen, setIsPanel2DOpen] = useState<boolean>(true);
  const [isPanel3DOpen, setIsPanel3DOpen] = useState<boolean>(true);
  const [isTransformPanelOpen, setIsTransformPanelOpen] = useState<boolean>(true);
  const [isPlotPanelOpen, setIsPlotPanelOpen] = useState<boolean>(true);
  const [editingPlotId, setEditingPlotId] = useState<string | null>(null);
  const [isIneqPanelOpen, setIsIneqPanelOpen] = useState<boolean>(true);
  const [editingIneqId, setEditingIneqId] = useState<string | null>(null);
  const [isNumberLinePanelOpen, setIsNumberLinePanelOpen] = useState<boolean>(true);
  const [editingNumberLineId, setEditingNumberLineId] = useState<string | null>(null);
  const hiddenBarDrag = usePanelDrag();
  const pendingLeftClickRef = useRef<{
    target: SelectableTarget;
    startX: number;
    startY: number;
    additive: boolean;
    toggledOnDown?: boolean;
  } | null>(null);
  const lastDragMovedRef = useRef<boolean>(false);
  const handledLeftClickOnUpRef = useRef<boolean>(false);

  const activeSelectedTargets = useMemo<SelectableTarget[]>(
    () => (selectedTargets.length > 0 ? selectedTargets : selection ? [selection] : []),
    [selectedTargets, selection]
  );

  const isTargetSelected = useCallback(
    (type: SelectableTarget['type'], id: string) =>
      activeSelectedTargets.some((t) => t.type === type && t.id === id),
    [activeSelectedTargets]
  );

  const beginLeftClickCandidate = (
    target: SelectableTarget,
    clientX: number,
    clientY: number,
    additive = false,
    toggledOnDown = false
  ) => {
    lastDragMovedRef.current = false;
    handledLeftClickOnUpRef.current = false;
    pendingLeftClickRef.current = { target, startX: clientX, startY: clientY, additive, toggledOnDown };
  };

  const handleSelectablePointerDown = (
    e: React.PointerEvent,
    target: SelectableTarget
  ) => {
    const additive = e.ctrlKey || e.metaKey;
    const alreadySelected = hasTarget(activeSelectedTargets, target);
    if (additive) {
      if (!alreadySelected) {
        onSelectTarget(target, true);
        beginLeftClickCandidate(target, e.clientX, e.clientY, true, true);
      } else {
        beginLeftClickCandidate(target, e.clientX, e.clientY, true, false);
      }
      return { additive, alreadySelected };
    }
    if (alreadySelected && activeSelectedTargets.length > 1) {
      beginLeftClickCandidate(target, e.clientX, e.clientY, false, false);
    } else {
      onSelectTarget(target, false);
      beginLeftClickCandidate(target, e.clientX, e.clientY, false, false);
    }
    return { additive, alreadySelected };
  };

  const closeEditPanels = () => {
    setContextMenu(null);
    setIsInspectorOpen(false);
  };

  const openObjectEditUi = (
    target: SelectableTarget,
    _clientX: number,
    _clientY: number
  ) => {
    setContextMenu(null);
    if (!(hasTarget(activeSelectedTargets, target) && activeSelectedTargets.length > 1)) {
      onSelectTarget(target, false);
    }
    setIsInspectorOpen(true);
  };

  const openPlotEditorFor = (plotId: string) => {
    closeEditPanels();
    onSelectTarget({ type: 'plot', id: plotId }, false);
    setEditingPlotId(plotId);
    setIsPlotPanelOpen(true);
    if (activeTool !== 'plot') {
      onSelectTool('plot');
    }
  };

  const openIneqEditorFor = (ineqId: string) => {
    closeEditPanels();
    onSelectTarget({ type: 'inequality', id: ineqId }, false);
    setEditingIneqId(ineqId);
    setIsIneqPanelOpen(true);
    if (activeTool !== 'inequality') {
      onSelectTool('inequality');
    }
  };

  const openNumberLineEditorFor = (nlId: string) => {
    closeEditPanels();
    onSelectTarget({ type: 'number_line', id: nlId }, false);
    setEditingNumberLineId(nlId);
    setIsNumberLinePanelOpen(true);
    if (activeTool !== 'number_line') {
      onSelectTool('number_line');
    }
  };

  const handleElementLeftClick = (
    e: React.MouseEvent,
    target: SelectableTarget
  ) => {
    if (e.button !== 0 || spacePressed) return;
    closeEditPanels();
    if (!canSelectDirectly) return;
    e.stopPropagation();
    if (lastDragMovedRef.current) {
      lastDragMovedRef.current = false;
      return;
    }
    if (handledLeftClickOnUpRef.current) {
      handledLeftClickOnUpRef.current = false;
      return;
    }
    pendingLeftClickRef.current = null;
    onSelectTarget(target, e.ctrlKey || e.metaKey);
  };

  const captureSvgPointer = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      // Ignore if pointer capture is unavailable for synthesized events
    }
  };

  const canSelectDirectly =
    activeTool === 'select' ||
    activeTool === 'plot' ||
    activeTool === 'transform' ||
    activeTool === 'number_line' ||
    activeTool === 'inequality';

  // Multi-step drawing & GSP construction state
  const [draftPointIds, setDraftPointIds] = useState<string[]>([]);
  const [draftObject, setDraftObject] = useState<
    { type: 'segment'; id: string } | { type: 'circle'; id: string } | null
  >(null);
  const [circleCenterId, setCircleCenterId] = useState<string | null>(null);
  const [pendingLabelCoord, setPendingLabelCoord] = useState<{ x: number; y: number } | null>(null);
  const [pendingLabelText, setPendingLabelText] = useState('$90^\\circ$');
  const [pendingLabelFontFamily, setPendingLabelFontFamily] = useState<LabelFontFamily>('math');
  const [pendingLabelFontSize, setPendingLabelFontSize] = useState<number>(16);
  const [pendingLabelBold, setPendingLabelBold] = useState<boolean>(false);
  const [pendingLabelItalic, setPendingLabelItalic] = useState<boolean>(true);
  const [pendingLabelColor, setPendingLabelColor] = useState<string>('#0f172a');
  const pendingLabelInputRef = useRef<HTMLInputElement>(null);
  const [pendingCompassCenterId, setPendingCompassCenterId] = useState<string | null>(null);
  const [pendingCompassRadius, setPendingCompassRadius] = useState<string>('2');
  const [pendingRegPoly, setPendingRegPoly] = useState<{ p1Id: string; p2Id: string } | null>(null);
  const [pendingRegPolySides, setPendingRegPolySides] = useState<number>(5);
  const [draftPolyId, setDraftPolyId] = useState<string | null>(null);
  const [pendingDilate, setPendingDilate] = useState<{
    sourcePointId?: string;
    sourcePolyId?: string;
    centerId: string;
  } | null>(null);
  const [pendingDilateRatio, setPendingDilateRatio] = useState<string>('2');
  const [pendingRotate, setPendingRotate] = useState<{
    sourcePointId?: string;
    sourcePolyId?: string;
    centerId: string;
  } | null>(null);
  const [pendingRotateAngle, setPendingRotateAngle] = useState<string>('90');
  const [measureMode, setMeasureMode] = useState<'distance' | 'angle'>('distance');
  const [toolNotice, setToolNotice] = useState<string | null>(null);

  // Dragging states
  const [dragInfo, setDragInfo] = useState<
    | { kind: 'point'; id: string; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'point_label'; id: string; startDx: number; startDy: number; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'label'; id: string; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'edge_label'; id: string; startDx: number; startDy: number; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'axes_origin'; id: string; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'axes_unit_x'; id: string; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'axes_unit_y'; id: string; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'axes_bound'; id: string; bound: 'xMin' | 'xMax' | 'yMin' | 'yMax'; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'axes_label'; id: string; which: 'originLabel' | 'xLabel' | 'yLabel' | 'unitXLabel' | 'unitYLabel'; startDx: number; startDy: number; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'plot_label'; id: string; startDx: number; startDy: number; startClientX: number; startClientY: number; moved: boolean }
    | { kind: 'inequality_handle'; id: string; handleIndex: 0 | 1; startClientX: number; startClientY: number; moved: boolean }
    | {
        kind: 'number_line';
        id: string;
        startWx: number;
        startWy: number;
        startOriginX: number;
        startOriginY: number;
        startClientX: number;
        startClientY: number;
        moved: boolean;
      }
    | { kind: 'pan'; startX: number; startY: number; startPanX: number; startPanY: number; moved: boolean }
    | { kind: 'orbit3d'; startX: number; startY: number; startYaw: number; startPitch: number; moved: boolean }
    | { kind: 'rotate'; pivotX: number; pivotY: number; startAngle: number; initialDeg: number }
    | { kind: 'translate_all'; startWx: number; startWy: number; initialDx: number; initialDy: number }
    | {
        kind: 'marquee';
        startSx: number;
        startSy: number;
        currentSx: number;
        currentSy: number;
        additive: boolean;
        baseSelection: SelectableTarget[];
        moved: boolean;
      }
    | {
        kind: 'multi_move';
        startWx: number;
        startWy: number;
        startClientX: number;
        startClientY: number;
        anchorZ: number;
        initialPoints: { id: string; x: number; y: number }[];
        initialPoints3D: { id: string; x: number; y: number; z: number }[];
        initialLabels: { id: string; x: number; y: number }[];
        initialAxes: { id: string; originX: number; originY: number }[];
        initialNumberLines: { id: string; originX: number; originY: number }[];
        moved: boolean;
      }
    | null
  >(null);

  const [hoveredPointId, setHoveredPointId] = useState<string | null>(null);
  const [hoverSnapPreview, setHoverSnapPreview] = useState<{
    wx: number;
    wy: number;
    label: string;
    perpX?: { wx: number; wy: number };
    perpY?: { wx: number; wy: number };
  } | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);

  // Transform session state (baseScene snapshot for lossless live rotation)
  const [transformBase, setTransformBase] = useState<TikzSceneState | null>(null);
  const [transformAngle, setTransformAngle] = useState(0);
  const [transformDx, setTransformDx] = useState(0);
  const [transformDy, setTransformDy] = useState(0);
  const [transformMode, setTransformMode] = useState<'bake' | 'scope'>(
    state.transform?.mode ?? 'bake'
  );

  // Reset draft tools when activeTool changes
  useEffect(() => {
    setDraftPointIds([]);
    setDraftObject(null);
    setCircleCenterId(null);
    setPendingLabelCoord(null);
    setPendingCompassCenterId(null);
    setPendingRegPoly(null);
    setDraftPolyId(null);
    setPendingDilate(null);
    setPendingRotate(null);
    setHoverSnapPreview(null);
    setToolNotice(null);

    if (activeTool === 'plot') {
      setIsPlotPanelOpen(true);
    } else {
      setEditingPlotId(null);
    }

    if (activeTool === 'inequality') {
      setIsIneqPanelOpen(true);
    } else {
      setEditingIneqId(null);
    }

    if (activeTool === 'number_line') {
      setIsNumberLinePanelOpen(true);
      setIsPanel2DOpen(false);
    } else {
      setEditingNumberLineId(null);
    }

    if (activeTool === 'transform') {
      setIsTransformPanelOpen(true);
      const mode = state.transform?.mode ?? 'bake';
      setTransformMode(mode);
      if (mode === 'bake') {
        setTransformBase(state);
        setTransformAngle(0);
        setTransformDx(0);
        setTransformDy(0);
      } else {
        setTransformBase(state);
        setTransformAngle(state.transform?.rotateDeg ?? 0);
        setTransformDx(state.transform?.translateX ?? 0);
        setTransformDy(state.transform?.translateY ?? 0);
      }
    } else {
      setTransformBase(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTool]);

  useEffect(() => {
    if (is3DMode) {
      setIsPanel3DOpen(true);
    }
  }, [is3DMode]);

  useEffect(() => {
    if (!is3DMode && !isPlotMode) {
      setIsPanel2DOpen(true);
    }
  }, [is3DMode, isPlotMode, panel2DOpenNonce]);

  useEffect(() => {
    if (!selection) {
      setIsInspectorOpen(false);
    }
  }, [selection]);

  // Measure canvas container
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setSize({
          width: Math.max(200, entry.contentRect.width),
          height: Math.max(200, entry.contentRect.height),
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const handleDeleteSelectionRef = useRef<() => void>(() => {});

  // Track Spacebar for temporary pan & keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';

      if (e.code === 'Space' && !inInput) {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (e.key === 'Escape') {
        setDraftPointIds([]);
        setDraftObject(null);
        setCircleCenterId(null);
        setPendingLabelCoord(null);
        setPendingCompassCenterId(null);
        setPendingRegPoly(null);
        setDraftPolyId(null);
        setPendingDilate(null);
        setPendingRotate(null);
        setContextMenu(null);
        setIsInspectorOpen(false);
        onSelectTargets([]);
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !inInput) {
        if (activeSelectedTargets.length > 0) {
          setContextMenu(null);
          setIsInspectorOpen(false);
          handleDeleteSelectionRef.current();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    const onBlur = () => setSpacePressed(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [onSelectTargets, activeSelectedTargets.length]);

  // Coordinate conversions: World (TikZ Y-up) <-> Screen (SVG Y-down)
  const worldToScreen = useCallback(
    (wx: number, wy: number) => ({
      sx: size.width / 2 + pan.x + wx * zoom,
      sy: size.height / 2 + pan.y - wy * zoom,
    }),
    [size.width, size.height, pan.x, pan.y, zoom]
  );

  const screenToWorldRaw = useCallback(
    (sx: number, sy: number) => ({
      wx: (sx - size.width / 2 - pan.x) / zoom,
      wy: -(sy - size.height / 2 - pan.y) / zoom,
    }),
    [size.width, size.height, pan.x, pan.y, zoom]
  );

  const snapValue = useCallback(
    (val: number) => {
      if (snapStep <= 0) return round2(val);
      return round2(Math.round(val / snapStep) * snapStep);
    },
    [snapStep]
  );

  // Compute displayed points (applying scope transform if active)
  const displayedPoints = useMemo(() => {
    return state.points.map((p) => {
      const t = applyTransform(p.x, p.y, state.transform);
      return { ...p, x: t.x, y: t.y };
    });
  }, [state.points, state.transform]);

  const displayedPointsMap = useMemo(() => {
    const m = new Map<string, TikzPoint>();
    for (const p of displayedPoints) m.set(p.id, p);
    return m;
  }, [displayedPoints]);

  const hiddenCount = useMemo(() => countHiddenObjects(state), [state]);

  const centroid = useMemo(() => computeCentroid(displayedPoints), [displayedPoints]);

  const gizmoRadiusWorld = useMemo(() => {
    if (displayedPoints.length === 0) return 2.2;
    let maxDist = 1.4;
    for (const p of displayedPoints) {
      const d = distance(centroid.x, centroid.y, p.x, p.y);
      if (d > maxDist) maxDist = d;
    }
    return round2(maxDist + 0.75);
  }, [displayedPoints, centroid]);

  // Helper to get SVG-relative pointer coords
  const getLocalPointer = (e: React.PointerEvent | React.MouseEvent | React.WheelEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { sx: 0, sy: 0 };
    return {
      sx: e.clientX - rect.left,
      sy: e.clientY - rect.top,
    };
  };

  // Hit-test displayed point within ~16px
  const findPointAtScreen = (sx: number, sy: number): TikzPoint | null => {
    let best: TikzPoint | null = null;
    let bestDist = 16;
    for (const p of displayedPoints) {
      if (p.name.startsWith('_h')) continue;
      if (p.hidden && !showHiddenPreview) continue;
      const sp = worldToScreen(p.x, p.y);
      const d = Math.hypot(sp.sx - sx, sp.sy - sy);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  };

  // Hit-test segment/line/ray within ~11px
  const findSegmentAtScreen = (sx: number, sy: number) => {
    let best: (typeof state.segments)[number] | null = null;
    let bestDist = 11;
    for (const seg of state.segments) {
      if (seg.color.toLowerCase() === '#ffffff') continue;
      if (seg.hidden && !showHiddenPreview) continue;
      const p1 = displayedPointsMap.get(seg.from);
      const p2 = displayedPointsMap.get(seg.to);
      if (!p1 || !p2) continue;
      const s1 = worldToScreen(p1.x, p1.y);
      const s2 = worldToScreen(p2.x, p2.y);
      const ext = getScreenEndpointsForSegmentKind(s1, s2, seg.kind, size.width, size.height);
      const d = distancePointToSegmentScreen(sx, sy, ext.x1, ext.y1, ext.x2, ext.y2);
      if (d < bestDist) {
        bestDist = d;
        best = seg;
      }
    }
    return best;
  };

  // Hit-test circle circumference within ~11px
  const findCircleAtScreen = (sx: number, sy: number) => {
    let best: (typeof state.circles)[number] | null = null;
    let bestDist = 11;
    for (const circ of state.circles) {
      if (circ.hidden && !showHiddenPreview) continue;
      const center = displayedPointsMap.get(circ.centerId);
      if (!center) continue;
      const cs = worldToScreen(center.x, center.y);
      const rPx = getCircleRadius(circ, displayedPointsMap) * zoom;
      const d = Math.abs(Math.hypot(sx - cs.sx, sy - cs.sy) - rPx);
      if (d < bestDist) {
        bestDist = d;
        best = circ;
      }
    }
    return best;
  };

  // Hit-test function plot curve within ~13px
  const findPlotAtScreen = (sx: number, sy: number) => {
    let best: NonNullable<TikzSceneState['plots']>[number] | null = null;
    let bestDist = 13;
    for (const pl of state.plots ?? []) {
      if (pl.hidden && !showHiddenPreview) continue;
      const ax = pl.axesId ? (state.axes ?? []).find((a) => a.id === pl.axesId) : undefined;
      for (const branch of pl.samples) {
        for (let i = 0; i < branch.length; i++) {
          const w1 = axesMathToWorld(ax, branch[i].x, branch[i].y);
          const s1 = worldToScreen(w1.x, w1.y);
          if (i + 1 < branch.length) {
            const w2 = axesMathToWorld(ax, branch[i + 1].x, branch[i + 1].y);
            const s2 = worldToScreen(w2.x, w2.y);
            const d = distancePointToSegmentScreen(sx, sy, s1.sx, s1.sy, s2.sx, s2.sy);
            if (d < bestDist) {
              bestDist = d;
              best = pl;
            }
          } else {
            const d = Math.hypot(sx - s1.sx, sy - s1.sy);
            if (d < bestDist) {
              bestDist = d;
              best = pl;
            }
          }
        }
      }
    }
    return best;
  };

  // Hit-test Oxy axis lines within ~12px
  const findAxisAtScreen = (
    sx: number,
    sy: number
  ): { ax: TikzAxes; axis: 'x' | 'y' } | null => {
    let best: { ax: TikzAxes; axis: 'x' | 'y' } | null = null;
    let bestDist = 12;
    for (const ax of state.axes ?? []) {
      if (ax.hidden && !showHiddenPreview) continue;
      const oS = worldToScreen(ax.originX, ax.originY);
      const xStartS = worldToScreen(ax.originX + ax.xMin * ax.unitX, ax.originY);
      const xEndS = worldToScreen(ax.originX + ax.xMax * ax.unitX, ax.originY);
      const yStartS = worldToScreen(ax.originX, ax.originY + ax.yMin * ax.unitY);
      const yEndS = worldToScreen(ax.originX, ax.originY + ax.yMax * ax.unitY);

      const dxAxis = distancePointToSegmentScreen(sx, sy, xStartS.sx, oS.sy, xEndS.sx, oS.sy);
      if (dxAxis < bestDist) {
        bestDist = dxAxis;
        best = { ax, axis: 'x' };
      }
      const dyAxis = distancePointToSegmentScreen(sx, sy, oS.sx, yStartS.sy, oS.sx, yEndS.sy);
      if (dyAxis < bestDist) {
        bestDist = dyAxis;
        best = { ax, axis: 'y' };
      }
    }
    return best;
  };

  const findLabelAtScreen = (sx: number, sy: number) => {
    for (let i = state.labels.length - 1; i >= 0; i--) {
      const lbl = state.labels[i];
      if (lbl.hidden && !showHiddenPreview) continue;
      const t = applyTransform(lbl.x, lbl.y, state.transform);
      const s = worldToScreen(t.x, t.y);
      if (Math.abs(sx - s.sx) <= 34 && Math.abs(sy - s.sy) <= 16) {
        return lbl;
      }
    }
    return null;
  };

  const findEdgeLabelAtScreen = (sx: number, sy: number) => {
    const edgeLabels = state.edgeLabels ?? [];
    for (let i = edgeLabels.length - 1; i >= 0; i--) {
      const elbl = edgeLabels[i];
      if (elbl.hidden && !showHiddenPreview) continue;
      const s = worldToScreen(elbl.x, elbl.y);
      const lx = s.sx + (elbl.offset?.dx ?? 0);
      const ly = s.sy + (elbl.offset?.dy ?? 0);
      if (Math.hypot(sx - lx, sy - ly) <= 16) {
        return elbl;
      }
    }
    return null;
  };

  const findPolygonAtScreen = (sx: number, sy: number) => {
    for (let i = state.polygons.length - 1; i >= 0; i--) {
      const poly = state.polygons[i];
      if (poly.hidden && !showHiddenPreview) continue;
      const pts = poly.pointIds
        .map((id) => displayedPointsMap.get(id))
        .filter((p): p is TikzPoint => Boolean(p))
        .map((p) => worldToScreen(p.x, p.y));
      if (pts.length < 3) continue;
      let inside = false;
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
        const xi = pts[a].sx;
        const yi = pts[a].sy;
        const xj = pts[b].sx;
        const yj = pts[b].sy;
        const intersect =
          yi > sy !== yj > sy &&
          sx < ((xj - xi) * (sy - yi)) / (yj - yi + 1e-12) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) return poly;
    }
    return null;
  };

  const findInequalityAtScreen = (sx: number, sy: number) => {
    let best: NonNullable<TikzSceneState['inequalities']>[number] | null = null;
    let bestDist = 13;
    for (const iq of state.inequalities ?? []) {
      if (iq.hidden && !showHiddenPreview) continue;
      const ax =
        (iq.axesId ? (state.axes ?? []).find((a) => a.id === iq.axesId) : undefined) ??
        state.axes?.[0];
      if (!ax) continue;
      const ends = clipLineToBox(iq.a, iq.b, iq.c, ax.xMin, ax.xMax, ax.yMin, ax.yMax);
      if (ends.length < 2) continue;
      const w0 = axesMathToWorld(ax, ends[0].x, ends[0].y);
      const w1 = axesMathToWorld(ax, ends[1].x, ends[1].y);
      const s0 = worldToScreen(w0.x, w0.y);
      const s1 = worldToScreen(w1.x, w1.y);
      const d = distancePointToSegmentScreen(sx, sy, s0.sx, s0.sy, s1.sx, s1.sy);
      if (d < bestDist) {
        bestDist = d;
        best = iq;
      }
      if (iq.labelVisible !== false) {
        const mid = worldToScreen((w0.x + w1.x) / 2, (w0.y + w1.y) / 2);
        const labelW = Math.max(46, formatInequalityLabel(iq).length * 7 + 12);
        if (sx >= mid.sx + 2 && sx <= mid.sx + 2 + labelW && sy >= mid.sy - 19 && sy <= mid.sy - 1) {
          return iq;
        }
      }
    }
    return best;
  };

  const getNumberLineScreenBounds = (nl: NonNullable<TikzSceneState['numberLines']>[number]) => {
    const gap = nl.rowGap ?? 1.4;
    const allTicks = collectTicks(nl);
    const isFullResult = (nl.resultDetailMode ?? 'full') === 'full';
    const ox = nl.originX ?? 0;
    const oy = nl.originY ?? 0;
    const rowDefs: { intervals: typeof nl.sets[0]['intervals']; isResult: boolean }[] = [];
    if (nl.displayMode === 'stacked') {
      for (const s of nl.sets) rowDefs.push({ intervals: s.intervals, isResult: false });
      if (nl.operation !== 'single') {
        rowDefs.push({ intervals: nl.resultIntervals ?? [], isResult: true });
      }
    } else if (nl.operation === 'single' && nl.sets[0]) {
      rowDefs.push({ intervals: nl.sets[0].intervals, isResult: false });
    } else {
      rowDefs.push({ intervals: nl.resultIntervals ?? [], isResult: true });
    }

    let curY = oy;
    let minSx = Infinity;
    let maxSx = -Infinity;
    let minSy = Infinity;
    let maxSy = -Infinity;

    for (const r of rowDefs) {
      const y = curY;
      const useFullTicks = r.isResult && isFullResult;
      const rawTicks = (useFullTicks ? allTicks : collectIntervalTicks(r.intervals)).filter(
        (t) => t >= nl.xMin - 1e-9 && t <= nl.xMax + 1e-9
      );
      const laneRightEdge: number[] = [];
      let maxLane = 0;
      for (const t of rawTicks) {
        const tsx = worldToScreen(ox + t, y).sx;
        const label = String(t);
        const halfW = Math.max(6, label.length * 4.2 + 4);
        let lane = 0;
        while (laneRightEdge[lane] !== undefined && tsx - halfW < laneRightEdge[lane] + 6) {
          lane += 1;
        }
        laneRightEdge[lane] = tsx + halfW;
        if (lane > maxLane) maxLane = lane;
      }
      const leftS = worldToScreen(ox + nl.xMin, y);
      const rightS = worldToScreen(ox + nl.xMax, y);
      const baseLabelSy = leftS.sy + Math.max(30, 0.44 * zoom);
      const rowTop = leftS.sy - Math.max(26, 0.38 * zoom + 14);
      const rowBot = baseLabelSy + maxLane * 16 + 10;
      minSx = Math.min(minSx, leftS.sx - 14, rightS.sx - 14);
      maxSx = Math.max(maxSx, leftS.sx + 14, rightS.sx + 14);
      minSy = Math.min(minSy, rowTop);
      maxSy = Math.max(maxSy, rowBot);

      const stepWorld = Math.max(gap, (76 + maxLane * 16) / zoom);
      curY -= stepWorld;
    }

    if (!Number.isFinite(minSx)) {
      const s = worldToScreen(ox, oy);
      return { minSx: s.sx - 40, maxSx: s.sx + 40, minSy: s.sy - 24, maxSy: s.sy + 24 };
    }
    return { minSx, maxSx, minSy, maxSy };
  };

  const findNumberLineAtScreen = (sx: number, sy: number) => {
    const list = state.numberLines ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      const nl = list[i];
      if (nl.hidden && !showHiddenPreview) continue;
      const b = getNumberLineScreenBounds(nl);
      if (sx >= b.minSx && sx <= b.maxSx && sy >= b.minSy && sy <= b.maxSy) {
        return nl;
      }
    }
    return null;
  };

  const findTargetAtScreen = (
    sx: number,
    sy: number
  ): Exclude<ContextMenuTarget, { type: 'canvas' }> | null => {
    const hitPt = findPointAtScreen(sx, sy);
    if (hitPt) return { type: 'point', id: hitPt.id };
    const hitEdgeLbl = findEdgeLabelAtScreen(sx, sy);
    if (hitEdgeLbl) return { type: 'edgeLabel', id: hitEdgeLbl.id };
    const hitLbl = findLabelAtScreen(sx, sy);
    if (hitLbl) return { type: 'label', id: hitLbl.id };
    const hitSeg = findSegmentAtScreen(sx, sy);
    if (hitSeg) return { type: 'segment', id: hitSeg.id };
    const hitCirc = findCircleAtScreen(sx, sy);
    if (hitCirc) return { type: 'circle', id: hitCirc.id };
    const hitPlot = findPlotAtScreen(sx, sy);
    if (hitPlot) return { type: 'plot', id: hitPlot.id };
    const hitIneq = findInequalityAtScreen(sx, sy);
    if (hitIneq) return { type: 'inequality', id: hitIneq.id };
    const hitNl = findNumberLineAtScreen(sx, sy);
    if (hitNl) return { type: 'number_line', id: hitNl.id };
    const hitAxis = findAxisAtScreen(sx, sy);
    if (hitAxis) return { type: 'axes', id: hitAxis.ax.id };
    const hitPoly = findPolygonAtScreen(sx, sy);
    if (hitPoly) return { type: 'polygon', id: hitPoly.id };
    return null;
  };

  // Snap screen pointer to closest eligible geometric/graph object
  const snapToObjectAtScreen = (
    sx: number,
    sy: number
  ): {
    wx: number;
    wy: number;
    baseX: number;
    baseY: number;
    constraint: PointConstraint;
    label: string;
    segId3D?: string;
  } | null => {
    const rawW = screenToWorldRaw(sx, sy);
    const baseW = inverseTransform(rawW.wx, rawW.wy, state.transform);
    const candidates: Array<{
      distPx: number;
      wx: number;
      wy: number;
      baseX: number;
      baseY: number;
      constraint: PointConstraint;
      label: string;
      segId3D?: string;
    }> = [];

    const hitSeg = findSegmentAtScreen(sx, sy);
    if (hitSeg) {
      const a = state.points.find((p) => p.id === hitSeg.from);
      const b = state.points.find((p) => p.id === hitSeg.to);
      if (a && b) {
        const proj = projectPointOntoSegmentKind(baseW, a, b, hitSeg.kind);
        const disp = applyTransform(proj.x, proj.y, state.transform);
        const sp = worldToScreen(disp.x, disp.y);
        candidates.push({
          distPx: Math.hypot(sp.sx - sx, sp.sy - sy),
          wx: disp.x,
          wy: disp.y,
          baseX: proj.x,
          baseY: proj.y,
          constraint: { kind: 'on_segment', segId: hitSeg.id, t: proj.t },
          label:
            hitSeg.kind === 'line'
              ? 'Thuộc đường thẳng'
              : hitSeg.kind === 'ray'
              ? 'Thuộc tia'
              : 'Thuộc đoạn thẳng',
          segId3D: hitSeg.id,
        });
      }
    }

    if (!is3DMode) {
      const hitCirc = findCircleAtScreen(sx, sy);
      if (hitCirc) {
        const ptMap = new Map(state.points.map((p) => [p.id, p]));
        const center = ptMap.get(hitCirc.centerId);
        if (center) {
          const r = getCircleRadius(hitCirc, ptMap);
          if (r > 1e-5) {
            const proj = projectPointOntoCircle(baseW, center, r);
            const disp = applyTransform(proj.x, proj.y, state.transform);
            const sp = worldToScreen(disp.x, disp.y);
            candidates.push({
              distPx: Math.hypot(sp.sx - sx, sp.sy - sy),
              wx: disp.x,
              wy: disp.y,
              baseX: proj.x,
              baseY: proj.y,
              constraint: { kind: 'on_circle', circleId: hitCirc.id, angleRad: proj.angleRad },
              label: 'Thuộc đường tròn',
            });
          }
        }
      }

      const hitPlot = findPlotAtScreen(sx, sy);
      if (hitPlot) {
        const ax = hitPlot.axesId
          ? (state.axes ?? []).find((a) => a.id === hitPlot.axesId)
          : undefined;
        const proj = projectPointOntoPlot(hitPlot, ax, rawW.wx, rawW.wy);
        if (proj) {
          const sp = worldToScreen(proj.x, proj.y);
          candidates.push({
            distPx: Math.hypot(sp.sx - sx, sp.sy - sy),
            wx: proj.x,
            wy: proj.y,
            baseX: proj.x,
            baseY: proj.y,
            constraint: { kind: 'on_plot', plotId: hitPlot.id, mathX: proj.mathX },
            label: `Thuộc đồ thị (x=${formatNum(proj.mathX)})`,
          });
        }
      }

      const hitAxis = findAxisAtScreen(sx, sy);
      if (hitAxis) {
        const proj = projectPointOntoAxis(hitAxis.ax, hitAxis.axis, rawW.wx, rawW.wy, (v) =>
          snapStep > 0 ? Math.round(v / snapStep) * snapStep : v
        );
        const sp = worldToScreen(proj.x, proj.y);
        candidates.push({
          distPx: Math.hypot(sp.sx - sx, sp.sy - sy),
          wx: proj.x,
          wy: proj.y,
          baseX: proj.x,
          baseY: proj.y,
          constraint: {
            kind: 'on_axes',
            axesId: hitAxis.ax.id,
            axis: hitAxis.axis,
            coord: proj.coord,
          },
          label:
            hitAxis.axis === 'x'
              ? `Thuộc trục Ox (${formatNum(proj.coord)})`
              : `Thuộc trục Oy (${formatNum(proj.coord)})`,
        });
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.distPx - b.distPx);
    return candidates[0];
  };

  const showTempNotice = (msg: string) => {
    setToolNotice(msg);
    setTimeout(() => {
      setToolNotice((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

  const applyTransformValues = (
    nextDeg: number,
    nextDx: number,
    nextDy: number,
    nextMode: 'bake' | 'scope',
    recordHistory = false
  ) => {
    const base = transformBase ?? state;
    const pivot = computeCentroid(base.points);

    if (nextMode === 'bake') {
      const baked = createBakedTransformedScene(
        base,
        nextDeg,
        nextDx,
        nextDy,
        pivot.x,
        pivot.y
      );
      onChangeState(baked, recordHistory);
    } else {
      onChangeState(
        {
          ...base,
          transform: {
            mode: 'scope',
            rotateDeg: round2(nextDeg),
            translateX: round2(nextDx),
            translateY: round2(nextDy),
            pivotX: pivot.x,
            pivotY: pivot.y,
          },
        },
        recordHistory
      );
    }
  };

  const createPointAt = (
    wx: number,
    wy: number,
    existingState = state
  ): { nextState: TikzSceneState; newPoint: TikzPoint } => {
    if (is3DMode && existingState.scene3D) {
      const p3 = world2DTo3DAtZ(wx, wy, placeZ, existingState.scene3D);
      const id = `pt_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const pt3D: Tikz3DPoint = {
        id,
        name: getNextPointName(existingState.points),
        x: p3.x,
        y: p3.y,
        z: p3.z,
        labelPos: 'above',
        color: '#0f172a',
      };
      const nextPoints3D = [...existingState.scene3D.points, pt3D];
      const next3D = {
        ...existingState.scene3D,
        points: nextPoints3D,
        faces: inferFacesFrom3D(nextPoints3D, existingState.scene3D.edges),
      };
      const projected = project3DSceneTo2DState(next3D, existingState);
      const newPoint = projected.points.find((p) => p.id === id) ?? {
        id,
        name: pt3D.name,
        x: round2(wx),
        y: round2(wy),
        labelPos: 'above' as const,
        color: '#0f172a',
      };
      return { newPoint, nextState: projected };
    }

    const baseCoords = inverseTransform(wx, wy, existingState.transform);
    const pt: TikzPoint = {
      id: `pt_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: getNextPointName(existingState.points),
      x: round2(baseCoords.x),
      y: round2(baseCoords.y),
      labelPos: 'above',
      color: '#0f172a',
    };
    return {
      newPoint: pt,
      nextState: {
        ...existingState,
        points: [...existingState.points, pt],
      },
    };
  };

  const deleteTargetObjects = (targets: SelectableTarget[]) => {
    if (targets.length === 0) return;
    const ptIds = new Set(targets.filter((t) => t.type === 'point').map((t) => t.id));
    const segIds = new Set(targets.filter((t) => t.type === 'segment').map((t) => t.id));
    const circIds = new Set(targets.filter((t) => t.type === 'circle').map((t) => t.id));
    const polyIds = new Set(targets.filter((t) => t.type === 'polygon').map((t) => t.id));
    const lblIds = new Set(targets.filter((t) => t.type === 'label').map((t) => t.id));
    const edgeLblIds = new Set(targets.filter((t) => t.type === 'edgeLabel').map((t) => t.id));
    const axesIds = new Set(targets.filter((t) => t.type === 'axes').map((t) => t.id));
    const plotIds = new Set(targets.filter((t) => t.type === 'plot').map((t) => t.id));
    const ineqIds = new Set(targets.filter((t) => t.type === 'inequality').map((t) => t.id));
    const nlIds = new Set(targets.filter((t) => t.type === 'number_line').map((t) => t.id));

    if (state.scene3D) {
      const removedEdgeEndpoints = new Set(
        state.segments
          .filter((s) => segIds.has(s.id))
          .map((s) => `${s.from}:${s.to}`)
      );
      const nextPoints3D = state.scene3D.points.filter((p) => !ptIds.has(p.id));
      const nextEdges3D = state.scene3D.edges.filter((e) => {
        if (ptIds.has(e.from) || ptIds.has(e.to)) return false;
        if (segIds.has(`seg3d_${e.id}`)) return false;
        if (
          removedEdgeEndpoints.has(`${e.from}:${e.to}`) ||
          removedEdgeEndpoints.has(`${e.to}:${e.from}`)
        ) {
          return false;
        }
        return true;
      });
      const next3D = {
        ...state.scene3D,
        points: nextPoints3D,
        edges: nextEdges3D,
        faces: inferFacesFrom3D(nextPoints3D, nextEdges3D),
      };
      const baseAfter = {
        ...state,
        labels: state.labels.filter((l) => !lblIds.has(l.id)),
        edgeLabels: (state.edgeLabels ?? []).filter((l) => !edgeLblIds.has(l.id)),
        inequalities: (state.inequalities ?? []).filter((iq) => !ineqIds.has(iq.id)),
        numberLines: (state.numberLines ?? []).filter((nl) => !nlIds.has(nl.id)),
      };
      onChangeState(project3DSceneTo2DState(next3D, baseAfter), true);
    } else {
      const removedSegIds = new Set(segIds);
      for (const s of state.segments) {
        if (ptIds.has(s.from) || ptIds.has(s.to)) removedSegIds.add(s.id);
      }
      const removedCircIds = new Set(circIds);
      for (const c of state.circles) {
        if (ptIds.has(c.centerId) || (c.radiusPointId && ptIds.has(c.radiusPointId))) {
          removedCircIds.add(c.id);
        }
      }
      onChangeState({
        ...state,
        points: state.points
          .filter((p) => !ptIds.has(p.id))
          .map((p) => {
            const c = p.constraint;
            if (!c) return p;
            if (c.kind === 'on_segment' && removedSegIds.has(c.segId)) {
              return { ...p, constraint: undefined };
            }
            if (c.kind === 'on_circle' && removedCircIds.has(c.circleId)) {
              return { ...p, constraint: undefined };
            }
            if (c.kind === 'on_axes' && axesIds.has(c.axesId)) {
              return { ...p, constraint: undefined };
            }
            if (c.kind === 'axes_proj' && c.axesId && axesIds.has(c.axesId)) {
              return { ...p, constraint: undefined };
            }
            if (c.kind === 'on_plot' && plotIds.has(c.plotId)) {
              return { ...p, constraint: undefined };
            }
            const refPtIds = [
              'aId' in c ? c.aId : undefined,
              'bId' in c ? c.bId : undefined,
              'cId' in c ? c.cId : undefined,
              'pId' in c ? c.pId : undefined,
              'centerId' in c ? c.centerId : undefined,
              'baseId' in c ? c.baseId : undefined,
              'refAId' in c ? c.refAId : undefined,
              'refBId' in c ? c.refBId : undefined,
              'fromId' in c ? c.fromId : undefined,
              'toId' in c ? c.toId : undefined,
              'vertexId' in c ? c.vertexId : undefined,
              'a1Id' in c ? c.a1Id : undefined,
              'a2Id' in c ? c.a2Id : undefined,
              'b1Id' in c ? c.b1Id : undefined,
              'b2Id' in c ? c.b2Id : undefined,
            ].filter((id): id is string => Boolean(id));
            if (refPtIds.some((id) => ptIds.has(id))) {
              return { ...p, constraint: undefined };
            }
            return p;
          }),
        segments: state.segments.filter((s) => !removedSegIds.has(s.id)),
        circles: state.circles.filter((c) => !removedCircIds.has(c.id)),
        polygons: state.polygons
          .filter((poly) => !polyIds.has(poly.id))
          .map((poly) => ({
            ...poly,
            pointIds: poly.pointIds.filter((pid) => !ptIds.has(pid)),
          }))
          .filter((poly) => poly.pointIds.length >= 3),
        labels: state.labels.filter((l) => !lblIds.has(l.id)),
        edgeLabels: (state.edgeLabels ?? []).filter((l) => !edgeLblIds.has(l.id)),
        axes: (state.axes ?? []).filter((a) => !axesIds.has(a.id)),
        plots: (state.plots ?? [])
          .filter((pl) => !plotIds.has(pl.id))
          .map((pl) =>
            pl.axesId && axesIds.has(pl.axesId) ? { ...pl, axesId: undefined } : pl
          ),
        plotFills: (state.plotFills ?? [])
          .filter((pf) => !plotIds.has(pf.plot1Id) && !plotIds.has(pf.plot2Id))
          .map((pf) =>
            pf.axesId && axesIds.has(pf.axesId) ? { ...pf, axesId: undefined } : pf
          ),
        inequalities: (state.inequalities ?? [])
          .filter((iq) => !ineqIds.has(iq.id))
          .map((iq) =>
            iq.axesId && axesIds.has(iq.axesId) ? { ...iq, axesId: undefined } : iq
          ),
        numberLines: (state.numberLines ?? []).filter((nl) => !nlIds.has(nl.id)),
      });
    }

    onSelectTargets(
      activeSelectedTargets.filter(
        (t) => !targets.some((rm) => rm.type === t.type && rm.id === t.id)
      )
    );
  };

  const deleteTargetObject = (
    target: Exclude<ContextMenuTarget, { type: 'canvas' }>
  ) => {
    deleteTargetObjects([target]);
  };

  const findTargetsInMarqueeRect = (
    minX: number,
    minY: number,
    maxX: number,
    maxY: number
  ): SelectableTarget[] => {
    const found: SelectableTarget[] = [];
    for (const p of displayedPoints) {
      if (p.name.startsWith('_h')) continue;
      if (p.hidden && !showHiddenPreview) continue;
      const s = worldToScreen(p.x, p.y);
      if (s.sx >= minX && s.sx <= maxX && s.sy >= minY && s.sy <= maxY) {
        found.push({ type: 'point', id: p.id });
      }
    }
    for (const seg of state.segments) {
      if (seg.color.toLowerCase() === '#ffffff') continue;
      if (seg.hidden && !showHiddenPreview) continue;
      const p1 = displayedPointsMap.get(seg.from);
      const p2 = displayedPointsMap.get(seg.to);
      if (!p1 || !p2) continue;
      const s1 = worldToScreen(p1.x, p1.y);
      const s2 = worldToScreen(p2.x, p2.y);
      const ext = getScreenEndpointsForSegmentKind(s1, s2, seg.kind, size.width, size.height);
      if (segmentIntersectsRect(ext.x1, ext.y1, ext.x2, ext.y2, minX, minY, maxX, maxY)) {
        found.push({ type: 'segment', id: seg.id });
      }
    }
    for (const circ of state.circles) {
      if (circ.hidden && !showHiddenPreview) continue;
      const center = displayedPointsMap.get(circ.centerId);
      if (!center) continue;
      const cs = worldToScreen(center.x, center.y);
      const rPx = getCircleRadius(circ, displayedPointsMap) * zoom;
      if (circleIntersectsRect(cs.sx, cs.sy, rPx, minX, minY, maxX, maxY)) {
        found.push({ type: 'circle', id: circ.id });
      }
    }
    for (const poly of state.polygons) {
      if (poly.hidden && !showHiddenPreview) continue;
      const pts = poly.pointIds
        .map((id) => displayedPointsMap.get(id))
        .filter((p): p is TikzPoint => Boolean(p))
        .map((p) => worldToScreen(p.x, p.y));
      if (pts.length < 3) continue;
      let hit = false;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (segmentIntersectsRect(a.sx, a.sy, b.sx, b.sy, minX, minY, maxX, maxY)) {
          hit = true;
          break;
        }
      }
      if (hit) {
        found.push({ type: 'polygon', id: poly.id });
      }
    }
    for (const lbl of state.labels) {
      if (lbl.hidden && !showHiddenPreview) continue;
      const t = applyTransform(lbl.x, lbl.y, state.transform);
      const s = worldToScreen(t.x, t.y);
      if (rectIntersectsRect(s.sx - 28, s.sy - 14, s.sx + 28, s.sy + 14, minX, minY, maxX, maxY)) {
        found.push({ type: 'label', id: lbl.id });
      }
    }
    for (const elbl of state.edgeLabels ?? []) {
      if (elbl.hidden && !showHiddenPreview) continue;
      const s = worldToScreen(elbl.x, elbl.y);
      const lx = s.sx + (elbl.offset?.dx ?? 0);
      const ly = s.sy + (elbl.offset?.dy ?? 0);
      if (rectIntersectsRect(lx - 22, ly - 12, lx + 22, ly + 12, minX, minY, maxX, maxY)) {
        found.push({ type: 'edgeLabel', id: elbl.id });
      }
    }
    for (const ax of state.axes ?? []) {
      if (ax.hidden && !showHiddenPreview) continue;
      const oS = worldToScreen(ax.originX, ax.originY);
      const xStartS = worldToScreen(ax.originX + ax.xMin * ax.unitX, ax.originY);
      const xEndS = worldToScreen(ax.originX + ax.xMax * ax.unitX, ax.originY);
      const yStartS = worldToScreen(ax.originX, ax.originY + ax.yMin * ax.unitY);
      const yEndS = worldToScreen(ax.originX, ax.originY + ax.yMax * ax.unitY);
      if (
        segmentIntersectsRect(xStartS.sx, oS.sy, xEndS.sx, oS.sy, minX, minY, maxX, maxY) ||
        segmentIntersectsRect(oS.sx, yStartS.sy, oS.sx, yEndS.sy, minX, minY, maxX, maxY)
      ) {
        found.push({ type: 'axes', id: ax.id });
      }
    }
    for (const pl of state.plots ?? []) {
      if (pl.hidden && !showHiddenPreview) continue;
      const ax = pl.axesId ? (state.axes ?? []).find((a) => a.id === pl.axesId) : undefined;
      let hit = false;
      for (const branch of pl.samples) {
        for (let i = 0; i + 1 < branch.length; i++) {
          const w1 = axesMathToWorld(ax, branch[i].x, branch[i].y);
          const w2 = axesMathToWorld(ax, branch[i + 1].x, branch[i + 1].y);
          const s1 = worldToScreen(w1.x, w1.y);
          const s2 = worldToScreen(w2.x, w2.y);
          if (segmentIntersectsRect(s1.sx, s1.sy, s2.sx, s2.sy, minX, minY, maxX, maxY)) {
            hit = true;
            break;
          }
        }
        if (hit) break;
      }
      if (hit) found.push({ type: 'plot', id: pl.id });
    }
    for (const iq of state.inequalities ?? []) {
      if (iq.hidden && !showHiddenPreview) continue;
      const ax =
        (iq.axesId ? (state.axes ?? []).find((a) => a.id === iq.axesId) : undefined) ??
        state.axes?.[0];
      if (!ax) continue;
      const ends = clipLineToBox(iq.a, iq.b, iq.c, ax.xMin, ax.xMax, ax.yMin, ax.yMax);
      if (ends.length < 2) continue;
      const w0 = axesMathToWorld(ax, ends[0].x, ends[0].y);
      const w1 = axesMathToWorld(ax, ends[1].x, ends[1].y);
      const s0 = worldToScreen(w0.x, w0.y);
      const s1 = worldToScreen(w1.x, w1.y);
      if (segmentIntersectsRect(s0.sx, s0.sy, s1.sx, s1.sy, minX, minY, maxX, maxY)) {
        found.push({ type: 'inequality', id: iq.id });
      }
    }
    for (const nl of state.numberLines ?? []) {
      if (nl.hidden && !showHiddenPreview) continue;
      const b = getNumberLineScreenBounds(nl);
      if (rectIntersectsRect(b.minSx, b.minSy, b.maxSx, b.maxSy, minX, minY, maxX, maxY)) {
        found.push({ type: 'number_line', id: nl.id });
      }
    }
    return found;
  };

  const tryStartMultiMoveDrag = (
    e: React.PointerEvent,
    clickedTarget: SelectableTarget
  ): boolean => {
    if (activeTool !== 'select' || e.ctrlKey || e.metaKey) return false;
    if (activeSelectedTargets.length <= 1 || !hasTarget(activeSelectedTargets, clickedTarget)) {
      return false;
    }
    const { sx, sy } = getLocalPointer(e);
    const rawW = screenToWorldRaw(sx, sy);
    const startWx = snapValue(rawW.wx);
    const startWy = snapValue(rawW.wy);

    const movePtIds = new Set<string>();
    const moveLabelIds = new Set<string>();
    const moveAxesIds = new Set<string>();
    const moveNumberLineIds = new Set<string>();

    for (const t of activeSelectedTargets) {
      if (t.type === 'point') movePtIds.add(t.id);
      else if (t.type === 'segment') {
        const seg = state.segments.find((s) => s.id === t.id);
        if (seg) {
          movePtIds.add(seg.from);
          movePtIds.add(seg.to);
        }
      } else if (t.type === 'circle') {
        const circ = state.circles.find((c) => c.id === t.id);
        if (circ) {
          movePtIds.add(circ.centerId);
          if (circ.radiusPointId) movePtIds.add(circ.radiusPointId);
        }
      } else if (t.type === 'polygon') {
        const poly = state.polygons.find((p) => p.id === t.id);
        if (poly) {
          for (const pid of poly.pointIds) movePtIds.add(pid);
        }
      } else if (t.type === 'label') {
        moveLabelIds.add(t.id);
      } else if (t.type === 'axes') {
        moveAxesIds.add(t.id);
      } else if (t.type === 'number_line') {
        moveNumberLineIds.add(t.id);
      }
    }

    const initialPoints = state.points
      .filter((p) => movePtIds.has(p.id) && !p.constraint)
      .map((p) => ({ id: p.id, x: p.x, y: p.y }));
    const initialPoints3D = state.scene3D
      ? state.scene3D.points
          .filter((p) => movePtIds.has(p.id))
          .map((p) => ({ id: p.id, x: p.x, y: p.y, z: p.z }))
      : [];
    const initialLabels = state.labels
      .filter((l) => moveLabelIds.has(l.id))
      .map((l) => ({ id: l.id, x: l.x, y: l.y }));
    const initialAxes = (state.axes ?? [])
      .filter((a) => moveAxesIds.has(a.id))
      .map((a) => ({ id: a.id, originX: a.originX, originY: a.originY }));
    const initialNumberLines = (state.numberLines ?? [])
      .filter((nl) => moveNumberLineIds.has(nl.id))
      .map((nl) => ({ id: nl.id, originX: nl.originX ?? 0, originY: nl.originY ?? 0 }));

    if (
      initialPoints.length === 0 &&
      initialPoints3D.length === 0 &&
      initialLabels.length === 0 &&
      initialAxes.length === 0 &&
      initialNumberLines.length === 0
    ) {
      return false;
    }

    const anchor3D =
      clickedTarget.type === 'point'
        ? state.scene3D?.points.find((p) => p.id === clickedTarget.id)
        : initialPoints3D[0];

    setDragInfo({
      kind: 'multi_move',
      startWx,
      startWy,
      startClientX: e.clientX,
      startClientY: e.clientY,
      anchorZ: anchor3D?.z ?? 0,
      initialPoints,
      initialPoints3D,
      initialLabels,
      initialAxes,
      initialNumberLines,
      moved: false,
    });
    return true;
  };

  const handleDeleteSelection = () => {
    if (activeSelectedTargets.length === 0) return;
    deleteTargetObjects(activeSelectedTargets);
  };
  handleDeleteSelectionRef.current = handleDeleteSelection;

  const nudgeSelectionBy = useCallback(
    (dxWorld: number, dyWorld: number) => {
      if (activeSelectedTargets.length === 0) return;
      if (dxWorld === 0 && dyWorld === 0) return;

      const movePtIds = new Set<string>();
      const moveLabelIds = new Set<string>();
      const moveAxesIds = new Set<string>();
      const moveNumberLineIds = new Set<string>();

      for (const t of activeSelectedTargets) {
        if (t.type === 'point') movePtIds.add(t.id);
        else if (t.type === 'segment') {
          const seg = state.segments.find((s) => s.id === t.id);
          if (seg) {
            movePtIds.add(seg.from);
            movePtIds.add(seg.to);
          }
        } else if (t.type === 'circle') {
          const circ = state.circles.find((c) => c.id === t.id);
          if (circ) {
            movePtIds.add(circ.centerId);
            if (circ.radiusPointId) movePtIds.add(circ.radiusPointId);
          }
        } else if (t.type === 'polygon') {
          const poly = state.polygons.find((p) => p.id === t.id);
          if (poly) {
            for (const pid of poly.pointIds) movePtIds.add(pid);
          }
        } else if (t.type === 'label') {
          moveLabelIds.add(t.id);
        } else if (t.type === 'axes') {
          moveAxesIds.add(t.id);
        } else if (t.type === 'number_line') {
          moveNumberLineIds.add(t.id);
        }
      }

      const dx = round2(dxWorld);
      const dy = round2(dyWorld);

      if (is3DMode && state.scene3D) {
        const ids3D = new Set(
          state.scene3D.points.filter((p) => movePtIds.has(p.id)).map((p) => p.id)
        );
        if (ids3D.size === 0 && moveLabelIds.size === 0 && moveNumberLineIds.size === 0) return;

        // Nudge in projected plane: shift x/y of 3D points (keep z)
        const nextPoints3D = state.scene3D.points.map((p) =>
          ids3D.has(p.id) ? { ...p, x: round2(p.x + dx), y: round2(p.y + dy) } : p
        );
        const next3D = {
          ...state.scene3D,
          points: nextPoints3D,
          faces: inferFacesFrom3D(nextPoints3D, state.scene3D.edges),
        };
        const baseAfter = {
          ...state,
          labels: state.labels.map((l) =>
            moveLabelIds.has(l.id) ? { ...l, x: round2(l.x + dx), y: round2(l.y + dy) } : l
          ),
          numberLines: (state.numberLines ?? []).map((nl) =>
            moveNumberLineIds.has(nl.id)
              ? { ...nl, originX: round2((nl.originX ?? 0) + dx), originY: round2((nl.originY ?? 0) + dy) }
              : nl
          ),
        };
        onChangeState(project3DSceneTo2DState(next3D, baseAfter), true);
        return;
      }

      const freePts = state.points.filter((p) => movePtIds.has(p.id) && !p.constraint);
      if (
        freePts.length === 0 &&
        moveLabelIds.size === 0 &&
        moveAxesIds.size === 0 &&
        moveNumberLineIds.size === 0
      ) {
        return;
      }

      // Account for active 2D transform so arrow keys match on-screen direction
      const baseOrigin = inverseTransform(0, 0, state.transform);
      const baseDelta = inverseTransform(dx, dy, state.transform);
      const bdx = round2(baseDelta.x - baseOrigin.x);
      const bdy = round2(baseDelta.y - baseOrigin.y);

      onChangeState(
        recomputeConstraints({
          ...state,
          points: state.points.map((p) =>
            movePtIds.has(p.id) && !p.constraint
              ? { ...p, x: round2(p.x + bdx), y: round2(p.y + bdy) }
              : p
          ),
          labels: state.labels.map((l) =>
            moveLabelIds.has(l.id) ? { ...l, x: round2(l.x + bdx), y: round2(l.y + bdy) } : l
          ),
          axes: (state.axes ?? []).map((ax) =>
            moveAxesIds.has(ax.id)
              ? {
                  ...ax,
                  originX: round2(ax.originX + dx),
                  originY: round2(ax.originY + dy),
                }
              : ax
          ),
          numberLines: (state.numberLines ?? []).map((nl) =>
            moveNumberLineIds.has(nl.id)
              ? {
                  ...nl,
                  originX: round2((nl.originX ?? 0) + dx),
                  originY: round2((nl.originY ?? 0) + dy),
                }
              : nl
          ),
        }),
        true
      );
    },
    [activeSelectedTargets, is3DMode, onChangeState, state]
  );

  // Arrow keys: nudge selected objects (must be after nudgeSelectionBy is defined)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';
      if (inInput) return;
      if (activeSelectedTargets.length === 0) return;
      if (
        e.key !== 'ArrowLeft' &&
        e.key !== 'ArrowRight' &&
        e.key !== 'ArrowUp' &&
        e.key !== 'ArrowDown'
      ) {
        return;
      }
      e.preventDefault();
      let step = snapStep > 0 ? snapStep : 0.25;
      if (e.shiftKey) step = Math.max(0.05, step / 2);
      if (e.ctrlKey || e.metaKey) step = step * 4;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = step; // world Y-up
      else if (e.key === 'ArrowDown') dy = -step;
      nudgeSelectionBy(dx, dy);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSelectedTargets.length, nudgeSelectionBy, snapStep]);



  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 0) {
      closeEditPanels();
    } else {
      setContextMenu(null);
    }
    pendingLeftClickRef.current = null;
    lastDragMovedRef.current = false;
    handledLeftClickOnUpRef.current = false;
    const { sx, sy } = getLocalPointer(e);
    const rawW = screenToWorldRaw(sx, sy);
    const wx = snapValue(rawW.wx);
    const wy = snapValue(rawW.wy);

    // Middle click or Pan mode or Space+Drag -> Pan (clean left-click on object still selects & opens edit panels)
    if (e.button === 1 || activeTool === 'pan' || spacePressed) {
      if (activeTool === 'pan' && e.button === 0 && !spacePressed) {
        const hitTarget = findTargetAtScreen(sx, sy);
        if (hitTarget) {
          beginLeftClickCandidate(hitTarget, e.clientX, e.clientY);
        }
      }
      captureSvgPointer(e.pointerId);
      setDragInfo({
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        moved: false,
      });
      return;
    }

    if (e.button !== 0) return;

    // Allow Ctrl/Cmd + double-click to locate TikZ code without accidentally triggering drawing tools
    if ((e.ctrlKey || e.metaKey) && !canSelectDirectly) {
      const ctrlHit = findTargetAtScreen(sx, sy);
      if (ctrlHit) return;
    }

    const hitPt = findPointAtScreen(sx, sy);
    const hitSeg = findSegmentAtScreen(sx, sy);
    const hitCirc = findCircleAtScreen(sx, sy);

    const makePoint2D = (
      x: number,
      y: number,
      accPoints: TikzPoint[],
      constraint?: TikzPoint['constraint'],
      color = '#0f172a'
    ): TikzPoint => ({
      id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      name: getNextPointName(accPoints),
      x: round2(x),
      y: round2(y),
      labelPos: 'above',
      color,
      constraint,
    });

    const add3DPointAndProject = (
      p3: { x: number; y: number; z: number },
      baseState = state,
      extraEdges: Tikz3DEdge[] = []
    ) => {
      if (!baseState.scene3D) return baseState;
      const pt3D: Tikz3DPoint = {
        id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        name: getNextPointName(baseState.points),
        x: p3.x,
        y: p3.y,
        z: p3.z,
        labelPos: 'above',
        color: '#0f172a',
      };
      const nextPts3D = [...baseState.scene3D.points, pt3D];
      const nextEdges3D = [...baseState.scene3D.edges, ...extraEdges];
      const next3D = {
        ...baseState.scene3D,
        points: nextPts3D,
        edges: nextEdges3D,
        faces: inferFacesFrom3D(nextPts3D, nextEdges3D),
      };
      return { projected: project3DSceneTo2DState(next3D, baseState), newPointId: pt3D.id };
    };

    if (activeTool === 'point') {
      if (!hitPt) {
        const { nextState, newPoint } = createPointAt(wx, wy);
        onChangeState(nextState);
        onSelectTarget({ type: 'point', id: newPoint.id });
      } else {
        captureSvgPointer(e.pointerId);
        onSelectTarget({ type: 'point', id: hitPt.id });
        beginLeftClickCandidate({ type: 'point', id: hitPt.id }, e.clientX, e.clientY);
      }
      return;
    }

    if (activeTool === 'point_on_object') {
      if (hitPt) {
        captureSvgPointer(e.pointerId);
        onSelectTarget({ type: 'point', id: hitPt.id });
        beginLeftClickCandidate({ type: 'point', id: hitPt.id }, e.clientX, e.clientY);
        return;
      }
      const snapped = snapToObjectAtScreen(sx, sy);
      if (!snapped) {
        showTempNotice('Hãy nhấp vào đoạn thẳng, đường thẳng, tia, đường tròn, đồ thị hoặc trục Oxy');
        return;
      }
      if (is3DMode && state.scene3D && snapped.constraint.kind === 'on_segment') {
        const seg = state.segments.find((s) => s.id === snapped.segId3D);
        const p1 = seg ? state.scene3D.points.find((p) => p.id === seg.from) : undefined;
        const p2 = seg ? state.scene3D.points.find((p) => p.id === seg.to) : undefined;
        if (p1 && p2) {
          const t = snapped.constraint.t;
          const res = add3DPointAndProject({
            x: round2(p1.x + t * (p2.x - p1.x)),
            y: round2(p1.y + t * (p2.y - p1.y)),
            z: round2(p1.z + t * (p2.z - p1.z)),
          });
          if ('projected' in res) {
            onChangeState(res.projected);
            onSelectTarget({ type: 'point', id: res.newPointId });
          }
          return;
        }
      }
      const attachedPt = makePoint2D(
        snapped.baseX,
        snapped.baseY,
        state.points,
        snapped.constraint,
        '#0284c7'
      );
      onChangeState(
        recomputeConstraints({
          ...state,
          points: [...state.points, attachedPt],
        })
      );
      onSelectTarget({ type: 'point', id: attachedPt.id });
      return;
    }

    if (activeTool === 'plot_point_perp') {
      if (is3DMode) {
        showTempNotice('Công cụ lấy điểm trên đồ thị chỉ áp dụng trong mặt phẳng Oxy (2D)');
        return;
      }
      const hitPlot = findPlotAtScreen(sx, sy);
      if (hitPlot) {
        const ax = hitPlot.axesId
          ? (state.axes ?? []).find((a) => a.id === hitPlot.axesId)
          : state.axes?.[0];
        const proj = projectPointOntoPlot(hitPlot, ax, rawW.wx, rawW.wy);
        if (proj) {
          const res = addPointOnPlotWithAxesPerp(state, hitPlot, proj.mathX);
          if (res) {
            onChangeState(res.state, true);
            onSelectTarget({ type: 'point', id: res.pointId });
            return;
          }
        }
      }
      if (hitPt) {
        const res = addAxesPerpendicularsForPoint(state, hitPt.id, undefined, true);
        onChangeState(res.state, true);
        onSelectTarget({ type: 'point', id: hitPt.id });
        return;
      }
      showTempNotice(
        (state.plots?.length ?? 0) === 0
          ? 'Chưa có đồ thị hàm số — hãy vẽ đồ thị (phím F) hoặc nhấp vào 1 điểm có sẵn để chiếu vuông góc lên 2 trục'
          : 'Hãy rê chuột và nhấp lên đường đồ thị (hoặc 1 điểm có sẵn) để lấy điểm và hạ vuông góc lên Ox, Oy'
      );
      return;
    }

    if (activeTool === 'midpoint') {
      if (!hitPt && hitSeg && draftPointIds.length === 0) {
        if (is3DMode && state.scene3D) {
          const p1 = state.scene3D.points.find((p) => p.id === hitSeg.from);
          const p2 = state.scene3D.points.find((p) => p.id === hitSeg.to);
          if (p1 && p2) {
            const res = add3DPointAndProject(midpoint3D(p1, p2));
            if ('projected' in res) {
              onChangeState(res.projected);
              onSelectTarget({ type: 'point', id: res.newPointId });
            }
          }
          return;
        }
        const a = state.points.find((p) => p.id === hitSeg.from);
        const b = state.points.find((p) => p.id === hitSeg.to);
        if (a && b) {
          const m = midpoint2D(a, b);
          const midPt = makePoint2D(m.x, m.y, state.points, {
            kind: 'midpoint',
            aId: a.id,
            bId: b.id,
          });
          onChangeState({ ...state, points: [...state.points, midPt] });
          onSelectTarget({ type: 'point', id: midPt.id });
        }
        return;
      }

      let workingState = state;
      let targetPointId: string;
      if (hitPt) {
        targetPointId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        targetPointId = res.newPoint.id;
      }
      if (draftPointIds.length === 0) {
        if (workingState !== state) onChangeState(workingState);
        setDraftPointIds([targetPointId]);
      } else {
        const aId = draftPointIds[0];
        if (aId !== targetPointId) {
          if (is3DMode && workingState.scene3D) {
            const p1 = workingState.scene3D.points.find((p) => p.id === aId);
            const p2 = workingState.scene3D.points.find((p) => p.id === targetPointId);
            if (p1 && p2) {
              const res = add3DPointAndProject(midpoint3D(p1, p2), workingState);
              if ('projected' in res) {
                onChangeState(res.projected);
                onSelectTarget({ type: 'point', id: res.newPointId });
              }
            }
          } else {
            const a = workingState.points.find((p) => p.id === aId);
            const b = workingState.points.find((p) => p.id === targetPointId);
            if (a && b) {
              const m = midpoint2D(a, b);
              const midPt = makePoint2D(m.x, m.y, workingState.points, {
                kind: 'midpoint',
                aId: a.id,
                bId: b.id,
              });
              onChangeState({ ...workingState, points: [...workingState.points, midPt] });
              onSelectTarget({ type: 'point', id: midPt.id });
            }
          }
        }
        setDraftPointIds([]);
      }
      return;
    }

    if (activeTool === 'intersect') {
      const picked = hitSeg
        ? ({ type: 'segment', id: hitSeg.id } as const)
        : hitCirc
        ? ({ type: 'circle', id: hitCirc.id } as const)
        : null;
      if (!picked) return;
      if (!draftObject) {
        setDraftObject(picked);
        return;
      }
      if (draftObject.type === picked.type && draftObject.id === picked.id) {
        return;
      }

      if (draftObject.type === 'segment' && picked.type === 'segment') {
        const s1 = state.segments.find((s) => s.id === draftObject.id);
        const s2 = state.segments.find((s) => s.id === picked.id);
        if (s1 && s2) {
          if (is3DMode && state.scene3D) {
            const a1 = state.scene3D.points.find((p) => p.id === s1.from);
            const a2 = state.scene3D.points.find((p) => p.id === s1.to);
            const b1 = state.scene3D.points.find((p) => p.id === s2.from);
            const b2 = state.scene3D.points.find((p) => p.id === s2.to);
            if (a1 && a2 && b1 && b2) {
              const inter = lineLineIntersection3D(a1, a2, b1, b2);
              if (!inter) {
                showTempNotice('Hai đường thẳng chéo nhau hoặc song song trong 3D');
              } else {
                const res = add3DPointAndProject(inter);
                if ('projected' in res) {
                  onChangeState(res.projected);
                  onSelectTarget({ type: 'point', id: res.newPointId });
                }
              }
            }
          } else {
            const a1 = state.points.find((p) => p.id === s1.from);
            const a2 = state.points.find((p) => p.id === s1.to);
            const b1 = state.points.find((p) => p.id === s2.from);
            const b2 = state.points.find((p) => p.id === s2.to);
            if (a1 && a2 && b1 && b2) {
              const inter = lineLineIntersection(a1, a2, b1, b2);
              if (!inter) {
                showTempNotice('Hai đường thẳng song song hoặc trùng nhau');
              } else {
                const pt = makePoint2D(inter.x, inter.y, state.points, {
                  kind: 'intersect_lines',
                  a1Id: a1.id,
                  a2Id: a2.id,
                  b1Id: b1.id,
                  b2Id: b2.id,
                });
                onChangeState({ ...state, points: [...state.points, pt] });
                onSelectTarget({ type: 'point', id: pt.id });
              }
            }
          }
        }
      } else if (
        (draftObject.type === 'segment' && picked.type === 'circle') ||
        (draftObject.type === 'circle' && picked.type === 'segment')
      ) {
        const segId = draftObject.type === 'segment' ? draftObject.id : picked.id;
        const circId = draftObject.type === 'circle' ? draftObject.id : picked.id;
        const seg = state.segments.find((s) => s.id === segId);
        const circ = state.circles.find((c) => c.id === circId);
        if (seg && circ) {
          const ptMap = new Map(state.points.map((p) => [p.id, p]));
          const a = ptMap.get(seg.from);
          const b = ptMap.get(seg.to);
          const ctr = ptMap.get(circ.centerId);
          if (a && b && ctr) {
            const r = getCircleRadius(circ, ptMap);
            const hits = lineCircleIntersections(a, b, ctr, r);
            if (hits.length === 0) {
              showTempNotice('Đường thẳng không cắt đường tròn');
            } else {
              const acc = [...state.points];
              const created: TikzPoint[] = [];
              hits.forEach((h, idx) => {
                const np = makePoint2D(h.x, h.y, acc, {
                  kind: 'intersect_line_circle',
                  aId: a.id,
                  bId: b.id,
                  circleId: circ.id,
                  rootIndex: idx === 0 ? 0 : 1,
                });
                acc.push(np);
                created.push(np);
              });
              onChangeState({ ...state, points: acc });
              if (created[0]) onSelectTarget({ type: 'point', id: created[0].id });
            }
          }
        }
      } else if (draftObject.type === 'circle' && picked.type === 'circle') {
        const c1 = state.circles.find((c) => c.id === draftObject.id);
        const c2 = state.circles.find((c) => c.id === picked.id);
        if (c1 && c2) {
          const ptMap = new Map(state.points.map((p) => [p.id, p]));
          const p1 = ptMap.get(c1.centerId);
          const p2 = ptMap.get(c2.centerId);
          if (p1 && p2) {
            const r1 = getCircleRadius(c1, ptMap);
            const r2 = getCircleRadius(c2, ptMap);
            const hits = circleCircleIntersections(p1, r1, p2, r2);
            if (hits.length === 0) {
              showTempNotice('Hai đường tròn không cắt nhau');
            } else {
              const acc = [...state.points];
              const created: TikzPoint[] = [];
              hits.forEach((h, idx) => {
                const np = makePoint2D(h.x, h.y, acc, {
                  kind: 'intersect_circles',
                  c1Id: c1.id,
                  c2Id: c2.id,
                  rootIndex: idx === 0 ? 0 : 1,
                });
                acc.push(np);
                created.push(np);
              });
              onChangeState({ ...state, points: acc });
              if (created[0]) onSelectTarget({ type: 'point', id: created[0].id });
            }
          }
        }
      }
      setDraftObject(null);
      return;
    }

    if (
      activeTool === 'segment_solid' ||
      activeTool === 'segment_dashed' ||
      activeTool === 'line' ||
      activeTool === 'ray' ||
      activeTool === 'vector'
    ) {
      let workingState = state;
      let targetPointId: string;

      if (hitPt) {
        targetPointId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        targetPointId = res.newPoint.id;
      }

      if (draftPointIds.length === 0) {
        if (workingState !== state) onChangeState(workingState);
        setDraftPointIds([targetPointId]);
      } else {
        const fromId = draftPointIds[0];
        if (fromId !== targetPointId) {
          if (is3DMode && workingState.scene3D) {
            const exists = workingState.scene3D.edges.some(
              (ed) =>
                (ed.from === fromId && ed.to === targetPointId) ||
                (ed.from === targetPointId && ed.to === fromId)
            );
            if (!exists) {
              const newEdgeId = `e_${Date.now()}`;
              const newEdge: Tikz3DEdge = {
                id: newEdgeId,
                from: fromId,
                to: targetPointId,
                visibilityMode: activeTool === 'segment_dashed' ? 'dashed' : 'auto',
                color:
                  activeTool === 'segment_dashed'
                    ? '#dc2626'
                    : activeTool === 'vector'
                    ? '#2563eb'
                    : '#0f172a',
                arrow: activeTool === 'vector' ? '->' : 'none',
                thickness: 'thick',
                kind:
                  activeTool === 'line'
                    ? 'line'
                    : activeTool === 'ray'
                      ? 'ray'
                      : 'segment',
              };
              const nextEdges3D = [...workingState.scene3D.edges, newEdge];
              const next3D = {
                ...workingState.scene3D,
                edges: nextEdges3D,
                faces: inferFacesFrom3D(workingState.scene3D.points, nextEdges3D),
              };
              const projected = project3DSceneTo2DState(next3D, workingState);
              onChangeState(projected);
              onSelectTarget({ type: 'segment', id: `seg3d_${newEdgeId}` });
            } else if (workingState !== state) {
              onChangeState(workingState);
            }
          } else {
            const newSegId = `seg_${Date.now()}`;
            const kind =
              activeTool === 'line'
                ? 'line'
                : activeTool === 'ray'
                ? 'ray'
                : 'segment';
            onChangeState({
              ...workingState,
              segments: [
                ...workingState.segments,
                {
                  id: newSegId,
                  from: fromId,
                  to: targetPointId,
                  style: activeTool === 'segment_dashed' ? 'dashed' : 'solid',
                  color:
                    activeTool === 'segment_dashed'
                      ? '#dc2626'
                      : activeTool === 'vector' || activeTool === 'line' || activeTool === 'ray'
                      ? '#2563eb'
                      : '#0f172a',
                  arrow: activeTool === 'vector' ? '->' : 'none',
                  thickness: 'thick',
                  kind,
                },
              ],
            });
            onSelectTarget({ type: 'segment', id: newSegId });
          }
        }
        setDraftPointIds([]);
      }
      return;
    }

    if (activeTool === 'circle') {
      let workingState = state;
      if (!circleCenterId) {
        let centerId: string;
        if (hitPt) {
          centerId = hitPt.id;
        } else {
          const res = createPointAt(wx, wy, workingState);
          workingState = res.nextState;
          centerId = res.newPoint.id;
        }
        if (workingState !== state) onChangeState(workingState);
        setCircleCenterId(centerId);
      } else {
        const centerPt = displayedPointsMap.get(circleCenterId) ?? workingState.points.find((p) => p.id === circleCenterId);
        if (centerPt) {
          const r = round2(Math.max(0.2, distance(centerPt.x, centerPt.y, hitPt ? hitPt.x : wx, hitPt ? hitPt.y : wy)));
          const newCircleId = `circ_${Date.now()}`;
          onChangeState({
            ...workingState,
            circles: [
              ...workingState.circles,
              {
                id: newCircleId,
                centerId: circleCenterId,
                radiusPointId: hitPt && hitPt.id !== circleCenterId ? hitPt.id : undefined,
                radiusValue: r,
                style: 'solid',
                color: '#2563eb',
              },
            ],
          });
          onSelectTarget({ type: 'circle', id: newCircleId });
        }
        setCircleCenterId(null);
      }
      return;
    }

    if (activeTool === 'circle_compass') {
      let workingState = state;
      let centerId: string;
      if (hitPt) {
        centerId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        centerId = res.newPoint.id;
      }
      if (workingState !== state) onChangeState(workingState);
      setPendingCompassCenterId(centerId);
      setPendingCompassRadius('2');
      return;
    }

    if (activeTool === 'polygon') {
      let workingState = state;
      let ptId: string;
      if (hitPt) {
        ptId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        ptId = res.newPoint.id;
      }

      // Close polygon if clicking back on first point with >= 3 vertices
      if (draftPointIds.length >= 3 && ptId === draftPointIds[0]) {
        const newPolyId = `poly_${Date.now()}`;
        onChangeState({
          ...workingState,
          polygons: [
            ...workingState.polygons,
            {
              id: newPolyId,
              pointIds: draftPointIds,
              fillColor: '#2563eb',
              opacity: 0.16,
            },
          ],
        });
        setDraftPointIds([]);
        onSelectTarget({ type: 'polygon', id: newPolyId });
        return;
      }

      if (!draftPointIds.includes(ptId)) {
        if (workingState !== state) onChangeState(workingState);
        setDraftPointIds([...draftPointIds, ptId]);
      }
      return;
    }

    if (activeTool === 'regular_polygon') {
      let workingState = state;
      let ptId: string;
      if (hitPt) {
        ptId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        ptId = res.newPoint.id;
      }
      if (draftPointIds.length === 0) {
        if (workingState !== state) onChangeState(workingState);
        setDraftPointIds([ptId]);
      } else if (draftPointIds[0] !== ptId) {
        if (workingState !== state) onChangeState(workingState);
        setPendingRegPoly({ p1Id: draftPointIds[0], p2Id: ptId });
        setDraftPointIds([]);
      }
      return;
    }

    if (isBasicShape2DTool(activeTool)) {
      const commitClosedShape = (
        baseState: TikzSceneState,
        orderedIds: string[],
        rightAnglePics: { p1Id: string; vertexId: string; p3Id: string }[] = []
      ) => {
        const ptById = new Map(baseState.points.map((p) => [p.id, p]));
        const coords = orderedIds
          .map((id) => ptById.get(id))
          .filter((p): p is TikzPoint => Boolean(p));
        const cx =
          coords.length > 0
            ? coords.reduce((sum, p) => sum + p.x, 0) / coords.length
            : 0;
        const cy =
          coords.length > 0
            ? coords.reduce((sum, p) => sum + p.y, 0) / coords.length
            : 0;
        const existingIdSet = new Set(state.points.map((p) => p.id));
        const styledPoints = baseState.points.map((p) => {
          if (existingIdSet.has(p.id) || !orderedIds.includes(p.id)) return p;
          const pos = directionFromDelta(p.x - cx, -(p.y - cy));
          return { ...p, labelPos: pos };
        });

        const nextSegments = [...baseState.segments];
        const ts = Date.now();
        for (let i = 0; i < orderedIds.length; i++) {
          const from = orderedIds[i];
          const to = orderedIds[(i + 1) % orderedIds.length];
          const exists = nextSegments.some(
            (seg) =>
              (seg.from === from && seg.to === to) ||
              (seg.from === to && seg.to === from)
          );
          if (!exists) {
            nextSegments.push({
              id: `seg_${ts}_${i}`,
              from,
              to,
              style: 'solid',
              color: '#0f172a',
              arrow: 'none',
              thickness: 'thick',
            });
          }
        }

        const nextPics = [...(baseState.pics ?? [])];
        rightAnglePics.forEach((ra, idx) => {
          nextPics.push({
            id: `pic_${ts}_${idx}`,
            kind: 'right_angle',
            p1Id: ra.p1Id,
            vertexId: ra.vertexId,
            p3Id: ra.p3Id,
            radius: 0.3,
            label: '$90^{\\circ}$',
            color: '#0f172a',
          });
        });

        const newPolyId = `poly_${ts}`;
        onChangeState(
          {
            ...baseState,
            points: styledPoints,
            segments: nextSegments,
            pics: nextPics,
            polygons: [
              ...baseState.polygons,
              {
                id: newPolyId,
                pointIds: orderedIds,
                fillColor: '#2563eb',
                opacity: 0.1,
              },
            ],
          },
          true
        );
        setDraftPointIds([]);
        onSelectTarget({ type: 'polygon', id: newPolyId });
      };

      const ensureClickPoint = (baseState: TikzSceneState) => {
        if (hitPt) return { nextState: baseState, pt: hitPt };
        const res = createPointAt(wx, wy, baseState);
        return { nextState: res.nextState, pt: res.newPoint };
      };

      // Step 1: pick first vertex A
      if (draftPointIds.length === 0) {
        const { nextState, pt } = ensureClickPoint(state);
        if (nextState !== state) onChangeState(nextState, false);
        setDraftPointIds([pt.id]);
        return;
      }

      const ptA = state.points.find((p) => p.id === draftPointIds[0]);
      if (!ptA) {
        setDraftPointIds([]);
        return;
      }

      // Step 2: pick second vertex B (complete 2-click shapes: equilateral triangle, square)
      if (draftPointIds.length === 1) {
        const { nextState: sWithB, pt: ptB } = ensureClickPoint(state);
        if (ptB.id === ptA.id || distance(ptA.x, ptA.y, ptB.x, ptB.y) < 0.08) {
          setToolNotice('Đỉnh thứ hai phải khác đỉnh đầu tiên');
          return;
        }
        if (activeTool === 'tri_equilateral') {
          const cCoord = computeEquilateralTriangleThirdPoint(ptA, ptB);
          const ptC = makePoint2D(cCoord.x, cCoord.y, sWithB.points, {
            kind: 'rotate_point',
            pId: ptB.id,
            centerId: ptA.id,
            angleDeg: 60,
          });
          commitClosedShape(
            { ...sWithB, points: [...sWithB.points, ptC] },
            [ptA.id, ptB.id, ptC.id]
          );
          return;
        }
        if (activeTool === 'quad_square') {
          const { d: dCoord } = computeSquarePoints(ptA, ptB);
          const ptD = makePoint2D(dCoord.x, dCoord.y, sWithB.points, {
            kind: 'rotate_point',
            pId: ptB.id,
            centerId: ptA.id,
            angleDeg: 90,
          });
          const withD = [...sWithB.points, ptD];
          const cCoord = translatePointByVector(ptD, ptA, ptB);
          const ptC = makePoint2D(cCoord.x, cCoord.y, withD, {
            kind: 'translate_vector',
            pId: ptD.id,
            fromId: ptA.id,
            toId: ptB.id,
          });
          commitClosedShape(
            { ...sWithB, points: [...withD, ptC] },
            [ptA.id, ptB.id, ptC.id, ptD.id]
          );
          return;
        }
        if (sWithB !== state) onChangeState(sWithB, false);
        setDraftPointIds([ptA.id, ptB.id]);
        return;
      }

      const ptB = state.points.find((p) => p.id === draftPointIds[1]);
      if (!ptB) {
        setDraftPointIds([]);
        return;
      }

      // Step 3: third click (complete tri_general, tri_right, tri_isosceles, quad_parallelogram, quad_rectangle, quad_isosceles_trapezoid; or pick C for 4-click quads)
      if (draftPointIds.length === 2) {
        if (activeTool === 'tri_right') {
          const { c: cCoord, signedHeight } = computeRightTriangleThirdPoint(
            ptA,
            ptB,
            { x: wx, y: wy },
            snapStep
          );
          const ptC = makePoint2D(cCoord.x, cCoord.y, state.points, {
            kind: 'perp_offset',
            baseId: ptA.id,
            refAId: ptA.id,
            refBId: ptB.id,
            length: signedHeight,
          });
          commitClosedShape(
            { ...state, points: [...state.points, ptC] },
            [ptA.id, ptB.id, ptC.id],
            [{ p1Id: ptB.id, vertexId: ptA.id, p3Id: ptC.id }]
          );
          return;
        }

        if (activeTool === 'tri_isosceles') {
          const { c: cCoord, signedHeight } = computeIsoscelesTriangleApex(
            ptA,
            ptB,
            { x: wx, y: wy },
            snapStep
          );
          const ptC = makePoint2D(cCoord.x, cCoord.y, state.points, {
            kind: 'isosceles_apex',
            aId: ptA.id,
            bId: ptB.id,
            height: signedHeight,
          });
          commitClosedShape(
            { ...state, points: [...state.points, ptC] },
            [ptA.id, ptB.id, ptC.id]
          );
          return;
        }

        if (activeTool === 'quad_rectangle') {
          const { d: dCoord, signedHeight } = computeRectanglePoints(
            ptA,
            ptB,
            { x: wx, y: wy },
            snapStep
          );
          const ptD = makePoint2D(dCoord.x, dCoord.y, state.points, {
            kind: 'perp_offset',
            baseId: ptA.id,
            refAId: ptA.id,
            refBId: ptB.id,
            length: signedHeight,
          });
          const withD = [...state.points, ptD];
          const cCoord = translatePointByVector(ptB, ptA, ptD);
          const ptC = makePoint2D(cCoord.x, cCoord.y, withD, {
            kind: 'translate_vector',
            pId: ptB.id,
            fromId: ptA.id,
            toId: ptD.id,
          });
          commitClosedShape(
            { ...state, points: [...withD, ptC] },
            [ptA.id, ptB.id, ptC.id, ptD.id]
          );
          return;
        }

        // Click 3 places point C (tri_general, quad_parallelogram, quad_isosceles_trapezoid, quad_general, quad_trapezoid)
        const { nextState: sWithC, pt: ptC } = ensureClickPoint(state);
        if (ptC.id === ptA.id || ptC.id === ptB.id) {
          setToolNotice('Đỉnh thứ 3 phải khác A và B');
          return;
        }
        const perpH = Math.abs(signedPerpDistanceFromLine(ptC, ptA, ptB).h);
        if (perpH < 0.12) {
          setToolNotice('Đỉnh thứ 3 không được thẳng hàng với cạnh AB');
          return;
        }

        if (activeTool === 'tri_general') {
          commitClosedShape(sWithC, [ptA.id, ptB.id, ptC.id]);
          return;
        }

        if (activeTool === 'quad_parallelogram') {
          const dCoord = computeParallelogramFourthPoint(ptA, ptB, ptC);
          const ptD = makePoint2D(dCoord.x, dCoord.y, sWithC.points, {
            kind: 'translate_vector',
            pId: ptA.id,
            fromId: ptB.id,
            toId: ptC.id,
          });
          commitClosedShape(
            { ...sWithC, points: [...sWithC.points, ptD] },
            [ptA.id, ptB.id, ptC.id, ptD.id]
          );
          return;
        }

        if (activeTool === 'quad_isosceles_trapezoid') {
          const { d: dCoord, flipOrder } = computeIsoscelesTrapezoidFourthPoint(ptA, ptB, ptC);
          if (distance(ptC.x, ptC.y, dCoord.x, dCoord.y) < 0.15) {
            setToolNotice('Chọn đỉnh C lệch khỏi trục đối xứng AB để tạo hình thang cân');
            return;
          }
          const ptD = makePoint2D(dCoord.x, dCoord.y, sWithC.points, {
            kind: 'reflect_perp_bisector',
            pId: ptC.id,
            aId: ptA.id,
            bId: ptB.id,
          });
          const orderedIds = flipOrder
            ? [ptA.id, ptB.id, ptD.id, ptC.id]
            : [ptA.id, ptB.id, ptC.id, ptD.id];
          commitClosedShape(
            { ...sWithC, points: [...sWithC.points, ptD] },
            orderedIds
          );
          return;
        }

        if (sWithC !== state) onChangeState(sWithC, false);
        setDraftPointIds([ptA.id, ptB.id, ptC.id]);
        return;
      }

      // Step 4: quad_general and quad_trapezoid
      const ptC = state.points.find((p) => p.id === draftPointIds[2]);
      if (!ptC) {
        setDraftPointIds([]);
        return;
      }

      if (activeTool === 'quad_trapezoid') {
        const { d: dCoord, signedOffset, flipOrder } = computeTrapezoidFourthPoint(
          ptA,
          ptB,
          ptC,
          { x: wx, y: wy },
          snapStep
        );
        const ptD = makePoint2D(dCoord.x, dCoord.y, state.points, {
          kind: 'parallel_offset',
          baseId: ptC.id,
          refAId: ptA.id,
          refBId: ptB.id,
          length: signedOffset,
        });
        const orderedIds = flipOrder
          ? [ptA.id, ptB.id, ptD.id, ptC.id]
          : [ptA.id, ptB.id, ptC.id, ptD.id];
        commitClosedShape(
          { ...state, points: [...state.points, ptD] },
          orderedIds
        );
        return;
      }

      if (activeTool === 'quad_general') {
        const { nextState: sWithD, pt: ptD } = ensureClickPoint(state);
        if (draftPointIds.includes(ptD.id)) {
          setToolNotice('Đỉnh thứ 4 phải khác 3 đỉnh đã chọn');
          return;
        }
        commitClosedShape(sWithD, [ptA.id, ptB.id, ptC.id, ptD.id]);
        return;
      }
      return;
    }

    if (activeTool === 'perpendicular' || activeTool === 'parallel') {
      const executeSegAndPoint = (
        segId: string,
        ptId: string,
        workingState: TikzSceneState
      ) => {
        const seg = workingState.segments.find((s) => s.id === segId);
        if (!seg) return;
        if (is3DMode && workingState.scene3D) {
          const p3 = workingState.scene3D.points.find((p) => p.id === ptId);
          const a3 = workingState.scene3D.points.find((p) => p.id === seg.from);
          const b3 = workingState.scene3D.points.find((p) => p.id === seg.to);
          if (!p3 || !a3 || !b3) return;
          const target3 =
            activeTool === 'perpendicular'
              ? footOfPerpendicular3D(p3, a3, b3)
              : parallelPoint3D(p3, a3, b3);
          const newPtId = `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
          const newPt3D: Tikz3DPoint = {
            id: newPtId,
            name: getNextPointName(workingState.points),
            x: target3.x,
            y: target3.y,
            z: target3.z,
            labelPos: 'above',
            color: '#0f172a',
          };
          const newEdge: Tikz3DEdge = {
            id: `e_${Date.now()}`,
            from: p3.id,
            to: newPtId,
            visibilityMode: activeTool === 'perpendicular' ? 'dashed' : 'auto',
            color: '#2563eb',
            arrow: 'none',
            thickness: 'thick',
          };
          const nextPts3D = [...workingState.scene3D.points, newPt3D];
          const nextEdges3D = [...workingState.scene3D.edges, newEdge];
          const next3D = {
            ...workingState.scene3D,
            points: nextPts3D,
            edges: nextEdges3D,
            faces: inferFacesFrom3D(nextPts3D, nextEdges3D),
          };
          onChangeState(project3DSceneTo2DState(next3D, workingState));
          onSelectTarget({ type: 'point', id: newPtId });
          return;
        }

        const p = workingState.points.find((pt) => pt.id === ptId);
        const a = workingState.points.find((pt) => pt.id === seg.from);
        const b = workingState.points.find((pt) => pt.id === seg.to);
        if (!p || !a || !b) return;

        if (activeTool === 'perpendicular') {
          const foot = footOfPerpendicular(p, a, b);
          const dFoot = distance(p.x, p.y, foot.x, foot.y);
          if (dFoot > 0.08) {
            const hPt = makePoint2D(foot.x, foot.y, workingState.points, {
              kind: 'perp_foot',
              pId: p.id,
              aId: a.id,
              bId: b.id,
            });
            const segIdNew = `seg_${Date.now()}`;
            const farEndId =
              distance(foot.x, foot.y, a.x, a.y) >= distance(foot.x, foot.y, b.x, b.y)
                ? a.id
                : b.id;
            onChangeState({
              ...workingState,
              points: [...workingState.points, hPt],
              segments: [
                ...workingState.segments,
                {
                  id: segIdNew,
                  from: p.id,
                  to: hPt.id,
                  style: 'dashed',
                  color: '#2563eb',
                  arrow: 'none',
                  thickness: 'thick',
                },
              ],
              pics: [
                ...(workingState.pics ?? []),
                {
                  id: `pic_${Date.now()}`,
                  kind: 'right_angle',
                  p1Id: p.id,
                  vertexId: hPt.id,
                  p3Id: farEndId,
                  label: '$90^{\\circ}$',
                  color: '#0f172a',
                },
              ],
            });
            onSelectTarget({ type: 'point', id: hPt.id });
          } else {
            const q = perpOffsetPoint(p, a, b, 2.5);
            const qPt = makePoint2D(q.x, q.y, workingState.points, {
              kind: 'perp_offset',
              baseId: p.id,
              refAId: a.id,
              refBId: b.id,
              length: 2.5,
            });
            const farEndId =
              distance(p.x, p.y, a.x, a.y) >= distance(p.x, p.y, b.x, b.y)
                ? a.id
                : b.id;
            onChangeState({
              ...workingState,
              points: [...workingState.points, qPt],
              segments: [
                ...workingState.segments,
                {
                  id: `seg_${Date.now()}`,
                  from: p.id,
                  to: qPt.id,
                  style: 'solid',
                  color: '#2563eb',
                  arrow: 'none',
                  thickness: 'thick',
                  kind: 'line',
                },
              ],
              pics: [
                ...(workingState.pics ?? []),
                {
                  id: `pic_${Date.now()}`,
                  kind: 'right_angle',
                  p1Id: qPt.id,
                  vertexId: p.id,
                  p3Id: farEndId,
                  label: '$90^{\\circ}$',
                  color: '#0f172a',
                },
              ],
            });
            onSelectTarget({ type: 'point', id: qPt.id });
          }
        } else {
          // parallel
          const q = parallelOffsetPoint(p, a, b, 2.5);
          const qPt = makePoint2D(q.x, q.y, workingState.points, {
            kind: 'parallel_offset',
            baseId: p.id,
            refAId: a.id,
            refBId: b.id,
            length: 2.5,
          });
          const segIdNew = `seg_${Date.now()}`;
          onChangeState({
            ...workingState,
            points: [...workingState.points, qPt],
            segments: [
              ...workingState.segments,
              {
                id: segIdNew,
                from: p.id,
                to: qPt.id,
                style: 'solid',
                color: '#2563eb',
                arrow: 'none',
                thickness: 'thick',
                kind: 'line',
              },
            ],
          });
          onSelectTarget({ type: 'segment', id: segIdNew });
        }
      };

      if (draftObject?.type === 'segment') {
        let workingState = state;
        let ptId: string;
        if (hitPt) {
          ptId = hitPt.id;
        } else {
          const res = createPointAt(wx, wy, workingState);
          workingState = res.nextState;
          ptId = res.newPoint.id;
        }
        executeSegAndPoint(draftObject.id, ptId, workingState);
        setDraftObject(null);
      } else if (draftPointIds.length === 1) {
        if (hitSeg) {
          executeSegAndPoint(hitSeg.id, draftPointIds[0], state);
          setDraftPointIds([]);
        }
      } else {
        if (hitPt) {
          setDraftPointIds([hitPt.id]);
        } else if (hitSeg) {
          setDraftObject({ type: 'segment', id: hitSeg.id });
        }
      }
      return;
    }

    if (activeTool === 'perp_bisector') {
      const buildPerpBisector = (aId: string, bId: string, workingState: TikzSceneState) => {
        const a = workingState.points.find((p) => p.id === aId);
        const b = workingState.points.find((p) => p.id === bId);
        if (!a || !b) return;
        const m = midpoint2D(a, b);
        const mPt = makePoint2D(m.x, m.y, workingState.points, {
          kind: 'midpoint',
          aId: a.id,
          bId: b.id,
        });
        const n = perpOffsetPoint(m, a, b, 2.4);
        const nPt = makePoint2D(n.x, n.y, [...workingState.points, mPt], {
          kind: 'perp_offset',
          baseId: mPt.id,
          refAId: a.id,
          refBId: b.id,
          length: 2.4,
        });
        const segIdNew = `seg_${Date.now()}`;
        onChangeState({
          ...workingState,
          points: [...workingState.points, mPt, nPt],
          segments: [
            ...workingState.segments,
            {
              id: segIdNew,
              from: mPt.id,
              to: nPt.id,
              style: 'dashed',
              color: '#2563eb',
              arrow: 'none',
              thickness: 'thick',
              kind: 'line',
            },
          ],
          pics: [
            ...(workingState.pics ?? []),
            {
              id: `pic_${Date.now()}`,
              kind: 'right_angle',
              p1Id: nPt.id,
              vertexId: mPt.id,
              p3Id: b.id,
              label: '$90^{\\circ}$',
              color: '#0f172a',
            },
          ],
        });
        onSelectTarget({ type: 'segment', id: segIdNew });
      };

      if (!hitPt && hitSeg && draftPointIds.length === 0) {
        buildPerpBisector(hitSeg.from, hitSeg.to, state);
        return;
      }

      let workingState = state;
      let ptId: string;
      if (hitPt) {
        ptId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        ptId = res.newPoint.id;
      }
      if (draftPointIds.length === 0) {
        if (workingState !== state) onChangeState(workingState);
        setDraftPointIds([ptId]);
      } else if (draftPointIds[0] !== ptId) {
        buildPerpBisector(draftPointIds[0], ptId, workingState);
        setDraftPointIds([]);
      }
      return;
    }

    if (activeTool === 'angle_bisector' || activeTool === 'angle_mark') {
      if (!hitPt) return;
      if (draftPointIds.includes(hitPt.id)) return;
      const nextDraft = [...draftPointIds, hitPt.id];
      if (nextDraft.length < 3) {
        setDraftPointIds(nextDraft);
        return;
      }
      const [aId, vId, cId] = nextDraft;
      const a = state.points.find((p) => p.id === aId);
      const v = state.points.find((p) => p.id === vId);
      const c = state.points.find((p) => p.id === cId);
      if (a && v && c) {
        if (activeTool === 'angle_bisector') {
          const d = angleBisectorPoint(a, v, c, 2.8);
          const dPt = makePoint2D(d.x, d.y, state.points, {
            kind: 'angle_bisector',
            aId: a.id,
            vertexId: v.id,
            cId: c.id,
            length: 2.8,
          });
          const segIdNew = `seg_${Date.now()}`;
          onChangeState({
            ...state,
            points: [...state.points, dPt],
            segments: [
              ...state.segments,
              {
                id: segIdNew,
                from: v.id,
                to: dPt.id,
                style: 'dashed',
                color: '#2563eb',
                arrow: 'none',
                thickness: 'thick',
                kind: 'ray',
              },
            ],
          });
          onSelectTarget({ type: 'segment', id: segIdNew });
        } else {
          const deg = computeAngleDegrees(a, v, c);
          const isRight = Math.abs(deg - 90) < 1.5;
          onChangeState({
            ...state,
            pics: [
              ...(state.pics ?? []),
              isRight
                ? {
                    id: `pic_${Date.now()}`,
                    kind: 'right_angle',
                    p1Id: a.id,
                    vertexId: v.id,
                    p3Id: c.id,
                    label: '$90^{\\circ}$',
                    color: '#0f172a',
                  }
                : {
                    id: `pic_${Date.now()}`,
                    kind: 'angle',
                    p1Id: a.id,
                    vertexId: v.id,
                    p3Id: c.id,
                    label: `${deg}^\\circ`,
                    radius: 0.55,
                    color: '#2563eb',
                  },
            ],
          });
        }
      }
      setDraftPointIds([]);
      return;
    }

    if (activeTool === 'tangent') {
      const constructTangents = (ptId: string, circId: string) => {
        const p = state.points.find((pt) => pt.id === ptId);
        const circ = state.circles.find((c) => c.id === circId);
        if (!p || !circ) return;
        const ptMap = new Map(state.points.map((pt) => [pt.id, pt]));
        const ctr = ptMap.get(circ.centerId);
        if (!ctr) return;
        const r = getCircleRadius(circ, ptMap);
        const res = tangentPointsFromPointToCircle(p, ctr, r);
        if (res.kind === 'inside') {
          showTempNotice('Điểm nằm bên trong đường tròn nên không có tiếp tuyến');
          return;
        }
        const accPts = [...state.points];
        const newSegs = [...state.segments];
        res.points.forEach((tp, idx) => {
          const tPt = makePoint2D(tp.x, tp.y, accPts);
          accPts.push(tPt);
          newSegs.push({
            id: `seg_${Date.now()}_${idx}`,
            from: p.id,
            to: tPt.id,
            style: 'solid',
            color: '#2563eb',
            arrow: 'none',
            thickness: 'thick',
            kind: 'line',
          });
        });
        onChangeState({ ...state, points: accPts, segments: newSegs });
      };

      if (draftObject?.type === 'circle' && hitPt) {
        constructTangents(hitPt.id, draftObject.id);
        setDraftObject(null);
      } else if (draftPointIds.length === 1 && hitCirc) {
        constructTangents(draftPointIds[0], hitCirc.id);
        setDraftPointIds([]);
      } else if (hitPt) {
        setDraftPointIds([hitPt.id]);
      } else if (hitCirc) {
        setDraftObject({ type: 'circle', id: hitCirc.id });
      }
      return;
    }

    if (activeTool === 'measure') {
      if (measureMode === 'distance') {
        if (!hitPt && hitSeg && draftPointIds.length === 0) {
          const a = state.points.find((p) => p.id === hitSeg.from);
          const b = state.points.find((p) => p.id === hitSeg.to);
          if (a && b) {
            const d = round2(distance(a.x, a.y, b.x, b.y));
            const lblId = `lbl_${Date.now()}`;
            onChangeState({
              ...state,
              labels: [
                ...state.labels,
                {
                  id: lblId,
                  text: `$${a.name}${b.name} = ${formatNum(d)}$`,
                  x: round2((a.x + b.x) / 2),
                  y: round2((a.y + b.y) / 2 + 0.28),
                  color: '#2563eb',
                  measure: is3DMode ? undefined : { kind: 'distance', aId: a.id, bId: b.id },
                },
              ],
            });
            onSelectTarget({ type: 'label', id: lblId });
          }
          return;
        }
        if (!hitPt) return;
        if (draftPointIds.length === 0) {
          setDraftPointIds([hitPt.id]);
        } else if (draftPointIds[0] !== hitPt.id) {
          const a = state.points.find((p) => p.id === draftPointIds[0]);
          const b = state.points.find((p) => p.id === hitPt.id);
          if (a && b) {
            const d = round2(distance(a.x, a.y, b.x, b.y));
            const lblId = `lbl_${Date.now()}`;
            onChangeState({
              ...state,
              labels: [
                ...state.labels,
                {
                  id: lblId,
                  text: `$${a.name}${b.name} = ${formatNum(d)}$`,
                  x: round2((a.x + b.x) / 2),
                  y: round2((a.y + b.y) / 2 + 0.28),
                  color: '#2563eb',
                  measure: is3DMode ? undefined : { kind: 'distance', aId: a.id, bId: b.id },
                },
              ],
            });
            onSelectTarget({ type: 'label', id: lblId });
          }
          setDraftPointIds([]);
        }
      } else {
        if (!hitPt || draftPointIds.includes(hitPt.id)) return;
        const nextDraft = [...draftPointIds, hitPt.id];
        if (nextDraft.length < 3) {
          setDraftPointIds(nextDraft);
          return;
        }
        const [aId, vId, cId] = nextDraft;
        const a = state.points.find((p) => p.id === aId);
        const v = state.points.find((p) => p.id === vId);
        const c = state.points.find((p) => p.id === cId);
        if (a && v && c) {
          const deg = computeAngleDegrees(a, v, c);
          const a1 = Math.atan2(a.y - v.y, a.x - v.x);
          const a3 = Math.atan2(c.y - v.y, c.x - v.x);
          let diff = a3 - a1;
          while (diff > Math.PI) diff -= 2 * Math.PI;
          while (diff < -Math.PI) diff += 2 * Math.PI;
          const midA = a1 + diff / 2;
          const lblId = `lbl_${Date.now()}`;
          onChangeState({
            ...state,
            pics: [
              ...(state.pics ?? []),
              {
                id: `pic_${Date.now()}`,
                kind: 'angle',
                p1Id: a.id,
                vertexId: v.id,
                p3Id: c.id,
                radius: 0.55,
                color: '#2563eb',
              },
            ],
            labels: [
              ...state.labels,
              {
                id: lblId,
                text: `$\\widehat{${a.name}${v.name}${c.name}} = ${deg}^\\circ$`,
                x: round2(v.x + 0.95 * Math.cos(midA)),
                y: round2(v.y + 0.95 * Math.sin(midA)),
                color: '#2563eb',
                measure: is3DMode
                  ? undefined
                  : { kind: 'angle', aId: a.id, vertexId: v.id, cId: c.id },
              },
            ],
          });
          onSelectTarget({ type: 'label', id: lblId });
        }
        setDraftPointIds([]);
      }
      return;
    }

    if (activeTool === 'reflect') {
      if (draftPointIds.length === 0) {
        if (hitPt) setDraftPointIds([hitPt.id]);
        return;
      }
      const srcId = draftPointIds[0];
      if (hitPt && hitPt.id !== srcId) {
        if (is3DMode && state.scene3D) {
          const p3 = state.scene3D.points.find((p) => p.id === srcId);
          const c3 = state.scene3D.points.find((p) => p.id === hitPt.id);
          if (p3 && c3) {
            const r3 = reflectPoint3D(p3, c3);
            const res = add3DPointAndProject(r3);
            if ('projected' in res) {
              onChangeState(res.projected);
              onSelectTarget({ type: 'point', id: res.newPointId });
            }
          }
        } else {
          const p = state.points.find((pt) => pt.id === srcId);
          const ctr = state.points.find((pt) => pt.id === hitPt.id);
          if (p && ctr) {
            const r = reflectPointAcrossPoint(p, ctr);
            const rPt = makePoint2D(r.x, r.y, state.points, {
              kind: 'reflect_point',
              pId: p.id,
              centerId: ctr.id,
            });
            onChangeState({
              ...state,
              points: [...state.points, rPt],
              segments: [
                ...state.segments,
                {
                  id: `seg_${Date.now()}`,
                  from: p.id,
                  to: rPt.id,
                  style: 'dashed',
                  color: '#64748b',
                  arrow: 'none',
                  thickness: 'thin',
                },
              ],
            });
            onSelectTarget({ type: 'point', id: rPt.id });
          }
        }
        setDraftPointIds([]);
      } else if (hitSeg) {
        const p = state.points.find((pt) => pt.id === srcId);
        const a = state.points.find((pt) => pt.id === hitSeg.from);
        const b = state.points.find((pt) => pt.id === hitSeg.to);
        if (p && a && b) {
          const r = reflectPointAcrossLine(p, a, b);
          const rPt = makePoint2D(r.x, r.y, state.points, {
            kind: 'reflect_line',
            pId: p.id,
            aId: a.id,
            bId: b.id,
          });
          onChangeState({
            ...state,
            points: [...state.points, rPt],
            segments: [
              ...state.segments,
              {
                id: `seg_${Date.now()}`,
                from: p.id,
                to: rPt.id,
                style: 'dashed',
                color: '#64748b',
                arrow: 'none',
                thickness: 'thin',
              },
            ],
          });
          onSelectTarget({ type: 'point', id: rPt.id });
        }
        setDraftPointIds([]);
      }
      return;
    }

    const getPrimeOrNextName = (srcName: string | undefined, accPoints: TikzPoint[]) => {
      if (srcName && !srcName.startsWith('_h')) {
        const candidate = `${srcName}'`;
        if (candidate.length <= 8 && !accPoints.some((p) => p.name === candidate)) {
          return candidate;
        }
      }
      return getNextPointName(accPoints);
    };

    if (activeTool === 'translate') {
      const hitPoly = !hitPt && !hitSeg ? findPolygonAtScreen(sx, sy) : null;
      const applyTranslation = (fromId: string, toId: string, baseState: TikzSceneState) => {
        if (is3DMode && baseState.scene3D && !draftPolyId && draftPointIds.length >= 1) {
          const src3 = baseState.scene3D.points.find((p) => p.id === draftPointIds[0]);
          const from3 = baseState.scene3D.points.find((p) => p.id === fromId);
          const to3 = baseState.scene3D.points.find((p) => p.id === toId);
          if (src3 && from3 && to3) {
            const q3 = translatePoint3D(src3, from3, to3);
            const res = add3DPointAndProject(q3, baseState);
            if ('projected' in res) {
              onChangeState(res.projected);
              onSelectTarget({ type: 'point', id: res.newPointId });
            }
          }
          return;
        }

        const fromPt = baseState.points.find((pt) => pt.id === fromId);
        const toPt = baseState.points.find((pt) => pt.id === toId);
        if (!fromPt || !toPt) return;

        if (draftPolyId) {
          const poly = baseState.polygons.find((pl) => pl.id === draftPolyId);
          if (!poly) return;
          const accPts = [...baseState.points];
          const newPolyIds: string[] = [];
          const stamp = Date.now();
          poly.pointIds.forEach((pid, idx) => {
            const src = accPts.find((pt) => pt.id === pid);
            if (!src) return;
            const q = translatePointByVector(src, fromPt, toPt);
            const np: TikzPoint = {
              id: `pt_${stamp}_${idx}`,
              name: getPrimeOrNextName(src.name, accPts),
              x: q.x,
              y: q.y,
              labelPos: src.labelPos,
              color: src.color ?? '#0f172a',
              constraint: { kind: 'translate_vector', pId: src.id, fromId, toId },
            };
            accPts.push(np);
            newPolyIds.push(np.id);
          });
          if (newPolyIds.length < 3) return;
          const newSegs = [...baseState.segments];
          for (let i = 0; i < newPolyIds.length; i++) {
            newSegs.push({
              id: `seg_${stamp}_${i}`,
              from: newPolyIds[i],
              to: newPolyIds[(i + 1) % newPolyIds.length],
              style: 'solid',
              color: '#0f172a',
              arrow: 'none',
              thickness: 'thick',
            });
          }
          const newPolyId = `poly_${stamp}`;
          onChangeState({
            ...baseState,
            points: accPts,
            segments: newSegs,
            polygons: [
              ...baseState.polygons,
              {
                id: newPolyId,
                pointIds: newPolyIds,
                fillColor: poly.fillColor,
                opacity: poly.opacity,
              },
            ],
          });
          onSelectTarget({ type: 'polygon', id: newPolyId });
          return;
        }

        const src = baseState.points.find((pt) => pt.id === draftPointIds[0]);
        if (!src) return;
        const q = translatePointByVector(src, fromPt, toPt);
        const tPt: TikzPoint = {
          id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
          name: getPrimeOrNextName(src.name, baseState.points),
          x: q.x,
          y: q.y,
          labelPos: src.labelPos,
          color: src.color ?? '#0f172a',
          constraint: { kind: 'translate_vector', pId: src.id, fromId, toId },
        };
        onChangeState({
          ...baseState,
          points: [...baseState.points, tPt],
          segments: [
            ...baseState.segments,
            {
              id: `seg_${Date.now()}`,
              from: src.id,
              to: tPt.id,
              style: 'dashed',
              color: '#64748b',
              arrow: '->',
              thickness: 'thin',
            },
          ],
        });
        onSelectTarget({ type: 'point', id: tPt.id });
      };

      // Step 1: Pick source point or polygon
      if (!draftPolyId && draftPointIds.length === 0) {
        if (hitPt) setDraftPointIds([hitPt.id]);
        else if (hitPoly) setDraftPolyId(hitPoly.id);
        return;
      }

      // Step 2: Pick existing vector segment OR vector start point
      if ((draftPolyId && draftPointIds.length === 0) || (!draftPolyId && draftPointIds.length === 1)) {
        if (hitSeg) {
          applyTranslation(hitSeg.from, hitSeg.to, state);
          setDraftPointIds([]);
          setDraftPolyId(null);
          return;
        }
        let workingState = state;
        let fromPtId: string;
        if (hitPt) {
          fromPtId = hitPt.id;
        } else {
          const res = createPointAt(wx, wy, workingState);
          workingState = res.nextState;
          fromPtId = res.newPoint.id;
          onChangeState(workingState);
        }
        setDraftPointIds([...draftPointIds, fromPtId]);
        return;
      }

      // Step 3: Pick vector end point
      const vecFromId = draftPolyId ? draftPointIds[0] : draftPointIds[1];
      let workingState = state;
      let toPtId: string;
      if (hitPt) {
        toPtId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        toPtId = res.newPoint.id;
      }
      if (toPtId !== vecFromId) {
        applyTranslation(vecFromId, toPtId, workingState);
        setDraftPointIds([]);
        setDraftPolyId(null);
      }
      return;
    }

    if (activeTool === 'dilate' || activeTool === 'rotate') {
      const hitPoly = !hitPt ? findPolygonAtScreen(sx, sy) : null;
      // Step 1: Pick source point or polygon
      if (!draftPolyId && draftPointIds.length === 0) {
        if (hitPt) setDraftPointIds([hitPt.id]);
        else if (hitPoly) setDraftPolyId(hitPoly.id);
        return;
      }
      // Step 2: Pick center point O (or create at click)
      let workingState = state;
      let centerId: string;
      if (hitPt) {
        centerId = hitPt.id;
      } else {
        const res = createPointAt(wx, wy, workingState);
        workingState = res.nextState;
        centerId = res.newPoint.id;
        onChangeState(workingState);
      }
      const payload = {
        sourcePointId: draftPolyId ? undefined : draftPointIds[0],
        sourcePolyId: draftPolyId ?? undefined,
        centerId,
      };
      setDraftPointIds([]);
      setDraftPolyId(null);
      if (activeTool === 'dilate') {
        setPendingDilate(payload);
        setPendingDilateRatio('2');
      } else {
        setPendingRotate(payload);
        setPendingRotateAngle('90');
      }
      return;
    }

    if (activeTool === 'axes') {
      const newAx = createDefaultTikzAxes(-4, 4.5, -1.8, 4, {
        originX: round2(wx),
        originY: round2(wy),
      });
      onChangeState(
        {
          ...state,
          axes: [...(state.axes ?? []), newAx],
        },
        true
      );
      onSelectTarget({ type: 'axes', id: newAx.id });
      onSelectTool('select');
      return;
    }

    if (activeTool === 'label') {
      const baseCoords = inverseTransform(wx, wy, state.transform);
      setPendingLabelCoord({ x: round2(baseCoords.x), y: round2(baseCoords.y) });
      setPendingLabelText('$90^\\circ$');
      return;
    }

    // Select, Plot, or Transform mode: left-clicking an object selects it immediately
    const forceMarquee =
      activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
    if (canSelectDirectly && !forceMarquee) {
      if (hitPt) {
        captureSvgPointer(e.pointerId);
        const ptTarget: SelectableTarget = { type: 'point', id: hitPt.id };
        handleSelectablePointerDown(e, ptTarget);
        if (!tryStartMultiMoveDrag(e, ptTarget)) {
          const rawPt = state.points.find((p) => p.id === hitPt.id);
          const cKind = rawPt?.constraint?.kind;
          const isSlidable =
            !rawPt?.constraint ||
            cKind === 'on_segment' ||
            cKind === 'on_circle' ||
            cKind === 'on_plot' ||
            cKind === 'on_axes';
          if (activeTool === 'select' && isSlidable && !(e.ctrlKey || e.metaKey)) {
            setDragInfo({
              kind: 'point',
              id: hitPt.id,
              startClientX: e.clientX,
              startClientY: e.clientY,
              moved: false,
            });
          }
        }
        return;
      }
      const hitTarget = findTargetAtScreen(sx, sy);
      if (hitTarget) {
        captureSvgPointer(e.pointerId);
        handleSelectablePointerDown(e, hitTarget);
        if (
          !tryStartMultiMoveDrag(e, hitTarget) &&
          hitTarget.type === 'number_line' &&
          !(e.ctrlKey || e.metaKey)
        ) {
          const nl = (state.numberLines ?? []).find((item) => item.id === hitTarget.id);
          if (nl) {
            const rawW = screenToWorldRaw(sx, sy);
            setDragInfo({
              kind: 'number_line',
              id: nl.id,
              startWx: snapValue(rawW.wx),
              startWy: snapValue(rawW.wy),
              startOriginX: nl.originX ?? 0,
              startOriginY: nl.originY ?? 0,
              startClientX: e.clientX,
              startClientY: e.clientY,
              moved: false,
            });
          }
        }
        return;
      }
    }

    // Select/Transform in 3D mode: dragging empty background orbits in 3D (unless Shift/Ctrl marquee)
    if (
      is3DMode &&
      state.scene3D &&
      (activeTool === 'select' || activeTool === 'transform') &&
      e.target === e.currentTarget &&
      !(activeTool === 'select' && (e.shiftKey || e.ctrlKey || e.metaKey))
    ) {
      captureSvgPointer(e.pointerId);
      setDragInfo({
        kind: 'orbit3d',
        startX: e.clientX,
        startY: e.clientY,
        startYaw: state.scene3D.yawDeg,
        startPitch: state.scene3D.pitchDeg,
        moved: false,
      });
      return;
    }

    // Select mode: drag on empty background starts marquee box selection
    if (activeTool === 'select') {
      captureSvgPointer(e.pointerId);
      const additive = e.ctrlKey || e.metaKey;
      setDragInfo({
        kind: 'marquee',
        startSx: sx,
        startSy: sy,
        currentSx: sx,
        currentSy: sy,
        additive,
        baseSelection: additive ? activeSelectedTargets : [],
        moved: false,
      });
      return;
    }

    // Plot / Inequality / NumberLine mode: click empty background clears selection
    if (
      (activeTool === 'plot' || activeTool === 'inequality' || activeTool === 'number_line') &&
      e.target === e.currentTarget &&
      !(e.ctrlKey || e.metaKey)
    ) {
      onSelectTarget(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const { sx, sy } = getLocalPointer(e);
    const rawW = screenToWorldRaw(sx, sy);
    const snappedX = snapValue(rawW.wx);
    const snappedY = snapValue(rawW.wy);
    setCursorWorld({ x: round2(rawW.wx), y: round2(rawW.wy) });

    if (
      pendingLeftClickRef.current &&
      Math.hypot(
        e.clientX - pendingLeftClickRef.current.startX,
        e.clientY - pendingLeftClickRef.current.startY
      ) > 8
    ) {
      pendingLeftClickRef.current = null;
      lastDragMovedRef.current = true;
    }

    if (!dragInfo) {
      const hit = findPointAtScreen(sx, sy);
      setHoveredPointId(hit?.id ?? null);
      if (activeTool === 'point_on_object') {
        const snapped = snapToObjectAtScreen(sx, sy);
        setHoverSnapPreview(
          snapped ? { wx: snapped.wx, wy: snapped.wy, label: snapped.label } : null
        );
      } else if (activeTool === 'plot_point_perp' && !is3DMode) {
        const hitPlot = findPlotAtScreen(sx, sy);
        if (hitPlot) {
          const ax = hitPlot.axesId
            ? (state.axes ?? []).find((a) => a.id === hitPlot.axesId)
            : state.axes?.[0];
          const proj = projectPointOntoPlot(hitPlot, ax, rawW.wx, rawW.wy);
          if (proj) {
            const m = ax ? worldToAxesMath(ax, proj.x, proj.y) : { x: proj.x, y: proj.y };
            const pxW = ax ? axesMathToWorld(ax, m.x, 0) : { x: proj.x, y: 0 };
            const pyW = ax ? axesMathToWorld(ax, 0, m.y) : { x: 0, y: proj.y };
            setHoverSnapPreview({
              wx: proj.x,
              wy: proj.y,
              label: `(${formatNum(m.x)}; ${formatNum(m.y)}) ⊥ Ox, Oy`,
              perpX: { wx: pxW.x, wy: pxW.y },
              perpY: { wx: pyW.x, wy: pyW.y },
            });
          } else {
            setHoverSnapPreview(null);
          }
        } else if (hit) {
          const ax = state.axes?.[0];
          const disp = applyTransform(hit.x, hit.y, state.transform);
          const m = ax ? worldToAxesMath(ax, disp.x, disp.y) : { x: disp.x, y: disp.y };
          const pxW = ax ? axesMathToWorld(ax, m.x, 0) : { x: disp.x, y: 0 };
          const pyW = ax ? axesMathToWorld(ax, 0, m.y) : { x: 0, y: disp.y };
          setHoverSnapPreview({
            wx: disp.x,
            wy: disp.y,
            label: `Chiếu ${hit.name}(${formatNum(m.x)}; ${formatNum(m.y)}) ⊥ Ox, Oy`,
            perpX: { wx: pxW.x, wy: pxW.y },
            perpY: { wx: pyW.x, wy: pyW.y },
          });
        } else if (hoverSnapPreview) {
          setHoverSnapPreview(null);
        }
      } else if (hoverSnapPreview) {
        setHoverSnapPreview(null);
      }
      return;
    }

    if (dragInfo.kind === 'pan') {
      const dx = e.clientX - dragInfo.startX;
      const dy = e.clientY - dragInfo.startY;
      if (!dragInfo.moved && Math.hypot(dx, dy) <= 8) {
        return;
      }
      lastDragMovedRef.current = true;
      setPan({
        x: dragInfo.startPanX + dx,
        y: dragInfo.startPanY + dy,
      });
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'orbit3d' && state.scene3D) {
      const dx = e.clientX - dragInfo.startX;
      const dy = e.clientY - dragInfo.startY;
      if (!dragInfo.moved && Math.hypot(dx, dy) <= 8) {
        return;
      }
      lastDragMovedRef.current = true;
      const nextYaw = round2(((dragInfo.startYaw + dx * 0.45) % 360 + 360) % 360);
      const nextPitch = round2(Math.max(-85, Math.min(85, dragInfo.startPitch - dy * 0.45)));
      const next3D = {
        ...state.scene3D,
        yawDeg: nextYaw,
        pitchDeg: nextPitch,
      };
      onChangeState(project3DSceneTo2DState(next3D, state), false);
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'marquee') {
      const moved =
        dragInfo.moved || Math.hypot(sx - dragInfo.startSx, sy - dragInfo.startSy) > 5;
      setDragInfo({
        ...dragInfo,
        currentSx: sx,
        currentSy: sy,
        moved,
      });
      if (moved) {
        lastDragMovedRef.current = true;
        const minX = Math.min(dragInfo.startSx, sx);
        const maxX = Math.max(dragInfo.startSx, sx);
        const minY = Math.min(dragInfo.startSy, sy);
        const maxY = Math.max(dragInfo.startSy, sy);
        const inBox = findTargetsInMarqueeRect(minX, minY, maxX, maxY);
        onSelectTargets(
          dragInfo.additive ? mergeTargetSelections(dragInfo.baseSelection, inBox) : inBox
        );
      }
      return;
    }

    if (
      (dragInfo.kind === 'point' ||
        dragInfo.kind === 'multi_move' ||
        dragInfo.kind === 'point_label' ||
        dragInfo.kind === 'label' ||
        dragInfo.kind === 'edge_label' ||
        dragInfo.kind === 'axes_origin' ||
        dragInfo.kind === 'axes_unit_x' ||
        dragInfo.kind === 'axes_unit_y' ||
        dragInfo.kind === 'axes_bound' ||
        dragInfo.kind === 'axes_label' ||
        dragInfo.kind === 'plot_label' ||
        dragInfo.kind === 'number_line') &&
      !dragInfo.moved &&
      Math.hypot(e.clientX - dragInfo.startClientX, e.clientY - dragInfo.startClientY) <= 8
    ) {
      return;
    }
    lastDragMovedRef.current = true;

    if (dragInfo.kind === 'multi_move') {
      if (is3DMode && state.scene3D && dragInfo.initialPoints3D.length > 0) {
        const start3 = world2DTo3DAtZ(
          dragInfo.startWx,
          dragInfo.startWy,
          dragInfo.anchorZ,
          state.scene3D
        );
        const cur3 = world2DTo3DAtZ(snappedX, snappedY, dragInfo.anchorZ, state.scene3D);
        const dx3 = cur3.x - start3.x;
        const dy3 = cur3.y - start3.y;
        const init3DMap = new Map(dragInfo.initialPoints3D.map((p) => [p.id, p]));
        const nextPoints3D = state.scene3D.points.map((p) => {
          const init = init3DMap.get(p.id);
          return init ? { ...p, x: round2(init.x + dx3), y: round2(init.y + dy3) } : p;
        });
        const next3D = {
          ...state.scene3D,
          points: nextPoints3D,
          faces: inferFacesFrom3D(nextPoints3D, state.scene3D.edges),
        };
        const dx = round2(snappedX - dragInfo.startWx);
        const dy = round2(snappedY - dragInfo.startWy);
        const initLblMap = new Map(dragInfo.initialLabels.map((l) => [l.id, l]));
        const initNlMap = new Map(dragInfo.initialNumberLines.map((nl) => [nl.id, nl]));
        const baseAfter = {
          ...state,
          labels: state.labels.map((l) => {
            const init = initLblMap.get(l.id);
            return init ? { ...l, x: round2(init.x + dx), y: round2(init.y + dy) } : l;
          }),
          numberLines: (state.numberLines ?? []).map((nl) => {
            const init = initNlMap.get(nl.id);
            return init
              ? { ...nl, originX: round2(init.originX + dx), originY: round2(init.originY + dy) }
              : nl;
          }),
        };
        onChangeState(project3DSceneTo2DState(next3D, baseAfter), false);
      } else {
        const dx = round2(snappedX - dragInfo.startWx);
        const dy = round2(snappedY - dragInfo.startWy);
        const baseStart = inverseTransform(dragInfo.startWx, dragInfo.startWy, state.transform);
        const baseCur = inverseTransform(snappedX, snappedY, state.transform);
        const bdx = round2(baseCur.x - baseStart.x);
        const bdy = round2(baseCur.y - baseStart.y);

        const initPtMap = new Map(dragInfo.initialPoints.map((p) => [p.id, p]));
        const initLblMap = new Map(dragInfo.initialLabels.map((l) => [l.id, l]));
        const initAxMap = new Map(dragInfo.initialAxes.map((a) => [a.id, a]));
        const initNlMap = new Map(dragInfo.initialNumberLines.map((nl) => [nl.id, nl]));

        onChangeState(
          recomputeConstraints({
            ...state,
            points: state.points.map((p) => {
              const init = initPtMap.get(p.id);
              return init && !p.constraint
                ? { ...p, x: round2(init.x + bdx), y: round2(init.y + bdy) }
                : p;
            }),
            labels: state.labels.map((l) => {
              const init = initLblMap.get(l.id);
              return init ? { ...l, x: round2(init.x + bdx), y: round2(init.y + bdy) } : l;
            }),
            axes: (state.axes ?? []).map((ax) => {
              const init = initAxMap.get(ax.id);
              return init
                ? {
                    ...ax,
                    originX: round2(init.originX + dx),
                    originY: round2(init.originY + dy),
                  }
                : ax;
            }),
            numberLines: (state.numberLines ?? []).map((nl) => {
              const init = initNlMap.get(nl.id);
              return init
                ? {
                    ...nl,
                    originX: round2(init.originX + dx),
                    originY: round2(init.originY + dy),
                  }
                : nl;
            }),
          }),
          false
        );
      }
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'point') {
      if (is3DMode && state.scene3D) {
        const pt3D = state.scene3D.points.find((p) => p.id === dragInfo.id);
        if (pt3D) {
          const solved = world2DTo3DAtZ(snappedX, snappedY, pt3D.z, state.scene3D);
          const nextPoints3D = state.scene3D.points.map((p) =>
            p.id === dragInfo.id ? { ...p, x: solved.x, y: solved.y } : p
          );
          const next3D = {
            ...state.scene3D,
            points: nextPoints3D,
            faces: inferFacesFrom3D(nextPoints3D, state.scene3D.edges),
          };
          onChangeState(project3DSceneTo2DState(next3D, state), false);
          if (!dragInfo.moved) {
            setDragInfo({ ...dragInfo, moved: true });
          }
          return;
        }
      }

      const draggedPt = state.points.find((p) => p.id === dragInfo.id);
      if (draggedPt?.constraint) {
        const c = draggedPt.constraint;
        const baseRaw = inverseTransform(rawW.wx, rawW.wy, state.transform);
        let updatedPoint: TikzPoint | null = null;

        if (c.kind === 'on_segment') {
          const seg = state.segments.find((s) => s.id === c.segId);
          const a = seg ? state.points.find((p) => p.id === seg.from) : undefined;
          const b = seg ? state.points.find((p) => p.id === seg.to) : undefined;
          if (seg && a && b) {
            const proj = projectPointOntoSegmentKind(baseRaw, a, b, seg.kind);
            updatedPoint = {
              ...draggedPt,
              x: proj.x,
              y: proj.y,
              constraint: { kind: 'on_segment', segId: seg.id, t: proj.t },
            };
          }
        } else if (c.kind === 'on_circle') {
          const circ = state.circles.find((ci) => ci.id === c.circleId);
          const ptMap = new Map(state.points.map((p) => [p.id, p]));
          const center = circ ? ptMap.get(circ.centerId) : undefined;
          if (circ && center) {
            const r = getCircleRadius(circ, ptMap);
            const proj = projectPointOntoCircle(baseRaw, center, r);
            updatedPoint = {
              ...draggedPt,
              x: proj.x,
              y: proj.y,
              constraint: { kind: 'on_circle', circleId: circ.id, angleRad: proj.angleRad },
            };
          }
        } else if (c.kind === 'on_plot') {
          const pl = (state.plots ?? []).find((p) => p.id === c.plotId);
          if (pl) {
            const ax = pl.axesId ? (state.axes ?? []).find((a) => a.id === pl.axesId) : undefined;
            const proj = projectPointOntoPlot(pl, ax, rawW.wx, rawW.wy);
            if (proj) {
              updatedPoint = {
                ...draggedPt,
                x: proj.x,
                y: proj.y,
                constraint: { kind: 'on_plot', plotId: pl.id, mathX: proj.mathX },
              };
            }
          }
        } else if (c.kind === 'on_axes') {
          const ax = (state.axes ?? []).find((a) => a.id === c.axesId);
          if (ax) {
            const proj = projectPointOntoAxis(ax, c.axis, rawW.wx, rawW.wy, (v) =>
              snapStep > 0 ? Math.round(v / snapStep) * snapStep : v
            );
            updatedPoint = {
              ...draggedPt,
              x: proj.x,
              y: proj.y,
              constraint: { kind: 'on_axes', axesId: ax.id, axis: c.axis, coord: proj.coord },
            };
          }
        }

        if (updatedPoint) {
          onChangeState(
            recomputeConstraints({
              ...state,
              points: state.points.map((p) => (p.id === dragInfo.id ? updatedPoint! : p)),
            }),
            false
          );
          if (!dragInfo.moved) {
            setDragInfo({ ...dragInfo, moved: true });
          }
        }
        return;
      }

      const baseCoords = inverseTransform(snappedX, snappedY, state.transform);
      onChangeState(
        recomputeConstraints({
          ...state,
          points: state.points.map((p) =>
            p.id === dragInfo.id && !p.constraint
              ? { ...p, x: round2(baseCoords.x), y: round2(baseCoords.y) }
              : p
          ),
        }),
        false
      );
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'point_label') {
      let dx = dragInfo.startDx + (e.clientX - dragInfo.startClientX);
      let dy = dragInfo.startDy + (e.clientY - dragInfo.startClientY);
      const dist = Math.hypot(dx, dy);
      if (dist > 80) {
        dx = (dx / dist) * 80;
        dy = (dy / dist) * 80;
      }
      const nextOffset = { dx: Math.round(dx), dy: Math.round(dy) };
      const nextLabelPos = directionFromDelta(nextOffset.dx, nextOffset.dy);

      if (is3DMode && state.scene3D) {
        const nextPoints3D = state.scene3D.points.map((p) =>
          p.id === dragInfo.id
            ? { ...p, labelPos: nextLabelPos, labelOffset: nextOffset, labelPosLocked: true }
            : p
        );
        const next3D = { ...state.scene3D, points: nextPoints3D };
        onChangeState(project3DSceneTo2DState(next3D, state), false);
      } else {
        onChangeState(
          {
            ...state,
            points: state.points.map((p) =>
              p.id === dragInfo.id
                ? { ...p, labelPos: nextLabelPos, labelOffset: nextOffset, labelPosLocked: true }
                : p
            ),
          },
          false
        );
      }
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'label') {
      const baseCoords = inverseTransform(snappedX, snappedY, state.transform);
      onChangeState(
        {
          ...state,
          labels: state.labels.map((l) =>
            l.id === dragInfo.id
              ? { ...l, x: round2(baseCoords.x), y: round2(baseCoords.y) }
              : l
          ),
        },
        false
      );
      if (!dragInfo.moved) {
        setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'edge_label') {
      let dx = dragInfo.startDx + (e.clientX - dragInfo.startClientX);
      let dy = dragInfo.startDy + (e.clientY - dragInfo.startClientY);
      const dist = Math.hypot(dx, dy);
      if (dist > 120) {
        dx = (dx / dist) * 120;
        dy = (dy / dist) * 120;
      }
      const nextOffset = { dx: Math.round(dx), dy: Math.round(dy) };
      onChangeState(
        {
          ...state,
          edgeLabels: (state.edgeLabels ?? []).map((elbl) =>
            elbl.id === dragInfo.id ? { ...elbl, offset: nextOffset } : elbl
          ),
        },
        false
      );
      if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      return;
    }

    if (dragInfo.kind === 'axes_origin') {
      onChangeState(
        recomputeConstraints({
          ...state,
          axes: (state.axes ?? []).map((ax) =>
            ax.id === dragInfo.id
              ? { ...ax, originX: snappedX, originY: snappedY }
              : ax
          ),
        }),
        false
      );
      if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      return;
    }

    if (dragInfo.kind === 'axes_unit_x') {
      const targetAx = (state.axes ?? []).find((a) => a.id === dragInfo.id);
      if (targetAx) {
        const rawUnit = Math.max(0.25, Math.min(4, rawW.wx - targetAx.originX));
        const unit = round2(Math.round(rawUnit * 20) / 20);
        onChangeState(
          recomputeConstraints({
            ...state,
            axes: (state.axes ?? []).map((ax) =>
              ax.id === dragInfo.id
                ? ax.lockUnitRatio
                  ? { ...ax, unitX: unit, unitY: unit }
                  : { ...ax, unitX: unit }
                : ax
            ),
          }),
          false
        );
        if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'axes_unit_y') {
      const targetAx = (state.axes ?? []).find((a) => a.id === dragInfo.id);
      if (targetAx) {
        const rawUnit = Math.max(0.25, Math.min(4, rawW.wy - targetAx.originY));
        const unit = round2(Math.round(rawUnit * 20) / 20);
        onChangeState(
          recomputeConstraints({
            ...state,
            axes: (state.axes ?? []).map((ax) =>
              ax.id === dragInfo.id
                ? ax.lockUnitRatio
                  ? { ...ax, unitX: unit, unitY: unit }
                  : { ...ax, unitY: unit }
                : ax
            ),
          }),
          false
        );
        if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'axes_bound') {
      const targetAx = (state.axes ?? []).find((a) => a.id === dragInfo.id);
      if (targetAx) {
        const m = worldToAxesMath(targetAx, rawW.wx, rawW.wy);
        const snapHalf = (v: number) => round2(Math.round(v * 4) / 4);
        let patch: Partial<TikzAxes> = {};
        if (dragInfo.bound === 'xMin') {
          patch = { xMin: Math.min(-0.5, snapHalf(m.x)) };
        } else if (dragInfo.bound === 'xMax') {
          patch = { xMax: Math.max(1.5, snapHalf(m.x)) };
        } else if (dragInfo.bound === 'yMin') {
          patch = { yMin: Math.min(-0.5, snapHalf(m.y)) };
        } else {
          patch = { yMax: Math.max(1.5, snapHalf(m.y)) };
        }
        onChangeState(
          recomputeConstraints({
            ...state,
            axes: (state.axes ?? []).map((ax) =>
              ax.id === dragInfo.id ? { ...ax, ...patch } : ax
            ),
          }),
          false
        );
        if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      }
      return;
    }

    if (dragInfo.kind === 'inequality_handle') {
      const iq = (state.inequalities ?? []).find((i) => i.id === dragInfo.id);
      if (iq) {
        const ax =
          (iq.axesId ? (state.axes ?? []).find((a) => a.id === iq.axesId) : undefined) ??
          state.axes?.[0];
        if (ax) {
          const m = worldToAxesMath(ax, rawW.wx, rawW.wy);
          const snap = (v: number) => round2(Math.round(v * 4) / 4);
          const nextIq = inequalityFromHandleDrag(
            iq,
            dragInfo.handleIndex,
            { x: snap(m.x), y: snap(m.y) },
            ax
          );
          onChangeState(
            recomputeConstraints({
              ...state,
              inequalities: (state.inequalities ?? []).map((item) =>
                item.id === iq.id ? nextIq : item
              ),
            }),
            false
          );
          if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
        }
      }
      return;
    }

    if (dragInfo.kind === 'axes_label') {
      let dx = dragInfo.startDx + (e.clientX - dragInfo.startClientX);
      let dy = dragInfo.startDy + (e.clientY - dragInfo.startClientY);
      const dist = Math.hypot(dx, dy);
      if (dist > 100) {
        dx = (dx / dist) * 100;
        dy = (dy / dist) * 100;
      }
      const nextOffset = { dx: Math.round(dx), dy: Math.round(dy) };
      const nextPos = directionFromDelta(nextOffset.dx, nextOffset.dy);
      onChangeState(
        {
          ...state,
          axes: (state.axes ?? []).map((ax) => {
            if (ax.id !== dragInfo.id) return ax;
            const prevCfg: TikzAxesLabelConfig =
              dragInfo.which === 'unitYLabel'
                ? ax.unitYLabel ?? { text: '$1$', pos: 'left', visible: true }
                : ax[dragInfo.which];
            return {
              ...ax,
              [dragInfo.which]: {
                ...prevCfg,
                pos: nextPos,
                offset: nextOffset,
                visible: true,
              },
            };
          }),
        },
        false
      );
      if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      return;
    }

    if (dragInfo.kind === 'plot_label') {
      let dx = dragInfo.startDx + (e.clientX - dragInfo.startClientX);
      let dy = dragInfo.startDy + (e.clientY - dragInfo.startClientY);
      const dist = Math.hypot(dx, dy);
      if (dist > 120) {
        dx = (dx / dist) * 120;
        dy = (dy / dist) * 120;
      }
      const nextOffset = { dx: Math.round(dx), dy: Math.round(dy) };
      const nextPos = directionFromDelta(nextOffset.dx, nextOffset.dy);
      onChangeState(
        {
          ...state,
          plots: (state.plots ?? []).map((pl) =>
            pl.id === dragInfo.id && pl.label
              ? {
                  ...pl,
                  label: {
                    ...pl.label,
                    pos: nextPos,
                    offset: nextOffset,
                    visible: true,
                  },
                }
              : pl
          ),
        },
        false
      );
      if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      return;
    }

    if (dragInfo.kind === 'number_line') {
      const dx = round2(snappedX - dragInfo.startWx);
      const dy = round2(snappedY - dragInfo.startWy);
      onChangeState(
        {
          ...state,
          numberLines: (state.numberLines ?? []).map((p) =>
            p.id === dragInfo.id
              ? {
                  ...p,
                  originX: round2(dragInfo.startOriginX + dx),
                  originY: round2(dragInfo.startOriginY + dy),
                }
              : p
          ),
        },
        false
      );
      if (!dragInfo.moved) setDragInfo({ ...dragInfo, moved: true });
      return;
    }

    if (dragInfo.kind === 'rotate') {
      const curAngle = (Math.atan2(rawW.wy - dragInfo.pivotY, rawW.wx - dragInfo.pivotX) * 180) / Math.PI;
      const delta = curAngle - dragInfo.startAngle;
      const nextDeg = round2(((dragInfo.initialDeg + delta) % 360 + 360) % 360);
      setTransformAngle(nextDeg);
      applyTransformValues(nextDeg, transformDx, transformDy, transformMode);
      return;
    }

    if (dragInfo.kind === 'translate_all') {
      const dx = round2(dragInfo.initialDx + (snappedX - dragInfo.startWx));
      const dy = round2(dragInfo.initialDy + (snappedY - dragInfo.startWy));
      setTransformDx(dx);
      setTransformDy(dy);
      applyTransformValues(transformAngle, dx, dy, transformMode);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const leftClickCandidate = pendingLeftClickRef.current;
    pendingLeftClickRef.current = null;

    let wasMoved = false;
    if (dragInfo) {
      try {
        if (svgRef.current?.hasPointerCapture(e.pointerId)) {
          svgRef.current.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if capture already released
      }
      if (dragInfo.kind === 'pan') {
        wasMoved = dragInfo.moved;
      } else if (dragInfo.kind === 'marquee') {
        wasMoved = dragInfo.moved;
        if (!dragInfo.moved && !dragInfo.additive) {
          onSelectTargets([]);
        }
      } else if (dragInfo.kind === 'orbit3d') {
        wasMoved = dragInfo.moved;
        if (dragInfo.moved) {
          onChangeState(state, true);
        } else if (activeTool === 'select' && !(e.ctrlKey || e.metaKey)) {
          onSelectTarget(null);
        }
      } else if (
        dragInfo.kind === 'point' ||
        dragInfo.kind === 'multi_move' ||
        dragInfo.kind === 'point_label' ||
        dragInfo.kind === 'label' ||
        dragInfo.kind === 'edge_label' ||
        dragInfo.kind === 'axes_origin' ||
        dragInfo.kind === 'axes_unit_x' ||
        dragInfo.kind === 'axes_unit_y' ||
        dragInfo.kind === 'axes_bound' ||
        dragInfo.kind === 'axes_label' ||
        dragInfo.kind === 'plot_label' ||
        dragInfo.kind === 'inequality_handle' ||
        dragInfo.kind === 'number_line'
      ) {
        wasMoved = dragInfo.moved;
        if (dragInfo.moved) {
          onChangeState(state, true);
        }
      } else {
        wasMoved = true;
      }
      setDragInfo(null);
    }

    if (wasMoved) {
      lastDragMovedRef.current = true;
    }

    if (
      e.button === 0 &&
      leftClickCandidate &&
      !wasMoved &&
      Math.hypot(
        e.clientX - leftClickCandidate.startX,
        e.clientY - leftClickCandidate.startY
      ) <= 8
    ) {
      handledLeftClickOnUpRef.current = true;
      closeEditPanels();
      if (leftClickCandidate.additive) {
        if (!leftClickCandidate.toggledOnDown) {
          onSelectTarget(leftClickCandidate.target, true);
        }
      } else {
        onSelectTarget(leftClickCandidate.target, false);
      }
    }
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 || spacePressed) return;
    closeEditPanels();
    if (lastDragMovedRef.current) {
      lastDragMovedRef.current = false;
      return;
    }
    if (handledLeftClickOnUpRef.current) {
      handledLeftClickOnUpRef.current = false;
      return;
    }
    if (!canSelectDirectly && activeTool !== 'pan') return;
    const { sx, sy } = getLocalPointer(e);
    const hitTarget = findTargetAtScreen(sx, sy);
    if (hitTarget) {
      onSelectTarget(hitTarget, e.ctrlKey || e.metaKey);
    }
  };

  const triggerJumpToCode = (target: SelectableTarget, subPart?: JumpSubPart) => {
    closeEditPanels();
    onSelectTarget(target, false);
    onJumpToCode?.(target, subPart);
  };

  const handleSvgDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 || spacePressed) return;
    const { sx, sy } = getLocalPointer(e);
    if (e.ctrlKey || e.metaKey) {
      const hitTarget = findTargetAtScreen(sx, sy);
      if (hitTarget) {
        e.preventDefault();
        e.stopPropagation();
        triggerJumpToCode(hitTarget);
      }
      return;
    }
    if (is3DMode) return;
    const hitPlot = findPlotAtScreen(sx, sy);
    if (hitPlot) {
      e.stopPropagation();
      openPlotEditorFor(hitPlot.id);
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<SVGSVGElement>) => {
    pendingLeftClickRef.current = null;
    try {
      if (svgRef.current?.hasPointerCapture(e.pointerId)) {
        svgRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    setDragInfo(null);
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    const nextZoom = Math.min(180, Math.max(20, zoom * factor));
    const { sx, sy } = getLocalPointer(e);
    const before = screenToWorldRaw(sx, sy);
    setZoom(nextZoom);
    setPan({
      x: sx - size.width / 2 - before.wx * nextZoom,
      y: sy - size.height / 2 + before.wy * nextZoom,
    });
  };

  const handleCommitLabel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingLabelCoord) return;
    const text = pendingLabelText.trim();
    if (text) {
      const newId = `lbl_${Date.now()}`;
      onChangeState({
        ...state,
        labels: [
          ...state.labels,
          {
            id: newId,
            text,
            x: pendingLabelCoord.x,
            y: pendingLabelCoord.y,
            color: pendingLabelColor,
            fontFamily: pendingLabelFontFamily,
            fontSize: pendingLabelFontSize,
            fontWeight: pendingLabelBold ? 'bold' : 'normal',
            fontStyle: pendingLabelItalic ? 'italic' : 'normal',
          },
        ],
      });
      onSelectTarget({ type: 'label', id: newId });
      onSelectTool('select');
    }
    setPendingLabelCoord(null);
  };

  const handleInsertPendingSymbol = (latexToken: string) => {
    const inp = pendingLabelInputRef.current;
    const { nextText, nextCursor } = insertMathSymbolInText(
      pendingLabelText,
      latexToken,
      inp?.selectionStart,
      inp?.selectionEnd
    );
    setPendingLabelText(nextText);
    requestAnimationFrame(() => {
      if (pendingLabelInputRef.current) {
        pendingLabelInputRef.current.focus();
        pendingLabelInputRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    });
  };

  // Compute grid lines visible in viewport
  const gridElements = useMemo(() => {
    if (!showGrid) return null;
    const topLeft = screenToWorldRaw(0, 0);
    const bottomRight = screenToWorldRaw(size.width, size.height);
    const minX = Math.floor(topLeft.wx) - 1;
    const maxX = Math.ceil(bottomRight.wx) + 1;
    const minY = Math.floor(bottomRight.wy) - 1;
    const maxY = Math.ceil(topLeft.wy) + 1;

    const vLines: React.ReactNode[] = [];
    const hLines: React.ReactNode[] = [];

    for (let x = minX; x <= maxX; x++) {
      const { sx } = worldToScreen(x, 0);
      vLines.push(
        <line
          key={`vx_${x}`}
          x1={sx}
          y1={0}
          x2={sx}
          y2={size.height}
          stroke={x === 0 ? '#cbd5e1' : '#e2e8f0'}
          strokeWidth={1}
        />
      );
    }

    for (let y = minY; y <= maxY; y++) {
      const { sy } = worldToScreen(0, y);
      hLines.push(
        <line
          key={`hy_${y}`}
          x1={0}
          y1={sy}
          x2={size.width}
          y2={sy}
          stroke={y === 0 ? '#cbd5e1' : '#e2e8f0'}
          strokeWidth={1}
        />
      );
    }

    return (
      <g data-editor-ui="true" className="pointer-events-none">
        {vLines}
        {hLines}
      </g>
    );
  }, [showGrid, screenToWorldRaw, size.width, size.height, worldToScreen]);

  // Arrow markers
  const arrowColors = useMemo(() => {
    const set = new Set<string>(['#0f172a', '#2563eb']);
    for (const s of state.segments) {
      if (s.arrow && s.arrow !== 'none') set.add(s.color || '#0f172a');
    }
    for (const a of state.arcs ?? []) {
      if (a.arrow && a.arrow !== 'none') set.add(a.color || '#0f172a');
    }
    for (const ax of state.axes ?? []) {
      set.add(ax.color || '#0f172a');
    }
    return Array.from(set);
  }, [state.segments, state.arcs, state.axes]);

  // Rotation handle position on canvas (0° at top, counter-clockwise positive)
  const gizmoCenterScreen = worldToScreen(centroid.x, centroid.y);
  const rotRad = ((90 + transformAngle) * Math.PI) / 180;
  const handleWorldX = centroid.x + gizmoRadiusWorld * Math.cos(rotRad);
  const handleWorldY = centroid.y + gizmoRadiusWorld * Math.sin(rotRad);
  const rotHandleScreen = worldToScreen(handleWorldX, handleWorldY);

  const cursorClass =
    activeTool === 'pan' || spacePressed || dragInfo?.kind === 'pan' || dragInfo?.kind === 'orbit3d'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'select'
      ? 'cursor-default'
      : 'cursor-crosshair';

  const toolHint = useMemo(() => {
    if (toolNotice) return toolNotice;
    if (activeTool === 'segment_solid' || activeTool === 'segment_dashed') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn điểm đầu (hoặc vùng trống) để vẽ đoạn thẳng'
        : 'Nhấp chọn điểm cuối để hoàn thành đoạn thẳng (ESC để hủy)';
    }
    if (activeTool === 'line') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn điểm thứ nhất của đường thẳng'
        : 'Nhấp chọn điểm thứ hai để vẽ đường thẳng';
    }
    if (activeTool === 'ray') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn gốc của tia'
        : 'Nhấp chọn điểm thứ hai để xác định hướng tia';
    }
    if (activeTool === 'vector') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn điểm gốc véc-tơ'
        : 'Nhấp chọn điểm ngọn véc-tơ';
    }
    if (activeTool === 'midpoint') {
      return draftPointIds.length === 0
        ? 'Nhấp trực tiếp vào một đoạn thẳng hoặc chọn 2 điểm để lấy trung điểm'
        : 'Nhấp chọn điểm thứ hai để dựng trung điểm';
    }
    if (activeTool === 'intersect') {
      return !draftObject
        ? 'Nhấp chọn đối tượng thứ nhất (đoạn thẳng, đường thẳng hoặc đường tròn)'
        : 'Nhấp chọn đối tượng thứ hai để tìm giao điểm';
    }
    if (activeTool === 'circle') {
      return !circleCenterId
        ? 'Nhấp chọn tâm đường tròn'
        : 'Nhấp chọn điểm trên đường tròn để xác định bán kính';
    }
    if (activeTool === 'circle_compass') {
      return 'Nhấp chọn tâm đường tròn để nhập bán kính R';
    }
    if (activeTool === 'polygon') {
      return draftPointIds.length < 3
        ? `Nhấp chọn các đỉnh đa giác (${draftPointIds.length} đỉnh)`
        : 'Nhấp lại đỉnh đầu tiên hoặc bấm nút "Đóng đa giác"';
    }
    if (activeTool === 'regular_polygon') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn đỉnh thứ nhất của đa giác đều'
        : 'Nhấp chọn đỉnh thứ hai để chọn số cạnh';
    }
    if (activeTool === 'tri_general') {
      return `Tam giác thường: Nhấp chọn lần lượt 3 đỉnh A, B, C (${draftPointIds.length}/3)`;
    }
    if (activeTool === 'tri_right') {
      if (draftPointIds.length === 0) return 'Tam giác vuông: Nhấp chọn đỉnh góc vuông A';
      if (draftPointIds.length === 1) return 'Tam giác vuông: Nhấp chọn đỉnh B (cạnh góc vuông thứ nhất)';
      return 'Tam giác vuông: Di chuyển chuột theo phương vuông góc tại A và nhấp đặt đỉnh C';
    }
    if (activeTool === 'tri_isosceles') {
      if (draftPointIds.length === 0) return 'Tam giác cân: Nhấp chọn đỉnh đáy thứ nhất A';
      if (draftPointIds.length === 1) return 'Tam giác cân: Nhấp chọn đỉnh đáy thứ hai B';
      return 'Tam giác cân: Di chuyển chuột trên đường trung trực AB và nhấp đặt đỉnh cân C';
    }
    if (activeTool === 'tri_equilateral') {
      return draftPointIds.length === 0
        ? 'Tam giác đều: Nhấp chọn đỉnh A'
        : 'Tam giác đều: Nhấp chọn đỉnh B để tự dựng đỉnh C đều';
    }
    if (activeTool === 'quad_general') {
      return `Tứ giác thường: Nhấp chọn lần lượt 4 đỉnh A, B, C, D (${draftPointIds.length}/4)`;
    }
    if (activeTool === 'quad_parallelogram') {
      if (draftPointIds.length === 0) return 'Hình bình hành: Nhấp chọn đỉnh A';
      if (draftPointIds.length === 1) return 'Hình bình hành: Nhấp chọn đỉnh B';
      return 'Hình bình hành: Nhấp chọn đỉnh C để tự dựng đỉnh D';
    }
    if (activeTool === 'quad_square') {
      return draftPointIds.length === 0
        ? 'Hình vuông: Nhấp chọn đỉnh A'
        : 'Hình vuông: Nhấp chọn đỉnh B để dựng hình vuông ABCD';
    }
    if (activeTool === 'quad_rectangle') {
      if (draftPointIds.length === 0) return 'Hình chữ nhật: Nhấp chọn đỉnh A';
      if (draftPointIds.length === 1) return 'Hình chữ nhật: Nhấp chọn đỉnh B (cạnh thứ nhất)';
      return 'Hình chữ nhật: Di chuyển chuột để chọn chiều rộng và nhấp hoàn thành';
    }
    if (activeTool === 'quad_trapezoid') {
      if (draftPointIds.length === 0) return 'Hình thang: Nhấp chọn đỉnh đáy A';
      if (draftPointIds.length === 1) return 'Hình thang: Nhấp chọn đỉnh đáy B';
      if (draftPointIds.length === 2) return 'Hình thang: Nhấp chọn đỉnh C thuộc đáy còn lại';
      return 'Hình thang: Di chuyển chuột dọc theo đường song song AB qua C và nhấp đặt đỉnh D';
    }
    if (activeTool === 'quad_isosceles_trapezoid') {
      if (draftPointIds.length === 0) return 'Hình thang cân: Nhấp chọn đỉnh đáy A';
      if (draftPointIds.length === 1) return 'Hình thang cân: Nhấp chọn đỉnh đáy B';
      return 'Hình thang cân: Nhấp chọn đỉnh C để tự đối xứng ra đỉnh D';
    }
    if (activeTool === 'perpendicular') {
      if (draftObject?.type === 'segment') return 'Đã chọn đường chuẩn — hãy nhấp chọn điểm đi qua';
      if (draftPointIds.length === 1) return 'Đã chọn điểm — hãy nhấp chọn đoạn/đường thẳng chuẩn';
      return 'Chọn một điểm và một đoạn/đường thẳng (theo thứ tự bất kỳ) để dựng đường vuông góc';
    }
    if (activeTool === 'parallel') {
      if (draftObject?.type === 'segment') return 'Đã chọn đường chuẩn — hãy nhấp chọn điểm đi qua';
      if (draftPointIds.length === 1) return 'Đã chọn điểm — hãy nhấp chọn đoạn/đường thẳng chuẩn';
      return 'Chọn một điểm và một đoạn/đường thẳng để dựng đường song song';
    }
    if (activeTool === 'perp_bisector') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn đoạn thẳng hoặc lần lượt 2 điểm để dựng đường trung trực'
        : 'Nhấp chọn điểm thứ hai để hoàn thành đường trung trực';
    }
    if (activeTool === 'angle_bisector') {
      return `Chọn 3 điểm A – đỉnh B – C để dựng tia phân giác (${draftPointIds.length}/3)`;
    }
    if (activeTool === 'tangent') {
      if (draftObject?.type === 'circle') return 'Đã chọn đường tròn — hãy nhấp chọn điểm để dựng tiếp tuyến';
      if (draftPointIds.length === 1) return 'Đã chọn điểm — hãy nhấp chọn đường tròn';
      return 'Chọn điểm và đường tròn để dựng tiếp tuyến';
    }
    if (activeTool === 'angle_mark') {
      return `Chọn 3 điểm A – đỉnh B – C để đánh dấu góc / góc vuông (${draftPointIds.length}/3)`;
    }
    if (activeTool === 'measure') {
      return measureMode === 'distance'
        ? draftPointIds.length === 0
          ? 'Đo độ dài: Nhấp đoạn thẳng hoặc 2 điểm'
          : 'Nhấp điểm thứ hai để hiển thị độ dài'
        : `Đo góc: Chọn 3 điểm A – đỉnh B – C (${draftPointIds.length}/3)`;
    }
    if (activeTool === 'reflect') {
      return draftPointIds.length === 0
        ? 'Nhấp chọn điểm cần lấy đối xứng'
        : 'Nhấp chọn tâm đối xứng (điểm) hoặc trục đối xứng (đoạn/đường thẳng)';
    }
    if (activeTool === 'translate') {
      if (!draftPolyId && draftPointIds.length === 0) {
        return 'Phép tịnh tiến: Nhấp chọn điểm (hoặc đa giác) cần tịnh tiến';
      }
      if ((draftPolyId && draftPointIds.length === 0) || (!draftPolyId && draftPointIds.length === 1)) {
        return 'Nhấp chọn véc-tơ có sẵn, hoặc chọn lần lượt điểm gốc → điểm ngọn véc-tơ';
      }
      return 'Nhấp chọn điểm ngọn của véc-tơ tịnh tiến';
    }
    if (activeTool === 'dilate') {
      return !draftPolyId && draftPointIds.length === 0
        ? 'Phép vị tự: Nhấp chọn điểm (hoặc đa giác) cần vị tự'
        : 'Nhấp chọn tâm vị tự O để nhập tỉ số k';
    }
    if (activeTool === 'rotate') {
      return !draftPolyId && draftPointIds.length === 0
        ? 'Phép quay: Nhấp chọn điểm (hoặc đa giác) cần quay'
        : 'Nhấp chọn tâm quay O để nhập góc quay α (°)';
    }
    if (activeTool === 'point') return 'Nhấp lên bảng vẽ để đặt điểm mới';
    if (activeTool === 'point_on_object') {
      return 'Rê chuột và nhấp lên đoạn thẳng, đường thẳng, tia, đường tròn, đồ thị hoặc trục Oxy để đặt điểm';
    }
    if (activeTool === 'plot_point_perp') {
      return 'Rê chuột và nhấp lên đồ thị (hoặc điểm có sẵn) để lấy điểm và vẽ 2 đoạn vuông góc xuống trục Ox, Oy';
    }
    if (activeTool === 'axes') return 'Nhấp lên bảng vẽ để đặt gốc hệ trục tọa độ Oxy';
    if (activeTool === 'label') return 'Nhấp vị trí bất kỳ để chèn nhãn hoặc công thức';
    if (activeTool === 'transform') return 'Kéo tay cầm tròn màu xanh để xoay, hoặc kéo tâm để tịnh tiến';
    if (activeTool === 'number_line') {
      return 'Nhập khoảng (vd. [-2; 1), (0; 3]) trong bảng bên trái → chọn phép toán → bấm «Vẽ lên canvas»';
    }
    if (activeTool === 'inequality') {
      return 'Nhập bất phương trình trong bảng bên trái rồi bấm áp dụng để tô miền nghiệm';
    }
    return null;
  }, [activeTool, draftPointIds.length, draftObject, circleCenterId, measureMode, toolNotice]);

  const handleCanvasContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault();
    const { sx, sy } = getLocalPointer(e);
    const rawW = screenToWorldRaw(sx, sy);
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      target: { type: 'canvas', wx: snapValue(rawW.wx), wy: snapValue(rawW.wy) },
    });
  };

  return (
    <div
      ref={containerRef}
      className="relative flex-1 h-full min-w-0 bg-white overflow-hidden select-none"
    >
      <svg
        ref={svgRef}
        width={size.width}
        height={size.height}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onClick={handleSvgClick}
        onDoubleClick={handleSvgDoubleClick}
        onContextMenu={handleCanvasContextMenu}
        onWheel={handleWheel}
        className={`block w-full h-full touch-none ${cursorClass}`}
      >
        <defs>
          {arrowColors.map((col) => {
            const safeId = col.replace(/[^a-zA-Z0-9]/g, '');
            return (
              <React.Fragment key={safeId}>
                <marker
                  id={`canvas-arrow-end-${safeId}`}
                  viewBox="0 0 16 12"
                  refX="11.2"
                  refY="6"
                  markerWidth="6.4"
                  markerHeight="4.8"
                  orient="auto"
                >
                  <path d="M 1.2 1.4 L 15.2 6 L 1.2 10.6 L 4.8 6 z" fill={col} />
                </marker>
                <marker
                  id={`canvas-arrow-start-${safeId}`}
                  viewBox="0 0 16 12"
                  refX="4.8"
                  refY="6"
                  markerWidth="6.4"
                  markerHeight="4.8"
                  orient="auto"
                >
                  <path d="M 14.8 1.4 L 0.8 6 L 14.8 10.6 L 11.2 6 z" fill={col} />
                </marker>
              </React.Fragment>
            );
          })}
          {state.clipRect && (() => {
            const pMin = worldToScreen(state.clipRect.x1, state.clipRect.y2);
            const pMax = worldToScreen(state.clipRect.x2, state.clipRect.y1);
            return (
              <clipPath id="tikz-canvas-clip">
                <rect
                  x={Math.min(pMin.sx, pMax.sx)}
                  y={Math.min(pMin.sy, pMax.sy)}
                  width={Math.abs(pMax.sx - pMin.sx)}
                  height={Math.abs(pMax.sy - pMin.sy)}
                />
              </clipPath>
            );
          })()}
          {(state.axes ?? []).map((ax) => {
            const pMin = worldToScreen(
              ax.originX + ax.xMin * ax.unitX,
              ax.originY + ax.yMax * ax.unitY
            );
            const pMax = worldToScreen(
              ax.originX + ax.xMax * ax.unitX,
              ax.originY + ax.yMin * ax.unitY
            );
            return (
              <clipPath key={`clip_${ax.id}`} id={`tikz-axes-clip-${ax.id}`}>
                <rect
                  x={Math.min(pMin.sx, pMax.sx)}
                  y={Math.min(pMin.sy, pMax.sy)}
                  width={Math.abs(pMax.sx - pMin.sx)}
                  height={Math.abs(pMax.sy - pMin.sy)}
                />
              </clipPath>
            );
          })}
          {(state.plotFills ?? [])
            .filter((pf) => pf.pattern === 'hatch')
            .map((pf) => {
              const fillCol = pf.fillColor || '#2563eb';
              // Closer to TikZ "north east lines" density / opacity used in TeXstudio textbooks
              const strokeOp = Math.min(1, Math.max(0.45, (pf.opacity ?? 0.45) + 0.25));
              return (
                <pattern
                  key={`hatch_${pf.id}`}
                  id={`plot-fill-hatch-${pf.id}`}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={fillCol}
                    strokeWidth={1.35}
                    strokeOpacity={strokeOp}
                  />
                </pattern>
              );
            })}
          {(state.inequalities ?? [])
            .filter((iq) => !iq.hidden && (iq.fillStyle ?? 'hatch_ne') !== 'solid')
            .map((iq) => {
              const fillCol = iq.color || '#2563eb';
              const style = iq.fillStyle ?? 'hatch_ne';
              const strokeOp = 0.7;
              if (style === 'dots') {
                return (
                  <pattern
                    key={`ineq_hatch_${iq.id}`}
                    id={`ineq-hatch-${iq.id}`}
                    width="8"
                    height="8"
                    patternUnits="userSpaceOnUse"
                  >
                    <circle cx="2" cy="2" r="1.2" fill={fillCol} fillOpacity={strokeOp} />
                  </pattern>
                );
              }
              if (style === 'hatch_cross') {
                return (
                  <pattern
                    key={`ineq_hatch_${iq.id}`}
                    id={`ineq-hatch-${iq.id}`}
                    width="8"
                    height="8"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M0 0 H8 M0 0 V8"
                      stroke={fillCol}
                      strokeWidth={1.1}
                      strokeOpacity={strokeOp}
                      fill="none"
                    />
                  </pattern>
                );
              }
              const rot =
                style === 'hatch_nw' ? -45 : style === 'hatch_h' ? 0 : style === 'hatch_v' ? 90 : 45;
              return (
                <pattern
                  key={`ineq_hatch_${iq.id}`}
                  id={`ineq-hatch-${iq.id}`}
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform={`rotate(${rot})`}
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="6"
                    stroke={fillCol}
                    strokeWidth={1.35}
                    strokeOpacity={strokeOp}
                  />
                </pattern>
              );
            })}
        </defs>

        {/* Coordinate Grid */}
        {gridElements}

        {/* TikZ Grids & Rectangles (Bar charts, shaded boxes) */}
        {(state.rects ?? []).map((r) => {
          const tl = worldToScreen(Math.min(r.x1, r.x2), Math.max(r.y1, r.y2));
          const br = worldToScreen(Math.max(r.x1, r.x2), Math.min(r.y1, r.y2));
          if (r.isGrid) {
            const step = r.step || 1;
            const lines: React.ReactNode[] = [];
            for (let gx = Math.ceil(Math.min(r.x1, r.x2)); gx <= Math.floor(Math.max(r.x1, r.x2)); gx += step) {
              const sx = worldToScreen(gx, 0).sx;
              lines.push(<line key={`gx_${gx}`} x1={sx} y1={tl.sy} x2={sx} y2={br.sy} stroke={r.strokeColor || '#cbd5e1'} strokeWidth={0.8} />);
            }
            for (let gy = Math.ceil(Math.min(r.y1, r.y2)); gy <= Math.floor(Math.max(r.y1, r.y2)); gy += step) {
              const sy = worldToScreen(0, gy).sy;
              lines.push(<line key={`gy_${gy}`} x1={tl.sx} y1={sy} x2={br.sx} y2={sy} stroke={r.strokeColor || '#cbd5e1'} strokeWidth={0.8} />);
            }
            return <g key={r.id}>{lines}</g>;
          }
          return (
            <rect
              key={r.id}
              x={tl.sx}
              y={tl.sy}
              width={Math.max(1, br.sx - tl.sx)}
              height={Math.max(1, br.sy - tl.sy)}
              fill={r.fillColor || 'none'}
              fillOpacity={r.fillOpacity ?? 0.5}
              stroke={r.strokeColor || 'none'}
              strokeWidth={r.lineWidthPt ? r.lineWidthPt * 1.2 : r.strokeColor ? 1.5 : 0}
              clipPath={r.clipped && state.clipRect ? 'url(#tikz-canvas-clip)' : undefined}
            />
          );
        })}

        {/* Interactive Oxy Coordinate Axes */}
        {(state.axes ?? []).map((ax) => {
          if (ax.hidden && !showHiddenPreview) return null;
          const col = ax.color || '#0f172a';
          const safeId = col.replace(/[^a-zA-Z0-9]/g, '');
          const isSelected = isTargetSelected('axes', ax.id);
          const oS = worldToScreen(ax.originX, ax.originY);
          const xStartS = worldToScreen(ax.originX + ax.xMin * ax.unitX, ax.originY);
          const xEndS = worldToScreen(ax.originX + ax.xMax * ax.unitX, ax.originY);
          const yStartS = worldToScreen(ax.originX, ax.originY + ax.yMin * ax.unitY);
          const yEndS = worldToScreen(ax.originX, ax.originY + ax.yMax * ax.unitY);
          const u1xS = worldToScreen(ax.originX + ax.unitX, ax.originY);
          const u1yS = worldToScreen(ax.originX, ax.originY + ax.unitY);

          const xTicks: number[] = [];
          for (let gx = Math.ceil(ax.xMin + 0.05); gx <= Math.floor(ax.xMax - 0.15); gx++) {
            if (gx !== 0) xTicks.push(gx);
          }
          const yTicks: number[] = [];
          for (let gy = Math.ceil(ax.yMin + 0.05); gy <= Math.floor(ax.yMax - 0.15); gy++) {
            if (gy !== 0) yTicks.push(gy);
          }

          const renderAxLabel = (
            which: 'originLabel' | 'xLabel' | 'yLabel' | 'unitXLabel' | 'unitYLabel',
            wx: number,
            wy: number,
            cfg: TikzAxesLabelConfig,
            fontSize = 15
          ) => {
            if (cfg.visible === false || !cfg.text.trim()) return null;
            const s = worldToScreen(wx, wy);
            const base = getLabelOffset(cfg.pos);
            const dx = cfg.offset ? cfg.offset.dx : base.dx;
            const dy = cfg.offset ? cfg.offset.dy : base.dy;
            const anchor = cfg.offset ? 'middle' : base.anchor;
            const baseline = cfg.offset ? 'middle' : 'auto';
            const lx = s.sx + dx;
            const ly = s.sy + dy;
            return (
              <g
                key={`${ax.id}_${which}`}
                onPointerDown={(e) => {
                  const forceMarquee =
                    activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                  if (!canSelectDirectly || e.button !== 0 || spacePressed || forceMarquee) return;
                  e.stopPropagation();
                  closeEditPanels();
                  captureSvgPointer(e.pointerId);
                  const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                  handleSelectablePointerDown(e, axTarget);
                  if (
                    activeTool === 'select' &&
                    !(e.ctrlKey || e.metaKey) &&
                    !tryStartMultiMoveDrag(e, axTarget)
                  ) {
                    setDragInfo({
                      kind: 'axes_label',
                      id: ax.id,
                      which,
                      startDx: dx,
                      startDy: dy,
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      moved: false,
                    });
                  }
                }}
                onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                }}
                className={
                  activeTool === 'select'
                    ? 'cursor-grab active:cursor-grabbing'
                    : canSelectDirectly
                    ? 'cursor-pointer'
                    : ''
                }
              >
                <circle
                  data-editor-ui="true"
                  cx={lx}
                  cy={baseline === 'auto' ? ly - 5 : ly}
                  r={12}
                  fill="transparent"
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor={anchor}
                  dominantBaseline={baseline}
                  fontFamily="Georgia, 'Times New Roman', serif"
                  fontStyle="italic"
                  fontSize={fontSize}
                  fontWeight={which === 'originLabel' ? 600 : 500}
                  fill={isSelected ? '#1d4ed8' : col}
                  className="select-none"
                >
                  {formatMathPreview(cfg.text)}
                </text>
              </g>
            );
          };

          const isDraggingUnitX = dragInfo?.kind === 'axes_unit_x' && dragInfo.id === ax.id;
          const isDraggingUnitY = dragInfo?.kind === 'axes_unit_y' && dragInfo.id === ax.id;
          const isDraggingOrigin = dragInfo?.kind === 'axes_origin' && dragInfo.id === ax.id;

          return (
            <g
              key={ax.id}
              data-editor-ui={ax.hidden ? 'true' : undefined}
              opacity={ax.hidden ? 0.28 : 1}
            >
              {/* Optional internal grid inside axes */}
              {ax.showGrid && (
                <g className="pointer-events-none">
                  {Array.from(
                    { length: Math.max(0, Math.floor(ax.xMax) - Math.ceil(ax.xMin) + 1) },
                    (_, idx) => Math.ceil(ax.xMin) + idx
                  ).map((gx) => {
                    const sx = worldToScreen(ax.originX + gx * ax.unitX, ax.originY).sx;
                    return (
                      <line
                        key={`agx_${gx}`}
                        x1={sx}
                        y1={yEndS.sy}
                        x2={sx}
                        y2={yStartS.sy}
                        stroke="#e2e8f0"
                        strokeWidth={0.9}
                      />
                    );
                  })}
                  {Array.from(
                    { length: Math.max(0, Math.floor(ax.yMax) - Math.ceil(ax.yMin) + 1) },
                    (_, idx) => Math.ceil(ax.yMin) + idx
                  ).map((gy) => {
                    const sy = worldToScreen(ax.originX, ax.originY + gy * ax.unitY).sy;
                    return (
                      <line
                        key={`agy_${gy}`}
                        x1={xStartS.sx}
                        y1={sy}
                        x2={xEndS.sx}
                        y2={sy}
                        stroke="#e2e8f0"
                        strokeWidth={0.9}
                      />
                    );
                  })}
                </g>
              )}

              {/* Selection Glow */}
              {isSelected && (
                <g key="axes-glow" data-editor-ui="true" className="pointer-events-none">
                  <line
                    x1={xStartS.sx}
                    y1={oS.sy}
                    x2={xEndS.sx}
                    y2={oS.sy}
                    stroke="#93c5fd"
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                  <line
                    x1={oS.sx}
                    y1={yStartS.sy}
                    x2={oS.sx}
                    y2={yEndS.sy}
                    stroke="#93c5fd"
                    strokeWidth={7}
                    strokeLinecap="round"
                  />
                </g>
              )}

              {/* X & Y Axis Lines */}
              <line
                key="axes-x-line"
                x1={xStartS.sx}
                y1={oS.sy}
                x2={xEndS.sx}
                y2={oS.sy}
                stroke={col}
                strokeWidth={1.6}
                markerEnd={`url(#canvas-arrow-end-${safeId})`}
                className="pointer-events-none"
              />
              <line
                key="axes-y-line"
                x1={oS.sx}
                y1={yStartS.sy}
                x2={oS.sx}
                y2={yEndS.sy}
                stroke={col}
                strokeWidth={1.6}
                markerEnd={`url(#canvas-arrow-end-${safeId})`}
                className="pointer-events-none"
              />

              {/* Wide clickable hit targets for selecting axes */}
              <line
                key="axes-x-hit"
                data-editor-ui="true"
                x1={xStartS.sx}
                y1={oS.sy}
                x2={xEndS.sx}
                y2={oS.sy}
                stroke="transparent"
                strokeWidth={14}
                onPointerDown={(e) => {
                  const forceMarquee =
                    activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                  if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                    e.stopPropagation();
                    closeEditPanels();
                    captureSvgPointer(e.pointerId);
                    const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                    handleSelectablePointerDown(e, axTarget);
                    tryStartMultiMoveDrag(e, axTarget);
                  }
                }}
                onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                onDoubleClick={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.button === 0 && !spacePressed) {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerJumpToCode({ type: 'axes', id: ax.id }, 'x');
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                }}
                className={canSelectDirectly ? 'cursor-pointer' : ''}
              />
              <line
                key="axes-y-hit"
                data-editor-ui="true"
                x1={oS.sx}
                y1={yStartS.sy}
                x2={oS.sx}
                y2={yEndS.sy}
                stroke="transparent"
                strokeWidth={14}
                onPointerDown={(e) => {
                  const forceMarquee =
                    activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                  if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                    e.stopPropagation();
                    closeEditPanels();
                    captureSvgPointer(e.pointerId);
                    const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                    handleSelectablePointerDown(e, axTarget);
                    tryStartMultiMoveDrag(e, axTarget);
                  }
                }}
                onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                onDoubleClick={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.button === 0 && !spacePressed) {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerJumpToCode({ type: 'axes', id: ax.id }, 'y');
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                }}
                className={canSelectDirectly ? 'cursor-pointer' : ''}
              />

              {/* Unit Tick Marks */}
              {xTicks.map((gx) => {
                const sx = worldToScreen(ax.originX + gx * ax.unitX, ax.originY).sx;
                return (
                  <g key={`axtx_${gx}`} className="pointer-events-none">
                    <line
                      x1={sx}
                      y1={oS.sy - 3.5}
                      x2={sx}
                      y2={oS.sy + 3.5}
                      stroke={col}
                      strokeWidth={1.25}
                    />
                    {ax.tickStyle === 'all_numbers' && (
                      <text
                        x={sx}
                        y={oS.sy + 15}
                        textAnchor="middle"
                        fontFamily="Georgia, serif"
                        fontSize={11}
                        fill={col}
                        className="select-none pointer-events-none"
                      >
                        {gx}
                      </text>
                    )}
                  </g>
                );
              })}
              {yTicks.map((gy) => {
                const sy = worldToScreen(ax.originX, ax.originY + gy * ax.unitY).sy;
                return (
                  <g key={`axty_${gy}`} className="pointer-events-none">
                    <line
                      x1={oS.sx - 3.5}
                      y1={sy}
                      x2={oS.sx + 3.5}
                      y2={sy}
                      stroke={col}
                      strokeWidth={1.25}
                    />
                    {ax.tickStyle === 'all_numbers' && (
                      <text
                        x={oS.sx - 8}
                        y={sy + 3.5}
                        textAnchor="end"
                        fontFamily="Georgia, serif"
                        fontSize={11}
                        fill={col}
                        className="select-none pointer-events-none"
                      >
                        {gy}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Origin Dot */}
              {ax.showUnitDot !== false && (
                <circle cx={oS.sx} cy={oS.sy} r={2.4} fill={col} className="pointer-events-none" />
              )}

              {/* Draggable Labels */}
              {renderAxLabel('originLabel', ax.originX, ax.originY, ax.originLabel, 15)}
              {renderAxLabel('xLabel', ax.originX + ax.xMax * ax.unitX, ax.originY, ax.xLabel, 15)}
              {renderAxLabel('yLabel', ax.originX, ax.originY + ax.yMax * ax.unitY, ax.yLabel, 15)}
              {ax.tickStyle === 'ticks_and_one' &&
                ax.xMax >= 1 &&
                renderAxLabel('unitXLabel', ax.originX + ax.unitX, ax.originY, ax.unitXLabel, 14)}
              {ax.tickStyle === 'ticks_and_one' &&
                ax.unitYLabel?.visible &&
                ax.yMax >= 1 &&
                renderAxLabel('unitYLabel', ax.originX, ax.originY + ax.unitY, ax.unitYLabel, 14)}

              {/* Interactive Editor Handles (hidden on export): shown when axes selected or dragged */}
              {activeTool === 'select' &&
                (isSelected ||
                  isDraggingOrigin ||
                  isDraggingUnitX ||
                  isDraggingUnitY ||
                  (dragInfo?.kind === 'axes_bound' && dragInfo.id === ax.id)) && (
                <g data-editor-ui="true">
                  {/* Origin Handle (O) */}
                  <g
                    onPointerDown={(e) => {
                      const forceMarquee =
                        activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                      if (e.button !== 0 || spacePressed || forceMarquee) return;
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                      handleSelectablePointerDown(e, axTarget);
                      if (!(e.ctrlKey || e.metaKey) && !tryStartMultiMoveDrag(e, axTarget)) {
                        setDragInfo({
                          kind: 'axes_origin',
                          id: ax.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          moved: false,
                        });
                      }
                    }}
                    onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                    onDoubleClick={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.button === 0 && !spacePressed) {
                        e.preventDefault();
                        e.stopPropagation();
                        triggerJumpToCode({ type: 'axes', id: ax.id }, 'origin');
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                    }}
                    className="cursor-move"
                  >
                    <circle
                      cx={oS.sx}
                      cy={oS.sy}
                      r={isSelected || isDraggingOrigin ? 9 : 6.5}
                      fill={isSelected || isDraggingOrigin ? 'rgba(37,99,235,0.16)' : 'rgba(37,99,235,0.08)'}
                      stroke="#2563eb"
                      strokeWidth={isSelected || isDraggingOrigin ? 1.75 : 1}
                    />
                    <title>Kéo để di chuyển gốc tọa độ O</title>
                  </g>

                  {/* Unit-X Spacing Handle at (1, 0) */}
                  <g
                    onPointerDown={(e) => {
                      const forceMarquee =
                        activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                      if (e.button !== 0 || spacePressed || forceMarquee) return;
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                      handleSelectablePointerDown(e, axTarget);
                      if (!(e.ctrlKey || e.metaKey) && !tryStartMultiMoveDrag(e, axTarget)) {
                        setDragInfo({
                          kind: 'axes_unit_x',
                          id: ax.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          moved: false,
                        });
                      }
                    }}
                    onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                    }}
                    className="cursor-ew-resize"
                  >
                    <circle
                      cx={u1xS.sx}
                      cy={u1xS.sy}
                      r={isSelected || isDraggingUnitX ? 8.5 : 6}
                      fill={isSelected || isDraggingUnitX ? 'rgba(5,150,105,0.18)' : 'rgba(5,150,105,0.09)'}
                      stroke="#059669"
                      strokeWidth={isSelected || isDraggingUnitX ? 1.75 : 1}
                    />
                    <title>{`Kéo ngang để đổi khoảng cách đơn vị Ox (${ax.unitX} cm)`}</title>
                  </g>

                  {/* Unit-Y Spacing Handle at (0, 1) */}
                  <g
                    onPointerDown={(e) => {
                      const forceMarquee =
                        activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                      if (e.button !== 0 || spacePressed || forceMarquee) return;
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      const axTarget: SelectableTarget = { type: 'axes', id: ax.id };
                      handleSelectablePointerDown(e, axTarget);
                      if (!(e.ctrlKey || e.metaKey) && !tryStartMultiMoveDrag(e, axTarget)) {
                        setDragInfo({
                          kind: 'axes_unit_y',
                          id: ax.id,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          moved: false,
                        });
                      }
                    }}
                    onClick={(e) => handleElementLeftClick(e, { type: 'axes', id: ax.id })}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openObjectEditUi({ type: 'axes', id: ax.id }, e.clientX, e.clientY);
                    }}
                    className="cursor-ns-resize"
                  >
                    <circle
                      cx={u1yS.sx}
                      cy={u1yS.sy}
                      r={isSelected || isDraggingUnitY ? 8.5 : 6}
                      fill={isSelected || isDraggingUnitY ? 'rgba(5,150,105,0.18)' : 'rgba(5,150,105,0.09)'}
                      stroke="#059669"
                      strokeWidth={isSelected || isDraggingUnitY ? 1.75 : 1}
                    />
                    <title>{`Kéo dọc để đổi khoảng cách đơn vị Oy (${ax.unitY} cm)`}</title>
                  </g>

                  {/* Endpoint length handles when axes selected */}
                  {isSelected && (
                    <>
                      {(
                        [
                          { bound: 'xMin' as const, x: xStartS.sx, y: oS.sy, cur: 'cursor-ew-resize' },
                          { bound: 'xMax' as const, x: xEndS.sx, y: oS.sy, cur: 'cursor-ew-resize' },
                          { bound: 'yMin' as const, x: oS.sx, y: yStartS.sy, cur: 'cursor-ns-resize' },
                          { bound: 'yMax' as const, x: oS.sx, y: yEndS.sy, cur: 'cursor-ns-resize' },
                        ]
                      ).map((bh) => (
                        <rect
                          key={bh.bound}
                          x={bh.x - 4.5}
                          y={bh.y - 4.5}
                          width={9}
                          height={9}
                          rx={2}
                          fill="#ffffff"
                          stroke="#2563eb"
                          strokeWidth={1.6}
                          onPointerDown={(e) => {
                            if (e.button !== 0 || spacePressed) return;
                            e.stopPropagation();
                            captureSvgPointer(e.pointerId);
                            setDragInfo({
                              kind: 'axes_bound',
                              id: ax.id,
                              bound: bh.bound,
                              startClientX: e.clientX,
                              startClientY: e.clientY,
                              moved: false,
                            });
                          }}
                          className={bh.cur}
                        />
                      ))}
                    </>
                  )}

                  {/* Live Drag Feedback Callouts */}
                  {isDraggingUnitX && (
                    <g transform={`translate(${u1xS.sx}, ${u1xS.sy - 22})`} className="pointer-events-none">
                      <rect x={-38} y={-11} width={76} height={20} rx={5} fill="#065f46" />
                      <text x={0} y={2} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#ffffff" className="font-mono">
                        {`1đv = ${ax.unitX}cm`}
                      </text>
                    </g>
                  )}
                  {isDraggingUnitY && (
                    <g transform={`translate(${u1yS.sx + 48}, ${u1yS.sy})`} className="pointer-events-none">
                      <rect x={-38} y={-10} width={76} height={20} rx={5} fill="#065f46" />
                      <text x={0} y={3} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#ffffff" className="font-mono">
                        {`1đv = ${ax.unitY}cm`}
                      </text>
                    </g>
                  )}
                  {isDraggingOrigin && (
                    <g transform={`translate(${oS.sx}, ${oS.sy - 22})`} className="pointer-events-none">
                      <rect x={-42} y={-11} width={84} height={20} rx={5} fill="#1d4ed8" />
                      <text x={0} y={2} textAnchor="middle" fontSize={10.5} fontWeight={600} fill="#ffffff" className="font-mono">
                        {`O(${ax.originX}, ${ax.originY})`}
                      </text>
                    </g>
                  )}
                </g>
              )}
            </g>
          );
        })}

        {/* Shaded Regions Between Function Plots */}
        {(state.plotFills ?? []).map((pf) => {
          if (pf.hidden && !showHiddenPreview) return null;
          const polys = buildPlotFillPolygons(pf, state.plots ?? [], state.axes);
          if (polys.length === 0) return null;
          const p1 = (state.plots ?? []).find((p) => p.id === pf.plot1Id);
          const axId = pf.axesId ?? p1?.axesId;
          const ax = axId ? state.axes?.find((a) => a.id === axId) : state.axes?.[0];
          const clipAttr = ax
            ? `url(#tikz-axes-clip-${ax.id})`
            : state.clipRect
            ? 'url(#tikz-canvas-clip)'
            : undefined;
          const isHatch = pf.pattern === 'hatch';
          const baseOp = Math.max(0.05, Math.min(1, pf.opacity ?? 0.28));

          return (
            <g
              key={pf.id}
              clipPath={clipAttr}
              data-editor-ui={pf.hidden ? 'true' : undefined}
              opacity={pf.hidden ? 0.25 : 1}
              className="pointer-events-none"
            >
              {polys.map((poly, pi) => {
                const ptsAttr = poly
                  .map((w) => {
                    const s = worldToScreen(w.x, w.y);
                    return `${s.sx.toFixed(2)},${s.sy.toFixed(2)}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={`${pf.id}_${pi}`}
                    points={ptsAttr}
                    fill={
                      isHatch
                        ? `url(#plot-fill-hatch-${pf.id})`
                        : pf.fillColor || '#2563eb'
                    }
                    fillOpacity={isHatch ? 1 : baseOp}
                    stroke="none"
                  />
                );
              })}
            </g>
          );
        })}

        {/* Linear inequality regions (ax+by+c ? 0) */}
        {(state.inequalities ?? []).map((iq) => {
          if (iq.hidden && !showHiddenPreview) return null;
          const ax =
            (iq.axesId ? state.axes?.find((a) => a.id === iq.axesId) : undefined) ??
            state.axes?.[0];
          if (!ax) return null;
          const polyMath = shadePolygonForInequality(iq, ax.xMin, ax.xMax, ax.yMin, ax.yMax);
          const ends = clipLineToBox(iq.a, iq.b, iq.c, ax.xMin, ax.xMax, ax.yMin, ax.yMax);
          const clipAttr = `url(#tikz-axes-clip-${ax.id})`;
          const strict = operatorIsStrict(iq.operator);
          const col = iq.color || '#2563eb';
          const showLabel = iq.labelVisible !== false;
          const fillStyle = iq.fillStyle ?? 'hatch_ne';
          const isSolid = fillStyle === 'solid';
          const fillOp = iq.opacity ?? (isSolid ? 0.28 : 1);
          const toScreen = (mx: number, my: number) => {
            const w = axesMathToWorld(ax, mx, my);
            return worldToScreen(w.x, w.y);
          };
          const polyPts = polyMath
            .map((p) => {
              const s = toScreen(p.x, p.y);
              return `${s.sx.toFixed(2)},${s.sy.toFixed(2)}`;
            })
            .join(' ');
          const linePts =
            ends.length >= 2
              ? [toScreen(ends[0].x, ends[0].y), toScreen(ends[1].x, ends[1].y)]
              : null;
          const mid =
            ends.length >= 2
              ? toScreen((ends[0].x + ends[1].x) / 2, (ends[0].y + ends[1].y) / 2)
              : null;
          const isSelected = isTargetSelected('inequality', iq.id);
          const labelText = formatInequalityLabel(iq);
          const labelW = Math.max(46, labelText.length * 7 + 12);
          return (
            <g
              key={iq.id}
              opacity={iq.hidden ? 0.25 : 1}
              data-editor-ui={iq.hidden ? 'true' : undefined}
            >
              {polyPts && (
                <polygon
                  points={polyPts}
                  fill={isSolid ? col : `url(#ineq-hatch-${iq.id})`}
                  fillOpacity={isSolid ? fillOp : 1}
                  stroke="none"
                  clipPath={clipAttr}
                  className="pointer-events-none"
                />
              )}
              {isSelected && linePts && (
                <line
                  data-editor-ui="true"
                  x1={linePts[0].sx}
                  y1={linePts[0].sy}
                  x2={linePts[1].sx}
                  y2={linePts[1].sy}
                  stroke="#93c5fd"
                  strokeWidth={8}
                  strokeLinecap="round"
                  clipPath={clipAttr}
                  className="pointer-events-none"
                />
              )}
              {linePts && (
                <line
                  x1={linePts[0].sx}
                  y1={linePts[0].sy}
                  x2={linePts[1].sx}
                  y2={linePts[1].sy}
                  stroke={col}
                  strokeWidth={2}
                  strokeDasharray={strict ? '6 4' : iq.hidden ? '6 4' : undefined}
                  clipPath={clipAttr}
                  className="pointer-events-none"
                />
              )}
              {linePts && (
                <line
                  data-editor-ui="true"
                  x1={linePts[0].sx}
                  y1={linePts[0].sy}
                  x2={linePts[1].sx}
                  y2={linePts[1].sy}
                  stroke="transparent"
                  strokeWidth={14}
                  clipPath={clipAttr}
                  onPointerDown={(e) => {
                    const forceMarquee =
                      activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                    if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      handleSelectablePointerDown(e, { type: 'inequality', id: iq.id });
                    }
                  }}
                  onClick={(e) => handleElementLeftClick(e, { type: 'inequality', id: iq.id })}
                  onDoubleClick={(e) => {
                    if (e.button !== 0 || spacePressed || is3DMode) return;
                    e.stopPropagation();
                    openIneqEditorFor(iq.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openObjectEditUi({ type: 'inequality', id: iq.id }, e.clientX, e.clientY);
                  }}
                  className={canSelectDirectly ? 'cursor-pointer' : ''}
                />
              )}
              {showLabel && mid && (
                <g
                  onPointerDown={(e) => {
                    const forceMarquee =
                      activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                    if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      handleSelectablePointerDown(e, { type: 'inequality', id: iq.id });
                    }
                  }}
                  onClick={(e) => handleElementLeftClick(e, { type: 'inequality', id: iq.id })}
                  onDoubleClick={(e) => {
                    if (e.button !== 0 || spacePressed || is3DMode) return;
                    e.stopPropagation();
                    openIneqEditorFor(iq.id);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openObjectEditUi({ type: 'inequality', id: iq.id }, e.clientX, e.clientY);
                  }}
                  className={canSelectDirectly ? 'cursor-pointer' : ''}
                >
                  <rect
                    data-editor-ui="true"
                    x={mid.sx + 2}
                    y={mid.sy - 19}
                    width={labelW}
                    height={18}
                    rx={4}
                    fill={isSelected ? 'rgba(147, 197, 253, 0.28)' : 'transparent'}
                    stroke={isSelected ? '#3b82f6' : 'none'}
                    strokeWidth={1}
                  />
                  <text
                    x={mid.sx + 6}
                    y={mid.sy - 6}
                    fill={col}
                    fontSize={11}
                    className="pointer-events-none select-none"
                  >
                    {labelText}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Function Plots */}
        {(state.plots ?? []).map((pl) => {
          if (pl.hidden && !showHiddenPreview) return null;
          const ax = pl.axesId ? state.axes?.find((a) => a.id === pl.axesId) : undefined;
          const clipAttr =
            ax && pl.clipped !== false
              ? `url(#tikz-axes-clip-${ax.id})`
              : pl.clipped && state.clipRect
              ? 'url(#tikz-canvas-clip)'
              : undefined;
          const isSelected = isTargetSelected('plot', pl.id);
          const lblWorld = findPlotLabelWorldPos(pl, ax);

          return (
            <g
              key={pl.id}
              data-editor-ui={pl.hidden ? 'true' : undefined}
              opacity={pl.hidden ? 0.28 : 1}
            >
              <g clipPath={clipAttr}>
                                {pl.samples.map((branch, bi) => {
                  const ptsAttr = branch
                    .map((pt) => {
                      const w = axesMathToWorld(ax, pt.x, pt.y);
                      const s = worldToScreen(w.x, w.y);
                      return `${s.sx.toFixed(2)},${s.sy.toFixed(2)}`;
                    })
                    .join(' ');
                  return (
                    <React.Fragment key={`${pl.id}_${bi}`}>
                      {isSelected && (
                        <polyline
                          key="plot-glow"
                          data-editor-ui="true"
                          points={ptsAttr}
                          fill="none"
                          stroke="#93c5fd"
                          strokeWidth={(pl.lineWidthPt ? pl.lineWidthPt * 1.3 : 2.2) + 6}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="pointer-events-none"
                        />
                      )}
                      <polyline
                        key="plot-stroke"
                        points={ptsAttr}
                        fill="none"
                        stroke={pl.color}
                        strokeWidth={pl.lineWidthPt ? pl.lineWidthPt * 1.3 : 2.2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={
                          pl.style === 'dashed' || pl.hidden
                            ? '6,4'
                            : pl.style === 'dotted'
                            ? '2,4'
                            : undefined
                        }
                        className="pointer-events-none"
                      />
                      <polyline
                        key="plot-hit"
                        data-editor-ui="true"
                        points={ptsAttr}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        onPointerDown={(e) => {
                          const forceMarquee =
                            activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                          if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                            e.stopPropagation();
                            closeEditPanels();
                            captureSvgPointer(e.pointerId);
                            handleSelectablePointerDown(e, { type: 'plot', id: pl.id });
                          }
                        }}
                        onClick={(e) => handleElementLeftClick(e, { type: 'plot', id: pl.id })}
                        onDoubleClick={(e) => {
                          if (e.button !== 0 || spacePressed) return;
                          if (e.ctrlKey || e.metaKey) {
                            e.preventDefault();
                            e.stopPropagation();
                            triggerJumpToCode({ type: 'plot', id: pl.id });
                            return;
                          }
                          if (is3DMode) return;
                          e.stopPropagation();
                          openPlotEditorFor(pl.id);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          openObjectEditUi({ type: 'plot', id: pl.id }, e.clientX, e.clientY);
                        }}
                        className={canSelectDirectly ? 'cursor-pointer' : ''}
                      />
                    </React.Fragment>
                  );
                })}
              </g>

              {/* Draggable Plot Curve Label */}
              {lblWorld && pl.label && (() => {
                const s = worldToScreen(lblWorld.x, lblWorld.y);
                const base = getLabelOffset(pl.label.pos);
                const dx = pl.label.offset ? pl.label.offset.dx : base.dx;
                const dy = pl.label.offset ? pl.label.offset.dy : base.dy;
                const anchor = pl.label.offset ? 'middle' : base.anchor;
                const baseline = pl.label.offset ? 'middle' : 'auto';
                const lx = s.sx + dx;
                const ly = s.sy + dy;
                return (
                  <g
                    onPointerDown={(e) => {
                      const forceMarquee =
                        activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                      if (!canSelectDirectly || e.button !== 0 || spacePressed || forceMarquee) return;
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      handleSelectablePointerDown(e, { type: 'plot', id: pl.id });
                      if (activeTool === 'select' && !(e.ctrlKey || e.metaKey)) {
                        setDragInfo({
                          kind: 'plot_label',
                          id: pl.id,
                          startDx: dx,
                          startDy: dy,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          moved: false,
                        });
                      }
                    }}
                    onClick={(e) => handleElementLeftClick(e, { type: 'plot', id: pl.id })}
                    onDoubleClick={(e) => {
                      if (e.button !== 0 || spacePressed) return;
                      if (e.ctrlKey || e.metaKey) {
                        e.preventDefault();
                        e.stopPropagation();
                        triggerJumpToCode({ type: 'plot', id: pl.id }, 'label');
                        return;
                      }
                      if (is3DMode) return;
                      e.stopPropagation();
                      openPlotEditorFor(pl.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openObjectEditUi({ type: 'plot', id: pl.id }, e.clientX, e.clientY);
                    }}
                    className={
                      activeTool === 'select'
                        ? 'cursor-grab active:cursor-grabbing'
                        : canSelectDirectly
                        ? 'cursor-pointer'
                        : ''
                    }
                  >
                    <circle
                      data-editor-ui="true"
                      cx={lx}
                      cy={baseline === 'auto' ? ly - 5 : ly}
                      r={14}
                      fill="transparent"
                    />
                    <text
                      x={lx}
                      y={ly}
                      textAnchor={anchor}
                      dominantBaseline={baseline}
                      fontFamily="Georgia, 'Times New Roman', serif"
                      fontStyle="italic"
                      fontSize={14}
                      fill={pl.color || '#0f172a'}
                      className="select-none"
                    >
                      {formatMathPreview(pl.label.text)}
                    </text>
                  </g>
                );
              })()}
            </g>
          );
        })}

        {/* Ellipses (Cylinders, Cones, Spheres) */}
        {(state.ellipses ?? []).map((el) => {
          const cs = worldToScreen(el.cx, el.cy);
          return (
            <ellipse
              key={el.id}
              cx={cs.sx}
              cy={cs.sy}
              rx={Math.abs(el.rx) * zoom}
              ry={Math.abs(el.ry) * zoom}
              fill="none"
              stroke={el.color}
              strokeWidth={el.lineWidthPt ? el.lineWidthPt * 1.3 : 2}
              strokeDasharray={el.style === 'dashed' ? '6,4' : undefined}
            />
          );
        })}

        {/* Arcs & Pie Sectors */}
        {(state.arcs ?? []).map((arc) => {
          const d = buildSvgArcPath(
            arc.cx,
            arc.cy,
            arc.radius,
            arc.startDeg,
            arc.endDeg,
            Boolean(arc.isSector),
            worldToScreen
          );
          const safeId = (arc.color || '#0f172a').replace(/[^a-zA-Z0-9]/g, '');
          return (
            <path
              key={arc.id}
              d={d}
              fill={arc.isSector ? arc.fillColor || arc.color : 'none'}
              fillOpacity={arc.isSector ? arc.fillOpacity ?? 0.7 : 0}
              stroke={arc.isSector ? '#ffffff' : arc.color}
              strokeWidth={arc.isSector ? 1.5 : 2}
              markerEnd={
                !arc.isSector && (arc.arrow === '->' || arc.arrow === '<->')
                  ? `url(#canvas-arrow-end-${safeId})`
                  : undefined
              }
              markerStart={
                !arc.isSector && (arc.arrow === '<-' || arc.arrow === '<->')
                  ? `url(#canvas-arrow-start-${safeId})`
                  : undefined
              }
            />
          );
        })}

        {/* Angle & Right-Angle Pics */}
        {(state.pics ?? []).map((pic) => {
          const p1 = displayedPointsMap.get(pic.p1Id);
          const v = displayedPointsMap.get(pic.vertexId);
          const p3 = displayedPointsMap.get(pic.p3Id);
          if (!p1 || !v || !p3) return null;
          const s1 = worldToScreen(p1.x, p1.y);
          const sv = worldToScreen(v.x, v.y);
          const s3 = worldToScreen(p3.x, p3.y);

          if (pic.kind === 'right_angle') {
            const len1 = Math.hypot(s1.sx - sv.sx, s1.sy - sv.sy) || 1;
            const len3 = Math.hypot(s3.sx - sv.sx, s3.sy - sv.sy) || 1;
            const sz = 14;
            const u1x = ((s1.sx - sv.sx) / len1) * sz;
            const u1y = ((s1.sy - sv.sy) / len1) * sz;
            const u3x = ((s3.sx - sv.sx) / len3) * sz;
            const u3y = ((s3.sy - sv.sy) / len3) * sz;
            const corner1x = sv.sx + u1x;
            const corner1y = sv.sy + u1y;
            const corner3x = sv.sx + u3x;
            const corner3y = sv.sy + u3y;
            const outerX = sv.sx + u1x + u3x;
            const outerY = sv.sy + u1y + u3y;
            const pts = `${corner1x},${corner1y} ${outerX},${outerY} ${corner3x},${corner3y}`;
            // 90° text: midpoint between the two leg points, slightly outside the square
            // (matches TeXStudio: midpoint of ($(V)!0.55cm!(P1)$) and ($(V)!0.55cm!(P3)$))
            const lblX = (corner1x + corner3x) / 2 + (outerX - sv.sx) * 0.35;
            const lblY = (corner1y + corner3y) / 2 + (outerY - sv.sy) * 0.35;
            const lblText = pic.label?.trim() || '90°';
            return (
              <g key={pic.id}>
                <polyline
                  points={pts}
                  fill="none"
                  stroke={pic.color || '#0f172a'}
                  strokeWidth={1.5}
                />
                <text
                  x={lblX}
                  y={lblY}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="Georgia, 'Times New Roman', serif"
                  fontStyle="italic"
                  fontSize={12}
                  fill={pic.color || '#0f172a'}
                >
                  {formatMathPreview(lblText)}
                </text>
              </g>
            );
          }

          const a1 = (Math.atan2(p1.y - v.y, p1.x - v.x) * 180) / Math.PI;
          const a3 = (Math.atan2(p3.y - v.y, p3.x - v.x) * 180) / Math.PI;
          let diff = a3 - a1;
          while (diff > 180) diff -= 360;
          while (diff < -180) diff += 360;
          const rWorld = pic.radius || 0.55;
          const d = buildSvgArcPath(v.x, v.y, rWorld, a1, a1 + diff, false, worldToScreen);
          const midRad = (((a1 + diff / 2) * Math.PI) / 180);
          const lblPos = worldToScreen(
            v.x + (rWorld + 0.25) * Math.cos(midRad),
            v.y + (rWorld + 0.25) * Math.sin(midRad)
          );
          return (
            <g key={pic.id}>
              <path d={d} fill="none" stroke={pic.color || '#0f172a'} strokeWidth={1.5} />
              {pic.label && (
                <text
                  x={lblPos.sx}
                  y={lblPos.sy}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontFamily="Georgia, serif"
                  fontStyle="italic"
                  fontSize={13}
                  fill={pic.color || '#0f172a'}
                >
                  {formatMathPreview(pic.label)}
                </text>
              )}
            </g>
          );
        })}

        {/* Polygons */}
        {state.polygons.map((poly) => {
          if (poly.hidden && !showHiddenPreview) return null;
          const pts = poly.pointIds
            .map((id) => displayedPointsMap.get(id))
            .filter((p): p is TikzPoint => Boolean(p));
          if (pts.length < 3) return null;
          const ptsAttr = pts
            .map((p) => {
              const s = worldToScreen(p.x, p.y);
              return `${s.sx},${s.sy}`;
            })
            .join(' ');
          const isSelected = isTargetSelected('polygon', poly.id);

          return (
            <polygon
              key={poly.id}
              data-editor-ui={poly.hidden ? 'true' : undefined}
              points={ptsAttr}
              fill={poly.fillColor}
              fillOpacity={poly.hidden ? Math.min(0.12, poly.opacity * 0.4) : poly.opacity}
              stroke={isSelected ? '#2563eb' : poly.hidden ? '#94a3b8' : 'none'}
              strokeWidth={isSelected ? 2 : poly.hidden ? 1 : 0}
              strokeDasharray={isSelected || poly.hidden ? '4,3' : undefined}
              opacity={poly.hidden ? 0.35 : 1}
              onPointerDown={(e) => {
                const forceMarquee =
                  activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                  e.stopPropagation();
                  closeEditPanels();
                  captureSvgPointer(e.pointerId);
                  const polyTarget: SelectableTarget = { type: 'polygon', id: poly.id };
                  handleSelectablePointerDown(e, polyTarget);
                  tryStartMultiMoveDrag(e, polyTarget);
                }
              }}
              onClick={(e) => handleElementLeftClick(e, { type: 'polygon', id: poly.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openObjectEditUi({ type: 'polygon', id: poly.id }, e.clientX, e.clientY);
              }}
              className={canSelectDirectly ? 'cursor-pointer' : ''}
            />
          );
        })}

        {/* Circles */}
        {state.circles.map((circ) => {
          if (circ.hidden && !showHiddenPreview) return null;
          const center = displayedPointsMap.get(circ.centerId);
          if (!center) return null;
          const cs = worldToScreen(center.x, center.y);
          const rPx = getCircleRadius(circ, displayedPointsMap) * zoom;
          const isSelected =
            isTargetSelected('circle', circ.id) ||
            (draftObject?.type === 'circle' && draftObject.id === circ.id);

          return (
            <g
              key={circ.id}
              data-editor-ui={circ.hidden ? 'true' : undefined}
              opacity={circ.hidden ? 0.28 : 1}
            >
              <circle
                key="circle-stroke"
                cx={cs.sx}
                cy={cs.sy}
                r={rPx}
                fill="none"
                stroke={isSelected ? '#2563eb' : circ.color}
                strokeWidth={isSelected ? 3 : 2}
                strokeDasharray={circ.style === 'dashed' || circ.hidden ? '6,4' : undefined}
                className="pointer-events-none"
              />
              {/* Wide invisible hit target */}
              <circle
                key="circle-hit"
                cx={cs.sx}
                cy={cs.sy}
                r={rPx}
                fill="none"
                stroke="transparent"
                strokeWidth={12}
                onPointerDown={(e) => {
                  const forceMarquee =
                    activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                  if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                    e.stopPropagation();
                    closeEditPanels();
                    captureSvgPointer(e.pointerId);
                    const circTarget: SelectableTarget = { type: 'circle', id: circ.id };
                    handleSelectablePointerDown(e, circTarget);
                    tryStartMultiMoveDrag(e, circTarget);
                  }
                }}
                onClick={(e) => handleElementLeftClick(e, { type: 'circle', id: circ.id })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openObjectEditUi({ type: 'circle', id: circ.id }, e.clientX, e.clientY);
                }}
                className={canSelectDirectly ? 'cursor-pointer' : ''}
              />
            </g>
          );
        })}

        {/* Number-line set problems (SGK style) */}
        {(state.numberLines ?? []).map((nl) => {
          if (nl.hidden && !showHiddenPreview) return null;
          const gap = nl.rowGap ?? 1.4;
          const allTicks = collectTicks(nl);
          const arrowStyle = nl.arrowStyle ?? 'stealth';
          const arrowOpt = getNumberLineArrowOption(arrowStyle);
          const showAllNames = nl.showSetNames !== false;
          const rows: {
            name: string;
            intervals: typeof nl.sets[0]['intervals'];
            color: string;
            showName: boolean;
            isResult: boolean;
          }[] = [];
          if (nl.displayMode === 'stacked') {
            for (const s of nl.sets) {
              rows.push({
                name: s.name,
                intervals: s.intervals,
                color: s.color || '#0f172a',
                showName: showAllNames && s.showName !== false,
                isResult: false,
              });
            }
            if (nl.operation !== 'single') {
              rows.push({
                name: nl.resultName || defaultResultName(nl.sets, nl.operation),
                intervals: nl.resultIntervals ?? [],
                color: '#059669',
                showName: showAllNames && nl.showResultName !== false,
                isResult: true,
              });
            }
          } else if (nl.operation === 'single' && nl.sets[0]) {
            rows.push({
              name: nl.sets[0].name,
              intervals: nl.sets[0].intervals,
              color: nl.sets[0].color || '#0f172a',
              showName: showAllNames && nl.sets[0].showName !== false,
              isResult: false,
            });
          } else {
            rows.push({
              name: nl.resultName || defaultResultName(nl.sets, nl.operation),
              intervals: nl.resultIntervals ?? [],
              color: '#059669',
              showName: showAllNames && nl.showResultName !== false,
              isResult: true,
            });
          }

          const renderArrowHead = (
            tipX: number,
            tipY: number,
            dx: number,
            dy: number,
            key: string
          ) => {
            const nx = -dy;
            const ny = dx;
            if (arrowStyle === 'stealth' || arrowStyle === 'double_stealth') {
              const w1x = tipX - dx * 14 + nx * 5;
              const w1y = tipY - dy * 14 + ny * 5;
              const notchX = tipX - dx * 10.5;
              const notchY = tipY - dy * 10.5;
              const w2x = tipX - dx * 14 - nx * 5;
              const w2y = tipY - dy * 14 - ny * 5;
              return (
                <polygon
                  key={key}
                  points={`${tipX},${tipY} ${w1x},${w1y} ${notchX},${notchY} ${w2x},${w2y}`}
                  fill="#0f172a"
                  stroke="none"
                />
              );
            }
            if (arrowStyle === 'latex') {
              const w1x = tipX - dx * 14 + nx * 4.8;
              const w1y = tipY - dy * 14 + ny * 4.8;
              const ctrlX = tipX - dx * 11.5;
              const ctrlY = tipY - dy * 11.5;
              const w2x = tipX - dx * 14 - nx * 4.8;
              const w2y = tipY - dy * 14 - ny * 4.8;
              return (
                <path
                  key={key}
                  d={`M ${tipX} ${tipY} L ${w1x} ${w1y} Q ${ctrlX} ${ctrlY} ${w2x} ${w2y} Z`}
                  fill="#0f172a"
                  stroke="none"
                />
              );
            }
            if (arrowStyle === 'triangle') {
              const w1x = tipX - dx * 12 + nx * 5.2;
              const w1y = tipY - dy * 12 + ny * 5.2;
              const w2x = tipX - dx * 12 - nx * 5.2;
              const w2y = tipY - dy * 12 - ny * 5.2;
              return (
                <polygon
                  key={key}
                  points={`${tipX},${tipY} ${w1x},${w1y} ${w2x},${w2y}`}
                  fill="#0f172a"
                  stroke="none"
                />
              );
            }
            if (arrowStyle === 'to') {
              const w1x = tipX - dx * 10 + nx * 5.5;
              const w1y = tipY - dy * 10 + ny * 5.5;
              const c1x = tipX - dx * 4.5 + nx * 1.8;
              const c1y = tipY - dy * 4.5 + ny * 1.8;
              const c2x = tipX - dx * 4.5 - nx * 1.8;
              const c2y = tipY - dy * 4.5 - ny * 1.8;
              const w2x = tipX - dx * 10 - nx * 5.5;
              const w2y = tipY - dy * 10 - ny * 5.5;
              return (
                <path
                  key={key}
                  d={`M ${w1x} ${w1y} Q ${c1x} ${c1y} ${tipX} ${tipY} Q ${c2x} ${c2y} ${w2x} ${w2y}`}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth={1.85}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            }
            if (arrowStyle === 'straight_barb') {
              const w1x = tipX - dx * 11 + nx * 5.5;
              const w1y = tipY - dy * 11 + ny * 5.5;
              const w2x = tipX - dx * 11 - nx * 5.5;
              const w2y = tipY - dy * 11 - ny * 5.5;
              return (
                <polyline
                  key={key}
                  points={`${w1x},${w1y} ${tipX},${tipY} ${w2x},${w2y}`}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth={1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            }
            return null;
          };

          const arrowHeadPx =
            arrowStyle === 'none'
              ? 0
              : arrowStyle === 'to'
              ? 10
              : arrowStyle === 'straight_barb'
              ? 11
              : arrowStyle === 'triangle'
              ? 12
              : 14;
          const isOpenHead = arrowStyle === 'to' || arrowStyle === 'straight_barb';
          const hatchHalfW = 0.06;
          const leftArrowClearWorld = arrowOpt.hasLeftArrow
            ? (arrowHeadPx + 2) / zoom + hatchHalfW
            : hatchHalfW;
          const rightArrowClearWorld = arrowOpt.hasRightArrow
            ? (arrowHeadPx + 2) / zoom + hatchHalfW
            : hatchHalfW;
          const hatchLeftLimit = nl.xMin + leftArrowClearWorld;
          const hatchRightLimit = nl.xMax - rightArrowClearWorld;

          const ox = nl.originX ?? 0;
          const oy = nl.originY ?? 0;
          const isFullResult = (nl.resultDetailMode ?? 'full') === 'full';
          const secondaryMarkers = isFullResult ? collectSecondarySetMarkers(nl) : [];

          const renderBracketGraphic = (
            kind: '[' | ']' | '(' | ')',
            bx: number,
            by: number,
            color: string
          ) => {
            const halfH = 9.3;
            let d = '';
            if (kind === '[') {
              d = `M ${bx + 3.7} ${by - halfH} L ${bx} ${by - halfH} L ${bx} ${by + halfH} L ${bx + 3.7} ${by + halfH}`;
            } else if (kind === ']') {
              d = `M ${bx - 3.7} ${by - halfH} L ${bx} ${by - halfH} L ${bx} ${by + halfH} L ${bx - 3.7} ${by + halfH}`;
            } else if (kind === '(') {
              d = `M ${bx + 3.3} ${by - halfH} Q ${bx - 3.3} ${by} ${bx + 3.3} ${by + halfH}`;
            } else {
              d = `M ${bx - 3.3} ${by - halfH} Q ${bx + 3.3} ${by} ${bx - 3.3} ${by + halfH}`;
            }
            return (
              <path
                d={d}
                fill="none"
                stroke={color}
                strokeWidth={1.5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          };

          // Precompute per-row ticks (individual set shows only its own numbers;
          // result shows full ticks in 'full' mode or result-only ticks in 'result_only' mode),
          // collision-free label lanes at size 13, and non-overlapping row Y positions.
          const rowLayouts = (() => {
            let curY = oy;
            return rows.map((row) => {
              const y = curY;
              const useFullTicks = row.isResult && isFullResult;
              const rawTicks = (useFullTicks ? allTicks : collectIntervalTicks(row.intervals)).filter(
                (t) => t >= nl.xMin - 1e-9 && t <= nl.xMax + 1e-9
              );
              const laneRightEdge: number[] = [];
              const tickPlacements = rawTicks.map((t) => {
                const sx = worldToScreen(ox + t, y).sx;
                const label = String(t);
                const halfW = Math.max(6, label.length * 4.2 + 4);
                let lane = 0;
                while (
                  laneRightEdge[lane] !== undefined &&
                  sx - halfW < laneRightEdge[lane] + 6
                ) {
                  lane += 1;
                }
                laneRightEdge[lane] = sx + halfW;
                return { t, label, sx, lane };
              });
              const maxLane = tickPlacements.reduce((m, tp) => Math.max(m, tp.lane), 0);
              const stepWorld = Math.max(gap, (76 + maxLane * 16) / zoom);
              curY -= stepWorld;
              return { row, y, tickPlacements, useFullTicks };
            });
          })();

          const canInteractNL = canSelectDirectly;
          const isNlSelected = isTargetSelected('number_line', nl.id);
          const nlBounds = isNlSelected ? getNumberLineScreenBounds(nl) : null;

          return (
            <g
              key={nl.id}
              data-number-line={nl.id}
              data-editor-ui={nl.hidden ? 'true' : undefined}
              opacity={nl.hidden ? 0.28 : 1}
              style={{ cursor: canInteractNL ? 'grab' : 'pointer' }}
              onPointerDown={(e) => {
                const forceMarquee =
                  activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                if (e.button !== 0 || spacePressed || forceMarquee || !canInteractNL) return;
                e.stopPropagation();
                closeEditPanels();
                captureSvgPointer(e.pointerId);
                const nlTarget: SelectableTarget = { type: 'number_line', id: nl.id };
                handleSelectablePointerDown(e, nlTarget);
                if (!tryStartMultiMoveDrag(e, nlTarget) && !(e.ctrlKey || e.metaKey)) {
                  const { sx, sy } = getLocalPointer(e);
                  const rawW = screenToWorldRaw(sx, sy);
                  setDragInfo({
                    kind: 'number_line',
                    id: nl.id,
                    startWx: snapValue(rawW.wx),
                    startWy: snapValue(rawW.wy),
                    startOriginX: nl.originX ?? 0,
                    startOriginY: nl.originY ?? 0,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    moved: false,
                  });
                }
              }}
              onClick={(e) => handleElementLeftClick(e, { type: 'number_line', id: nl.id })}
              onDoubleClick={(e) => {
                if (e.button !== 0 || spacePressed) return;
                e.stopPropagation();
                setDragInfo(null);
                openNumberLineEditorFor(nl.id);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openObjectEditUi({ type: 'number_line', id: nl.id }, e.clientX, e.clientY);
              }}
            >
              {nlBounds && (
                <rect
                  data-editor-ui="true"
                  x={nlBounds.minSx - 4}
                  y={nlBounds.minSy - 4}
                  width={nlBounds.maxSx - nlBounds.minSx + 8}
                  height={nlBounds.maxSy - nlBounds.minSy + 8}
                  rx={8}
                  fill="#3b82f6"
                  fillOpacity={0.04}
                  stroke="#3b82f6"
                  strokeWidth={1.5}
                  strokeDasharray="5 4"
                  className="pointer-events-none"
                />
              )}
              {rowLayouts.map(({ row, y, tickPlacements, useFullTicks }, rowIdx) => {
                const leftS = worldToScreen(ox + nl.xMin, y);
                const rightS = worldToScreen(ox + nl.xMax, y);
                const axDx = rightS.sx - leftS.sx;
                const axDy = rightS.sy - leftS.sy;
                const axLen = Math.hypot(axDx, axDy) || 1;
                const ux = axDx / axLen;
                const uy = axDy / axLen;

                const lineStartX = arrowOpt.hasLeftArrow
                  ? leftS.sx + ux * (isOpenHead ? 1.5 : 10.5)
                  : leftS.sx;
                const lineStartY = arrowOpt.hasLeftArrow
                  ? leftS.sy + uy * (isOpenHead ? 1.5 : 10.5)
                  : leftS.sy;
                const lineEndX = arrowOpt.hasRightArrow
                  ? rightS.sx - ux * (isOpenHead ? 1.5 : 10.5)
                  : rightS.sx;
                const lineEndY = arrowOpt.hasRightArrow
                  ? rightS.sy - uy * (isOpenHead ? 1.5 : 10.5)
                  : rightS.sy;

                const minHatchSx = leftS.sx + (arrowOpt.hasLeftArrow ? arrowHeadPx + 1.5 : 1);
                const maxHatchSx = rightS.sx - (arrowOpt.hasRightArrow ? arrowHeadPx + 1.5 : 1);
                const baseLabelSy = leftS.sy + Math.max(25, 0.38 * zoom);

                const exterior = complementIntervals(row.intervals);
                const hatches: React.ReactNode[] = [];
                for (const iv of exterior) {
                  const a = Number.isFinite(iv.left)
                    ? Math.max(iv.left + hatchHalfW, hatchLeftLimit)
                    : hatchLeftLimit;
                  const b = Number.isFinite(iv.right)
                    ? Math.min(iv.right - hatchHalfW, hatchRightLimit)
                    : hatchRightLimit;
                  if (!(b > a + 0.02)) continue;
                  const pushHatch = (hx: number, suffix = '') => {
                    const p1 = worldToScreen(ox + hx - hatchHalfW, y - 0.12);
                    const p2 = worldToScreen(ox + hx + hatchHalfW, y + 0.12);
                    if (p1.sx < minHatchSx || p2.sx > maxHatchSx) return;
                    hatches.push(
                      <line
                        key={`h_${rowIdx}_${hx}${suffix}`}
                        x1={p1.sx}
                        y1={p1.sy}
                        x2={p2.sx}
                        y2={p2.sy}
                        stroke="#64748b"
                        strokeWidth={1}
                      />
                    );
                  };
                  if (b - a < 0.18) {
                    pushHatch((a + b) / 2);
                  } else {
                    let lastX = a;
                    for (let x = a; x <= b + 1e-6; x += 0.18) {
                      pushHatch(x);
                      lastX = x;
                    }
                    if (!Number.isFinite(iv.right) && b - lastX > 0.08) {
                      pushHatch(b, '_end');
                    }
                  }
                }
                return (
                  <g key={`${nl.id}_row_${rowIdx}`}>
                    {/* generous transparent hit target for easy dragging and double-clicking */}
                    <rect
                      x={Math.min(leftS.sx, rightS.sx) - 12}
                      y={Math.min(leftS.sy, rightS.sy) - 24}
                      width={Math.abs(rightS.sx - leftS.sx) + 24}
                      height={58}
                      fill="transparent"
                    />
                    {/* axis line */}
                    <line
                      x1={lineStartX}
                      y1={lineStartY}
                      x2={lineEndX}
                      y2={lineEndY}
                      stroke="#0f172a"
                      strokeWidth={2}
                      strokeLinecap="round"
                    />
                    {/* arrow heads */}
                    {arrowOpt.hasLeftArrow &&
                      renderArrowHead(leftS.sx, leftS.sy, -ux, -uy, `arrL_${rowIdx}`)}
                    {arrowOpt.hasRightArrow &&
                      renderArrowHead(rightS.sx, rightS.sy, ux, uy, `arrR_${rowIdx}`)}
                    {hatches}
                    {tickPlacements.map((tp) => {
                      const axisPt = worldToScreen(ox + tp.t, y);
                      const labelY = baseLabelSy + tp.lane * 16;
                      return (
                        <g key={`tick_${rowIdx}_${tp.t}`}>
                          {tp.lane > 0 && (
                            <line
                              x1={axisPt.sx}
                              y1={axisPt.sy}
                              x2={axisPt.sx}
                              y2={labelY - 12}
                              stroke="#94a3b8"
                              strokeWidth={0.9}
                              strokeDasharray="2 2"
                            />
                          )}
                          <text
                            x={tp.sx}
                            y={labelY}
                            textAnchor="middle"
                            fontSize={13}
                            fontWeight={500}
                            fill="#1e293b"
                          >
                            {tp.label}
                          </text>
                        </g>
                      );
                    })}
                    {row.intervals.map((iv, ii) => {
                      const nodes: React.ReactNode[] = [];
                      const isSingletonIv = (item: typeof iv) =>
                        Number.isFinite(item.left) &&
                        Number.isFinite(item.right) &&
                        Math.abs(item.left - item.right) < 1e-9 &&
                        item.leftClosed &&
                        item.rightClosed;
                      if (isSingletonIv(iv)) {
                        if (iv.left >= nl.xMin && iv.left <= nl.xMax) {
                          const p = worldToScreen(ox + iv.left, y);
                          nodes.push(
                            <circle
                              key={`pt_${ii}`}
                              cx={p.sx}
                              cy={p.sy}
                              r={4.5}
                              fill={row.color}
                            />
                          );
                        }
                        return <g key={`br_${rowIdx}_${ii}`}>{nodes}</g>;
                      }
                      const prevIv = ii > 0 ? row.intervals[ii - 1] : null;
                      const nextIv = ii < row.intervals.length - 1 ? row.intervals[ii + 1] : null;
                      const leftShared =
                        prevIv !== null &&
                        !isSingletonIv(prevIv) &&
                        Math.abs(iv.left - prevIv.right) < 1e-9;
                      const rightShared =
                        nextIv !== null &&
                        !isSingletonIv(nextIv) &&
                        Math.abs(iv.right - nextIv.left) < 1e-9;
                      if (Number.isFinite(iv.left) && iv.left >= nl.xMin && iv.left <= nl.xMax) {
                        const p = worldToScreen(ox + iv.left, y);
                        const bx = p.sx + (leftShared ? 3 : 0);
                        const brKind: '[' | '(' = iv.leftClosed ? '[' : '(';
                        nodes.push(
                          <g
                            key={`L_${ii}`}
                            className="cursor-pointer select-none"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const updated = recomputeNumberLineProblem({
                                ...nl,
                                sets: nl.sets.map((s) => ({
                                  ...s,
                                  intervals: s.intervals.map((x) =>
                                    Math.abs(x.left - iv.left) < 1e-9 &&
                                    Math.abs(x.right - iv.right) < 1e-9
                                      ? { ...x, leftClosed: !x.leftClosed }
                                      : x
                                  ),
                                })),
                              });
                              onChangeState(
                                {
                                  ...state,
                                  numberLines: (state.numberLines ?? []).map((p) =>
                                    p.id === nl.id ? updated : p
                                  ),
                                },
                                true
                              );
                            }}
                          >
                            <rect
                              x={bx - 8}
                              y={p.sy - 16}
                              width={16}
                              height={32}
                              fill="transparent"
                            />
                            {renderBracketGraphic(brKind, bx, p.sy, row.color)}
                          </g>
                        );
                      }
                      if (Number.isFinite(iv.right) && iv.right >= nl.xMin && iv.right <= nl.xMax) {
                        const p = worldToScreen(ox + iv.right, y);
                        const bx = p.sx - (rightShared ? 3 : 0);
                        const brKind: ']' | ')' = iv.rightClosed ? ']' : ')';
                        nodes.push(
                          <g
                            key={`R_${ii}`}
                            className="cursor-pointer select-none"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              const updated = recomputeNumberLineProblem({
                                ...nl,
                                sets: nl.sets.map((s) => ({
                                  ...s,
                                  intervals: s.intervals.map((x) =>
                                    Math.abs(x.left - iv.left) < 1e-9 &&
                                    Math.abs(x.right - iv.right) < 1e-9
                                      ? { ...x, rightClosed: !x.rightClosed }
                                      : x
                                  ),
                                })),
                              });
                              onChangeState(
                                {
                                  ...state,
                                  numberLines: (state.numberLines ?? []).map((p) =>
                                    p.id === nl.id ? updated : p
                                  ),
                                },
                                true
                              );
                            }}
                          >
                            <rect
                              x={bx - 8}
                              y={p.sy - 16}
                              width={16}
                              height={32}
                              fill="transparent"
                            />
                            {renderBracketGraphic(brKind, bx, p.sy, row.color)}
                          </g>
                        );
                      }
                      return <g key={`br_${rowIdx}_${ii}`}>{nodes}</g>;
                    })}
                    {/* In 'full' mode on result row, also draw brackets/dots on excluded/hatched endpoints from input sets */}
                    {useFullTicks &&
                      secondaryMarkers.map((m, mi) => {
                        if (m.x < nl.xMin - 1e-9 || m.x > nl.xMax + 1e-9) return null;
                        const p = worldToScreen(ox + m.x, y);
                        if (m.kind === 'singleton') {
                          return (
                            <circle
                              key={`sec_${rowIdx}_${mi}`}
                              cx={p.sx}
                              cy={p.sy}
                              r={4}
                              fill="#ffffff"
                              stroke="#475569"
                              strokeWidth={1.6}
                            />
                          );
                        }
                        const brKind: '[' | '(' | ']' | ')' =
                          m.kind === 'left_closed'
                            ? '['
                            : m.kind === 'left_open'
                            ? '('
                            : m.kind === 'right_closed'
                            ? ']'
                            : ')';
                        const shift =
                          m.sharedSide === 'right' ? 3 : m.sharedSide === 'left' ? -3 : 0;
                        return (
                          <g key={`sec_${rowIdx}_${mi}`}>
                            {renderBracketGraphic(brKind, p.sx + shift, p.sy, '#475569')}
                          </g>
                        );
                      })}
                    {/* set name (optional) */}
                    {row.showName && row.name.trim() && (
                      <text
                        x={leftS.sx}
                        y={leftS.sy - Math.max(24, 0.38 * zoom)}
                        fontSize={13}
                        fontWeight={600}
                        fill={row.color}
                      >
                        {row.name}
                      </text>
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}

        {/* Segments, Rays & Infinite Lines */}
        {state.segments.map((seg) => {
          if (seg.hidden && !showHiddenPreview) return null;
          const p1 = displayedPointsMap.get(seg.from);
          const p2 = displayedPointsMap.get(seg.to);
          if (!p1 || !p2) return null;
          const s1 = worldToScreen(p1.x, p1.y);
          const s2 = worldToScreen(p2.x, p2.y);
          const ext = getScreenEndpointsForSegmentKind(s1, s2, seg.kind, size.width, size.height);
          const isSelected =
            isTargetSelected('segment', seg.id) ||
            (draftObject?.type === 'segment' && draftObject.id === seg.id);
          const isHalo = seg.color.toLowerCase() === '#ffffff';
          const sw = seg.lineWidthPt
            ? seg.lineWidthPt * 1.35
            : seg.thickness === 'very thick'
            ? 3.2
            : seg.thickness === 'thin'
            ? 1.4
            : 2.2;
          const safeId = (seg.color || '#0f172a').replace(/[^a-zA-Z0-9]/g, '');

          return (
            <g
              key={seg.id}
              data-editor-ui={seg.hidden ? 'true' : undefined}
              opacity={seg.hidden ? 0.28 : 1}
            >
              {isSelected && (
                <line
                  key="seg-glow"
                  data-editor-ui="true"
                  x1={ext.x1}
                  y1={ext.y1}
                  x2={ext.x2}
                  y2={ext.y2}
                  stroke="#93c5fd"
                  strokeWidth={sw + 6}
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
              )}
              <line
                key="seg-stroke"
                x1={ext.x1}
                y1={ext.y1}
                x2={ext.x2}
                y2={ext.y2}
                stroke={seg.color}
                strokeWidth={sw}
                strokeLinecap={seg.arrow && seg.arrow !== 'none' ? 'butt' : 'round'}
                strokeDasharray={
                  seg.style === 'dashed' || seg.hidden
                    ? '7,5'
                    : seg.style === 'dotted'
                    ? '2,4'
                    : undefined
                }
                markerEnd={
                  seg.arrow === '->' || seg.arrow === '<->'
                    ? `url(#canvas-arrow-end-${safeId})`
                    : undefined
                }
                markerStart={
                  seg.arrow === '<-' || seg.arrow === '<->'
                    ? `url(#canvas-arrow-start-${safeId})`
                    : undefined
                }
                className="pointer-events-none"
              />
              {/* Wide invisible hit target */}
              {!isHalo && (
                <line
                  key="seg-hit"
                  x1={ext.x1}
                  y1={ext.y1}
                  x2={ext.x2}
                  y2={ext.y2}
                  stroke="transparent"
                  strokeWidth={14}
                  onPointerDown={(e) => {
                    const forceMarquee =
                      activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                    if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      const segTarget: SelectableTarget = { type: 'segment', id: seg.id };
                      handleSelectablePointerDown(e, segTarget);
                      tryStartMultiMoveDrag(e, segTarget);
                    }
                  }}
                  onClick={(e) => handleElementLeftClick(e, { type: 'segment', id: seg.id })}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openObjectEditUi({ type: 'segment', id: seg.id }, e.clientX, e.clientY);
                  }}
                  className={canSelectDirectly ? 'cursor-pointer' : ''}
                />
              )}
            </g>
          );
        })}

        {/* Rubber-band previews for drawing tools */}
        {(activeTool === 'segment_solid' ||
          activeTool === 'segment_dashed' ||
          activeTool === 'line' ||
          activeTool === 'ray' ||
          activeTool === 'vector' ||
          activeTool === 'regular_polygon') &&
          draftPointIds.length === 1 &&
          displayedPointsMap.get(draftPointIds[0]) && (() => {
            const p1 = displayedPointsMap.get(draftPointIds[0])!;
            const s1 = worldToScreen(p1.x, p1.y);
            const s2 = worldToScreen(
              snapValue(cursorWorld.x),
              snapValue(cursorWorld.y)
            );
            const ext = getScreenEndpointsForSegmentKind(
              s1,
              s2,
              activeTool === 'line' ? 'line' : activeTool === 'ray' ? 'ray' : 'segment',
              size.width,
              size.height
            );
            return (
              <line
                data-editor-ui="true"
                x1={ext.x1}
                y1={ext.y1}
                x2={ext.x2}
                y2={ext.y2}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="5,4"
                className="pointer-events-none"
              />
            );
          })()}

        {activeTool === 'translate' &&
          ((draftPolyId && draftPointIds.length === 1) ||
            (!draftPolyId && draftPointIds.length === 2)) && (() => {
            const fromId = draftPolyId ? draftPointIds[0] : draftPointIds[1];
            const fromPt = displayedPointsMap.get(fromId);
            if (!fromPt) return null;
            const s1 = worldToScreen(fromPt.x, fromPt.y);
            const s2 = worldToScreen(snapValue(cursorWorld.x), snapValue(cursorWorld.y));
            return (
              <line
                data-editor-ui="true"
                x1={s1.sx}
                y1={s1.sy}
                x2={s2.sx}
                y2={s2.sy}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="5,4"
                markerEnd="url(#canvas-arrow-end-2563eb)"
                className="pointer-events-none"
              />
            );
          })()}

        {activeTool === 'circle' &&
          circleCenterId &&
          displayedPointsMap.get(circleCenterId) && (() => {
            const center = displayedPointsMap.get(circleCenterId)!;
            const cs = worldToScreen(center.x, center.y);
            const rPx =
              distance(
                center.x,
                center.y,
                snapValue(cursorWorld.x),
                snapValue(cursorWorld.y)
              ) * zoom;
            return (
              <circle
                data-editor-ui="true"
                cx={cs.sx}
                cy={cs.sy}
                r={Math.max(4, rPx)}
                fill="none"
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="5,4"
                className="pointer-events-none"
              />
            );
          })()}

        {activeTool === 'polygon' &&
          draftPointIds.length > 0 && (() => {
            const pts = draftPointIds
              .map((id) => displayedPointsMap.get(id))
              .filter((p): p is TikzPoint => Boolean(p))
              .map((p) => worldToScreen(p.x, p.y));
            const cur = worldToScreen(
              snapValue(cursorWorld.x),
              snapValue(cursorWorld.y)
            );
            const allPts = [...pts, cur]
              .map((p) => `${p.sx},${p.sy}`)
              .join(' ');
            return (
              <polyline
                data-editor-ui="true"
                points={allPts}
                fill="#2563eb"
                fillOpacity={0.08}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="5,4"
                className="pointer-events-none"
              />
            );
          })()}

        {/* Live Rubber-Band Previews for 2D Basic Triangles & Quadrilaterals */}
        {isBasicShape2DTool(activeTool) &&
          draftPointIds.length > 0 && (() => {
            const pts = draftPointIds
              .map((id) => displayedPointsMap.get(id))
              .filter((p): p is TikzPoint => Boolean(p));
            if (pts.length === 0) return null;
            const curW = { x: snapValue(cursorWorld.x), y: snapValue(cursorWorld.y) };

            let previewVertices: { x: number; y: number }[] = [];
            let guideLine: { a: { x: number; y: number }; b: { x: number; y: number } } | null = null;
            let rightAnglePreview: { p1: { x: number; y: number }; v: { x: number; y: number }; p3: { x: number; y: number } } | null = null;

            if (pts.length === 1) {
              const pA = pts[0];
              if (activeTool === 'tri_equilateral') {
                const pC = computeEquilateralTriangleThirdPoint(pA, curW);
                previewVertices = [pA, curW, pC];
              } else if (activeTool === 'quad_square') {
                const { c, d } = computeSquarePoints(pA, curW);
                previewVertices = [pA, curW, c, d];
              } else {
                previewVertices = [pA, curW];
              }
            } else if (pts.length === 2) {
              const [pA, pB] = pts;
              if (activeTool === 'tri_right') {
                const { c } = computeRightTriangleThirdPoint(pA, pB, curW, snapStep);
                previewVertices = [pA, pB, c];
                rightAnglePreview = { p1: pB, v: pA, p3: c };
              } else if (activeTool === 'tri_isosceles') {
                const { c, mid } = computeIsoscelesTriangleApex(pA, pB, curW, snapStep);
                previewVertices = [pA, pB, c];
                guideLine = { a: mid, b: c };
              } else if (activeTool === 'quad_parallelogram') {
                const pD = computeParallelogramFourthPoint(pA, pB, curW);
                previewVertices = [pA, pB, curW, pD];
              } else if (activeTool === 'quad_rectangle') {
                const { c, d } = computeRectanglePoints(pA, pB, curW, snapStep);
                previewVertices = [pA, pB, c, d];
              } else if (activeTool === 'quad_isosceles_trapezoid') {
                const { d, flipOrder, mid } = computeIsoscelesTrapezoidFourthPoint(pA, pB, curW);
                previewVertices = flipOrder ? [pA, pB, d, curW] : [pA, pB, curW, d];
                guideLine = {
                  a: { x: (curW.x + d.x) / 2, y: (curW.y + d.y) / 2 },
                  b: mid,
                };
              } else {
                previewVertices = [pA, pB, curW];
              }
            } else if (pts.length === 3) {
              const [pA, pB, pC] = pts;
              if (activeTool === 'quad_trapezoid') {
                const { d, flipOrder } = computeTrapezoidFourthPoint(pA, pB, pC, curW, snapStep);
                previewVertices = flipOrder ? [pA, pB, d, pC] : [pA, pB, pC, d];
                guideLine = { a: pC, b: d };
              } else {
                previewVertices = [pA, pB, pC, curW];
              }
            }

            if (previewVertices.length < 2) return null;
            const screenPts = previewVertices.map((v) => worldToScreen(v.x, v.y));
            const ptsAttr = screenPts.map((s) => `${s.sx},${s.sy}`).join(' ');

            return (
              <g data-editor-ui="true" className="pointer-events-none">
                {guideLine && (() => {
                  const g1 = worldToScreen(guideLine.a.x, guideLine.a.y);
                  const g2 = worldToScreen(guideLine.b.x, guideLine.b.y);
                  return (
                    <line
                      x1={g1.sx}
                      y1={g1.sy}
                      x2={g2.sx}
                      y2={g2.sy}
                      stroke="#64748b"
                      strokeWidth={1.25}
                      strokeDasharray="3,3"
                    />
                  );
                })()}

                {previewVertices.length >= 3 ? (
                  <polygon
                    points={ptsAttr}
                    fill="#2563eb"
                    fillOpacity={0.1}
                    stroke="#2563eb"
                    strokeWidth={2}
                    strokeDasharray="5,4"
                  />
                ) : (
                  <line
                    x1={screenPts[0].sx}
                    y1={screenPts[0].sy}
                    x2={screenPts[1].sx}
                    y2={screenPts[1].sy}
                    stroke="#2563eb"
                    strokeWidth={2}
                    strokeDasharray="5,4"
                  />
                )}

                {rightAnglePreview && (() => {
                  const sV = worldToScreen(rightAnglePreview.v.x, rightAnglePreview.v.y);
                  const s1 = worldToScreen(rightAnglePreview.p1.x, rightAnglePreview.p1.y);
                  const s3 = worldToScreen(rightAnglePreview.p3.x, rightAnglePreview.p3.y);
                  const l1 = Math.hypot(s1.sx - sV.sx, s1.sy - sV.sy);
                  const l3 = Math.hypot(s3.sx - sV.sx, s3.sy - sV.sy);
                  if (l1 < 8 || l3 < 8) return null;
                  const r = Math.min(12, l1 * 0.35, l3 * 0.35);
                  const u1x = ((s1.sx - sV.sx) / l1) * r;
                  const u1y = ((s1.sy - sV.sy) / l1) * r;
                  const u3x = ((s3.sx - sV.sx) / l3) * r;
                  const u3y = ((s3.sy - sV.sy) / l3) * r;
                  return (
                    <polyline
                      points={`${sV.sx + u1x},${sV.sy + u1y} ${sV.sx + u1x + u3x},${sV.sy + u1y + u3y} ${sV.sx + u3x},${sV.sy + u3y}`}
                      fill="none"
                      stroke="#2563eb"
                      strokeWidth={1.4}
                    />
                  );
                })()}

                {screenPts.map((sp, i) => (
                  <circle
                    key={i}
                    cx={sp.sx}
                    cy={sp.sy}
                    r={3.5}
                    fill="#ffffff"
                    stroke="#2563eb"
                    strokeWidth={1.75}
                  />
                ))}
              </g>
            );
          })()}

        {(activeTool === 'point_on_object' || activeTool === 'plot_point_perp') &&
          hoverSnapPreview &&
          (() => {
            const sp = worldToScreen(hoverSnapPreview.wx, hoverSnapPreview.wy);
            const spX = hoverSnapPreview.perpX
              ? worldToScreen(hoverSnapPreview.perpX.wx, hoverSnapPreview.perpX.wy)
              : null;
            const spY = hoverSnapPreview.perpY
              ? worldToScreen(hoverSnapPreview.perpY.wx, hoverSnapPreview.perpY.wy)
              : null;
            const pillW = Math.max(110, hoverSnapPreview.label.length * 6.4 + 16);
            return (
              <g data-editor-ui="true" className="pointer-events-none">
                {spX && (
                  <line
                    x1={sp.sx}
                    y1={sp.sy}
                    x2={spX.sx}
                    y2={spX.sy}
                    stroke="#0284c7"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                )}
                {spY && (
                  <line
                    x1={sp.sx}
                    y1={sp.sy}
                    x2={spY.sx}
                    y2={spY.sy}
                    stroke="#0284c7"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                  />
                )}
                <circle
                  cx={sp.sx}
                  cy={sp.sy}
                  r={8}
                  fill="rgba(2, 132, 199, 0.18)"
                  stroke="#0284c7"
                  strokeWidth={1.5}
                />
                <circle
                  cx={sp.sx}
                  cy={sp.sy}
                  r={3}
                  fill="#0284c7"
                  stroke="#ffffff"
                  strokeWidth={1}
                />
                <g transform={`translate(${sp.sx}, ${sp.sy - 17})`}>
                  <rect
                    x={-pillW / 2}
                    y={-10}
                    width={pillW}
                    height={18}
                    rx={5}
                    fill="#0369a1"
                    fillOpacity={0.92}
                  />
                  <text
                    x={0}
                    y={2}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={600}
                    fill="#ffffff"
                  >
                    {hoverSnapPreview.label}
                  </text>
                </g>
              </g>
            );
          })()}

        {/* Independent Labels */}
        {state.labels.map((lbl) => {
          if (lbl.hidden && !showHiddenPreview) return null;
          const t = applyTransform(lbl.x, lbl.y, state.transform);
          const s = worldToScreen(t.x, t.y);
          const isSelected = isTargetSelected('label', lbl.id);
          return (
            <g
              key={lbl.id}
              data-editor-ui={lbl.hidden ? 'true' : undefined}
              opacity={lbl.hidden ? 0.28 : 1}
              onPointerDown={(e) => {
                const forceMarquee =
                  activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                if (!canSelectDirectly || e.button !== 0 || spacePressed || forceMarquee) return;
                e.stopPropagation();
                closeEditPanels();
                captureSvgPointer(e.pointerId);
                const lblTarget: SelectableTarget = { type: 'label', id: lbl.id };
                handleSelectablePointerDown(e, lblTarget);
                if (
                  activeTool === 'select' &&
                  !(e.ctrlKey || e.metaKey) &&
                  !tryStartMultiMoveDrag(e, lblTarget)
                ) {
                  setDragInfo({
                    kind: 'label',
                    id: lbl.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    moved: false,
                  });
                }
              }}
              onClick={(e) => handleElementLeftClick(e, { type: 'label', id: lbl.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openObjectEditUi({ type: 'label', id: lbl.id }, e.clientX, e.clientY);
              }}
              className={
                activeTool === 'select'
                  ? 'cursor-move'
                  : canSelectDirectly
                  ? 'cursor-pointer'
                  : ''
              }
            >
              {(() => {
                const typo = resolveLabelTypography(lbl);
                const hitH = Math.max(26, typo.fontSize + 12);
                const estW = Math.max(
                  56,
                  Math.round(formatMathPreview(lbl.text).length * typo.fontSize * 0.62 + 18)
                );
                return (
                  <>
                    <rect
                      key="lbl-hit"
                      data-editor-ui="true"
                      x={s.sx - estW / 2}
                      y={s.sy - hitH / 2}
                      width={estW}
                      height={hitH}
                      rx={6}
                      fill="transparent"
                    />
                    {isSelected && (
                      <rect
                        key="lbl-glow"
                        data-editor-ui="true"
                        x={s.sx - estW / 2}
                        y={s.sy - hitH / 2}
                        width={estW}
                        height={hitH}
                        rx={6}
                        fill="rgba(37,99,235,0.08)"
                        stroke="#2563eb"
                        strokeDasharray="3,2"
                        className="pointer-events-none"
                      />
                    )}
                    <text
                      key="lbl-text"
                      x={s.sx}
                      y={s.sy}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fontFamily={typo.fontFamilyCss}
                      fontStyle={typo.fontStyle}
                      fontWeight={typo.fontWeight}
                      fontSize={typo.fontSize}
                      fill={lbl.color || '#0f172a'}
                    >
                      {formatMathPreview(lbl.text)}
                    </text>
                  </>
                );
              })()}
            </g>
          );
        })}

        {/* Edge & Curve Labels */}
        {(state.edgeLabels ?? []).map((elbl) => {
          if (elbl.hidden && !showHiddenPreview) return null;
          const s = worldToScreen(elbl.x, elbl.y);
          const dx = elbl.offset?.dx ?? 0;
          const dy = elbl.offset?.dy ?? 0;
          const lx = s.sx + dx;
          const ly = s.sy + dy;
          const isSelected = isTargetSelected('edgeLabel', elbl.id);
          return (
            <g
              key={elbl.id}
              data-editor-ui={elbl.hidden ? 'true' : undefined}
              opacity={elbl.hidden ? 0.28 : 1}
              onPointerDown={(e) => {
                const forceMarquee =
                  activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                if (!canSelectDirectly || e.button !== 0 || spacePressed || forceMarquee) return;
                e.stopPropagation();
                closeEditPanels();
                captureSvgPointer(e.pointerId);
                handleSelectablePointerDown(e, { type: 'edgeLabel', id: elbl.id });
                if (activeTool === 'select' && !(e.ctrlKey || e.metaKey)) {
                  setDragInfo({
                    kind: 'edge_label',
                    id: elbl.id,
                    startDx: dx,
                    startDy: dy,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    moved: false,
                  });
                }
              }}
              onClick={(e) => handleElementLeftClick(e, { type: 'edgeLabel', id: elbl.id })}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                openObjectEditUi({ type: 'edgeLabel', id: elbl.id }, e.clientX, e.clientY);
              }}
              className={
                activeTool === 'select'
                  ? 'cursor-grab active:cursor-grabbing'
                  : canSelectDirectly
                  ? 'cursor-pointer'
                  : ''
              }
            >
              {isSelected && (
                <rect
                  key="elbl-glow"
                  data-editor-ui="true"
                  x={lx - 26}
                  y={ly - 13}
                  width={52}
                  height={26}
                  rx={6}
                  fill="rgba(37,99,235,0.08)"
                  stroke="#2563eb"
                  strokeDasharray="3,2"
                />
              )}
              <circle key="elbl-hit" data-editor-ui="true" cx={lx} cy={ly} r={13} fill="transparent" />
              <text
                key="elbl-text"
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="middle"
                fontFamily="Georgia, 'Times New Roman', serif"
                fontStyle="italic"
                fontSize={13}
                fill={elbl.color || '#0f172a'}
                className="select-none"
              >
                {formatMathPreview(elbl.text)}
              </text>
            </g>
          );
        })}

        {/* Variation Tables (tkz-tab) */}
        {(state.variationTables ?? []).map((tab, idx) => (
          <VariationTableSvg
            key={tab.id}
            table={tab}
            centerX={size.width / 2 + pan.x}
            centerY={size.height / 2 + pan.y + idx * 240}
          />
        ))}

        {/* Points (Nodes) with editor control rings */}
        {displayedPoints
          .filter((pt) => !pt.name.startsWith('_h') && (!pt.hidden || showHiddenPreview))
          .map((pt) => {
          const s = worldToScreen(pt.x, pt.y);
          const isSelected = isTargetSelected('point', pt.id);
          const isHovered = hoveredPointId === pt.id;
          const isDraftActive =
            draftPointIds.includes(pt.id) || circleCenterId === pt.id;
          const eff = getEffectiveLabelPosition(pt);
          const ptColor = pt.color || '#0f172a';
          const lblX = s.sx + eff.dx;
          const lblY = s.sy + eff.dy;
          const lblHitY = eff.baseline === 'auto' ? lblY - 5 : lblY;

          const isOnObjectPt =
            pt.constraint?.kind === 'on_segment' ||
            pt.constraint?.kind === 'on_circle' ||
            pt.constraint?.kind === 'on_plot' ||
            pt.constraint?.kind === 'on_axes';
          const isSlidable = !pt.constraint || isOnObjectPt;

          return (
            <g
              key={pt.id}
              data-editor-ui={pt.hidden ? 'true' : undefined}
              opacity={pt.hidden ? 0.28 : 1}
            >
              {/* Editor control halo — kept subtle so filled dots match TeXstudio textbook style */}
              <circle
                data-editor-ui="true"
                cx={s.sx}
                cy={s.sy}
                r={isSelected || isDraftActive ? 7.5 : isHovered ? 6 : 3.2}
                fill={
                  isSelected || isDraftActive
                    ? 'rgba(37, 99, 235, 0.14)'
                    : isOnObjectPt
                    ? 'rgba(15, 23, 42, 0.04)'
                    : pt.constraint
                    ? 'rgba(100, 116, 139, 0.08)'
                    : 'rgba(37, 99, 235, 0.05)'
                }
                stroke={
                  isSelected || isDraftActive || isHovered
                    ? '#2563eb'
                    : isOnObjectPt
                    ? 'rgba(15, 23, 42, 0.22)'
                    : pt.constraint
                    ? 'rgba(100, 116, 139, 0.35)'
                    : 'rgba(37, 99, 235, 0.22)'
                }
                strokeWidth={isSelected || isDraftActive ? 1.4 : 0.6}
                className="pointer-events-none"
              />

              {/* Crisp geometric vertex dot — solid fill like TeXstudio */}
              <circle
                cx={s.sx}
                cy={s.sy}
                r={isSelected || isDraftActive ? 2.6 : 2.2}
                fill={isSelected ? '#1e3a8a' : ptColor}
                stroke={isSelected ? '#1e3a8a' : ptColor}
                strokeWidth={0.4}
                className="pointer-events-none"
              />

              {/* Draggable Hit Area for Vertex Dot */}
              <circle
                data-editor-ui="true"
                cx={s.sx}
                cy={s.sy}
                r={10}
                fill="transparent"
                onPointerDown={(e) => {
                  const forceMarquee =
                    activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                  if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                    e.stopPropagation();
                    closeEditPanels();
                    captureSvgPointer(e.pointerId);
                    const ptTarget: SelectableTarget = { type: 'point', id: pt.id };
                    handleSelectablePointerDown(e, ptTarget);
                    if (
                      activeTool === 'select' &&
                      !(e.ctrlKey || e.metaKey) &&
                      !tryStartMultiMoveDrag(e, ptTarget) &&
                      isSlidable
                    ) {
                      setDragInfo({
                        kind: 'point',
                        id: pt.id,
                        startClientX: e.clientX,
                        startClientY: e.clientY,
                        moved: false,
                      });
                    }
                  }
                }}
                onClick={(e) => handleElementLeftClick(e, { type: 'point', id: pt.id })}
                onDoubleClick={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.button === 0 && !spacePressed) {
                    e.preventDefault();
                    e.stopPropagation();
                    triggerJumpToCode({ type: 'point', id: pt.id }, 'coord');
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  openObjectEditUi({ type: 'point', id: pt.id }, e.clientX, e.clientY);
                }}
                className={
                  activeTool === 'select' && isSlidable
                    ? 'cursor-grab active:cursor-grabbing'
                    : canSelectDirectly
                    ? 'cursor-pointer'
                    : ''
                }
              />

              {/* Draggable Point Label (hidden when labelPos is 'none' and no custom offset) */}
              {(pt.labelPos !== 'none' || pt.labelOffset) && (
                <g
                  onPointerDown={(e) => {
                    const forceMarquee =
                      activeTool === 'select' && e.shiftKey && !e.ctrlKey && !e.metaKey;
                    if (canSelectDirectly && e.button === 0 && !spacePressed && !forceMarquee) {
                      e.stopPropagation();
                      closeEditPanels();
                      captureSvgPointer(e.pointerId);
                      const ptTarget: SelectableTarget = { type: 'point', id: pt.id };
                      handleSelectablePointerDown(e, ptTarget);
                      if (
                        activeTool === 'select' &&
                        !(e.ctrlKey || e.metaKey) &&
                        !tryStartMultiMoveDrag(e, ptTarget)
                      ) {
                        setDragInfo({
                          kind: 'point_label',
                          id: pt.id,
                          startDx: eff.dx,
                          startDy: eff.dy,
                          startClientX: e.clientX,
                          startClientY: e.clientY,
                          moved: false,
                        });
                      }
                    }
                  }}
                  onClick={(e) => handleElementLeftClick(e, { type: 'point', id: pt.id })}
                  onDoubleClick={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.button === 0 && !spacePressed) {
                      e.preventDefault();
                      e.stopPropagation();
                      triggerJumpToCode({ type: 'point', id: pt.id }, 'label');
                    }
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openObjectEditUi({ type: 'point', id: pt.id }, e.clientX, e.clientY);
                  }}
                  className={
                    activeTool === 'select'
                      ? 'cursor-grab active:cursor-grabbing'
                      : canSelectDirectly
                      ? 'cursor-pointer'
                      : 'pointer-events-none'
                  }
                >
                  <circle
                    data-editor-ui="true"
                    cx={lblX}
                    cy={lblHitY}
                    r={11}
                    fill="transparent"
                  />
                  <text
                    x={lblX}
                    y={lblY}
                    textAnchor={eff.anchor}
                    dominantBaseline={eff.baseline}
                    fontFamily="Georgia, 'Times New Roman', serif"
                    fontStyle="italic"
                    fontSize={16}
                    fontWeight={600}
                    fill={ptColor}
                    className="select-none"
                  >
                    {pt.name}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Rotation & Translation Gizmo (when Transform tool active in 2D mode) */}
        {!is3DMode && activeTool === 'transform' && displayedPoints.length > 0 && (
          <g data-editor-ui="true">
            <circle
              cx={gizmoCenterScreen.sx}
              cy={gizmoCenterScreen.sy}
              r={gizmoRadiusWorld * zoom}
              fill="none"
              stroke="#2563eb"
              strokeWidth={1.5}
              strokeDasharray="6,4"
              className="pointer-events-none"
            />
            <line
              x1={gizmoCenterScreen.sx}
              y1={gizmoCenterScreen.sy}
              x2={rotHandleScreen.sx}
              y2={rotHandleScreen.sy}
              stroke="#2563eb"
              strokeWidth={1.5}
              className="pointer-events-none"
            />
            {/* Pivot / Translate All Handle */}
            <circle
              cx={gizmoCenterScreen.sx}
              cy={gizmoCenterScreen.sy}
              r={8}
              fill="#ffffff"
              stroke="#2563eb"
              strokeWidth={2.5}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                const { sx, sy } = getLocalPointer(e);
                const w = screenToWorldRaw(sx, sy);
                setDragInfo({
                  kind: 'translate_all',
                  startWx: snapValue(w.wx),
                  startWy: snapValue(w.wy),
                  initialDx: transformDx,
                  initialDy: transformDy,
                });
              }}
              className="cursor-move"
            />
            {/* Rotation Handle */}
            <circle
              cx={rotHandleScreen.sx}
              cy={rotHandleScreen.sy}
              r={9}
              fill="#2563eb"
              stroke="#ffffff"
              strokeWidth={2}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                const { sx, sy } = getLocalPointer(e);
                const w = screenToWorldRaw(sx, sy);
                const startAngle =
                  (Math.atan2(w.wy - centroid.y, w.wx - centroid.x) * 180) /
                  Math.PI;
                setDragInfo({
                  kind: 'rotate',
                  pivotX: centroid.x,
                  pivotY: centroid.y,
                  startAngle,
                  initialDeg: transformAngle,
                });
              }}
              className="cursor-grab active:cursor-grabbing"
            />
          </g>
        )}
        {/* Marquee Box Selection Overlay */}
        {dragInfo?.kind === 'marquee' && dragInfo.moved && (
          <rect
            data-editor-ui="true"
            x={Math.min(dragInfo.startSx, dragInfo.currentSx)}
            y={Math.min(dragInfo.startSy, dragInfo.currentSy)}
            width={Math.max(1, Math.abs(dragInfo.currentSx - dragInfo.startSx))}
            height={Math.max(1, Math.abs(dragInfo.currentSy - dragInfo.startSy))}
            fill="rgba(37, 99, 235, 0.1)"
            stroke="#2563eb"
            strokeWidth={1.25}
            strokeDasharray="4,3"
            rx={2}
            className="pointer-events-none"
          />
        )}
      </svg>

      {/* 3D Spatial Mode HUD */}
      {is3DMode && state.scene3D && (
        isPanel3DOpen ? (
          <Panel3D
            scene3D={state.scene3D}
            placeZ={placeZ}
            onChangePlaceZ={setPlaceZ}
            onOrbitChange={(yawDeg, pitchDeg, recordHistory = false) => {
              if (!state.scene3D) return;
              const next3D = { ...state.scene3D, yawDeg, pitchDeg };
              onChangeState(project3DSceneTo2DState(next3D, state), recordHistory);
            }}
            onResetOrbit={() => {
              if (!state.scene3D) return;
              const next3D = { ...state.scene3D, yawDeg: 0, pitchDeg: 0 };
              onChangeState(project3DSceneTo2DState(next3D, state), true);
            }}
            onSpawnPreset={(key) => {
              onSpawn3DPreset?.(key);
            }}
            onClose={() => setIsPanel3DOpen(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsPanel3DOpen(true)}
            className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
          >
            <Box className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở bảng 3D</span>
          </button>
        )
      )}

      {/* Transform Controls Overlay (2D Mode) */}
      {!is3DMode && activeTool === 'transform' && (
        isTransformPanelOpen ? (
          <TransformPanel
            state={state}
            angleDeg={transformAngle}
            translateX={transformDx}
            translateY={transformDy}
            mode={transformMode}
            onChangeMode={(nextMode) => {
              setTransformMode(nextMode);
              if (nextMode === 'bake') {
                setTransformBase(state);
                setTransformAngle(0);
                setTransformDx(0);
                setTransformDy(0);
                onChangeState(
                  {
                    ...state,
                    transform: {
                      mode: 'bake',
                      rotateDeg: 0,
                      translateX: 0,
                      translateY: 0,
                      pivotX: centroid.x,
                      pivotY: centroid.y,
                    },
                  },
                  false
                );
              } else {
                applyTransformValues(transformAngle, transformDx, transformDy, 'scope');
              }
            }}
            onChangeAngle={(deg) => {
              setTransformAngle(deg);
              applyTransformValues(deg, transformDx, transformDy, transformMode);
            }}
            onChangeTranslate={(dx, dy) => {
              setTransformDx(dx);
              setTransformDy(dy);
              applyTransformValues(transformAngle, dx, dy, transformMode);
            }}
            onCommitBake={() => {
              if (transformMode === 'scope') {
                applyTransformValues(transformAngle, transformDx, transformDy, 'scope', true);
              } else {
                setTransformBase(state);
                setTransformAngle(0);
                setTransformDx(0);
                setTransformDy(0);
                onChangeState(
                  {
                    ...state,
                    transform: {
                      mode: 'bake',
                      rotateDeg: 0,
                      translateX: 0,
                      translateY: 0,
                      pivotX: centroid.x,
                      pivotY: centroid.y,
                    },
                  },
                  true
                );
              }
            }}
            onResetTransform={() => {
              if (transformBase) {
                onChangeState(
                  {
                    ...transformBase,
                    transform: {
                      mode: transformMode,
                      rotateDeg: 0,
                      translateX: 0,
                      translateY: 0,
                      pivotX: centroid.x,
                      pivotY: centroid.y,
                    },
                  },
                  false
                );
              }
              setTransformAngle(0);
              setTransformDx(0);
              setTransformDy(0);
            }}
            onClose={() => {
              setIsTransformPanelOpen(false);
              if (activeTool === 'transform') onSelectTool('select');
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsTransformPanelOpen(true)}
            className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở bảng xoay</span>
          </button>
        )
      )}

      {/* Function Plot Panel Overlay (2D / Plot Mode) */}
      {!is3DMode && (activeTool === 'plot' || isPlotMode) && (
        activeTool === 'plot' && isPlotPanelOpen ? (
          <FunctionPlotPanel
            state={state}
            onChangeState={onChangeState}
            editingPlotId={editingPlotId}
            onChangeEditingPlotId={setEditingPlotId}
            onStartPlotPointPerp={() => {
              setIsPlotPanelOpen(false);
              onSelectTool('plot_point_perp');
            }}
            onClose={() => {
              setEditingPlotId(null);
              setIsPlotPanelOpen(false);
              if (activeTool === 'plot') onSelectTool('select');
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditingPlotId(null);
              onSelectTool('plot');
              setIsPlotPanelOpen(true);
            }}
            className={`absolute ${
              toolHint && activeTool !== 'transform' ? 'top-14' : 'top-3'
            } left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer`}
          >
            <LineChart className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở bảng đồ thị</span>
          </button>
        )
      )}

      {/* Inequality solution-region panel */}
      {!is3DMode && activeTool === 'inequality' && (
        isIneqPanelOpen ? (
          <InequalityPanel
            state={state}
            onChangeState={onChangeState}
            editingId={editingIneqId}
            onChangeEditingId={setEditingIneqId}
            onClose={() => {
              setEditingIneqId(null);
              setIsIneqPanelOpen(false);
              onSelectTool('select');
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsIneqPanelOpen(true);
              onSelectTool('inequality');
            }}
            className={`absolute ${
              toolHint ? 'top-14' : 'top-3'
            } left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer`}
          >
            <Shapes className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở bảng miền nghiệm BPT</span>
          </button>
        )
      )}

      {/* Number-line set operations panel */}
      {!is3DMode && activeTool === 'number_line' && (
        isNumberLinePanelOpen ? (
          <NumberLinePanel
            state={state}
            onChangeState={onChangeState}
            editingId={editingNumberLineId}
            onChangeEditingId={setEditingNumberLineId}
            onClose={() => {
              setEditingNumberLineId(null);
              setIsNumberLinePanelOpen(false);
              onSelectTool('select');
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setIsNumberLinePanelOpen(true);
              onSelectTool('number_line');
            }}
            className={`absolute ${
              toolHint ? 'top-14' : 'top-3'
            } left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer`}
          >
            <Ruler className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở bảng Trục số & Tập hợp</span>
          </button>
        )
      )}

      {/* 2D Basic Shapes Overlay (2D Phẳng Mode) — hide when specialized panels are open */}
      {!is3DMode &&
        !isPlotMode &&
        activeTool !== 'transform' &&
        activeTool !== 'plot' &&
        activeTool !== 'inequality' &&
        activeTool !== 'number_line' && (
        isPanel2DOpen ? (
          <Panel2D
            activeTool={activeTool}
            onSelectTool={onSelectTool}
            onClose={() => setIsPanel2DOpen(false)}
          />
        ) : (
          <button
            type="button"
            onClick={() => setIsPanel2DOpen(true)}
            className="absolute top-3 left-3 z-20 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white/95 backdrop-blur-sm border border-slate-200 hover:border-blue-300 rounded-lg shadow-sm text-xs font-medium text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
          >
            <Shapes className="w-3.5 h-3.5 text-blue-600" />
            <span>Mở hình cơ bản 2D</span>
          </button>
        )
      )}

      {/* Active Tool Guidance / Close Polygon CTA / Measure Mode Switcher */}
      {toolHint && (is3DMode || (activeTool !== 'transform' && activeTool !== 'plot')) && (
        <div
          className={`absolute ${
            is3DMode
              ? 'bottom-4 right-3'
              : !isPlotMode && isPanel2DOpen
              ? 'top-3 left-3 md:left-[296px]'
              : !isPlotMode && !isPanel2DOpen
              ? 'top-14 left-3'
              : 'top-3 left-3'
          } flex items-center gap-2.5 bg-white/95 backdrop-blur-sm border ${
            toolNotice ? 'border-amber-300 text-amber-800' : 'border-slate-200 text-slate-700'
          } rounded-lg shadow-sm px-3 py-1.5 text-xs z-10`}
        >
          <span>{toolHint}</span>
          {(isTriangleTool(activeTool) || isQuadTool(activeTool)) && (
            <select
              aria-label={isTriangleTool(activeTool) ? 'Chọn loại tam giác' : 'Chọn loại tứ giác'}
              value={activeTool}
              onChange={(e) => {
                setDraftPointIds([]);
                onSelectTool(e.target.value as TriangleToolId | QuadToolId);
              }}
              className="ml-1 px-2 py-0.5 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              {(isTriangleTool(activeTool) ? TRIANGLE_SHAPE_OPTIONS : QUAD_SHAPE_OPTIONS).map(
                (opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                )
              )}
            </select>
          )}
          {activeTool === 'measure' && (
            <div className="flex items-center p-0.5 bg-slate-100 rounded-md ml-1">
              <button
                type="button"
                onClick={() => {
                  setMeasureMode('distance');
                  setDraftPointIds([]);
                }}
                className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                  measureMode === 'distance'
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Độ dài
              </button>
              <button
                type="button"
                onClick={() => {
                  setMeasureMode('angle');
                  setDraftPointIds([]);
                }}
                className={`px-2 py-0.5 text-[11px] rounded cursor-pointer ${
                  measureMode === 'angle'
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Góc
              </button>
            </div>
          )}
          {activeTool === 'polygon' && draftPointIds.length >= 3 && (
            <button
              type="button"
              onClick={() => {
                const newPolyId = `poly_${Date.now()}`;
                onChangeState({
                  ...state,
                  polygons: [
                    ...state.polygons,
                    {
                      id: newPolyId,
                      pointIds: draftPointIds,
                      fillColor: '#2563eb',
                      opacity: 0.16,
                    },
                  ],
                });
                setDraftPointIds([]);
                onSelectTarget({ type: 'polygon', id: newPolyId });
              }}
              className="px-2 py-0.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
            >
              Đóng đa giác
            </button>
          )}
        </div>
      )}

      {/* Compass (Circle by Radius R) Popover */}
      {pendingCompassCenterId && (() => {
        const ctr = displayedPointsMap.get(pendingCompassCenterId);
        if (!ctr) return null;
        const s = worldToScreen(ctr.x, ctr.y);
        return (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const r = round2(Math.max(0.1, parseFloat(pendingCompassRadius) || 2));
              const newCircleId = `circ_${Date.now()}`;
              onChangeState({
                ...state,
                circles: [
                  ...state.circles,
                  {
                    id: newCircleId,
                    centerId: pendingCompassCenterId,
                    radiusValue: r,
                    style: 'solid',
                    color: '#2563eb',
                  },
                ],
              });
              onSelectTarget({ type: 'circle', id: newCircleId });
              setPendingCompassCenterId(null);
            }}
            style={{
              left: Math.min(size.width - 220, Math.max(12, s.sx + 12)),
              top: Math.min(size.height - 60, Math.max(12, s.sy + 12)),
            }}
            className="absolute z-30 flex items-center gap-1.5 p-2 bg-white border border-blue-500 rounded-lg shadow-lg text-xs"
          >
            <span className="font-medium text-slate-700">R =</span>
            <input
              type="number"
              min="0.1"
              step="0.1"
              autoFocus
              value={pendingCompassRadius}
              onChange={(e) => setPendingCompassRadius(e.target.value)}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              className="px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
            >
              Vẽ
            </button>
          </form>
        );
      })()}

      {/* Regular Polygon (n sides) Popover */}
      {pendingRegPoly && (() => {
        const p2 = displayedPointsMap.get(pendingRegPoly.p2Id);
        if (!p2) return null;
        const s = worldToScreen(p2.x, p2.y);
        const buildRegPoly = (sides: number) => {
          const p1Raw = state.points.find((p) => p.id === pendingRegPoly.p1Id);
          const p2Raw = state.points.find((p) => p.id === pendingRegPoly.p2Id);
          if (!p1Raw || !p2Raw) return;
          const coords = regularPolygonVertices(p1Raw, p2Raw, sides);
          const accPts = [...state.points];
          const polyIds = [p1Raw.id, p2Raw.id];
          for (let i = 2; i < coords.length; i++) {
            const np: TikzPoint = {
              id: `pt_${Date.now()}_${i}`,
              name: getNextPointName(accPts),
              x: coords[i].x,
              y: coords[i].y,
              labelPos: 'above',
              color: '#0f172a',
            };
            accPts.push(np);
            polyIds.push(np.id);
          }
          const newSegs = [...state.segments];
          for (let i = 0; i < polyIds.length; i++) {
            const a = polyIds[i];
            const b = polyIds[(i + 1) % polyIds.length];
            const exists = newSegs.some(
              (seg) => (seg.from === a && seg.to === b) || (seg.from === b && seg.to === a)
            );
            if (!exists) {
              newSegs.push({
                id: `seg_${Date.now()}_${i}`,
                from: a,
                to: b,
                style: 'solid',
                color: '#0f172a',
                arrow: 'none',
                thickness: 'thick',
              });
            }
          }
          const newPolyId = `poly_${Date.now()}`;
          onChangeState({
            ...state,
            points: accPts,
            segments: newSegs,
            polygons: [
              ...state.polygons,
              {
                id: newPolyId,
                pointIds: polyIds,
                fillColor: '#2563eb',
                opacity: 0.12,
              },
            ],
          });
          onSelectTarget({ type: 'polygon', id: newPolyId });
          setPendingRegPoly(null);
        };
        return (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              buildRegPoly(pendingRegPolySides);
            }}
            style={{
              left: Math.min(size.width - 255, Math.max(12, s.sx + 12)),
              top: Math.min(size.height - 90, Math.max(12, s.sy + 12)),
            }}
            className="absolute z-30 flex flex-col gap-1.5 p-2.5 bg-white border border-blue-500 rounded-lg shadow-lg text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Số đỉnh đa giác đều</span>
              <div className="flex items-center gap-1">
                {[3, 4, 5, 6, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => buildRegPoly(n)}
                    className="w-6 h-6 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-blue-600 hover:text-white rounded cursor-pointer"
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={3}
                max={16}
                value={pendingRegPolySides}
                onChange={(e) => setPendingRegPolySides(parseInt(e.target.value, 10) || 3)}
                className="w-16 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none"
              />
              <button
                type="submit"
                className="flex-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
              >
                Tạo đa giác
              </button>
            </div>
          </form>
        );
      })()}

      {/* Dilation (Phép vị tự tâm O, tỉ số k) Popover */}
      {pendingDilate && (() => {
        const ctr = displayedPointsMap.get(pendingDilate.centerId);
        if (!ctr) return null;
        const s = worldToScreen(ctr.x, ctr.y);
        const applyDilate = (ratioVal: number) => {
          if (!Number.isFinite(ratioVal) || Math.abs(ratioVal) < 1e-4) return;
          const k = round2(ratioVal);
          const getPrime = (srcName: string | undefined, acc: TikzPoint[]) => {
            if (srcName && !srcName.startsWith('_h')) {
              const cand = `${srcName}'`;
              if (cand.length <= 8 && !acc.some((p) => p.name === cand)) return cand;
            }
            return getNextPointName(acc);
          };

          if (is3DMode && state.scene3D && pendingDilate.sourcePointId) {
            const src3 = state.scene3D.points.find((p) => p.id === pendingDilate.sourcePointId);
            const ctr3 = state.scene3D.points.find((p) => p.id === pendingDilate.centerId);
            if (src3 && ctr3) {
              const q3 = dilatePoint3D(src3, ctr3, k);
              const pt3D: Tikz3DPoint = {
                id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
                name: getPrime(src3.name, state.points),
                x: q3.x,
                y: q3.y,
                z: q3.z,
                labelPos: 'above',
                color: '#0f172a',
              };
              const nextPts3D = [...state.scene3D.points, pt3D];
              const next3D = {
                ...state.scene3D,
                points: nextPts3D,
                faces: inferFacesFrom3D(nextPts3D, state.scene3D.edges),
              };
              onChangeState(project3DSceneTo2DState(next3D, state), true);
              onSelectTarget({ type: 'point', id: pt3D.id });
            }
            setPendingDilate(null);
            return;
          }

          if (pendingDilate.sourcePolyId) {
            const poly = state.polygons.find((pl) => pl.id === pendingDilate.sourcePolyId);
            const centerPt = state.points.find((pt) => pt.id === pendingDilate.centerId);
            if (!poly || !centerPt) {
              setPendingDilate(null);
              return;
            }
            const accPts = [...state.points];
            const newPolyIds: string[] = [];
            const stamp = Date.now();
            poly.pointIds.forEach((pid, idx) => {
              const src = accPts.find((pt) => pt.id === pid);
              if (!src) return;
              const q = dilatePointFromCenter(src, centerPt, k);
              const np: TikzPoint = {
                id: `pt_${stamp}_${idx}`,
                name: getPrime(src.name, accPts),
                x: q.x,
                y: q.y,
                labelPos: src.labelPos,
                color: src.color ?? '#0f172a',
                constraint: { kind: 'dilate_point', pId: src.id, centerId: centerPt.id, k },
              };
              accPts.push(np);
              newPolyIds.push(np.id);
            });
            if (newPolyIds.length >= 3) {
              const newSegs = [...state.segments];
              for (let i = 0; i < newPolyIds.length; i++) {
                newSegs.push({
                  id: `seg_${stamp}_${i}`,
                  from: newPolyIds[i],
                  to: newPolyIds[(i + 1) % newPolyIds.length],
                  style: 'solid',
                  color: '#0f172a',
                  arrow: 'none',
                  thickness: 'thick',
                });
              }
              const newPolyId = `poly_${stamp}`;
              onChangeState(
                {
                  ...state,
                  points: accPts,
                  segments: newSegs,
                  polygons: [
                    ...state.polygons,
                    {
                      id: newPolyId,
                      pointIds: newPolyIds,
                      fillColor: poly.fillColor,
                      opacity: poly.opacity,
                    },
                  ],
                },
                true
              );
              onSelectTarget({ type: 'polygon', id: newPolyId });
            }
            setPendingDilate(null);
            return;
          }

          if (pendingDilate.sourcePointId) {
            const src = state.points.find((pt) => pt.id === pendingDilate.sourcePointId);
            const centerPt = state.points.find((pt) => pt.id === pendingDilate.centerId);
            if (src && centerPt) {
              const q = dilatePointFromCenter(src, centerPt, k);
              const dPt: TikzPoint = {
                id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
                name: getPrime(src.name, state.points),
                x: q.x,
                y: q.y,
                labelPos: src.labelPos,
                color: src.color ?? '#0f172a',
                constraint: { kind: 'dilate_point', pId: src.id, centerId: centerPt.id, k },
              };
              onChangeState(
                {
                  ...state,
                  points: [...state.points, dPt],
                  segments: [
                    ...state.segments,
                    {
                      id: `seg_${Date.now()}`,
                      from: centerPt.id,
                      to: dPt.id,
                      style: 'dashed',
                      color: '#64748b',
                      arrow: 'none',
                      thickness: 'thin',
                    },
                  ],
                },
                true
              );
              onSelectTarget({ type: 'point', id: dPt.id });
            }
          }
          setPendingDilate(null);
        };

        return (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyDilate(parseFloat(pendingDilateRatio));
            }}
            style={{
              left: Math.min(size.width - 265, Math.max(12, s.sx + 12)),
              top: Math.min(size.height - 96, Math.max(12, s.sy + 12)),
            }}
            className="absolute z-30 flex flex-col gap-1.5 p-2.5 bg-white border border-blue-500 rounded-lg shadow-lg text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Tỉ số vị tự k</span>
              <div className="flex items-center gap-1">
                {[-2, -1, 0.5, 2, 3].map((kOpt) => (
                  <button
                    key={kOpt}
                    type="button"
                    onClick={() => applyDilate(kOpt)}
                    className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-700 bg-slate-100 hover:bg-blue-600 hover:text-white rounded cursor-pointer"
                  >
                    {kOpt}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step="0.25"
                autoFocus
                value={pendingDilateRatio}
                onChange={(e) => setPendingDilateRatio(e.target.value)}
                className="w-20 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="flex-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
              >
                Vị tự
              </button>
              <button
                type="button"
                onClick={() => setPendingDilate(null)}
                className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </form>
        );
      })()}

      {/* Rotation (Phép quay tâm O, góc α°) Popover */}
      {pendingRotate && (() => {
        const ctr = displayedPointsMap.get(pendingRotate.centerId);
        if (!ctr) return null;
        const s = worldToScreen(ctr.x, ctr.y);
        const applyRotate = (degVal: number) => {
          if (!Number.isFinite(degVal)) return;
          const angleDeg = round2(degVal);
          const getPrime = (srcName: string | undefined, acc: TikzPoint[]) => {
            if (srcName && !srcName.startsWith('_h')) {
              const cand = `${srcName}'`;
              if (cand.length <= 8 && !acc.some((p) => p.name === cand)) return cand;
            }
            return getNextPointName(acc);
          };

          if (pendingRotate.sourcePolyId) {
            const poly = state.polygons.find((pl) => pl.id === pendingRotate.sourcePolyId);
            const centerPt = state.points.find((pt) => pt.id === pendingRotate.centerId);
            if (!poly || !centerPt) {
              setPendingRotate(null);
              return;
            }
            const accPts = [...state.points];
            const newPolyIds: string[] = [];
            const stamp = Date.now();
            poly.pointIds.forEach((pid, idx) => {
              const src = accPts.find((pt) => pt.id === pid);
              if (!src) return;
              const q = rotatePointAroundCenter(src, centerPt, angleDeg);
              const np: TikzPoint = {
                id: `pt_${stamp}_${idx}`,
                name: getPrime(src.name, accPts),
                x: q.x,
                y: q.y,
                labelPos: src.labelPos,
                color: src.color ?? '#0f172a',
                constraint: {
                  kind: 'rotate_point',
                  pId: src.id,
                  centerId: centerPt.id,
                  angleDeg,
                },
              };
              accPts.push(np);
              newPolyIds.push(np.id);
            });
            if (newPolyIds.length >= 3) {
              const newSegs = [...state.segments];
              for (let i = 0; i < newPolyIds.length; i++) {
                newSegs.push({
                  id: `seg_${stamp}_${i}`,
                  from: newPolyIds[i],
                  to: newPolyIds[(i + 1) % newPolyIds.length],
                  style: 'solid',
                  color: '#0f172a',
                  arrow: 'none',
                  thickness: 'thick',
                });
              }
              const newPolyId = `poly_${stamp}`;
              onChangeState(
                {
                  ...state,
                  points: accPts,
                  segments: newSegs,
                  polygons: [
                    ...state.polygons,
                    {
                      id: newPolyId,
                      pointIds: newPolyIds,
                      fillColor: poly.fillColor,
                      opacity: poly.opacity,
                    },
                  ],
                },
                true
              );
              onSelectTarget({ type: 'polygon', id: newPolyId });
            }
            setPendingRotate(null);
            return;
          }

          if (pendingRotate.sourcePointId) {
            const src = state.points.find((pt) => pt.id === pendingRotate.sourcePointId);
            const centerPt = state.points.find((pt) => pt.id === pendingRotate.centerId);
            if (src && centerPt) {
              const q = rotatePointAroundCenter(src, centerPt, angleDeg);
              const rPt: TikzPoint = {
                id: `pt_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
                name: getPrime(src.name, state.points),
                x: q.x,
                y: q.y,
                labelPos: src.labelPos,
                color: src.color ?? '#0f172a',
                constraint: {
                  kind: 'rotate_point',
                  pId: src.id,
                  centerId: centerPt.id,
                  angleDeg,
                },
              };
              const stamp = Date.now();
              onChangeState(
                {
                  ...state,
                  points: [...state.points, rPt],
                  segments: [
                    ...state.segments,
                    {
                      id: `seg_${stamp}_1`,
                      from: centerPt.id,
                      to: src.id,
                      style: 'dashed',
                      color: '#64748b',
                      arrow: 'none',
                      thickness: 'thin',
                    },
                    {
                      id: `seg_${stamp}_2`,
                      from: centerPt.id,
                      to: rPt.id,
                      style: 'dashed',
                      color: '#64748b',
                      arrow: 'none',
                      thickness: 'thin',
                    },
                  ],
                },
                true
              );
              onSelectTarget({ type: 'point', id: rPt.id });
            }
          }
          setPendingRotate(null);
        };

        return (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              applyRotate(parseFloat(pendingRotateAngle));
            }}
            style={{
              left: Math.min(size.width - 275, Math.max(12, s.sx + 12)),
              top: Math.min(size.height - 96, Math.max(12, s.sy + 12)),
            }}
            className="absolute z-30 flex flex-col gap-1.5 p-2.5 bg-white border border-blue-500 rounded-lg shadow-lg text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-800">Góc quay α (°)</span>
              <div className="flex items-center gap-1">
                {[-90, 45, 60, 90, 180].map((degOpt) => (
                  <button
                    key={degOpt}
                    type="button"
                    onClick={() => applyRotate(degOpt)}
                    className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-slate-700 bg-slate-100 hover:bg-blue-600 hover:text-white rounded cursor-pointer"
                  >
                    {degOpt}°
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step="15"
                autoFocus
                value={pendingRotateAngle}
                onChange={(e) => setPendingRotateAngle(e.target.value)}
                className="w-20 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                className="flex-1 px-2.5 py-1 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
              >
                Quay
              </button>
              <button
                type="button"
                onClick={() => setPendingRotate(null)}
                className="px-2 py-1 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </form>
        );
      })()}

      {/* Inline Label & Math Formula Input Popover */}
      {pendingLabelCoord && (() => {
        const t = applyTransform(pendingLabelCoord.x, pendingLabelCoord.y, state.transform);
        const s = worldToScreen(t.x, t.y);
        const previewTypo = resolveLabelTypography({
          fontFamily: pendingLabelFontFamily,
          fontSize: pendingLabelFontSize,
          fontWeight: pendingLabelBold ? 'bold' : 'normal',
          fontStyle: pendingLabelItalic ? 'italic' : 'normal',
        });
        const popW = 340;
        const popH = 225;
        return (
          <form
            onSubmit={handleCommitLabel}
            style={{
              left: Math.min(Math.max(12, size.width - popW - 12), Math.max(12, s.sx)),
              top: Math.min(Math.max(12, size.height - popH - 12), Math.max(12, s.sy)),
              width: popW,
            }}
            className="absolute z-30 flex flex-col gap-2 p-2.5 bg-white border border-blue-500 rounded-xl shadow-xl"
          >
            {/* Row 1: Text input + Commit + Cancel */}
            <div className="flex items-center gap-1.5">
              <input
                ref={pendingLabelInputRef}
                type="text"
                autoFocus
                value={pendingLabelText}
                onChange={(e) => setPendingLabelText(e.target.value)}
                placeholder="VD: $90^\circ$, $\alpha$, $\sqrt{2}$..."
                className="flex-1 min-w-0 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-200 focus:border-blue-500 rounded-md focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer shrink-0"
              >
                Đặt
              </button>
              <button
                type="button"
                onClick={() => setPendingLabelCoord(null)}
                title="Đóng (ESC)"
                className="px-1.5 py-1 text-xs text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>

            {/* Row 2: Font family, Font size, Bold/Italic & Live Preview */}
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Chọn phông chữ"
                title="Phông chữ"
                value={pendingLabelFontFamily}
                onChange={(e) => {
                  const fam = e.target.value as LabelFontFamily;
                  setPendingLabelFontFamily(fam);
                  const def = LABEL_FONT_FAMILIES.find((f) => f.id === fam);
                  if (def) setPendingLabelItalic(def.defaultItalic);
                }}
                className="flex-1 min-w-0 px-2 py-1 text-[11.5px] text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-500"
              >
                {LABEL_FONT_FAMILIES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Chọn cỡ chữ"
                title="Cỡ chữ"
                value={pendingLabelFontSize}
                onChange={(e) => setPendingLabelFontSize(Number(e.target.value))}
                className="w-[74px] px-1.5 py-1 text-[11.5px] font-mono tabular-nums text-slate-800 bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:border-blue-500 shrink-0"
              >
                {LABEL_FONT_SIZES.map((sz) => (
                  <option key={sz.px} value={sz.px}>
                    {sz.px}px
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center rounded-md border border-slate-200 overflow-hidden shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingLabelBold((b) => !b)}
                  title="In đậm"
                  aria-pressed={pendingLabelBold}
                  className={`px-2 py-1 text-[11.5px] font-bold transition-colors cursor-pointer ${
                    pendingLabelBold
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  B
                </button>
                <button
                  type="button"
                  onClick={() => setPendingLabelItalic((i) => !i)}
                  title="In nghiêng"
                  aria-pressed={pendingLabelItalic}
                  className={`px-2 py-1 text-[11.5px] italic font-serif border-l border-slate-200 transition-colors cursor-pointer ${
                    pendingLabelItalic
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  I
                </button>
              </div>
            </div>

            {/* Row 3: Quick Colors + Live Styled Preview */}
            <div className="flex items-center justify-between gap-2 px-2 py-1 bg-slate-50/80 border border-slate-100 rounded-md">
              <div className="flex items-center gap-1 shrink-0">
                {TIKZ_PALETTE.slice(0, 7).map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setPendingLabelColor(c.hex)}
                    title={c.label}
                    style={{ backgroundColor: c.hex }}
                    className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                      pendingLabelColor.toLowerCase() === c.hex.toLowerCase()
                        ? 'ring-2 ring-blue-500 ring-offset-1 scale-110 border-white'
                        : 'border-slate-300 hover:scale-110'
                    }`}
                  />
                ))}
              </div>
              <div
                className="truncate max-w-[165px] text-right"
                style={{
                  fontFamily: previewTypo.fontFamilyCss,
                  fontSize: `${Math.min(20, Math.max(11, previewTypo.fontSize))}px`,
                  fontWeight: previewTypo.fontWeight,
                  fontStyle: previewTypo.fontStyle,
                  color: pendingLabelColor,
                }}
                title="Xem trước nhãn"
              >
                {formatMathPreview(pendingLabelText || '...')}
              </div>
            </div>

            {/* Row 4: Common Math Symbols Grid */}
            <div className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-slate-500">
                Ký hiệu toán thông dụng (nhấp để chèn):
              </span>
              <div className="grid grid-cols-7 gap-1">
                {COMMON_MATH_SYMBOLS.map((sym) => (
                  <button
                    key={sym.latex}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleInsertPendingSymbol(sym.latex)}
                    title={`${sym.title} (${sym.latex.trim()})`}
                    className="h-6 px-1 text-xs font-serif text-slate-800 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-300 rounded transition-colors cursor-pointer"
                  >
                    {sym.display}
                  </button>
                ))}
              </div>
            </div>
          </form>
        );
      })()}

      {/* Top-Right Zoom & Coordinates Readout */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
        <div className="px-2.5 py-1 bg-white/90 backdrop-blur-sm border border-slate-200 rounded-lg text-[11px] font-mono tabular-nums text-slate-600 shadow-xs">
          ({formatNum(cursorWorld.x)}, {formatNum(cursorWorld.y)})
        </div>

        <div className="flex items-center bg-white/90 backdrop-blur-sm border border-slate-200 rounded-lg shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(20, z / 1.2))}
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
            className="p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 text-[11px] font-mono tabular-nums text-slate-700 border-x border-slate-200">
            {Math.round((zoom / 64) * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(180, z * 1.2))}
            title="Phóng to"
            aria-label="Phóng to"
            className="p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(64);
              setPan({ x: 0, y: 0 });
            }}
            title="Đặt lại góc nhìn"
            aria-label="Đặt lại góc nhìn"
            className="p-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border-l border-slate-200 cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Selected Object Inspector Panel (opened on right-click, closed on left-click/Close) */}
      {(activeSelectedTargets.length > 0 || selection) && isInspectorOpen && (
        <InspectorPanel
          state={state}
          selection={selection}
          selectedTargets={activeSelectedTargets}
          leftOffsetClass={
            !is3DMode &&
            ((activeTool === 'plot' && isPlotPanelOpen) ||
              (activeTool === 'inequality' && isIneqPanelOpen) ||
              (activeTool === 'number_line' && isNumberLinePanelOpen))
              ? 'left-4 md:left-[344px]'
              : is3DMode && state.scene3D && isPanel3DOpen
              ? 'left-4 md:left-[312px]'
              : !is3DMode && !isPlotMode && activeTool !== 'transform' && isPanel2DOpen
              ? 'left-4 md:left-[296px]'
              : 'left-4'
          }
          onClearSelection={() => {
            setIsInspectorOpen(false);
            onSelectTargets([]);
          }}
          onUpdateState={(updater) => onChangeState(updater(state), true)}
          onDeleteSelection={handleDeleteSelection}
          onEditInequality={(id) => openIneqEditorFor(id)}
          onEditNumberLine={(id) => openNumberLineEditorFor(id)}
        />
      )}

      {/* Floating indicator when hidden objects exist */}
      {hiddenCount > 0 && (
        <div
          ref={hiddenBarDrag.panelRef}
          style={hiddenBarDrag.dragStyle}
          {...hiddenBarDrag.dragHandleProps}
          onDoubleClick={hiddenBarDrag.resetPosition}
          title="Kéo để di chuyển bảng"
          className={`absolute ${
            (activeSelectedTargets.length > 0 || selection) && isInspectorOpen ? 'bottom-20' : 'bottom-3'
          } left-3 z-20 flex items-center gap-2 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-lg shadow-sm px-2.5 py-1.5 text-[11px] text-slate-700 cursor-move select-none`}
        >
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span className="font-medium">Đang ẩn {hiddenCount} đối tượng</span>
          <button
            type="button"
            onClick={() => setShowHiddenPreview((v) => !v)}
            className={`px-2 py-0.5 rounded font-medium transition-colors cursor-pointer ${
              showHiddenPreview
                ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {showHiddenPreview ? 'Tắt xem mờ' : 'Xem mờ'}
          </button>
          <button
            type="button"
            onClick={() => {
              onChangeState(unhideAllObjects(state), true);
              setShowHiddenPreview(false);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
          >
            <Eye className="w-3 h-3" />
            <span>Hiện tất cả</span>
          </button>
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          state={state}
          selection={selection}
          selectedTargets={activeSelectedTargets}
          showHiddenPreview={showHiddenPreview}
          onToggleHiddenPreview={() => setShowHiddenPreview((v) => !v)}
          onClearSelection={() => onSelectTargets([])}
          onClose={() => setContextMenu(null)}
          onChangeState={onChangeState}
          onDeleteTarget={deleteTargetObject}
          onDeleteTargets={deleteTargetObjects}
          onAddPointAt={(wx, wy) => {
            const { nextState, newPoint } = createPointAt(wx, wy);
            onChangeState(nextState, true);
            onSelectTarget({ type: 'point', id: newPoint.id });
          }}
          onAddLabelAt={(wx, wy) => {
            const baseCoords = inverseTransform(wx, wy, state.transform);
            setPendingLabelCoord({ x: round2(baseCoords.x), y: round2(baseCoords.y) });
            setPendingLabelText('$90^\\circ$');
          }}
          onAddAxesAt={(wx, wy) => {
            const newAx = createDefaultTikzAxes(-4, 4.5, -1.8, 4, {
              originX: round2(wx),
              originY: round2(wy),
            });
            onChangeState(
              {
                ...state,
                axes: [...(state.axes ?? []), newAx],
              },
              true
            );
            onSelectTarget({ type: 'axes', id: newAx.id });
          }}
          onResetView={() => {
            setZoom(64);
            setPan({ x: 0, y: 0 });
          }}
        />
      )}
    </div>
  );
};
