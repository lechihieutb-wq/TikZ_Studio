import React, { useEffect, useMemo, useState } from 'react';
import { Check, Crosshair, Eye, EyeOff, GripHorizontal, Layers, LineChart, Lock, Plus, RotateCcw, Trash2, Unlock, X } from 'lucide-react';
import { PlotFillPattern, SegmentStyle, TikzAxes, TikzPlotCurve, TikzPlotFill, TikzSceneState } from '../types/tikz';
import { addPointOnPlotWithAxesPerp, recomputeConstraints } from '../utils/constructions';
import {
  createPlotCoordinateState,
  ensureOxyAxesInState,
  findFunctionPlotIntersections,
  parsePlotDomainBound,
  PLOT_FILL_OX_ID,
  sampleFunctionPlot,
  sampleParametricPlot,
} from '../utils/functionPlot';
import { round2 } from '../utils/geometry';
import { TIKZ_PALETTE } from '../utils/tikzColors';
import { usePanelDrag } from '../utils/usePanelDrag';

interface FunctionPlotPanelProps {
  state: TikzSceneState;
  onChangeState: (next: TikzSceneState, recordHistory?: boolean) => void;
  onClose: () => void;
  editingPlotId?: string | null;
  onChangeEditingPlotId?: (id: string | null) => void;
  onStartPlotPointPerp?: () => void;
}

const SAMPLE_FUNCTIONS = [
  { label: 'x^2 - 2x', expr: 'x^2 - 2x' },
  { label: 'x^3 - 3x', expr: 'x^3 - 3x' },
  { label: '(x+1)/(x-1)', expr: '(x+1)/(x-1)' },
  { label: 'sin(x)', expr: 'sin(x)' },
  { label: 'e^x', expr: 'e^x' },
];

const SAMPLE_PARAMETRIC_FUNCTIONS = [
  { label: 'Đường tròn', x: '2cos(t)', y: '2sin(t)', tmin: '0', tmax: '2*pi' },
  { label: 'Elip', x: '3cos(t)', y: '1.5sin(t)', tmin: '0', tmax: '2*pi' },
  { label: 'Lissajous', x: '2sin(2t)', y: '2sin(3t)', tmin: '0', tmax: '2*pi' },
  { label: 'Xoắn ốc', x: '0.3t*cos(t)', y: '0.3t*sin(t)', tmin: '0', tmax: '4*pi' },
  { label: 'Cycloid', x: 't - sin(t)', y: '1 - cos(t)', tmin: '0', tmax: '2*pi' },
  { label: 'Parabol ngang', x: 't^2 - 2', y: 't', tmin: '-2', tmax: '2' },
];

const round4 = (n: number) => Math.round(n * 10000) / 10000;

export const FunctionPlotPanel: React.FC<FunctionPlotPanelProps> = ({
  state,
  onChangeState,
  onClose,
  editingPlotId = null,
  onChangeEditingPlotId,
  onStartPlotPointPerp,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();
  const activeAxes = state.axes?.[0];
  const editingPlot = editingPlotId
    ? (state.plots ?? []).find((p) => p.id === editingPlotId) ?? null
    : null;

  const [plotMode, setPlotMode] = useState<'cartesian' | 'parametric'>('cartesian');
  const [exprInput, setExprInput] = useState<string>('x^2 - 2x');
  const [paramXInput, setParamXInput] = useState<string>('2cos(t)');
  const [paramYInput, setParamYInput] = useState<string>('2sin(t)');
  const [tminInput, setTminInput] = useState<string>('0');
  const [tmaxInput, setTmaxInput] = useState<string>('2*pi');
  const [exprDirty, setExprDirty] = useState<boolean>(false);
  const [xminInput, setXminInput] = useState<string>(
    String(activeAxes?.xMin ?? state.clipRect?.x1 ?? -4)
  );
  const [xmaxInput, setXmaxInput] = useState<string>(
    String(activeAxes?.xMax ?? state.clipRect?.x2 ?? 4.5)
  );
  const [yminInput, setYminInput] = useState<string>(
    String(activeAxes?.yMin ?? state.clipRect?.y1 ?? -1.8)
  );
  const [ymaxInput, setYmaxInput] = useState<string>(
    String(activeAxes?.yMax ?? state.clipRect?.y2 ?? 4)
  );
  // Axes frame bounds (independent of plot segment domain)
  const [axXMinInput, setAxXMinInput] = useState<string>(
    String(activeAxes?.xMin ?? state.clipRect?.x1 ?? -4)
  );
  const [axXMaxInput, setAxXMaxInput] = useState<string>(
    String(activeAxes?.xMax ?? state.clipRect?.x2 ?? 4.5)
  );
  const [axYMinInput, setAxYMinInput] = useState<string>(
    String(activeAxes?.yMin ?? state.clipRect?.y1 ?? -1.8)
  );
  const [axYMaxInput, setAxYMaxInput] = useState<string>(
    String(activeAxes?.yMax ?? state.clipRect?.y2 ?? 4)
  );
  const [color, setColor] = useState<string>('#2563eb');
  const [style, setStyle] = useState<SegmentStyle>('solid');
  const [clipToBox, setClipToBox] = useState<boolean>(true);
  /** When true, plot only on [xmin, xmax] segment; when false, plot on full axes x-range. */
  const [restrictDomain, setRestrictDomain] = useState<boolean>(false);
  const [includeAxes, setIncludeAxes] = useState<boolean>(true);
  const [includeCurveLabel, setIncludeCurveLabel] = useState<boolean>(true);
  const [labelTextInput, setLabelTextInput] = useState<string>('');
  const [labelDirty, setLabelDirty] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState<boolean>(false);
  const [perpPointXInput, setPerpPointXInput] = useState<string>('1');

  // State for shading region between 2 graphs (or graph & Ox)
  const cartesianPlots = useMemo(
    () => (state.plots ?? []).filter((p) => p.plotType !== 'parametric'),
    [state.plots]
  );
  const [fillPlot1Id, setFillPlot1Id] = useState<string>('');
  const [fillPlot2Id, setFillPlot2Id] = useState<string>(PLOT_FILL_OX_ID);
  const [fillXMinInput, setFillXMinInput] = useState<string>('0');
  const [fillXMaxInput, setFillXMaxInput] = useState<string>('2');
  const [fillColor, setFillColor] = useState<string>('#2563eb');
  const [fillOpacity, setFillOpacity] = useState<number>(0.5);
  const [fillPattern, setFillPattern] = useState<PlotFillPattern>('solid');

  // Keep selected curve pair valid & auto-pair when a 2nd graph is added
  useEffect(() => {
    if (cartesianPlots.length === 0) {
      setFillPlot1Id('');
      setFillPlot2Id(PLOT_FILL_OX_ID);
      return;
    }
    const valid1 = cartesianPlots.some((p) => p.id === fillPlot1Id)
      ? fillPlot1Id
      : cartesianPlots[0].id;
    if (valid1 !== fillPlot1Id) {
      setFillPlot1Id(valid1);
    }
    if (cartesianPlots.length >= 2) {
      const hasValid2 =
        fillPlot2Id === PLOT_FILL_OX_ID ||
        (cartesianPlots.some((p) => p.id === fillPlot2Id) && fillPlot2Id !== valid1);
      if (!hasValid2 || (cartesianPlots.length === 2 && fillPlot2Id === PLOT_FILL_OX_ID && !state.plotFills?.length)) {
        const second = cartesianPlots.find((p) => p.id !== valid1);
        if (second) setFillPlot2Id(second.id);
      }
    } else if (fillPlot2Id !== PLOT_FILL_OX_ID) {
      setFillPlot2Id(PLOT_FILL_OX_ID);
    }
  }, [cartesianPlots.map((p) => p.id).join(',')]);

  const detectedFillRoots = useMemo(() => {
    const p1 = cartesianPlots.find((p) => p.id === fillPlot1Id);
    if (!p1) return [];
    const p2 =
      fillPlot2Id === PLOT_FILL_OX_ID
        ? PLOT_FILL_OX_ID
        : cartesianPlots.find((p) => p.id === fillPlot2Id);
    if (!p2 || (p2 !== PLOT_FILL_OX_ID && p2.id === p1.id)) return [];
    const linkedAx =
      (p1.axesId ? (state.axes ?? []).find((a) => a.id === p1.axesId) : undefined) ??
      activeAxes;
    return findFunctionPlotIntersections(p1, p2, linkedAx);
  }, [cartesianPlots, fillPlot1Id, fillPlot2Id, activeAxes, state.axes]);

  // Auto-populate [a, b] bounds whenever selected curve pair or detected roots change
  useEffect(() => {
    if (detectedFillRoots.length >= 2) {
      setFillXMinInput(String(detectedFillRoots[0]));
      setFillXMaxInput(String(detectedFillRoots[detectedFillRoots.length - 1]));
    }
  }, [fillPlot1Id, fillPlot2Id, detectedFillRoots.join(',')]);

  const handleAddPlotFill = () => {
    const p1 = cartesianPlots.find((p) => p.id === fillPlot1Id);
    if (!p1) {
      setErrorMsg('Hãy chọn đồ thị thứ nhất.');
      return;
    }
    const isOx = fillPlot2Id === PLOT_FILL_OX_ID;
    const p2 = isOx ? null : cartesianPlots.find((p) => p.id === fillPlot2Id) ?? null;
    if (!isOx && (!p2 || p2.id === p1.id)) {
      setErrorMsg('Hãy chọn 2 đồ thị khác nhau (hoặc trục Ox).');
      return;
    }
    const aVal = parsePlotDomainBound(fillXMinInput);
    const bVal = parsePlotDomainBound(fillXMaxInput);
    if (!Number.isFinite(aVal) || !Number.isFinite(bVal) || Math.abs(bVal - aVal) < 1e-4) {
      setErrorMsg('Cận tích phân [a; b] không hợp lệ (cần a ≠ b).');
      return;
    }
    const xMin = round4(Math.min(aVal, bVal));
    const xMax = round4(Math.max(aVal, bVal));
    const newFill: TikzPlotFill = {
      id: `pfill_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      plot1Id: p1.id,
      plot2Id: isOx ? PLOT_FILL_OX_ID : p2!.id,
      axesId: p1.axesId ?? p2?.axesId ?? activeAxes?.id,
      xMin,
      xMax,
      fillColor,
      opacity: round2(fillOpacity),
      pattern: fillPattern,
    };
    setErrorMsg(null);
    onChangeState(
      {
        ...state,
        plotFills: [...(state.plotFills ?? []), newFill],
      },
      true
    );
    showAppliedFeedback();
  };

  useEffect(() => {
    if (activeAxes) {
      setAxXMinInput(String(activeAxes.xMin));
      setAxXMaxInput(String(activeAxes.xMax));
      setAxYMinInput(String(activeAxes.yMin));
      setAxYMaxInput(String(activeAxes.yMax));
      if (!editingPlot) {
        setXminInput(String(activeAxes.xMin));
        setXmaxInput(String(activeAxes.xMax));
        setYminInput(String(activeAxes.yMin));
        setYmaxInput(String(activeAxes.yMax));
      }
    }
  }, [activeAxes?.xMin, activeAxes?.xMax, activeAxes?.yMin, activeAxes?.yMax, editingPlot]);

  useEffect(() => {
    if (!editingPlotId) {
      setLabelTextInput('');
      setLabelDirty(false);
      return;
    }
    const target = (state.plots ?? []).find((p) => p.id === editingPlotId);
    if (!target) {
      onChangeEditingPlotId?.(null);
      return;
    }
    const linkedAx = target.axesId
      ? (state.axes ?? []).find((a) => a.id === target.axesId) ?? activeAxes
      : activeAxes;
    const isParam = target.plotType === 'parametric';
    setPlotMode(isParam ? 'parametric' : 'cartesian');
    if (isParam) {
      setParamXInput(target.xExpression ?? '');
      setParamYInput(target.expression);
      setTminInput(String(target.domainMin));
      setTmaxInput(String(target.domainMax));
      if (linkedAx) {
        setXminInput(String(linkedAx.xMin));
        setXmaxInput(String(linkedAx.xMax));
      }
    } else {
      setExprInput(target.expression);
      setXminInput(String(target.domainMin));
      setXmaxInput(String(target.domainMax));
    }
    if (linkedAx) {
      setYminInput(String(linkedAx.yMin));
      setYmaxInput(String(linkedAx.yMax));
    }
    setColor(target.color);
    setStyle(target.style);
    setClipToBox(target.clipped !== false);
    setIncludeAxes(Boolean(linkedAx));
    const hasVisibleLbl = Boolean(target.label && target.label.visible !== false);
    setIncludeCurveLabel(hasVisibleLbl);
    setLabelTextInput(target.label?.text ?? '');
    setLabelDirty(false);
    setExprDirty(false);
    setErrorMsg(null);
  }, [editingPlotId]);

  const showAppliedFeedback = () => {
    setAppliedNotice(true);
    setTimeout(() => {
      setAppliedNotice(false);
    }, 1600);
  };

  const updateActiveAxes = (patch: Partial<TikzAxes>) => {
    if (!activeAxes) return;
    onChangeState(
      recomputeConstraints({
        ...state,
        axes: (state.axes ?? []).map((a) =>
          a.id === activeAxes.id ? { ...a, ...patch } : a
        ),
      }),
      true
    );
  };

  /** Apply user-entered axes frame (x/y min–max). Creates Oxy if missing. */
  const applyAxesFrame = () => {
    const xMin = parsePlotDomainBound(axXMinInput);
    const xMax = parsePlotDomainBound(axXMaxInput);
    const yMin = parsePlotDomainBound(axYMinInput);
    const yMax = parsePlotDomainBound(axYMaxInput);
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
      setErrorMsg('Trục x không hợp lệ (cần x min < x max, vd: -5 → 5).');
      return;
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMin >= yMax) {
      setErrorMsg('Trục y không hợp lệ (cần y min < y max, vd: -4 → 4).');
      return;
    }
    setErrorMsg(null);
    let nextState = ensureOxyAxesInState(state, xMin, xMax, yMin, yMax);
    if (nextState.axes && nextState.axes.length > 0) {
      nextState = {
        ...nextState,
        axes: nextState.axes.map((a, i) =>
          i === 0
            ? {
                ...a,
                xMin: round2(xMin),
                xMax: round2(xMax),
                yMin: round2(yMin),
                yMax: round2(yMax),
              }
            : a
        ),
      };
    }
    onChangeState(recomputeConstraints(nextState), true);
    showAppliedFeedback();
  };

  const switchPlotMode = (nextMode: 'cartesian' | 'parametric') => {
    setPlotMode(nextMode);
    setErrorMsg(null);
    if (
      nextMode === 'parametric' &&
      (state.plots?.length ?? 0) === 0 &&
      yminInput === '-1.8' &&
      ymaxInput === '4'
    ) {
      setYminInput('-3');
      setYmaxInput('3');
    }
  };

  const buildPlotPayloadFromForm = (
    xmin: number,
    xmax: number,
    ymin: number,
    ymax: number,
    existing?: TikzPlotCurve | null
  ): { plot?: Omit<TikzPlotCurve, 'id' | 'axesId'>; error?: string } => {
    if (plotMode === 'parametric') {
      const tmin = parsePlotDomainBound(tminInput);
      const tmax = parsePlotDomainBound(tmaxInput);
      if (!Number.isFinite(tmin) || !Number.isFinite(tmax) || tmin >= tmax) {
        return { error: 'Miền tham số t không hợp lệ (cần tmin < tmax, VD: 0 → 2*pi).' };
      }

      const res = sampleParametricPlot(
        paramXInput,
        paramYInput,
        tmin,
        tmax,
        clipToBox ? { xMin: xmin, xMax: xmax, yMin: ymin, yMax: ymax } : undefined
      );
      if (res.error || res.branches.length === 0) {
        return { error: res.error || 'Không thể vẽ đồ thị tham số này.' };
      }

      const autoLabelText = `$(${res.normXExpr.replace(/\*/g, '')},\\,${res.normYExpr.replace(/\*/g, '')})$`;
      const resolvedLabelText =
        labelDirty && labelTextInput.trim()
          ? labelTextInput.trim()
          : existing?.label?.text && !exprDirty && !labelDirty
          ? existing.label.text
          : autoLabelText;
      const defaultLabelT =
        existing?.label?.atX !== undefined &&
        existing.label.atX >= tmin &&
        existing.label.atX <= tmax
          ? existing.label.atX
          : round4(tmin + (tmax - tmin) * 0.125);

      return {
        plot: {
          plotType: 'parametric',
          xExpression: res.normXExpr,
          xTikzExpr: res.xTikzExpr,
          expression: res.normYExpr,
          tikzExpr: res.yTikzExpr,
          domainMin: round4(tmin),
          domainMax: round4(tmax),
          samples: res.branches,
          color,
          style,
          lineWidthPt: existing?.lineWidthPt,
          hidden: existing?.hidden,
          clipped: clipToBox,
          label: includeCurveLabel
            ? {
                text: resolvedLabelText,
                atX: defaultLabelT,
                pos: existing?.label?.pos ?? 'above right',
                offset: existing?.label?.offset,
                visible: true,
              }
            : undefined,
        },
      };
    }

    const res = sampleFunctionPlot(
      exprInput,
      xmin,
      xmax,
      clipToBox ? { min: ymin, max: ymax } : undefined
    );

    if (res.error || res.branches.length === 0) {
      return { error: res.error || 'Không thể vẽ hàm số này.' };
    }

    const autoLabelText = `$y = ${res.normExpr.replace(/\*/g, '')}$`;
    const resolvedLabelText =
      labelDirty && labelTextInput.trim()
        ? labelTextInput.trim()
        : existing?.label?.text && !exprDirty && !labelDirty
        ? existing.label.text
        : autoLabelText;
    const defaultLabelX =
      existing?.label?.atX !== undefined &&
      existing.label.atX >= xmin &&
      existing.label.atX <= xmax
        ? existing.label.atX
        : round2(xmin + (xmax - xmin) * 0.72);

    return {
      plot: {
        plotType: 'cartesian',
        expression: res.normExpr,
        tikzExpr: res.tikzExpr,
        domainMin: round2(xmin),
        domainMax: round2(xmax),
        samples: res.branches,
        verticalAsymptotes: res.verticalAsymptotes ?? [],
        horizontalAsymptotes: res.horizontalAsymptotes ?? [],
        obliqueAsymptotes: res.obliqueAsymptotes ?? [],
        color,
        style,
        lineWidthPt: existing?.lineWidthPt,
        hidden: existing?.hidden,
        clipped: clipToBox,
        label: includeCurveLabel
          ? {
              text: resolvedLabelText,
              atX: defaultLabelX,
              pos: existing?.label?.pos ?? 'above right',
              offset: existing?.label?.offset,
              visible: true,
            }
          : undefined,
      },
    };
  };

  const commitFormSubmit = (forceCreateNew = false) => {
    const axXMin = parsePlotDomainBound(axXMinInput);
    const axXMax = parsePlotDomainBound(axXMaxInput);
    const segXMin = parsePlotDomainBound(xminInput);
    const segXMax = parsePlotDomainBound(xmaxInput);
    const ymin = parsePlotDomainBound(yminInput);
    const ymax = parsePlotDomainBound(ymaxInput);

    // Default: plot on full axes x-range. Only restrict when user enables "Chỉ vẽ trên đoạn".
    let xmin: number;
    let xmax: number;
    if (restrictDomain && plotMode === 'cartesian') {
      xmin = segXMin;
      xmax = segXMax;
      if (!Number.isFinite(xmin) || !Number.isFinite(xmax) || xmin >= xmax) {
        setErrorMsg('Đoạn x không hợp lệ (cần x đầu < x cuối, vd: 1 → 2).');
        return;
      }
    } else {
      // Prefer axes frame; fall back to segment inputs; finally to defaults
      if (Number.isFinite(axXMin) && Number.isFinite(axXMax) && axXMin < axXMax) {
        xmin = axXMin;
        xmax = axXMax;
      } else if (Number.isFinite(segXMin) && Number.isFinite(segXMax) && segXMin < segXMax) {
        xmin = segXMin;
        xmax = segXMax;
      } else {
        xmin = -4;
        xmax = 4;
      }
    }

    if (clipToBox && (!Number.isFinite(ymin) || !Number.isFinite(ymax) || ymin >= ymax)) {
      setErrorMsg('Giới hạn y không hợp lệ (cần ymin < ymax).');
      return;
    }

    const targetExisting = !forceCreateNew ? editingPlot : null;
    let built = buildPlotPayloadFromForm(xmin, xmax, ymin, ymax, targetExisting);

    // If restricted segment has no valid samples, auto-expand to axes range once
    // (avoids false error when user left a narrow/old segment by mistake).
    if (
      (built.error || !built.plot) &&
      restrictDomain &&
      plotMode === 'cartesian' &&
      Number.isFinite(axXMin) &&
      Number.isFinite(axXMax) &&
      axXMin < axXMax &&
      (Math.abs(axXMin - xmin) > 1e-6 || Math.abs(axXMax - xmax) > 1e-6)
    ) {
      const retry = buildPlotPayloadFromForm(axXMin, axXMax, ymin, ymax, targetExisting);
      if (retry.plot && !retry.error) {
        built = retry;
        xmin = axXMin;
        xmax = axXMax;
        setRestrictDomain(false);
      }
    }

    if (built.error || !built.plot) {
      setErrorMsg(built.error || 'Không thể vẽ đồ thị này.');
      return;
    }

    setErrorMsg(null);
    setExprDirty(false);
    setLabelDirty(false);

    let nextState = state;
    if (includeAxes) {
      nextState = ensureOxyAxesInState(nextState, xmin, xmax, ymin, ymax);
      if (nextState.axes && nextState.axes.length > 0) {
        const axToUpdateId = targetExisting?.axesId ?? nextState.axes[0].id;
        const hadAxes = Boolean(state.axes?.some((a) => a.id === axToUpdateId));
        nextState = {
          ...nextState,
          axes: nextState.axes.map((a) => {
            if (a.id !== axToUpdateId) return a;
            // New axes: size to the plot segment. Existing axes: expand only if needed so a restricted segment (e.g. 1→2) does not shrink the view.
            if (!hadAxes) {
              return {
                ...a,
                xMin: round2(xmin),
                xMax: round2(xmax),
                yMin: round2(ymin),
                yMax: round2(ymax),
              };
            }
            return {
              ...a,
              xMin: round2(Math.min(a.xMin, xmin)),
              xMax: round2(Math.max(a.xMax, xmax)),
              yMin: Number.isFinite(ymin) ? round2(Math.min(a.yMin, ymin)) : a.yMin,
              yMax: Number.isFinite(ymax) ? round2(Math.max(a.yMax, ymax)) : a.yMax,
            };
          }),
        };
      }
    }

    const linkedAxesId = targetExisting?.axesId ?? nextState.axes?.[0]?.id;

    if (targetExisting) {
      const updatedPlot: TikzPlotCurve = {
        ...built.plot,
        id: targetExisting.id,
        axesId: linkedAxesId,
      };
      nextState = recomputeConstraints({
        ...nextState,
        clipRect: clipToBox
          ? {
              x1: round2(xmin),
              y1: round2(ymin),
              x2: round2(xmax),
              y2: round2(ymax),
            }
          : nextState.clipRect,
        plots: (nextState.plots ?? []).map((item) =>
          item.id === targetExisting.id ? updatedPlot : item
        ),
      });
      if (updatedPlot.label?.text) setLabelTextInput(updatedPlot.label.text);
    } else {
      const newPlot: TikzPlotCurve = {
        ...built.plot,
        id: `plot_${Date.now()}`,
        axesId: linkedAxesId,
      };
      nextState = {
        ...nextState,
        clipRect: clipToBox
          ? {
              x1: round2(xmin),
              y1: round2(ymin),
              x2: round2(xmax),
              y2: round2(ymax),
            }
          : nextState.clipRect,
        plots: [...(nextState.plots ?? []), newPlot],
      };
      if (forceCreateNew) {
        onChangeEditingPlotId?.(null);
      }
    }

    onChangeState(nextState, true);
    showAppliedFeedback();
  };

  const handlePlotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    commitFormSubmit(false);
  };

  /** OK: apply all panel changes — axes frame, plot domain/expression/style, resample. */
  const handleApplyOk = () => {
    // 1) Axes frame from dedicated inputs (fallback to plot domain if axes inputs empty/invalid)
    const axXMin = parsePlotDomainBound(axXMinInput);
    const axXMax = parsePlotDomainBound(axXMaxInput);
    const axYMin = parsePlotDomainBound(axYMinInput);
    const axYMax = parsePlotDomainBound(axYMaxInput);
    const segXMin = parsePlotDomainBound(xminInput);
    const segXMax = parsePlotDomainBound(xmaxInput);
    const ymin = parsePlotDomainBound(yminInput);
    const ymax = parsePlotDomainBound(ymaxInput);

    const frameXMin =
      Number.isFinite(axXMin) && Number.isFinite(axXMax) && axXMin < axXMax
        ? axXMin
        : Number.isFinite(segXMin) && Number.isFinite(segXMax) && segXMin < segXMax
          ? segXMin
          : -4;
    const frameXMax =
      Number.isFinite(axXMin) && Number.isFinite(axXMax) && axXMin < axXMax
        ? axXMax
        : Number.isFinite(segXMin) && Number.isFinite(segXMax) && segXMin < segXMax
          ? segXMax
          : 4;
    const frameYMin =
      Number.isFinite(axYMin) && Number.isFinite(axYMax) && axYMin < axYMax
        ? axYMin
        : Number.isFinite(ymin) && Number.isFinite(ymax) && ymin < ymax
          ? ymin
          : -5;
    const frameYMax =
      Number.isFinite(axYMin) && Number.isFinite(axYMax) && axYMin < axYMax
        ? axYMax
        : Number.isFinite(ymin) && Number.isFinite(ymax) && ymin < ymax
          ? ymax
          : 5;

    // Plot domain: restricted segment only when user opts in; otherwise full axes x-range
    let xmin: number;
    let xmax: number;
    if (restrictDomain && plotMode === 'cartesian') {
      xmin = segXMin;
      xmax = segXMax;
      if (!Number.isFinite(xmin) || !Number.isFinite(xmax) || xmin >= xmax) {
        setErrorMsg('Đoạn x không hợp lệ (cần x đầu < x cuối, vd: 1 → 2).');
        return;
      }
    } else {
      xmin = frameXMin;
      xmax = frameXMax;
    }

    if (clipToBox && (!Number.isFinite(ymin) || !Number.isFinite(ymax) || ymin >= ymax)) {
      // Fall back to frame y if clip limits invalid
      if (!(Number.isFinite(frameYMin) && Number.isFinite(frameYMax) && frameYMin < frameYMax)) {
        setErrorMsg('Giới hạn y không hợp lệ (cần ymin < ymax).');
        return;
      }
    }
    if (!Number.isFinite(frameXMin) || !Number.isFinite(frameXMax) || frameXMin >= frameXMax) {
      setErrorMsg('Trục x không hợp lệ (cần x min < x max).');
      return;
    }
    if (!Number.isFinite(frameYMin) || !Number.isFinite(frameYMax) || frameYMin >= frameYMax) {
      setErrorMsg('Trục y không hợp lệ (cần y min < y max).');
      return;
    }

    setErrorMsg(null);
    let nextState = state;
    const prevAx = nextState.axes?.[0];

    // Always apply axes frame on OK
    if (includeAxes || prevAx) {
      nextState = ensureOxyAxesInState(nextState, frameXMin, frameXMax, frameYMin, frameYMax);
      if (nextState.axes && nextState.axes.length > 0) {
        nextState = {
          ...nextState,
          axes: nextState.axes.map((a, i) =>
            i === 0
              ? {
                  ...a,
                  xMin: round2(frameXMin),
                  xMax: round2(frameXMax),
                  yMin: round2(frameYMin),
                  yMax: round2(frameYMax),
                }
              : a
          ),
        };
      }
    }

    const primaryAxId = nextState.axes?.[0]?.id;

    // 2) Update editing plot OR create/update from expression with current form values
    const hasActiveExpr =
      plotMode === 'parametric'
        ? paramXInput.trim().length > 0 && paramYInput.trim().length > 0
        : exprInput.trim().length > 0;

    if (editingPlot || hasActiveExpr) {
      const targetExisting = editingPlot;
      let built = buildPlotPayloadFromForm(xmin, xmax, ymin, ymax, targetExisting);
      // Auto-expand to axes if restricted segment yields no samples
      if (
        (built.error || !built.plot) &&
        restrictDomain &&
        plotMode === 'cartesian' &&
        (Math.abs(frameXMin - xmin) > 1e-6 || Math.abs(frameXMax - xmax) > 1e-6)
      ) {
        const retry = buildPlotPayloadFromForm(frameXMin, frameXMax, ymin, ymax, targetExisting);
        if (retry.plot && !retry.error) {
          built = retry;
          xmin = frameXMin;
          xmax = frameXMax;
          setRestrictDomain(false);
        }
      }
      if (built.error || !built.plot) {
        setErrorMsg(built.error || 'Không thể vẽ đồ thị này.');
        return;
      }
      if (targetExisting) {
        const updatedPlot: TikzPlotCurve = {
          ...built.plot,
          id: targetExisting.id,
          axesId: targetExisting.axesId ?? primaryAxId,
        };
        nextState = {
          ...nextState,
          plots: (nextState.plots ?? []).map((item) =>
            item.id === targetExisting.id ? updatedPlot : item
          ),
        };
        if (updatedPlot.label?.text) setLabelTextInput(updatedPlot.label.text);
      } else {
        const alreadyHasSame = (nextState.plots ?? []).some((pl) =>
          built.plot!.plotType === 'parametric'
            ? pl.plotType === 'parametric' &&
              pl.xExpression === built.plot!.xExpression &&
              pl.expression === built.plot!.expression &&
              Math.abs(pl.domainMin - built.plot!.domainMin) < 0.01 &&
              Math.abs(pl.domainMax - built.plot!.domainMax) < 0.01
            : pl.plotType !== 'parametric' &&
              pl.expression === built.plot!.expression &&
              Math.abs(pl.domainMin - built.plot!.domainMin) < 0.01 &&
              Math.abs(pl.domainMax - built.plot!.domainMax) < 0.01
        );
        if (!alreadyHasSame) {
          const newPlot: TikzPlotCurve = {
            ...built.plot,
            id: `plot_${Date.now()}`,
            axesId: primaryAxId,
          };
          nextState = {
            ...nextState,
            plots: [...(nextState.plots ?? []), newPlot],
          };
        }
      }
      setExprDirty(false);
      setLabelDirty(false);
    }

    // 3) Re-sample other plots that shared old axes bounds (keep their own domain if restricted)
    const oldXMin = prevAx?.xMin;
    const oldXMax = prevAx?.xMax;
    if ((nextState.plots?.length ?? 0) > 0) {
      nextState = {
        ...nextState,
        plots: (nextState.plots ?? []).map((pl) => {
          if (primaryAxId && pl.axesId && pl.axesId !== primaryAxId) return pl;
          // Skip the plot we just rebuilt from the form
          if (editingPlot && pl.id === editingPlot.id) return pl;
          if (pl.plotType === 'parametric') {
            const res = sampleParametricPlot(
              pl.xExpression || '',
              pl.expression,
              pl.domainMin,
              pl.domainMax,
              clipToBox
                ? { xMin: frameXMin, xMax: frameXMax, yMin: frameYMin, yMax: frameYMax }
                : undefined
            );
            if (res.error || res.branches.length === 0) return pl;
            return { ...pl, clipped: clipToBox, samples: res.branches };
          }
          const matchesOldBounds =
            oldXMin !== undefined &&
            oldXMax !== undefined &&
            Math.abs(pl.domainMin - oldXMin) < 0.05 &&
            Math.abs(pl.domainMax - oldXMax) < 0.05;
          const dMin = matchesOldBounds ? round2(xmin) : pl.domainMin;
          const dMax = matchesOldBounds ? round2(xmax) : pl.domainMax;
          const res = sampleFunctionPlot(
            pl.expression,
            dMin,
            dMax,
            clipToBox ? { min: frameYMin, max: frameYMax } : undefined
          );
          if (res.error || res.branches.length === 0) return pl;
          return {
            ...pl,
            domainMin: dMin,
            domainMax: dMax,
            clipped: clipToBox,
            samples: res.branches,
            verticalAsymptotes: res.verticalAsymptotes ?? pl.verticalAsymptotes,
            horizontalAsymptotes: res.horizontalAsymptotes ?? pl.horizontalAsymptotes,
            obliqueAsymptotes: res.obliqueAsymptotes ?? pl.obliqueAsymptotes,
          };
        }),
      };
    }

    // 4) Update fill region bounds from a/b inputs if a fill already exists and bounds changed
    const fillA = parsePlotDomainBound(fillXMinInput);
    const fillB = parsePlotDomainBound(fillXMaxInput);
    if (
      Number.isFinite(fillA) &&
      Number.isFinite(fillB) &&
      fillA !== fillB &&
      (nextState.plotFills?.length ?? 0) > 0
    ) {
      const aVal = round4(Math.min(fillA, fillB));
      const bVal = round4(Math.max(fillA, fillB));
      nextState = {
        ...nextState,
        plotFills: (nextState.plotFills ?? []).map((pf) => ({
          ...pf,
          xMin: aVal,
          xMax: bVal,
          fillColor,
          opacity: fillOpacity,
          pattern: fillPattern,
        })),
      };
    }

    onChangeState(
      recomputeConstraints({
        ...nextState,
        clipRect: clipToBox
          ? {
              x1: round2(frameXMin),
              y1: round2(frameYMin),
              x2: round2(frameXMax),
              y2: round2(frameYMax),
            }
          : nextState.clipRect,
      }),
      true
    );
    showAppliedFeedback();
  };

  const plots = state.plots ?? [];

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 z-20 w-80 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-3.5 flex flex-col gap-2.5 text-slate-800 max-h-[calc(100%-24px)]"
    >
      <div
        {...dragHandleProps}
        onDoubleClick={resetPosition}
        title="Kéo để di chuyển bảng (nhấp đúp để đặt lại vị trí)"
        className="flex items-center justify-between gap-2 cursor-move select-none shrink-0"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <LineChart className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-slate-900">
            Vẽ đồ thị & Hệ trục Oxy
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Đóng bảng vẽ đồ thị"
          aria-label="Đóng bảng vẽ đồ thị"
          className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode Switcher: Cartesian vs Parametric */}
      <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg shrink-0">
        <button
          type="button"
          onClick={() => switchPlotMode('cartesian')}
          className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
            plotMode === 'cartesian'
              ? 'bg-white text-slate-900 font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Hàm y = f(x)
        </button>
        <button
          type="button"
          onClick={() => switchPlotMode('parametric')}
          className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
            plotMode === 'parametric'
              ? 'bg-white text-slate-900 font-semibold shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Tham số x(t), y(t)
        </button>
      </div>

      {editingPlot && (
        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-blue-50 border border-blue-200 rounded-lg text-[11px] shrink-0">
          <span className="font-medium text-blue-800 truncate">
            Đang sửa:{' '}
            <span className="font-mono">
              {editingPlot.plotType === 'parametric'
                ? `(${editingPlot.xExpression || 'x(t)'}; ${editingPlot.expression})`
                : `y = ${editingPlot.expression}`}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              onChangeEditingPlotId?.(null);
              setErrorMsg(null);
            }}
            className="text-blue-700 hover:text-blue-900 font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Vẽ mới
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5 pr-0.5">
      <form onSubmit={handlePlotSubmit} className="flex flex-col gap-2.5">
        {plotMode === 'cartesian' ? (
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-medium text-slate-600">
              Nhập hàm số
            </label>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-lg">
              <span className="text-xs font-serif italic font-semibold text-slate-500 select-none whitespace-nowrap shrink-0">
                y =
              </span>
              <input
                type="text"
                value={exprInput}
                onChange={(e) => {
                  setExprInput(e.target.value);
                  setExprDirty(true);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="VD: x^2 - 2x, (x+1)/(x-1), sin(x)"
                autoFocus
                className="flex-1 min-w-0 text-xs font-mono text-slate-900 bg-transparent focus:outline-none"
              />
            </div>

            <div className="flex flex-nowrap gap-1 pt-0.5 overflow-x-auto">
              {SAMPLE_FUNCTIONS.map((item) => (
                <button
                  key={item.expr}
                  type="button"
                  onClick={() => {
                    setExprInput(item.expr);
                    setExprDirty(true);
                    setErrorMsg(null);
                  }}
                  className="px-1.5 py-0.5 text-[10.5px] font-mono text-slate-600 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 rounded border border-slate-200 transition-colors cursor-pointer shrink-0"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-medium text-slate-600">
              Phương trình tham số theo t
            </span>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-lg">
              <span className="text-xs font-serif italic font-semibold text-slate-500 select-none whitespace-nowrap shrink-0">
                x(t) =
              </span>
              <input
                type="text"
                value={paramXInput}
                onChange={(e) => {
                  setParamXInput(e.target.value);
                  setExprDirty(true);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="VD: 2cos(t), t - sin(t)"
                autoFocus
                className="flex-1 min-w-0 text-xs font-mono text-slate-900 bg-transparent focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-lg">
              <span className="text-xs font-serif italic font-semibold text-slate-500 select-none whitespace-nowrap shrink-0">
                y(t) =
              </span>
              <input
                type="text"
                value={paramYInput}
                onChange={(e) => {
                  setParamYInput(e.target.value);
                  setExprDirty(true);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="VD: 2sin(t), 1 - cos(t)"
                className="flex-1 min-w-0 text-xs font-mono text-slate-900 bg-transparent focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
                Miền t:
              </span>
              <div className="flex-1 flex items-center gap-1">
                <input
                  type="text"
                  value={tminInput}
                  onChange={(e) => {
                    setTminInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  aria-label="t min"
                  placeholder="0"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400">→</span>
                <input
                  type="text"
                  value={tmaxInput}
                  onChange={(e) => {
                    setTmaxInput(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  aria-label="t max"
                  placeholder="2*pi"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="flex flex-nowrap gap-1 pt-0.5 overflow-x-auto">
              {SAMPLE_PARAMETRIC_FUNCTIONS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setParamXInput(item.x);
                    setParamYInput(item.y);
                    setTminInput(item.tmin);
                    setTmaxInput(item.tmax);
                    setExprDirty(true);
                    setErrorMsg(null);
                  }}
                  className="px-1.5 py-0.5 text-[10.5px] text-slate-600 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 rounded border border-slate-200 transition-colors cursor-pointer shrink-0"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Domain & Range — default: full axes; optional restricted segment */}
        <div className="flex flex-col gap-1.5">
          {plotMode === 'cartesian' && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={restrictDomain}
                onChange={(e) => setRestrictDomain(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Chỉ vẽ trên đoạn x (không bắt buộc)</span>
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-600">
                {plotMode === 'parametric'
                  ? 'Trục x'
                  : restrictDomain
                    ? 'Vẽ trên đoạn x'
                    : 'Đoạn x (tùy chọn)'}
              </span>
              <div className="flex items-center gap-1">
                <div
                  className={`flex items-center gap-0.5 px-1.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded flex-1 min-w-0 ${
                    plotMode === 'cartesian' && !restrictDomain ? 'opacity-45' : ''
                  }`}
                >
                  <span className="text-[10px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">x =</span>
                  <input
                    type="text"
                    value={xminInput}
                    onChange={(e) => {
                      setXminInput(e.target.value);
                      if (plotMode === 'cartesian' && !restrictDomain) setRestrictDomain(true);
                    }}
                    disabled={plotMode === 'cartesian' && !restrictDomain}
                    aria-label="x min (đầu đoạn)"
                    placeholder="-4"
                    className="w-full min-w-0 text-xs font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none disabled:cursor-not-allowed"
                  />
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">→</span>
                <div
                  className={`flex items-center gap-0.5 px-1.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded flex-1 min-w-0 ${
                    plotMode === 'cartesian' && !restrictDomain ? 'opacity-45' : ''
                  }`}
                >
                  <span className="text-[10px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">x =</span>
                  <input
                    type="text"
                    value={xmaxInput}
                    onChange={(e) => {
                      setXmaxInput(e.target.value);
                      if (plotMode === 'cartesian' && !restrictDomain) setRestrictDomain(true);
                    }}
                    disabled={plotMode === 'cartesian' && !restrictDomain}
                    aria-label="x max (cuối đoạn)"
                    placeholder="4"
                    className="w-full min-w-0 text-xs font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none disabled:cursor-not-allowed"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-slate-600">
                {plotMode === 'parametric' ? 'Trục y' : 'Giới hạn y'}
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={yminInput}
                  onChange={(e) => setYminInput(e.target.value)}
                  disabled={plotMode === 'cartesian' && !clipToBox}
                  aria-label="y min"
                  placeholder="-5"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded disabled:opacity-45 focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400">→</span>
                <input
                  type="text"
                  value={ymaxInput}
                  onChange={(e) => setYmaxInput(e.target.value)}
                  disabled={plotMode === 'cartesian' && !clipToBox}
                  aria-label="y max"
                  placeholder="5"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded disabled:opacity-45 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
          {plotMode === 'cartesian' && (
            <p className="text-[10px] text-slate-500 leading-snug">
              {restrictDomain
                ? 'Chỉ vẽ trong đoạn x đã chọn. Bỏ chọn ô trên để vẽ trên toàn bộ trục x.'
                : 'Mặc định vẽ trên toàn bộ trục x. Chỉ bật «Chỉ vẽ trên đoạn» khi cần giới hạn.'}
            </p>
          )}
        </div>

        {/* Axes frame — user can change coordinate system bounds */}
        <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-100">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700">Trục tọa độ Oxy</span>
            <button
              type="button"
              onClick={applyAxesFrame}
              className="px-2 py-0.5 text-[10px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              Áp dụng trục
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-medium text-slate-500">Trục x</span>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={axXMinInput}
                  onChange={(e) => setAxXMinInput(e.target.value)}
                  aria-label="Trục x min"
                  placeholder="-5"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400 shrink-0">→</span>
                <input
                  type="text"
                  value={axXMaxInput}
                  onChange={(e) => setAxXMaxInput(e.target.value)}
                  aria-label="Trục x max"
                  placeholder="5"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-medium text-slate-500">Trục y</span>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={axYMinInput}
                  onChange={(e) => setAxYMinInput(e.target.value)}
                  aria-label="Trục y min"
                  placeholder="-4"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400 shrink-0">→</span>
                <input
                  type="text"
                  value={axYMaxInput}
                  onChange={(e) => setAxYMaxInput(e.target.value)}
                  aria-label="Trục y max"
                  placeholder="4"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">
            Đổi khoảng hiển thị hệ trục (vd: −5 → 5). Không bắt buộc trùng đoạn vẽ đồ thị.
          </p>
        </div>

        {/* Style & Color */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-md">
            {(['solid', 'dashed', 'dotted'] as SegmentStyle[]).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStyle(st)}
                className={`px-2 py-1 text-[11px] rounded transition-colors cursor-pointer ${
                  style === st
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st === 'solid' ? 'Liền' : st === 'dashed' ? 'Đứt' : 'Chấm'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1">
            {TIKZ_PALETTE.slice(0, 6).map((c) => {
              const active = c.hex.toLowerCase() === color.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.label}
                  onClick={() => setColor(c.hex)}
                  className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                    active
                      ? 'ring-2 ring-blue-600 ring-offset-1 scale-110 border-white'
                      : 'border-slate-300 hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              );
            })}
          </div>
        </div>

        {/* Checkboxes */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-slate-600">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeAxes}
              onChange={(e) => setIncludeAxes(e.target.checked)}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Kèm hệ trục Oxy</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={clipToBox}
              onChange={(e) => setClipToBox(e.target.checked)}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>{plotMode === 'parametric' ? 'Cắt khung trục' : 'Cắt khung y'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={includeCurveLabel}
              onChange={(e) => setIncludeCurveLabel(e.target.checked)}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Kèm nhãn</span>
          </label>
        </div>

        {includeCurveLabel && (editingPlot || labelTextInput) && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-lg">
            <span className="text-[11px] font-medium text-slate-500 select-none whitespace-nowrap shrink-0">
              Nhãn:
            </span>
            <input
              type="text"
              value={labelTextInput}
              onChange={(e) => {
                setLabelTextInput(e.target.value);
                setLabelDirty(true);
              }}
              placeholder={plotMode === 'parametric' ? '$(x(t), y(t))$' : '$y = f(x)$'}
              className="flex-1 min-w-0 text-xs font-mono text-slate-900 bg-transparent focus:outline-none"
            />
          </div>
        )}

        {errorMsg && (
          <p className="text-[11px] font-medium text-red-600 bg-red-50 border border-red-200 rounded-md px-2 py-1">
            {errorMsg}
          </p>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="submit"
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {editingPlot ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{editingPlot ? 'Cập nhật đồ thị' : 'Vẽ đồ thị'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const xmin = parsePlotDomainBound(xminInput);
              const xmax = parsePlotDomainBound(xmaxInput);
              const ymin = parsePlotDomainBound(yminInput);
              const ymax = parsePlotDomainBound(ymaxInput);
              const x1 = Number.isFinite(xmin) && Number.isFinite(xmax) && xmin < xmax ? xmin : -4;
              const x2 = Number.isFinite(xmin) && Number.isFinite(xmax) && xmin < xmax ? xmax : 4.5;
              const y1 = Number.isFinite(ymin) && Number.isFinite(ymax) && ymin < ymax ? ymin : -1.8;
              const y2 = Number.isFinite(ymin) && Number.isFinite(ymax) && ymin < ymax ? ymax : 4;
              setErrorMsg(null);
              onChangeState(createPlotCoordinateState(x1, x2, y1, y2), true);
            }}
            title="Xóa toàn bộ và tạo hệ trục tọa độ Oxy mới"
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Trang Oxy mới</span>
          </button>
        </div>
      </form>

      {/* Active Oxy Axes Quick Controls */}
      {activeAxes && (
        <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700">
              Hệ trục Oxy đang chọn
            </span>
            <span className="text-[10.5px] font-mono tabular-nums text-slate-500">
              O({activeAxes.originX}, {activeAxes.originY}) · {activeAxes.unitX}×{activeAxes.unitY}cm
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={activeAxes.tickStyle}
              onChange={(e) =>
                updateActiveAxes({
                  tickStyle: e.target.value as TikzAxes['tickStyle'],
                })
              }
              aria-label="Kiểu chia vạch trục tọa độ"
              className="flex-1 px-2 py-1 text-[11px] text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="ticks_and_one">Vạch + số 1 (Chuẩn SGK)</option>
              <option value="all_numbers">Hiện đủ số nguyên</option>
              <option value="ticks_only">Chỉ vẽ vạch chia</option>
            </select>

            <button
              type="button"
              onClick={() =>
                updateActiveAxes({
                  lockUnitRatio: !activeAxes.lockUnitRatio,
                  unitY: !activeAxes.lockUnitRatio ? activeAxes.unitX : activeAxes.unitY,
                })
              }
              title={
                activeAxes.lockUnitRatio
                  ? 'Đang khóa tỉ lệ X = Y (bấm để mở)'
                  : 'Mở khóa X / Y độc lập (bấm để khóa X = Y)'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap cursor-pointer ${
                activeAxes.lockUnitRatio
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-slate-50 border-slate-300 text-slate-600 hover:text-slate-900'
              }`}
            >
              {activeAxes.lockUnitRatio ? (
                <Lock className="w-3 h-3" />
              ) : (
                <Unlock className="w-3 h-3" />
              )}
              <span>X=Y</span>
            </button>

            <button
              type="button"
              onClick={() =>
                updateActiveAxes({
                  originX: 0,
                  originY: 0,
                  unitX: 1,
                  unitY: 1,
                })
              }
              title="Đặt lại gốc (0,0) và đơn vị 1cm"
              className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap cursor-pointer"
            >
              1:1
            </button>
          </div>

          <p className="text-[10.5px] leading-snug text-slate-500">
            Mẹo: Dùng công cụ Chọn (V) kéo chấm <strong>O</strong> để dời gốc, kéo chấm <strong>1</strong> để chỉnh đơn vị trục, hoặc kéo trực tiếp các nhãn <em>O, x, y, 1</em>.
          </p>
        </div>
      )}

      {/* Active Plotted Curves */}
      {plots.length > 0 && (
        <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-slate-500">
            Đồ thị đang có ({plots.length})
          </span>
          <div className="max-h-28 overflow-y-auto flex flex-col gap-1">
            {plots.map((pl, idx) => {
              const isEditingThis = editingPlot?.id === pl.id;
              return (
              <div
                key={pl.id}
                className={`flex items-center justify-between gap-2 px-2 py-1 border rounded-md text-[11px] transition-colors ${
                  isEditingThis
                    ? 'bg-blue-50 border-blue-400'
                    : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onChangeEditingPlotId?.(pl.id)}
                  title="Bấm để chỉnh sửa đồ thị này"
                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: pl.color }}
                  />
                  <span
                    className={`font-mono truncate ${
                      pl.hidden
                        ? 'line-through text-slate-400'
                        : isEditingThis
                        ? 'text-blue-900 font-semibold'
                        : 'text-slate-800'
                    }`}
                  >
                    {pl.plotType === 'parametric'
                      ? `(${pl.xExpression || 'x(t)'}; ${pl.expression || 'y(t)'})`
                      : `y = ${pl.expression || `Đồ thị #${idx + 1}`}`}
                  </span>
                </button>
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    title={pl.hidden ? 'Hiện đồ thị' : 'Ẩn đồ thị'}
                    onClick={() =>
                      onChangeState(
                        {
                          ...state,
                          plots: plots.map((item) =>
                            item.id === pl.id
                              ? { ...item, hidden: !item.hidden }
                              : item
                          ),
                        },
                        true
                      )
                    }
                    className="p-1 text-slate-500 hover:text-blue-600 rounded cursor-pointer"
                  >
                    {pl.hidden ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    title="Xóa đồ thị"
                    onClick={() => {
                      if (isEditingThis) onChangeEditingPlotId?.(null);
                      onChangeState(
                        {
                          ...state,
                          plots: plots.filter((item) => item.id !== pl.id),
                          plotFills: (state.plotFills ?? []).filter(
                            (pf) => pf.plot1Id !== pl.id && pf.plot2Id !== pl.id
                          ),
                        },
                        true
                      );
                    }}
                    className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>

          {/* Quick Pick Point on Graph + Perpendiculars to Ox & Oy */}
          <div className="pt-2 border-t border-slate-100 flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-slate-700">
              Điểm thuộc đồ thị & Chiếu vuông góc 2 trục
            </span>
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1 px-2 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-md w-24 shrink-0">
                <span className="text-[11px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">
                  {(editingPlot ?? plots[plots.length - 1])?.plotType === 'parametric' ? 't =' : 'x ='}
                </span>
                <input
                  type="text"
                  value={perpPointXInput}
                  onChange={(e) => setPerpPointXInput(e.target.value)}
                  aria-label="Hoành độ điểm trên đồ thị"
                  placeholder="1"
                  className="w-full min-w-0 text-xs font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const targetPlot = editingPlot ?? plots[plots.length - 1];
                  if (!targetPlot) return;
                  const val = parsePlotDomainBound(perpPointXInput);
                  if (!Number.isFinite(val)) {
                    setErrorMsg('Giá trị x không hợp lệ.');
                    return;
                  }
                  const res = addPointOnPlotWithAxesPerp(state, targetPlot, val);
                  if (!res) {
                    setErrorMsg('Không thể tính giá trị hàm số tại điểm này.');
                    return;
                  }
                  setErrorMsg(null);
                  onChangeState(res.state, true);
                  showAppliedFeedback();
                }}
                className="px-2.5 py-1 text-[11px] font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Lấy điểm & Chiếu
              </button>
              {onStartPlotPointPerp && (
                <button
                  type="button"
                  onClick={onStartPlotPointPerp}
                  title="Chọn trực tiếp 1 điểm trên đồ thị bằng chuột (phím K)"
                  className="inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Crosshair className="w-3 h-3 text-blue-600" />
                  <span>Chọn (K)</span>
                </button>
              )}
            </div>
          </div>

          {/* Shade / Fill Intersection Region Between 2 Graphs */}
          {cartesianPlots.length >= 1 && (
            <div className="pt-2.5 border-t border-slate-100 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-blue-600" />
                  <span className="text-[11px] font-semibold text-slate-700">
                    Tô màu phần giao giữa 2 đồ thị
                  </span>
                </div>
                {detectedFillRoots.length >= 2 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFillXMinInput(String(detectedFillRoots[0]));
                      setFillXMaxInput(
                        String(detectedFillRoots[detectedFillRoots.length - 1])
                      );
                    }}
                    title="Tự động điền cận theo giao điểm nhỏ nhất và lớn nhất"
                    className="text-[10px] font-medium text-blue-600 hover:text-blue-700 hover:underline cursor-pointer"
                  >
                    Tự điền giao điểm
                  </button>
                )}
              </div>

              {/* Curve Pair Selectors */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-slate-500">Đồ thị 1</label>
                  <select
                    value={fillPlot1Id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      if (nextId === fillPlot2Id) {
                        setFillPlot2Id(fillPlot1Id || PLOT_FILL_OX_ID);
                      }
                      setFillPlot1Id(nextId);
                    }}
                    aria-label="Chọn đồ thị thứ nhất"
                    className="w-full px-1.5 py-1 text-[11px] font-mono bg-slate-50 border border-slate-300 focus:border-blue-500 rounded-md text-slate-900 focus:outline-none"
                  >
                    {cartesianPlots.map((pl, i) => (
                      <option key={pl.id} value={pl.id}>
                        {`(${i + 1}) y = ${pl.expression}`}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="text-[10px] text-slate-500">Đồ thị 2</label>
                  <select
                    value={fillPlot2Id}
                    onChange={(e) => setFillPlot2Id(e.target.value)}
                    aria-label="Chọn đồ thị thứ hai"
                    className="w-full px-1.5 py-1 text-[11px] font-mono bg-slate-50 border border-slate-300 focus:border-blue-500 rounded-md text-slate-900 focus:outline-none"
                  >
                    {cartesianPlots
                      .filter((pl) => pl.id !== fillPlot1Id)
                      .map((pl) => {
                        const origIdx = cartesianPlots.findIndex((p) => p.id === pl.id);
                        return (
                          <option key={pl.id} value={pl.id}>
                            {`(${origIdx + 1}) y = ${pl.expression}`}
                          </option>
                        );
                      })}
                    <option value={PLOT_FILL_OX_ID}>Trục Ox (y = 0)</option>
                  </select>
                </div>
              </div>

              {/* Auto-detected intersections / sub-interval chips */}
              {detectedFillRoots.length >= 2 ? (
                <div className="flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-500">Giao điểm:</span>
                  {detectedFillRoots.slice(0, -1).map((rStart, idx) => {
                    const rEnd = detectedFillRoots[idx + 1];
                    const isSelectedRange =
                      fillXMinInput === String(rStart) &&
                      fillXMaxInput === String(rEnd);
                    return (
                      <button
                        key={`${rStart}_${rEnd}`}
                        type="button"
                        onClick={() => {
                          setFillXMinInput(String(rStart));
                          setFillXMaxInput(String(rEnd));
                        }}
                        className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors cursor-pointer ${
                          isSelectedRange
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-400'
                        }`}
                      >
                        [{rStart}; {rEnd}]
                      </button>
                    );
                  })}
                  {detectedFillRoots.length > 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setFillXMinInput(String(detectedFillRoots[0]));
                        setFillXMaxInput(
                          String(detectedFillRoots[detectedFillRoots.length - 1])
                        );
                      }}
                      className={`px-1.5 py-0.5 text-[10px] font-mono rounded border transition-colors cursor-pointer ${
                        fillXMinInput === String(detectedFillRoots[0]) &&
                        fillXMaxInput ===
                          String(detectedFillRoots[detectedFillRoots.length - 1])
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-400'
                      }`}
                    >
                      Tất cả [{detectedFillRoots[0]}; {detectedFillRoots[detectedFillRoots.length - 1]}]
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-[10px] text-slate-500 leading-snug">
                  {cartesianPlots.length < 2
                    ? 'Đang tô giữa đồ thị và trục Ox. Vẽ thêm đồ thị thứ 2 để tô phần giao giữa 2 đường.'
                    : 'Chưa phát hiện đủ 2 giao điểm trong khung trục — có thể nhập cận a, b thủ công.'}
                </p>
              )}

              {/* Bounds [a, b] + Fill style */}
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-1 px-1.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-md flex-1 min-w-0">
                  <span className="text-[10px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">a =</span>
                  <input
                    type="text"
                    value={fillXMinInput}
                    onChange={(e) => setFillXMinInput(e.target.value)}
                    aria-label="Cận trái a"
                    className="w-full min-w-0 text-[11px] font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 px-1.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded-md flex-1 min-w-0">
                  <span className="text-[10px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">b =</span>
                  <input
                    type="text"
                    value={fillXMaxInput}
                    onChange={(e) => setFillXMaxInput(e.target.value)}
                    aria-label="Cận phải b"
                    className="w-full min-w-0 text-[11px] font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
                  />
                </div>
                <div className="inline-flex rounded-md border border-slate-200 overflow-hidden shrink-0">
                  <button
                    type="button"
                    onClick={() => setFillPattern('solid')}
                    className={`px-2 py-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      fillPattern === 'solid'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Tô trơn
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFillPattern('hatch');
                      // Textbook / TeXstudio hatch is more visible than solid defaults
                      if (fillOpacity < 0.4) setFillOpacity(0.55);
                    }}
                    className={`px-2 py-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      fillPattern === 'hatch'
                        ? 'bg-blue-600 text-white'
                        : 'bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Gạch chéo
                  </button>
                </div>
              </div>

              {/* Color swatches + Opacity slider + Add button */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {TIKZ_PALETTE.slice(0, 7).map((c) => (
                    <button
                      key={`fill_${c.hex}`}
                      type="button"
                      title={c.label}
                      onClick={() => setFillColor(c.hex)}
                      className={`w-4 h-4 rounded-full border transition-transform cursor-pointer ${
                        fillColor === c.hex
                          ? 'ring-2 ring-blue-500 ring-offset-1 scale-110 border-white'
                          : 'border-slate-300 hover:scale-105'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-slate-500 tabular-nums">
                    {Math.round(fillOpacity * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0.1}
                    max={0.85}
                    step={0.05}
                    value={fillOpacity}
                    onChange={(e) => setFillOpacity(parseFloat(e.target.value))}
                    aria-label="Độ mờ màu tô"
                    className="w-16 accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleAddPlotFill}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tô màu miền giao</span>
              </button>

              {/* Active Shaded Regions List */}
              {(state.plotFills ?? []).length > 0 && (
                <div className="flex flex-col gap-1 pt-1">
                  {(state.plotFills ?? []).map((pf) => {
                    const p1 = plots.find((p) => p.id === pf.plot1Id);
                    const p2 =
                      pf.plot2Id === PLOT_FILL_OX_ID
                        ? null
                        : plots.find((p) => p.id === pf.plot2Id);
                    const labelStr = `${p1?.expression ?? '?'} ∩ ${
                      pf.plot2Id === PLOT_FILL_OX_ID
                        ? 'Ox'
                        : p2?.expression ?? '?'
                    }`;
                    return (
                      <div
                        key={pf.id}
                        className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-md border text-[11px] ${
                          pf.hidden
                            ? 'bg-slate-50 border-slate-200 opacity-60'
                            : 'bg-slate-50/80 border-slate-200'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-sm shrink-0 border border-slate-300"
                            style={
                              pf.pattern === 'hatch'
                                ? {
                                    backgroundImage: `repeating-linear-gradient(45deg, ${pf.fillColor}, ${pf.fillColor} 1.5px, transparent 1.5px, transparent 4px)`,
                                  }
                                : {
                                    backgroundColor: pf.fillColor,
                                    opacity: Math.max(0.25, pf.opacity),
                                  }
                            }
                          />
                          <div className="min-w-0">
                            <div className="font-mono text-[10.5px] text-slate-800 truncate">
                              {labelStr}
                            </div>
                            <div className="text-[10px] font-mono text-slate-500">
                              [{pf.xMin}; {pf.xMax}] · {pf.pattern === 'hatch' ? 'Gạch chéo' : `${Math.round(pf.opacity * 100)}%`}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            title={
                              pf.pattern === 'hatch'
                                ? 'Đổi sang tô trơn'
                                : 'Đổi sang gạch chéo'
                            }
                            onClick={() =>
                              onChangeState(
                                {
                                  ...state,
                                  plotFills: (state.plotFills ?? []).map((item) =>
                                    item.id === pf.id
                                      ? {
                                          ...item,
                                          pattern:
                                            item.pattern === 'hatch'
                                              ? 'solid'
                                              : 'hatch',
                                        }
                                      : item
                                  ),
                                },
                                true
                              )
                            }
                            className="px-1 py-0.5 text-[10px] font-medium text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded cursor-pointer"
                          >
                            {pf.pattern === 'hatch' ? '///' : '■'}
                          </button>
                          <button
                            type="button"
                            title={pf.hidden ? 'Hiện miền tô' : 'Ẩn miền tô'}
                            onClick={() =>
                              onChangeState(
                                {
                                  ...state,
                                  plotFills: (state.plotFills ?? []).map((item) =>
                                    item.id === pf.id
                                      ? { ...item, hidden: !item.hidden }
                                      : item
                                  ),
                                },
                                true
                              )
                            }
                            className="p-1 text-slate-500 hover:text-blue-600 rounded cursor-pointer"
                          >
                            {pf.hidden ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            title="Xóa miền tô"
                            onClick={() =>
                              onChangeState(
                                {
                                  ...state,
                                  plotFills: (state.plotFills ?? []).filter(
                                    (item) => item.id !== pf.id
                                  ),
                                },
                                true
                              )
                            }
                            className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      </div>

      {/* Footer: OK (apply changes) & Close (exit) */}
      <div className="pt-2.5 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
        <span className="text-[11px] font-medium text-emerald-600 min-h-4">
          {appliedNotice ? 'Đã áp dụng' : ''}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleApplyOk}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>OK</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};

