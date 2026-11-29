import React, { useRef, useState } from 'react';
import { Check, Eye, EyeOff, GripVertical, Lock, RotateCcw, Trash2, Unlock, X } from 'lucide-react';
import {
  InequalityFillStyle,
  InequalityOperator,
  InequalityShadeMode,
  LabelFontFamily,
  LabelPosition,
  NumberLineArrowStyle,
  NumberLineDisplayMode,
  SegmentStyle,
  SelectableTarget,
  SelectionTarget,
  TikzAxes,
  TikzAxesLabelConfig,
  TikzSceneState,
} from '../types/tikz';
import { TIKZ_PALETTE } from '../utils/tikzColors';
import { addAxesPerpendicularsForPoint, recomputeConstraints } from '../utils/constructions';
import { sampleFunctionPlot, sampleParametricPlot } from '../utils/functionPlot';
import { getCircleRadius, round2 } from '../utils/geometry';
import { inferFacesFrom3D, project3DSceneTo2DState } from '../utils/geometry3d';
import { formatInequalityLabel } from '../utils/inequalities';
import {
  defaultResultName,
  NUMBER_LINE_ARROW_OPTIONS,
} from '../utils/numberLines';
import {
  COMMON_MATH_SYMBOLS,
  insertMathSymbolInText,
  LABEL_FONT_FAMILIES,
  LABEL_FONT_SIZES,
  resolveLabelTypography,
} from '../utils/labelTypography';
import { usePanelDrag } from '../utils/usePanelDrag';
import { isTargetHidden, setTargetsHidden } from '../utils/visibility';

interface InspectorPanelProps {
  state: TikzSceneState;
  selection: SelectionTarget;
  selectedTargets?: SelectableTarget[];
  leftOffsetClass?: string;
  onClearSelection: () => void;
  onUpdateState: (updater: (prev: TikzSceneState) => TikzSceneState) => void;
  onDeleteSelection: () => void;
  onEditInequality?: (id: string) => void;
  onEditNumberLine?: (id: string) => void;
}

const LABEL_POSITIONS: { value: LabelPosition; label: string }[] = [
  { value: 'above', label: 'Trên' },
  { value: 'below', label: 'Dưới' },
  { value: 'left', label: 'Trái' },
  { value: 'right', label: 'Phải' },
  { value: 'above left', label: 'Trên trái' },
  { value: 'above right', label: 'Trên phải' },
  { value: 'below left', label: 'Dưới trái' },
  { value: 'below right', label: 'Dưới phải' },
  { value: 'none', label: 'Ẩn nhãn' },
];

type AxisLabelKey = 'originLabel' | 'xLabel' | 'yLabel' | 'unitXLabel' | 'unitYLabel';

const AXIS_LABEL_TABS: { key: AxisLabelKey; label: string }[] = [
  { key: 'originLabel', label: 'O' },
  { key: 'xLabel', label: 'x' },
  { key: 'yLabel', label: 'y' },
  { key: 'unitXLabel', label: '1 (Ox)' },
  { key: 'unitYLabel', label: '1 (Oy)' },
];

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  state,
  selection,
  selectedTargets = [],
  leftOffsetClass = 'left-4',
  onClearSelection,
  onUpdateState,
  onDeleteSelection,
  onEditInequality,
  onEditNumberLine,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();
  const [activeAxLabelTab, setActiveAxLabelTab] = useState<AxisLabelKey>('originLabel');
  const [appliedNotice, setAppliedNotice] = useState<boolean>(false);
  const [batchColor, setBatchColor] = useState<string>('#0f172a');
  const [showLabelSymbols, setShowLabelSymbols] = useState<boolean>(false);
  const labelInputRef = useRef<HTMLInputElement>(null);

  const activeTargets =
    selectedTargets.length > 0 ? selectedTargets : selection ? [selection] : [];
  if (activeTargets.length === 0 || !selection) return null;

  const pointsMap = new Map(state.points.map((p) => [p.id, p]));

  const renderColorDots = (
    currentHex: string,
    onSelect: (hex: string) => void
  ) => {
    const matched = TIKZ_PALETTE.find(
      (c) => c.hex.toLowerCase() === currentHex.toLowerCase()
    );
    const selectValue = matched ? matched.hex : currentHex;
    return (
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <span
          className="w-3 h-3 rounded-full border border-slate-300 shrink-0"
          style={{ backgroundColor: currentHex }}
          aria-hidden="true"
        />
        <select
          value={selectValue}
          onChange={(e) => onSelect(e.target.value)}
          aria-label="Màu sắc"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          {!matched && <option value={currentHex}>{currentHex}</option>}
          {TIKZ_PALETTE.map((c) => (
            <option key={c.hex} value={c.hex}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
    );
  };

  let title = '';
  let content: React.ReactNode = null;

  if (activeTargets.length > 1) {
    title = `Đã chọn ${activeTargets.length} đối tượng`;
    const ptIds = new Set(activeTargets.filter((t) => t.type === 'point').map((t) => t.id));
    const segIds = new Set(activeTargets.filter((t) => t.type === 'segment').map((t) => t.id));
    const circIds = new Set(activeTargets.filter((t) => t.type === 'circle').map((t) => t.id));
    const polyIds = new Set(activeTargets.filter((t) => t.type === 'polygon').map((t) => t.id));
    const lblIds = new Set(activeTargets.filter((t) => t.type === 'label').map((t) => t.id));
    const edgeLblIds = new Set(activeTargets.filter((t) => t.type === 'edgeLabel').map((t) => t.id));
    const axesIds = new Set(activeTargets.filter((t) => t.type === 'axes').map((t) => t.id));
    const plotIds = new Set(activeTargets.filter((t) => t.type === 'plot').map((t) => t.id));
    const ineqIds = new Set(activeTargets.filter((t) => t.type === 'inequality').map((t) => t.id));
    const hasLineStyleTargets = segIds.size > 0 || circIds.size > 0 || plotIds.size > 0;

    const applyBatchColor = (hex: string) => {
      setBatchColor(hex);
      onUpdateState((prev) => {
        if (prev.scene3D) {
          const next3D = {
            ...prev.scene3D,
            points: prev.scene3D.points.map((p) => (ptIds.has(p.id) ? { ...p, color: hex } : p)),
            edges: prev.scene3D.edges.map((e) =>
              segIds.has(`seg3d_${e.id}`) ? { ...e, color: hex } : e
            ),
          };
          return project3DSceneTo2DState(next3D, prev);
        }
        return {
          ...prev,
          points: prev.points.map((p) => (ptIds.has(p.id) ? { ...p, color: hex } : p)),
          segments: prev.segments.map((s) => (segIds.has(s.id) ? { ...s, color: hex } : s)),
          circles: prev.circles.map((c) => (circIds.has(c.id) ? { ...c, color: hex } : c)),
          polygons: prev.polygons.map((p) => (polyIds.has(p.id) ? { ...p, fillColor: hex } : p)),
          labels: prev.labels.map((l) => (lblIds.has(l.id) ? { ...l, color: hex } : l)),
          edgeLabels: prev.edgeLabels?.map((l) =>
            edgeLblIds.has(l.id) ? { ...l, color: hex } : l
          ),
          axes: prev.axes?.map((a) => (axesIds.has(a.id) ? { ...a, color: hex } : a)),
          plots: prev.plots?.map((pl) => (plotIds.has(pl.id) ? { ...pl, color: hex } : pl)),
          inequalities: prev.inequalities?.map((iq) =>
            ineqIds.has(iq.id) ? { ...iq, color: hex } : iq
          ),
        };
      });
    };

    const applyBatchStyle = (style: SegmentStyle) => {
      onUpdateState((prev) => ({
        ...prev,
        segments: prev.segments.map((s) => (segIds.has(s.id) ? { ...s, style } : s)),
        circles: prev.circles.map((c) => (circIds.has(c.id) ? { ...c, style } : c)),
        plots: prev.plots?.map((pl) => (plotIds.has(pl.id) ? { ...pl, style } : pl)),
      }));
    };

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        {renderColorDots(batchColor, applyBatchColor)}
        {hasLineStyleTargets && (
          <select
            defaultValue=""
            onChange={(e) => {
              if (!e.target.value) return;
              applyBatchStyle(e.target.value as SegmentStyle);
              e.target.value = '';
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="">Đổi kiểu nét...</option>
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
            <option value="dotted">Nét chấm</option>
          </select>
        )}
      </div>
    );
  } else if (selection.type === 'point') {
    const pt = state.points.find((p) => p.id === selection.id);
    if (!pt) return null;
    const pt3D = state.scene3D?.points.find((p) => p.id === pt.id);
    title = pt3D ? `Điểm 3D ${pt.name}` : `Điểm ${pt.name}`;

    const updatePoint3D = (patch: Partial<NonNullable<typeof pt3D>>) => {
      onUpdateState((prev) => {
        if (!prev.scene3D) return prev;
        const nextPts3D = prev.scene3D.points.map((p) =>
          p.id === pt.id ? { ...p, ...patch } : p
        );
        const next3D = {
          ...prev.scene3D,
          points: nextPts3D,
          faces: inferFacesFrom3D(nextPts3D, prev.scene3D.edges),
        };
        const projected = project3DSceneTo2DState(next3D, prev);
        if (patch.labelPos) {
          return {
            ...projected,
            points: projected.points.map((p) =>
              p.id === pt.id ? { ...p, labelPos: patch.labelPos! } : p
            ),
          };
        }
        return projected;
      });
    };

    const c = pt3D ? undefined : pt.constraint;
    const isConstrained = Boolean(c);
    const isOnObject =
      c?.kind === 'on_segment' ||
      c?.kind === 'on_circle' ||
      c?.kind === 'on_plot' ||
      c?.kind === 'on_axes';

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <span>Tên:</span>
          <input
            type="text"
            value={pt.name}
            maxLength={8}
            onChange={(e) => {
              const val = e.target.value.replace(/[^A-Za-z0-9_']/g, '');
              if (!val) return;
              if (pt3D) {
                updatePoint3D({ name: val });
              } else {
                onUpdateState((prev) =>
                  recomputeConstraints({
                    ...prev,
                    points: prev.points.map((p) =>
                      p.id === pt.id ? { ...p, name: val } : p
                    ),
                  })
                );
              }
            }}
            className="w-14 px-2 py-1 text-xs font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </label>

        {(['x', 'y'] as const).map((axis) => (
          <label key={axis} className="flex items-center gap-1 text-xs text-slate-600">
            <span className="uppercase">{axis}:</span>
            <input
              type="number"
              step="0.1"
              readOnly={isConstrained}
              value={pt3D ? pt3D[axis] : pt[axis]}
              onChange={(e) => {
                if (isConstrained) return;
                const val = parseFloat(e.target.value);
                if (Number.isNaN(val)) return;
                if (pt3D) {
                  updatePoint3D({ [axis]: round2(val) });
                } else {
                  onUpdateState((prev) =>
                    recomputeConstraints({
                      ...prev,
                      points: prev.points.map((p) =>
                        p.id === pt.id ? { ...p, [axis]: round2(val) } : p
                      ),
                    })
                  );
                }
              }}
              className={`w-16 px-2 py-1 text-xs font-mono tabular-nums border rounded focus:outline-none ${
                isConstrained
                  ? 'text-slate-500 bg-slate-100 border-slate-200 cursor-not-allowed'
                  : 'text-slate-900 bg-slate-50 border-slate-300 focus:border-blue-500'
              }`}
            />
          </label>
        ))}

        {c?.kind === 'on_segment' && (
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span className="whitespace-nowrap">Tỉ lệ t:</span>
            <input
              type="number"
              step="0.05"
              value={round2(c.t)}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isNaN(val)) return;
                onUpdateState((prev) =>
                  recomputeConstraints({
                    ...prev,
                    points: prev.points.map((p) =>
                      p.id === pt.id
                        ? { ...p, constraint: { ...c, t: Math.round(val * 10000) / 10000 } }
                        : p
                    ),
                  })
                );
              }}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        {c?.kind === 'on_circle' && (
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span className="whitespace-nowrap">Góc°:</span>
            <input
              type="number"
              step="5"
              value={Math.round(((c.angleRad * 180) / Math.PI) * 10) / 10}
              onChange={(e) => {
                const deg = parseFloat(e.target.value);
                if (Number.isNaN(deg)) return;
                const rad = Math.round(((deg * Math.PI) / 180) * 10000) / 10000;
                onUpdateState((prev) =>
                  recomputeConstraints({
                    ...prev,
                    points: prev.points.map((p) =>
                      p.id === pt.id
                        ? { ...p, constraint: { ...c, angleRad: rad } }
                        : p
                    ),
                  })
                );
              }}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        {c?.kind === 'on_plot' && (
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span className="whitespace-nowrap">
              {(state.plots ?? []).find((p) => p.id === c.plotId)?.plotType === 'parametric'
                ? 't (hàm):'
                : 'x (hàm):'}
            </span>
            <input
              type="number"
              step="0.1"
              value={c.mathX}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isNaN(val)) return;
                onUpdateState((prev) =>
                  recomputeConstraints({
                    ...prev,
                    points: prev.points.map((p) =>
                      p.id === pt.id
                        ? { ...p, constraint: { ...c, mathX: round2(val) } }
                        : p
                    ),
                  })
                );
              }}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        {c?.kind === 'on_axes' && (
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span className="whitespace-nowrap">
              {c.axis === 'x' ? 'Trục Ox:' : 'Trục Oy:'}
            </span>
            <input
              type="number"
              step="0.25"
              value={c.coord}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isNaN(val)) return;
                onUpdateState((prev) =>
                  recomputeConstraints({
                    ...prev,
                    points: prev.points.map((p) =>
                      p.id === pt.id
                        ? { ...p, constraint: { ...c, coord: round2(val) } }
                        : p
                    ),
                  })
                );
              }}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        {c?.kind === 'axes_proj' && (
          <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
            {c.axis === 'x' ? 'Chiếu vuông góc lên Ox' : 'Chiếu vuông góc lên Oy'}
          </span>
        )}

        {!pt3D &&
          c?.kind !== 'axes_proj' &&
          ((state.axes?.length ?? 0) > 0 || (state.plots?.length ?? 0) > 0) && (
            <button
              type="button"
              onClick={() =>
                onUpdateState((prev) => addAxesPerpendicularsForPoint(prev, pt.id).state)
              }
              title="Vẽ 2 đoạn thẳng vuông góc từ điểm này xuống trục Ox và Oy"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Chiếu 2 trục Ox, Oy</span>
            </button>
          )}

        {isConstrained && (
          <button
            type="button"
            onClick={() =>
              onUpdateState((prev) => ({
                ...prev,
                points: prev.points.map((p) =>
                  p.id === pt.id ? { ...p, constraint: undefined } : p
                ),
              }))
            }
            title={isOnObject ? 'Tách điểm khỏi đối tượng thành điểm tự do' : 'Giải phóng ràng buộc thành điểm tự do'}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Unlock className="w-3 h-3" />
            <span>Tách tự do</span>
          </button>
        )}

        {pt3D && (
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span>Z:</span>
            <input
              type="number"
              step="0.2"
              value={pt3D.z}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                if (Number.isNaN(val)) return;
                updatePoint3D({ z: round2(val) });
              }}
              className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <span>Nhãn:</span>
          <select
            value={pt.labelPos}
            onChange={(e) => {
              const pos = e.target.value as LabelPosition;
              if (pt3D) {
                updatePoint3D({ labelPos: pos, labelOffset: undefined, labelPosLocked: true });
              } else {
                onUpdateState((prev) => ({
                  ...prev,
                  points: prev.points.map((p) =>
                    p.id === pt.id
                      ? { ...p, labelPos: pos, labelOffset: undefined, labelPosLocked: true }
                      : p
                  ),
                }));
              }
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {LABEL_POSITIONS.map((lp) => (
              <option key={lp.value} value={lp.value}>
                {lp.label}
              </option>
            ))}
          </select>
        </label>

        {pt.labelOffset && (
          <button
            type="button"
            onClick={() =>
              onUpdateState((prev) => ({
                ...prev,
                points: prev.points.map((p) =>
                  p.id === pt.id ? { ...p, labelOffset: undefined } : p
                ),
              }))
            }
            title="Đặt lại vị trí nhãn"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Đặt lại nhãn</span>
          </button>
        )}

        {renderColorDots(pt.color || '#0f172a', (hex) => {
          if (pt3D) {
            updatePoint3D({ color: hex });
          } else {
            onUpdateState((prev) => ({
              ...prev,
              points: prev.points.map((p) =>
                p.id === pt.id ? { ...p, color: hex } : p
              ),
            }));
          }
        })}
      </div>
    );
  } else if (selection.type === 'segment') {
    const seg = state.segments.find((s) => s.id === selection.id);
    if (!seg) return null;
    const p1 = pointsMap.get(seg.from);
    const p2 = pointsMap.get(seg.to);
    const edge3D = state.scene3D?.edges.find(
      (e) =>
        (e.from === seg.from && e.to === seg.to) ||
        (e.from === seg.to && e.to === seg.from)
    );
    title = `Đoạn thẳng ${p1?.name ?? ''}${p2?.name ?? ''}`;

    const updateEdge3D = (patch: Partial<NonNullable<typeof edge3D>>) => {
      if (!edge3D) return;
      onUpdateState((prev) => {
        if (!prev.scene3D) return prev;
        const next3D = {
          ...prev.scene3D,
          edges: prev.scene3D.edges.map((e) =>
            e.id === edge3D.id ? { ...e, ...patch } : e
          ),
        };
        return project3DSceneTo2DState(next3D, prev);
      });
    };

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        {edge3D && state.scene3D ? (
          <select
            value={edge3D.visibilityMode}
            onChange={(e) =>
              updateEdge3D({
                visibilityMode: e.target.value as 'auto' | 'solid' | 'dashed',
              })
            }
            aria-label="Kiểu nét"
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="auto">Tự động</option>
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
          </select>
        ) : (
          <select
            value={seg.style}
            onChange={(e) => {
              const st = e.target.value as SegmentStyle;
              onUpdateState((prev) => ({
                ...prev,
                segments: prev.segments.map((s) =>
                  s.id === seg.id ? { ...s, style: st } : s
                ),
              }));
            }}
            aria-label="Kiểu nét"
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
            <option value="dotted">Nét chấm</option>
          </select>
        )}

        <select
          value={seg.arrow ?? 'none'}
          onChange={(e) => {
            const arrow = e.target.value as 'none' | '->' | '<-' | '<->';
            if (edge3D && state.scene3D) {
              updateEdge3D({ arrow });
            } else {
              onUpdateState((prev) => ({
                ...prev,
                segments: prev.segments.map((s) =>
                  s.id === seg.id ? { ...s, arrow } : s
                ),
              }));
            }
          }}
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
        >
          <option value="none">Không mũi tên</option>
          <option value="->">Mũi tên -&gt;</option>
          <option value="<-">Mũi tên &lt;-</option>
          <option value="<->">Hai chiều &lt;-&gt;</option>
        </select>

        {renderColorDots(seg.color, (hex) => {
          if (edge3D && state.scene3D) {
            updateEdge3D({ color: hex });
          } else {
            onUpdateState((prev) => ({
              ...prev,
              segments: prev.segments.map((s) =>
                s.id === seg.id ? { ...s, color: hex } : s
              ),
            }));
          }
        })}
      </div>
    );
  } else if (selection.type === 'circle') {
    const circ = state.circles.find((c) => c.id === selection.id);
    if (!circ) return null;
    const center = pointsMap.get(circ.centerId);
    const radius = getCircleRadius(circ, pointsMap);
    title = `Đường tròn tâm ${center?.name ?? ''}`;
    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <label className="flex items-center gap-1.5 text-xs text-slate-600">
          <span>Bán kính R:</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={radius}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (Number.isNaN(val) || val <= 0) return;
              onUpdateState((prev) => ({
                ...prev,
                circles: prev.circles.map((c) =>
                  c.id === circ.id
                    ? { ...c, radiusPointId: undefined, radiusValue: round2(val) }
                    : c
                ),
              }));
            }}
            className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </label>

        <select
          value={circ.style}
          onChange={(e) => {
            const st = e.target.value as 'solid' | 'dashed';
            onUpdateState((prev) => ({
              ...prev,
              circles: prev.circles.map((c) =>
                c.id === circ.id ? { ...c, style: st } : c
              ),
            }));
          }}
          aria-label="Kiểu nét"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="solid">Nét liền</option>
          <option value="dashed">Nét đứt</option>
        </select>

        {renderColorDots(circ.color, (hex) => {
          onUpdateState((prev) => ({
            ...prev,
            circles: prev.circles.map((c) =>
              c.id === circ.id ? { ...c, color: hex } : c
            ),
          }));
        })}
      </div>
    );
  } else if (selection.type === 'polygon') {
    const poly = state.polygons.find((p) => p.id === selection.id);
    if (!poly) return null;
    title = `Đa giác tô màu (${poly.pointIds.length} đỉnh)`;
    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <span>Độ mờ: {Math.round(poly.opacity * 100)}%</span>
          <input
            type="range"
            min="0.05"
            max="0.7"
            step="0.05"
            value={poly.opacity}
            onChange={(e) => {
              const op = parseFloat(e.target.value);
              onUpdateState((prev) => ({
                ...prev,
                polygons: prev.polygons.map((p) =>
                  p.id === poly.id ? { ...p, opacity: round2(op) } : p
                ),
              }));
            }}
            className="w-24 accent-blue-600 cursor-pointer"
          />
        </label>

        {renderColorDots(poly.fillColor, (hex) => {
          onUpdateState((prev) => ({
            ...prev,
            polygons: prev.polygons.map((p) =>
              p.id === poly.id ? { ...p, fillColor: hex } : p
            ),
          }));
        })}
      </div>
    );
  } else if (selection.type === 'label') {
    const lbl = state.labels.find((l) => l.id === selection.id);
    if (!lbl) return null;
    const typo = resolveLabelTypography(lbl);
    const updateLbl = (patch: Partial<typeof lbl>) => {
      onUpdateState((prev) => ({
        ...prev,
        labels: prev.labels.map((l) => (l.id === lbl.id ? { ...l, ...patch } : l)),
      }));
    };
    const handleInsertSymbol = (latexToken: string) => {
      const inp = labelInputRef.current;
      const { nextText, nextCursor } = insertMathSymbolInText(
        lbl.text,
        latexToken,
        inp?.selectionStart,
        inp?.selectionEnd
      );
      updateLbl({ text: nextText });
      requestAnimationFrame(() => {
        if (labelInputRef.current) {
          labelInputRef.current.focus();
          labelInputRef.current.setSelectionRange(nextCursor, nextCursor);
        }
      });
    };
    title = 'Nhãn / Công thức';
    content = (
      <div className="flex flex-col gap-1.5 shrink-0">
        <div className="flex flex-nowrap items-center gap-2 shrink-0">
          <input
            ref={labelInputRef}
            type="text"
            value={lbl.text}
            onChange={(e) => updateLbl({ text: e.target.value })}
            className="w-36 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
          <button
            type="button"
            onClick={() => setShowLabelSymbols((v) => !v)}
            title="Chèn ký hiệu toán học thông dụng"
            className={`px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showLabelSymbols
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            Σ Ký hiệu
          </button>

          <select
            aria-label="Phông chữ nhãn"
            title="Chọn phông chữ"
            value={lbl.fontFamily || 'math'}
            onChange={(e) => {
              const fam = e.target.value as LabelFontFamily;
              const def = LABEL_FONT_FAMILIES.find((f) => f.id === fam);
              updateLbl({
                fontFamily: fam,
                fontStyle: def?.defaultItalic ? 'italic' : 'normal',
              });
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {LABEL_FONT_FAMILIES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.shortLabel}
              </option>
            ))}
          </select>

          <select
            aria-label="Cỡ chữ nhãn"
            title="Chọn cỡ chữ"
            value={typo.fontSize}
            onChange={(e) => updateLbl({ fontSize: Number(e.target.value) })}
            className="px-1.5 py-1 text-xs font-mono tabular-nums text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {LABEL_FONT_SIZES.map((s) => (
              <option key={s.px} value={s.px}>
                {s.px}px
              </option>
            ))}
          </select>

          <div className="inline-flex items-center rounded border border-slate-300 overflow-hidden shrink-0">
            <button
              type="button"
              onClick={() =>
                updateLbl({ fontWeight: typo.fontWeight === 'bold' ? 'normal' : 'bold' })
              }
              title="In đậm"
              aria-pressed={typo.fontWeight === 'bold'}
              className={`px-2 py-1 text-xs font-bold transition-colors cursor-pointer ${
                typo.fontWeight === 'bold'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              B
            </button>
            <button
              type="button"
              onClick={() =>
                updateLbl({ fontStyle: typo.fontStyle === 'italic' ? 'normal' : 'italic' })
              }
              title="In nghiêng"
              aria-pressed={typo.fontStyle === 'italic'}
              className={`px-2 py-1 text-xs italic font-serif border-l border-slate-300 transition-colors cursor-pointer ${
                typo.fontStyle === 'italic'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              I
            </button>
          </div>

          {(['x', 'y'] as const).map((axis) => (
            <label key={axis} className="flex items-center gap-1 text-xs text-slate-600">
              <span className="uppercase">{axis}:</span>
              <input
                type="number"
                step="0.1"
                value={lbl[axis]}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isNaN(v)) return;
                  updateLbl({ [axis]: round2(v) });
                }}
                className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
            </label>
          ))}
          {renderColorDots(lbl.color || '#0f172a', (hex) => updateLbl({ color: hex }))}
        </div>

        {showLabelSymbols && (
          <div className="flex flex-wrap items-center gap-1 pt-1.5 border-t border-slate-100 max-w-[640px]">
            {COMMON_MATH_SYMBOLS.map((sym) => (
              <button
                key={sym.latex}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleInsertSymbol(sym.latex)}
                title={`${sym.title} (${sym.latex.trim()})`}
                className="min-w-[26px] h-6 px-1.5 text-xs font-serif text-slate-800 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-300 rounded transition-colors cursor-pointer"
              >
                {sym.display}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  } else if (selection.type === 'edgeLabel') {
    const elbl = (state.edgeLabels ?? []).find((l) => l.id === selection.id);
    if (!elbl) return null;
    title = 'Nhãn cạnh / công thức';
    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <input
          type="text"
          value={elbl.text}
          onChange={(e) => {
            const text = e.target.value;
            onUpdateState((prev) => ({
              ...prev,
              edgeLabels: (prev.edgeLabels ?? []).map((l) =>
                l.id === elbl.id ? { ...l, text } : l
              ),
            }));
          }}
          className="w-36 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
        />
        {elbl.offset && (
          <button
            type="button"
            onClick={() =>
              onUpdateState((prev) => ({
                ...prev,
                edgeLabels: (prev.edgeLabels ?? []).map((l) =>
                  l.id === elbl.id ? { ...l, offset: undefined } : l
                ),
              }))
            }
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Đặt lại vị trí</span>
          </button>
        )}
        {renderColorDots(elbl.color || '#0f172a', (hex) => {
          onUpdateState((prev) => ({
            ...prev,
            edgeLabels: (prev.edgeLabels ?? []).map((l) =>
              l.id === elbl.id ? { ...l, color: hex } : l
            ),
          }));
        })}
      </div>
    );
  } else if (selection.type === 'axes') {
    const ax = (state.axes ?? []).find((a) => a.id === selection.id);
    if (!ax) return null;
    title = 'Hệ trục Oxy';

    const updateAx = (patch: Partial<TikzAxes>) => {
      onUpdateState((prev) =>
        recomputeConstraints({
          ...prev,
          axes: (prev.axes ?? []).map((a) => (a.id === ax.id ? { ...a, ...patch } : a)),
        })
      );
    };

    const currentLblCfg: TikzAxesLabelConfig =
      activeAxLabelTab === 'unitYLabel'
        ? ax.unitYLabel ?? { text: '$1$', pos: 'left', visible: false }
        : ax[activeAxLabelTab];

    const updateAxLabel = (patch: Partial<TikzAxesLabelConfig>) => {
      updateAx({
        [activeAxLabelTab]: { ...currentLblCfg, ...patch },
      });
    };

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <div className="flex flex-nowrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span>O:</span>
            <input
              type="number"
              step="0.25"
              value={ax.originX}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) updateAx({ originX: round2(v) });
              }}
              aria-label="Origin X"
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
            <input
              type="number"
              step="0.25"
              value={ax.originY}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) updateAx({ originY: round2(v) });
              }}
              aria-label="Origin Y"
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span>1đv X:</span>
            <input
              type="number"
              min="0.25"
              max="4"
              step="0.05"
              value={ax.unitX}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isNaN(v) || v < 0.25) return;
                const val = round2(Math.min(4, v));
                updateAx(ax.lockUnitRatio ? { unitX: val, unitY: val } : { unitX: val });
              }}
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span>1đv Y:</span>
            <input
              type="number"
              min="0.25"
              max="4"
              step="0.05"
              value={ax.unitY}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (Number.isNaN(v) || v < 0.25) return;
                const val = round2(Math.min(4, v));
                updateAx(ax.lockUnitRatio ? { unitX: val, unitY: val } : { unitY: val });
              }}
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>

          <button
            type="button"
            onClick={() =>
              updateAx({
                lockUnitRatio: !ax.lockUnitRatio,
                unitY: !ax.lockUnitRatio ? ax.unitX : ax.unitY,
              })
            }
            title="Khóa tỉ lệ đơn vị X = Y"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ${
              ax.lockUnitRatio
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-slate-50 border-slate-300 text-slate-600'
            }`}
          >
            {ax.lockUnitRatio ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
            <span>X=Y</span>
          </button>

          <select
            value={ax.tickStyle}
            onChange={(e) => updateAx({ tickStyle: e.target.value as TikzAxes['tickStyle'] })}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="ticks_and_one">Vạch + số 1</option>
            <option value="all_numbers">Đủ số nguyên</option>
            <option value="ticks_only">Chỉ vạch chia</option>
          </select>

          <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(ax.showGrid)}
              onChange={(e) => updateAx({ showGrid: e.target.checked })}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Lưới</span>
          </label>
        </div>

        {/* Axis Label Editor Strip */}
        <div className="flex flex-nowrap items-center gap-2 pl-2 border-l border-slate-200">
          <span className="text-[11px] font-medium text-slate-500">Nhãn:</span>
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-md">
            {AXIS_LABEL_TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveAxLabelTab(tab.key)}
                className={`px-1.5 py-0.5 text-[11px] rounded transition-colors cursor-pointer ${
                  activeAxLabelTab === tab.key
                    ? 'bg-white text-blue-700 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            value={currentLblCfg.text}
            onChange={(e) => updateAxLabel({ text: e.target.value, visible: true })}
            className="w-20 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />

          <select
            value={currentLblCfg.visible === false ? 'none' : currentLblCfg.pos}
            onChange={(e) => {
              const val = e.target.value as LabelPosition;
              if (val === 'none') {
                updateAxLabel({ visible: false });
              } else {
                updateAxLabel({ pos: val, offset: undefined, visible: true });
              }
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {LABEL_POSITIONS.map((lp) => (
              <option key={lp.value} value={lp.value}>
                {lp.label}
              </option>
            ))}
          </select>

          {currentLblCfg.offset && (
            <button
              type="button"
              onClick={() => updateAxLabel({ offset: undefined })}
              title="Đặt lại vị trí nhãn"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Đặt lại</span>
            </button>
          )}
        </div>
      </div>
    );
  } else if (selection.type === 'plot') {
    const pl = (state.plots ?? []).find((p) => p.id === selection.id);
    if (!pl) return null;
    const isParametric = pl.plotType === 'parametric';
    title = isParametric ? 'Đồ thị tham số' : 'Đồ thị hàm số';
    const linkedAx = pl.axesId ? state.axes?.find((a) => a.id === pl.axesId) : undefined;
    const round4 = (n: number) => Math.round(n * 10000) / 10000;

    const updateResampled = (expr: string, dMin: number, dMax: number) => {
      onUpdateState((prev) => {
        const res = sampleFunctionPlot(
          expr,
          dMin,
          dMax,
          linkedAx ? { min: linkedAx.yMin, max: linkedAx.yMax } : undefined
        );
        return recomputeConstraints({
          ...prev,
          plots: (prev.plots ?? []).map((item) =>
            item.id === pl.id
              ? res.error || res.branches.length === 0
                ? { ...item, expression: expr, domainMin: dMin, domainMax: dMax }
                : {
                    ...item,
                    expression: res.normExpr,
                    tikzExpr: res.tikzExpr,
                    domainMin: round2(dMin),
                    domainMax: round2(dMax),
                    samples: res.branches,
                    verticalAsymptotes: res.verticalAsymptotes ?? [],
                    horizontalAsymptotes: res.horizontalAsymptotes ?? [],
                    obliqueAsymptotes: res.obliqueAsymptotes ?? [],
                  }
              : item
          ),
        });
      });
    };

    const updateResampledParametric = (
      xExpr: string,
      yExpr: string,
      tMin: number,
      tMax: number
    ) => {
      onUpdateState((prev) => {
        const res = sampleParametricPlot(
          xExpr,
          yExpr,
          tMin,
          tMax,
          linkedAx
            ? { xMin: linkedAx.xMin, xMax: linkedAx.xMax, yMin: linkedAx.yMin, yMax: linkedAx.yMax }
            : undefined
        );
        return recomputeConstraints({
          ...prev,
          plots: (prev.plots ?? []).map((item) =>
            item.id === pl.id
              ? res.error || res.branches.length === 0
                ? { ...item, xExpression: xExpr, expression: yExpr, domainMin: tMin, domainMax: tMax }
                : {
                    ...item,
                    xExpression: res.normXExpr,
                    xTikzExpr: res.xTikzExpr,
                    expression: res.normYExpr,
                    tikzExpr: res.yTikzExpr,
                    domainMin: round4(tMin),
                    domainMax: round4(tMax),
                    samples: res.branches,
                  }
              : item
          ),
        });
      });
    };

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <div className="flex flex-nowrap items-center gap-2">
          {isParametric ? (
            <>
              <label className="flex items-center gap-1 text-xs text-slate-600">
                <span className="font-serif italic whitespace-nowrap shrink-0">x(t)=</span>
                <input
                  type="text"
                  value={pl.xExpression ?? ''}
                  onChange={(e) =>
                    updateResampledParametric(
                      e.target.value,
                      pl.expression,
                      pl.domainMin,
                      pl.domainMax
                    )
                  }
                  className="w-24 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
              <label className="flex items-center gap-1 text-xs text-slate-600">
                <span className="font-serif italic whitespace-nowrap shrink-0">y(t)=</span>
                <input
                  type="text"
                  value={pl.expression}
                  onChange={(e) =>
                    updateResampledParametric(
                      pl.xExpression ?? '',
                      e.target.value,
                      pl.domainMin,
                      pl.domainMax
                    )
                  }
                  className="w-24 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            </>
          ) : (
            <label className="flex items-center gap-1 text-xs text-slate-600">
              <span className="font-serif italic whitespace-nowrap shrink-0">y =</span>
              <input
                type="text"
                value={pl.expression}
                onChange={(e) => updateResampled(e.target.value, pl.domainMin, pl.domainMax)}
                className="w-32 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
            </label>
          )}

          <label className="flex items-center gap-1 text-xs text-slate-600">
            <span>{isParametric ? 'Miền t:' : 'Miền:'}</span>
            <input
              type="number"
              step="0.5"
              value={pl.domainMin}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v) && v < pl.domainMax) {
                  if (isParametric) {
                    updateResampledParametric(pl.xExpression ?? '', pl.expression, v, pl.domainMax);
                  } else {
                    updateResampled(pl.expression, v, pl.domainMax);
                  }
                }
              }}
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-300 rounded"
            />
            <span>→</span>
            <input
              type="number"
              step="0.5"
              value={pl.domainMax}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v) && v > pl.domainMin) {
                  if (isParametric) {
                    updateResampledParametric(pl.xExpression ?? '', pl.expression, pl.domainMin, v);
                  } else {
                    updateResampled(pl.expression, pl.domainMin, v);
                  }
                }
              }}
              className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-300 rounded"
            />
          </label>

          <select
            value={pl.style}
            onChange={(e) => {
              const st = e.target.value as SegmentStyle;
              onUpdateState((prev) => ({
                ...prev,
                plots: (prev.plots ?? []).map((item) =>
                  item.id === pl.id ? { ...item, style: st } : item
                ),
              }));
            }}
            aria-label="Kiểu nét"
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
            <option value="dotted">Nét chấm</option>
          </select>

          {renderColorDots(pl.color, (hex) =>
            onUpdateState((prev) => ({
              ...prev,
              plots: (prev.plots ?? []).map((item) =>
                item.id === pl.id ? { ...item, color: hex } : item
              ),
            }))
          )}
        </div>

        {/* Plot Curve Label Editor */}
        <div className="flex flex-nowrap items-center gap-2 pl-2 border-l border-slate-200">
          <span className="text-[11px] font-medium text-slate-500">Nhãn đồ thị:</span>
          <input
            type="text"
            value={pl.label?.text ?? ''}
            placeholder="$y=...$"
            onChange={(e) => {
              const text = e.target.value;
              onUpdateState((prev) => ({
                ...prev,
                plots: (prev.plots ?? []).map((item) =>
                  item.id === pl.id
                    ? {
                        ...item,
                        label: text
                          ? {
                              text,
                              atX: item.label?.atX ?? round2((pl.domainMin + pl.domainMax) * 0.65),
                              pos: item.label?.pos ?? 'above right',
                              offset: item.label?.offset,
                              visible: true,
                            }
                          : undefined,
                      }
                    : item
                ),
              }));
            }}
            className="w-32 px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />

          {pl.label && (
            <>
              <label className="flex items-center gap-1 text-[11px] text-slate-600">
                <span>{isParametric ? 'Tại t=' : 'Tại x='}</span>
                <input
                  type="number"
                  step="0.2"
                  value={pl.label.atX}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onUpdateState((prev) => ({
                      ...prev,
                      plots: (prev.plots ?? []).map((item) =>
                        item.id === pl.id && item.label
                          ? { ...item, label: { ...item.label, atX: round2(v) } }
                          : item
                      ),
                    }));
                  }}
                  className="w-14 px-1.5 py-1 text-xs font-mono tabular-nums bg-slate-50 border border-slate-300 rounded"
                />
              </label>

              <select
                value={pl.label.visible === false ? 'none' : pl.label.pos}
                onChange={(e) => {
                  const pos = e.target.value as LabelPosition;
                  onUpdateState((prev) => ({
                    ...prev,
                    plots: (prev.plots ?? []).map((item) =>
                      item.id === pl.id && item.label
                        ? {
                            ...item,
                            label:
                              pos === 'none'
                                ? { ...item.label, visible: false }
                                : { ...item.label, pos, offset: undefined, visible: true },
                          }
                        : item
                    ),
                  }));
                }}
                className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded"
              >
                {LABEL_POSITIONS.map((lp) => (
                  <option key={lp.value} value={lp.value}>
                    {lp.label}
                  </option>
                ))}
              </select>

              {pl.label.offset && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateState((prev) => ({
                      ...prev,
                      plots: (prev.plots ?? []).map((item) =>
                        item.id === pl.id && item.label
                          ? { ...item, label: { ...item.label, offset: undefined } }
                          : item
                      ),
                    }))
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Đặt lại</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  } else if (selection.type === 'inequality') {
    const iq = (state.inequalities ?? []).find((item) => item.id === selection.id);
    if (!iq) return null;
    title = `BPT ${formatInequalityLabel(iq)}`;
    const updateIq = (patch: Partial<typeof iq>) =>
      onUpdateState((prev) => ({
        ...prev,
        inequalities: (prev.inequalities ?? []).map((item) =>
          item.id === iq.id ? { ...item, ...patch } : item
        ),
      }));

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <select
          value={iq.operator}
          onChange={(e) => updateIq({ operator: e.target.value as InequalityOperator })}
          aria-label="Dấu bất phương trình"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value=">=">≥</option>
          <option value="<=">≤</option>
          <option value=">">&gt;</option>
          <option value="<">&lt;</option>
        </select>

        <select
          value={iq.shadeMode}
          onChange={(e) => updateIq({ shadeMode: e.target.value as InequalityShadeMode })}
          aria-label="Chế độ gạch miền"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="exclude">Gạch bỏ ngoài</option>
          <option value="include">Tô miền nghiệm</option>
        </select>

        <select
          value={iq.fillStyle ?? 'hatch_ne'}
          onChange={(e) => updateIq({ fillStyle: e.target.value as InequalityFillStyle })}
          aria-label="Kiểu tô"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="hatch_ne">Gạch /</option>
          <option value="hatch_nw">Gạch \</option>
          <option value="hatch_h">Gạch ngang</option>
          <option value="hatch_v">Gạch dọc</option>
          <option value="hatch_cross">Lưới</option>
          <option value="dots">Chấm</option>
          <option value="solid">Tô màu</option>
        </select>

        <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={iq.labelVisible !== false}
            onChange={(e) => updateIq({ labelVisible: e.target.checked })}
            className="accent-blue-600 rounded cursor-pointer"
          />
          <span>Nhãn</span>
        </label>

        {renderColorDots(iq.color || '#2563eb', (hex) => updateIq({ color: hex }))}

        {onEditInequality && (
          <button
            type="button"
            onClick={() => onEditInequality(iq.id)}
            className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
          >
            Sửa BPT
          </button>
        )}
      </div>
    );
  } else if (selection.type === 'number_line') {
    const nl = (state.numberLines ?? []).find((item) => item.id === selection.id);
    if (!nl) return null;
    title = `Trục số: ${nl.resultName || defaultResultName(nl.sets, nl.operation)}`;
    const updateNl = (patch: Partial<typeof nl>) =>
      onUpdateState((prev) => ({
        ...prev,
        numberLines: (prev.numberLines ?? []).map((item) =>
          item.id === nl.id ? { ...item, ...patch } : item
        ),
      }));

    content = (
      <div className="flex flex-nowrap items-center gap-2.5 shrink-0">
        <select
          value={nl.displayMode}
          onChange={(e) => updateNl({ displayMode: e.target.value as NumberLineDisplayMode })}
          aria-label="Kiểu hiển thị trục"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="stacked">Xếp chồng</option>
          <option value="merged">Gộp chung</option>
        </select>

        <select
          value={nl.resultDetailMode ?? 'full'}
          onChange={(e) =>
            updateNl({ resultDetailMode: e.target.value as 'full' | 'result_only' })
          }
          aria-label="Hiển thị kết quả"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          <option value="full">Hiện đầy đủ</option>
          <option value="result_only">Chỉ kết quả</option>
        </select>

        <select
          value={nl.arrowStyle ?? 'stealth'}
          onChange={(e) => updateNl({ arrowStyle: e.target.value as NumberLineArrowStyle })}
          aria-label="Kiểu mũi tên"
          className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500 cursor-pointer"
        >
          {NUMBER_LINE_ARROW_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer whitespace-nowrap">
          <input
            type="checkbox"
            checked={nl.showSetNames !== false}
            onChange={(e) => updateNl({ showSetNames: e.target.checked })}
            className="accent-blue-600 rounded cursor-pointer"
          />
          <span>Tên tập</span>
        </label>

        {onEditNumberLine && (
          <button
            type="button"
            onClick={() => onEditNumberLine(nl.id)}
            className="px-2 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded whitespace-nowrap cursor-pointer"
          >
            Sửa tập hợp
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={`pointer-events-none absolute bottom-4 ${leftOffsetClass} right-4 z-30 flex justify-start`}
    >
      <div
        ref={panelRef}
        style={dragStyle}
        className="pointer-events-auto max-w-full bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg px-3.5 py-2 flex flex-nowrap items-center justify-between gap-2.5 overflow-x-auto"
      >
        <div className="flex flex-nowrap items-center gap-2.5 min-w-0 shrink-0">
          <div
            {...dragHandleProps}
            onDoubleClick={resetPosition}
            title="Kéo để di chuyển bảng thuộc tính"
            className="inline-flex items-center gap-1 cursor-move select-none shrink-0"
          >
            <GripVertical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-800 whitespace-nowrap">
              {title}
            </span>
          </div>
          <span className="text-slate-300 shrink-0" aria-hidden="true">|</span>
          {content}
        </div>

        <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
          {(() => {
            const allHidden = activeTargets.every((t) => isTargetHidden(state, t));
            return (
              <button
                type="button"
                onClick={() => {
                  const nextHidden = !allHidden;
                  onUpdateState((prev) => setTargetsHidden(prev, activeTargets, nextHidden));
                  if (nextHidden) {
                    onClearSelection();
                  }
                }}
                title={
                  allHidden
                    ? 'Hiện lại đối tượng'
                    : activeTargets.length > 1
                    ? `Ẩn ${activeTargets.length} đối tượng đang chọn`
                    : 'Ẩn đối tượng đang chọn'
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {allHidden ? (
                  <>
                    <Eye className="w-3.5 h-3.5 text-blue-600" />
                    <span>Hiện</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5 text-slate-500" />
                    <span>Ẩn</span>
                  </>
                )}
              </button>
            );
          })()}
          <button
            type="button"
            onClick={onDeleteSelection}
            title="Xóa đối tượng đang chọn"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Xóa</span>
          </button>
          <span className="text-slate-200 shrink-0" aria-hidden="true">|</span>
          <button
            type="button"
            onClick={() => {
              onUpdateState((prev) => ({ ...prev }));
              setAppliedNotice(true);
              setTimeout(() => setAppliedNotice(false), 1400);
            }}
            title="Áp dụng thay đổi"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{appliedNotice ? 'Đã lưu' : 'OK'}</span>
          </button>
          <button
            type="button"
            onClick={onClearSelection}
            aria-label="Đóng bảng thuộc tính"
            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>
    </div>
  );
};
