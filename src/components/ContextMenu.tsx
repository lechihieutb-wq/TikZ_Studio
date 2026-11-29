import React, { useEffect } from 'react';
import {
  Eye,
  EyeOff,
  GripHorizontal,
  PlusCircle,
  RotateCcw,
  Trash2,
  Type as TypeIcon,
  Unlock,
  X,
} from 'lucide-react';
import {
  InequalityFillStyle,
  InequalityOperator,
  InequalityShadeMode,
  LabelPosition,
  NumberLineArrowStyle,
  NumberLineDisplayMode,
  SegmentArrow,
  SegmentKind,
  SegmentStyle,
  SegmentThickness,
  SelectableTarget,
  SelectionTarget,
  TikzAxes,
  TikzAxesLabelConfig,
  TikzSceneState,
} from '../types/tikz';
import { addAxesPerpendicularsForPoint, recomputeConstraints } from '../utils/constructions';
import { sampleFunctionPlot, sampleParametricPlot } from '../utils/functionPlot';
import { getCircleRadius, round2 } from '../utils/geometry';
import { inferFacesFrom3D, project3DSceneTo2DState } from '../utils/geometry3d';
import { formatInequalityLabel } from '../utils/inequalities';
import {
  defaultResultName,
  NUMBER_LINE_ARROW_OPTIONS,
} from '../utils/numberLines';
import { TIKZ_PALETTE } from '../utils/tikzColors';
import { usePanelDrag } from '../utils/usePanelDrag';
import {
  countHiddenObjects,
  isTargetHidden,
  setTargetHidden,
  setTargetsHidden,
  unhideAllObjects,
} from '../utils/visibility';

export type ContextMenuTarget =
  | { type: 'point'; id: string }
  | { type: 'segment'; id: string }
  | { type: 'circle'; id: string }
  | { type: 'polygon'; id: string }
  | { type: 'label'; id: string }
  | { type: 'edgeLabel'; id: string }
  | { type: 'axes'; id: string }
  | { type: 'plot'; id: string }
  | { type: 'inequality'; id: string }
  | { type: 'number_line'; id: string }
  | { type: 'canvas'; wx: number; wy: number };

export interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  state: TikzSceneState;
  selection?: SelectionTarget;
  selectedTargets?: SelectableTarget[];
  showHiddenPreview?: boolean;
  onToggleHiddenPreview?: () => void;
  onClearSelection?: () => void;
  onClose: () => void;
  onChangeState: (next: TikzSceneState, recordHistory?: boolean) => void;
  onDeleteTarget: (target: Exclude<ContextMenuTarget, { type: 'canvas' }>) => void;
  onDeleteTargets?: (targets: SelectableTarget[]) => void;
  onAddPointAt: (wx: number, wy: number) => void;
  onAddLabelAt: (wx: number, wy: number) => void;
  onAddAxesAt?: (wx: number, wy: number) => void;
  onResetView: () => void;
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
];

export const ContextMenu: React.FC<ContextMenuProps> = ({
  menu,
  state,
  selection,
  selectedTargets = [],
  showHiddenPreview = false,
  onToggleHiddenPreview,
  onClearSelection,
  onClose,
  onChangeState,
  onDeleteTarget,
  onDeleteTargets,
  onAddPointAt,
  onAddLabelAt,
  onAddAxesAt,
  onResetView,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();

  useEffect(() => {
    resetPosition();
  }, [menu.x, menu.y, menu.target, resetPosition]);

  useEffect(() => {
    const handlePointerDown = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, panelRef]);

  const menuWidth = 276;
  const target = menu.target;
  const hiddenCount = countHiddenObjects(state);
  const approxHeight =
    target.type === 'canvas'
      ? 168 + (selection ? 40 : 0) + (hiddenCount > 0 ? 76 : 0)
      : 332;
  const clampedLeft = Math.max(8, Math.min(menu.x, window.innerWidth - menuWidth - 12));
  const clampedTop = Math.max(8, Math.min(menu.y, window.innerHeight - approxHeight - 12));

  const pointsMap = new Map(state.points.map((p) => [p.id, p]));

  const renderColorRow = (currentHex: string, onPick: (hex: string) => void) => {
    const matched = TIKZ_PALETTE.find(
      (c) => c.hex.toLowerCase() === currentHex.toLowerCase()
    );
    const selectValue = matched ? matched.hex : currentHex;
    return (
      <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
        <span>Màu sắc</span>
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
            style={{ backgroundColor: currentHex }}
          />
          <select
            value={selectValue}
            onChange={(e) => onPick(e.target.value)}
            className="flex-1 min-w-0 px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {TIKZ_PALETTE.map((c) => (
              <option key={c.hex} value={c.hex}>
                {c.label}
              </option>
            ))}
            {!matched && <option value={currentHex}>{currentHex}</option>}
          </select>
        </div>
      </label>
    );
  };

  const renderHeader = (title: string) => (
    <div
      {...dragHandleProps}
      onDoubleClick={resetPosition}
      title="Kéo để di chuyển bảng (nhấp đúp để đặt lại vị trí)"
      className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 cursor-move select-none"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span className="text-xs font-semibold text-slate-900 truncate">{title}</span>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Đóng menu"
        className="p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );

  const renderVisibilityAndDeleteButtons = (
    itemTarget: Exclude<ContextMenuTarget, { type: 'canvas' }>
  ) => {
    const hidden = isTargetHidden(state, itemTarget);
    return (
      <div className="pt-2 mt-1 border-t border-slate-100 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => {
            const nextHidden = !hidden;
            onChangeState(setTargetHidden(state, itemTarget, nextHidden), true);
            if (nextHidden && !showHiddenPreview) {
              onClearSelection?.();
            }
            onClose();
          }}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          {hidden ? (
            <>
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              <span>Hiện lại đối tượng</span>
            </>
          ) : (
            <>
              <EyeOff className="w-3.5 h-3.5 text-slate-500" />
              <span>Ẩn đối tượng</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={() => {
            onDeleteTarget(itemTarget);
            onClose();
          }}
          className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Xóa đối tượng</span>
        </button>
      </div>
    );
  };

  let body: React.ReactNode = null;
  let title = 'Tùy chỉnh đối tượng';

  const activeSelectionList: SelectableTarget[] =
    selectedTargets.length > 0 ? selectedTargets : selection ? [selection] : [];

  if (target.type === 'canvas') {
    const { wx, wy } = target;
    const hideableTargets = activeSelectionList.filter((t) => !isTargetHidden(state, t));
    title = `Vùng vẽ (${round2(wx)}, ${round2(wy)})`;
    body = (
      <div className="p-1.5 flex flex-col gap-0.5">
        {hideableTargets.length > 0 && (
          <button
            type="button"
            onClick={() => {
              onChangeState(setTargetsHidden(state, hideableTargets, true), true);
              if (!showHiddenPreview) {
                onClearSelection?.();
              }
              onClose();
            }}
            className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5 text-slate-600" />
            <span>
              {hideableTargets.length > 1
                ? `Ẩn ${hideableTargets.length} đối tượng đang chọn`
                : 'Ẩn đối tượng đang chọn'}
            </span>
          </button>
        )}
        {activeSelectionList.length > 1 && onDeleteTargets && (
          <button
            type="button"
            onClick={() => {
              onDeleteTargets(activeSelectionList);
              onClose();
            }}
            className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50 rounded-md text-left cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5 text-red-500" />
            <span>{`Xóa ${activeSelectionList.length} đối tượng đang chọn`}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onAddPointAt(wx, wy);
            onClose();
          }}
          className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
        >
          <PlusCircle className="w-3.5 h-3.5 text-blue-600" />
          <span>Đặt điểm mới tại đây</span>
        </button>
        <button
          type="button"
          onClick={() => {
            onAddLabelAt(wx, wy);
            onClose();
          }}
          className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
        >
          <TypeIcon className="w-3.5 h-3.5 text-blue-600" />
          <span>Thêm nhãn / công thức tại đây</span>
        </button>
        {onAddAxesAt && (
          <button
            type="button"
            onClick={() => {
              onAddAxesAt(wx, wy);
              onClose();
            }}
            className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
          >
            <PlusCircle className="w-3.5 h-3.5 text-blue-600" />
            <span>Đặt gốc hệ trục Oxy tại đây</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onResetView();
            onClose();
          }}
          className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
          <span>Đặt lại góc nhìn</span>
        </button>
        {hiddenCount > 0 && (
          <div className="pt-1 mt-1 border-t border-slate-100 flex flex-col gap-0.5">
            {onToggleHiddenPreview && (
              <button
                type="button"
                onClick={() => {
                  onToggleHiddenPreview();
                  onClose();
                }}
                className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md text-left cursor-pointer"
              >
                {showHiddenPreview ? (
                  <EyeOff className="w-3.5 h-3.5 text-amber-600" />
                ) : (
                  <Eye className="w-3.5 h-3.5 text-blue-600" />
                )}
                <span>
                  {showHiddenPreview ? 'Tắt xem mờ đối tượng ẩn' : 'Xem mờ đối tượng ẩn'}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onChangeState(unhideAllObjects(state), true);
                onClose();
              }}
              className="flex items-center gap-2 px-2.5 py-2 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md text-left cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              <span>Hiện tất cả đối tượng đã ẩn ({hiddenCount})</span>
            </button>
          </div>
        )}
      </div>
    );
  } else if (target.type === 'point') {
    const pt = state.points.find((p) => p.id === target.id);
    if (!pt) return null;
    const pt3D = state.scene3D?.points.find((p) => p.id === pt.id);
    const ptConstraint = pt3D ? undefined : pt.constraint;
    const isConstrainedPt = Boolean(ptConstraint);
    title = pt3D ? `Điểm 3D ${pt.name}` : `Điểm ${pt.name}`;

    const updatePoint3DCoord = (axis: 'x' | 'y' | 'z', val: number) => {
      if (!state.scene3D || !pt3D) return;
      const nextPoints3D = state.scene3D.points.map((p) =>
        p.id === pt.id ? { ...p, [axis]: round2(val) } : p
      );
      const nextScene3D = {
        ...state.scene3D,
        points: nextPoints3D,
        faces: inferFacesFrom3D(nextPoints3D, state.scene3D.edges),
      };
      onChangeState(project3DSceneTo2DState(nextScene3D, state), true);
    };

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Tên điểm</span>
            <input
              type="text"
              maxLength={8}
              value={pt.name}
              onChange={(e) => {
                const val = e.target.value.replace(/[^A-Za-z0-9_']/g, '');
                if (!val) return;
                if (state.scene3D && pt3D) {
                  const next3D = {
                    ...state.scene3D,
                    points: state.scene3D.points.map((p) =>
                      p.id === pt.id ? { ...p, name: val } : p
                    ),
                  };
                  onChangeState(project3DSceneTo2DState(next3D, state), true);
                } else {
                  onChangeState(
                    {
                      ...state,
                      points: state.points.map((p) =>
                        p.id === pt.id ? { ...p, name: val } : p
                      ),
                    },
                    true
                  );
                }
              }}
              className="px-2 py-1 text-xs font-mono font-semibold text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Vị trí nhãn</span>
            <select
              value={pt.labelPos}
              onChange={(e) => {
                const pos = e.target.value as LabelPosition;
                if (state.scene3D && pt3D) {
                  const next3D = {
                    ...state.scene3D,
                    points: state.scene3D.points.map((p) =>
                      p.id === pt.id
                        ? { ...p, labelPos: pos, labelOffset: undefined, labelPosLocked: true }
                        : p
                    ),
                  };
                  const projected = project3DSceneTo2DState(next3D, state);
                  onChangeState(projected, true);
                } else {
                  onChangeState(
                    {
                      ...state,
                      points: state.points.map((p) =>
                        p.id === pt.id
                          ? { ...p, labelPos: pos, labelOffset: undefined, labelPosLocked: true }
                          : p
                      ),
                    },
                    true
                  );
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
        </div>

        {pt3D ? (
          <div className="grid grid-cols-3 gap-1.5">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <label key={axis} className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                <span className="uppercase">{axis} (3D)</span>
                <input
                  type="number"
                  step="0.2"
                  value={pt3D[axis]}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (!Number.isNaN(v)) updatePoint3DCoord(axis, v);
                  }}
                  className="px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            ))}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              {(['x', 'y'] as const).map((axis) => (
                <label key={axis} className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
                  <span className="uppercase">{axis}</span>
                  <input
                    type="number"
                    step="0.1"
                    readOnly={isConstrainedPt}
                    value={pt[axis]}
                    onChange={(e) => {
                      if (isConstrainedPt) return;
                      const v = parseFloat(e.target.value);
                      if (Number.isNaN(v)) return;
                      onChangeState(
                        recomputeConstraints({
                          ...state,
                          points: state.points.map((p) =>
                            p.id === pt.id ? { ...p, [axis]: round2(v) } : p
                          ),
                        }),
                        true
                      );
                    }}
                    className={`px-2 py-1 text-xs font-mono tabular-nums border rounded focus:outline-none ${
                      isConstrainedPt
                        ? 'text-slate-500 bg-slate-100 border-slate-200 cursor-not-allowed'
                        : 'text-slate-900 bg-slate-50 border-slate-300 focus:border-blue-500'
                    }`}
                  />
                </label>
              ))}
            </div>

            {ptConstraint?.kind === 'on_segment' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>Tỉ lệ t</span>
                <input
                  type="number"
                  step="0.05"
                  value={round2(ptConstraint.t)}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? {
                                ...p,
                                constraint: {
                                  ...ptConstraint,
                                  t: Math.round(v * 10000) / 10000,
                                },
                              }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {ptConstraint?.kind === 'on_circle' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>Góc (°)</span>
                <input
                  type="number"
                  step="5"
                  value={Math.round(((ptConstraint.angleRad * 180) / Math.PI) * 10) / 10}
                  onChange={(e) => {
                    const deg = parseFloat(e.target.value);
                    if (Number.isNaN(deg)) return;
                    const rad = Math.round(((deg * Math.PI) / 180) * 10000) / 10000;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? { ...p, constraint: { ...ptConstraint, angleRad: rad } }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {ptConstraint?.kind === 'on_plot' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>
                  {(state.plots ?? []).find((p) => p.id === ptConstraint.plotId)?.plotType === 'parametric'
                    ? 't (trên đồ thị)'
                    : 'x (trên đồ thị)'}
                </span>
                <input
                  type="number"
                  step="0.1"
                  value={ptConstraint.mathX}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? { ...p, constraint: { ...ptConstraint, mathX: round2(v) } }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {ptConstraint?.kind === 'on_axes' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>{ptConstraint.axis === 'x' ? 'Giá trị trên Ox' : 'Giá trị trên Oy'}</span>
                <input
                  type="number"
                  step="0.25"
                  value={ptConstraint.coord}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? { ...p, constraint: { ...ptConstraint, coord: round2(v) } }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {ptConstraint?.kind === 'dilate_point' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>Tỉ số vị tự k</span>
                <input
                  type="number"
                  step="0.5"
                  value={ptConstraint.k}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? { ...p, constraint: { ...ptConstraint, k: round2(v) } }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {ptConstraint?.kind === 'rotate_point' && (
              <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
                <span>Góc quay (°)</span>
                <input
                  type="number"
                  step="15"
                  value={ptConstraint.angleDeg}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isNaN(v)) return;
                    onChangeState(
                      recomputeConstraints({
                        ...state,
                        points: state.points.map((p) =>
                          p.id === pt.id
                            ? { ...p, constraint: { ...ptConstraint, angleDeg: round2(v) } }
                            : p
                        ),
                      }),
                      true
                    );
                  }}
                  className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </label>
            )}

            {!pt3D &&
              ptConstraint?.kind !== 'axes_proj' &&
              ((state.axes?.length ?? 0) > 0 || (state.plots?.length ?? 0) > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    onChangeState(addAxesPerpendicularsForPoint(state, pt.id).state, true);
                    onClose();
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded transition-colors cursor-pointer"
                >
                  <span>Vẽ vuông góc xuống Ox, Oy</span>
                </button>
              )}

            {isConstrainedPt && (
              <button
                type="button"
                onClick={() =>
                  onChangeState(
                    {
                      ...state,
                      points: state.points.map((p) =>
                        p.id === pt.id ? { ...p, constraint: undefined } : p
                      ),
                    },
                    true
                  )
                }
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors cursor-pointer"
              >
                <Unlock className="w-3 h-3" />
                <span>Tách tự do</span>
              </button>
            )}
          </div>
        )}

        {renderColorRow(pt.color || '#0f172a', (hex) => {
          if (state.scene3D && pt3D) {
            const next3D = {
              ...state.scene3D,
              points: state.scene3D.points.map((p) =>
                p.id === pt.id ? { ...p, color: hex } : p
              ),
            };
            onChangeState(project3DSceneTo2DState(next3D, state), true);
          } else {
            onChangeState(
              {
                ...state,
                points: state.points.map((p) =>
                  p.id === pt.id ? { ...p, color: hex } : p
                ),
              },
              true
            );
          }
        })}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'segment') {
    const seg = state.segments.find((s) => s.id === target.id);
    if (!seg) return null;
    const p1 = pointsMap.get(seg.from);
    const p2 = pointsMap.get(seg.to);
    title = `Đoạn ${p1?.name ?? ''}${p2?.name ?? ''}`;

    const edge3D = state.scene3D?.edges.find(
      (e) =>
        (e.from === seg.from && e.to === seg.to) ||
        (e.from === seg.to && e.to === seg.from)
    );

    const hasHalo = state.segments.some(
      (s) =>
        s.color.toLowerCase() === '#ffffff' &&
        ((s.from === seg.from && s.to === seg.to) ||
          (s.from === seg.to && s.to === seg.from))
    );

    const updateEdge3D = (updater: (e: NonNullable<typeof edge3D>) => NonNullable<typeof edge3D>) => {
      if (!state.scene3D || !edge3D) return;
      const next3D = {
        ...state.scene3D,
        edges: state.scene3D.edges.map((e) => (e.id === edge3D.id ? updater(e) : e)),
      };
      onChangeState(project3DSceneTo2DState(next3D, state), true);
    };

    const toggleWhiteHalo = () => {
      if (hasHalo) {
        onChangeState(
          {
            ...state,
            segments: state.segments.filter(
              (s) =>
                !(
                  s.color.toLowerCase() === '#ffffff' &&
                  ((s.from === seg.from && s.to === seg.to) ||
                    (s.from === seg.to && s.to === seg.from))
                )
            ),
          },
          true
        );
      } else {
        const idx = state.segments.findIndex((s) => s.id === seg.id);
        const haloSeg = {
          id: `seg_halo_${Date.now()}`,
          from: seg.from,
          to: seg.to,
          style: 'solid' as const,
          color: '#ffffff',
          arrow: 'none' as const,
          thickness: 'thick' as const,
          lineWidthPt: 4,
        };
        const nextSegs = [...state.segments];
        nextSegs.splice(Math.max(0, idx), 0, haloSeg);
        onChangeState({ ...state, segments: nextSegs }, true);
      }
    };

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        {edge3D && state.scene3D ? (
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Hiển thị trong 3D</span>
            <select
              value={edge3D.visibilityMode}
              onChange={(e) =>
                updateEdge3D((ed) => ({
                  ...ed,
                  visibilityMode: e.target.value as 'auto' | 'solid' | 'dashed',
                }))
              }
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="auto">Tự động</option>
              <option value="solid">Nét liền</option>
              <option value="dashed">Nét đứt</option>
            </select>
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
              <span>Kiểu nét</span>
              <select
                value={seg.style}
                onChange={(e) => {
                  const st = e.target.value as SegmentStyle;
                  onChangeState(
                    {
                      ...state,
                      segments: state.segments.map((s) =>
                        s.id === seg.id ? { ...s, style: st } : s
                      ),
                    },
                    true
                  );
                }}
                className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              >
                <option value="solid">Nét liền</option>
                <option value="dashed">Nét đứt</option>
                <option value="dotted">Chấm</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
              <span>Dạng đường</span>
              <select
                value={seg.kind ?? 'segment'}
                onChange={(e) => {
                  const kind = e.target.value as SegmentKind;
                  onChangeState(
                    {
                      ...state,
                      segments: state.segments.map((s) =>
                        s.id === seg.id ? { ...s, kind } : s
                      ),
                    },
                    true
                  );
                }}
                className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              >
                <option value="segment">Đoạn thẳng</option>
                <option value="ray">Tia</option>
                <option value="line">Đường thẳng</option>
              </select>
            </label>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Độ dày</span>
            <select
              value={seg.thickness ?? 'thick'}
              onChange={(e) => {
                const th = e.target.value as SegmentThickness;
                if (edge3D && state.scene3D) {
                  updateEdge3D((ed) => ({ ...ed, thickness: th }));
                } else {
                  onChangeState(
                    {
                      ...state,
                      segments: state.segments.map((s) =>
                        s.id === seg.id ? { ...s, thickness: th, lineWidthPt: undefined } : s
                      ),
                    },
                    true
                  );
                }
              }}
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="thin">Mảnh (thin)</option>
              <option value="thick">Vừa (thick)</option>
              <option value="very thick">Đậm (very thick)</option>
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Mũi tên</span>
            <select
              value={seg.arrow ?? 'none'}
              onChange={(e) => {
                const arrow = e.target.value as SegmentArrow;
                if (edge3D && state.scene3D) {
                  updateEdge3D((ed) => ({ ...ed, arrow }));
                } else {
                  onChangeState(
                    {
                      ...state,
                      segments: state.segments.map((s) =>
                        s.id === seg.id ? { ...s, arrow } : s
                      ),
                    },
                    true
                  );
                }
              }}
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="none">Không</option>
              <option value="->">{`${p1?.name ?? 'A'} → ${p2?.name ?? 'B'} (->)`}</option>
              <option value="<-">{`${p1?.name ?? 'A'} ← ${p2?.name ?? 'B'} (<-)`}</option>
              <option value="<->">{`${p1?.name ?? 'A'} ↔ ${p2?.name ?? 'B'} (<->)`}</option>
            </select>
          </label>
        </div>

        {!edge3D && (
          <button
            type="button"
            onClick={toggleWhiteHalo}
            className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md border text-left transition-colors cursor-pointer ${
              hasHalo
                ? 'bg-blue-50 border-blue-200 text-blue-700'
                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            {hasHalo ? '✓ Đang bật khoảng trắng cắt chéo' : 'Thêm khoảng trắng cắt chéo'}
          </button>
        )}

        {renderColorRow(seg.color, (hex) => {
          if (edge3D && state.scene3D) {
            updateEdge3D((ed) => ({ ...ed, color: hex }));
          } else {
            onChangeState(
              {
                ...state,
                segments: state.segments.map((s) =>
                  s.id === seg.id ? { ...s, color: hex } : s
                ),
              },
              true
            );
          }
        })}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'circle') {
    const circ = state.circles.find((c) => c.id === target.id);
    if (!circ) return null;
    const center = pointsMap.get(circ.centerId);
    const radius = getCircleRadius(circ, pointsMap);
    title = `Đường tròn tâm ${center?.name ?? ''}`;

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
          <span>Bán kính R</span>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={radius}
            onChange={(e) => {
              const val = parseFloat(e.target.value);
              if (Number.isNaN(val) || val <= 0) return;
              onChangeState(
                {
                  ...state,
                  circles: state.circles.map((c) =>
                    c.id === circ.id
                      ? { ...c, radiusPointId: undefined, radiusValue: round2(val) }
                      : c
                  ),
                },
                true
              );
            }}
            className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Kiểu nét</span>
          <select
            value={circ.style}
            onChange={(e) => {
              const st = e.target.value as SegmentStyle;
              onChangeState(
                {
                  ...state,
                  circles: state.circles.map((c) =>
                    c.id === circ.id ? { ...c, style: st } : c
                  ),
                },
                true
              );
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
          </select>
        </label>

        {renderColorRow(circ.color, (hex) =>
          onChangeState(
            {
              ...state,
              circles: state.circles.map((c) =>
                c.id === circ.id ? { ...c, color: hex } : c
              ),
            },
            true
          )
        )}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'polygon') {
    const poly = state.polygons.find((p) => p.id === target.id);
    if (!poly) return null;
    title = `Đa giác (${poly.pointIds.length} đỉnh)`;

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <label className="flex items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
          <span>Độ mờ: {Math.round(poly.opacity * 100)}%</span>
          <input
            type="range"
            min="0.05"
            max="0.7"
            step="0.05"
            value={poly.opacity}
            onChange={(e) => {
              const op = parseFloat(e.target.value);
              onChangeState(
                {
                  ...state,
                  polygons: state.polygons.map((p) =>
                    p.id === poly.id ? { ...p, opacity: round2(op) } : p
                  ),
                },
                true
              );
            }}
            className="w-28 accent-blue-600 cursor-pointer"
          />
        </label>

        {renderColorRow(poly.fillColor, (hex) =>
          onChangeState(
            {
              ...state,
              polygons: state.polygons.map((p) =>
                p.id === poly.id ? { ...p, fillColor: hex } : p
              ),
            },
            true
          )
        )}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'label') {
    const lbl = state.labels.find((l) => l.id === target.id);
    if (!lbl) return null;
    title = 'Nhãn / Công thức';

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <input
          type="text"
          value={lbl.text}
          onChange={(e) =>
            onChangeState(
              {
                ...state,
                labels: state.labels.map((l) =>
                  l.id === lbl.id ? { ...l, text: e.target.value } : l
                ),
              },
              true
            )
          }
          className="px-2 py-1.5 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
        />

        {renderColorRow(lbl.color || '#0f172a', (hex) =>
          onChangeState(
            {
              ...state,
              labels: state.labels.map((l) =>
                l.id === lbl.id ? { ...l, color: hex } : l
              ),
            },
            true
          )
        )}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'edgeLabel') {
    const elbl = (state.edgeLabels ?? []).find((l) => l.id === target.id);
    if (!elbl) return null;
    title = 'Nhãn cạnh / đường cong';

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <input
          type="text"
          value={elbl.text}
          onChange={(e) =>
            onChangeState(
              {
                ...state,
                edgeLabels: (state.edgeLabels ?? []).map((l) =>
                  l.id === elbl.id ? { ...l, text: e.target.value } : l
                ),
              },
              true
            )
          }
          className="px-2 py-1.5 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
        />

        {elbl.offset && (
          <button
            type="button"
            onClick={() =>
              onChangeState(
                {
                  ...state,
                  edgeLabels: (state.edgeLabels ?? []).map((l) =>
                    l.id === elbl.id ? { ...l, offset: undefined } : l
                  ),
                },
                true
              )
            }
            className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
          >
            Đặt lại vị trí nhãn
          </button>
        )}

        {renderColorRow(elbl.color || '#0f172a', (hex) =>
          onChangeState(
            {
              ...state,
              edgeLabels: (state.edgeLabels ?? []).map((l) =>
                l.id === elbl.id ? { ...l, color: hex } : l
              ),
            },
            true
          )
        )}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'axes') {
    const ax = (state.axes ?? []).find((a) => a.id === target.id);
    if (!ax) return null;
    title = 'Hệ trục tọa độ Oxy';

    const updateAx = (patch: Partial<TikzAxes>) => {
      onChangeState(
        recomputeConstraints({
          ...state,
          axes: (state.axes ?? []).map((a) => (a.id === ax.id ? { ...a, ...patch } : a)),
        }),
        true
      );
    };

    const updateAxLbl = (
      key: 'originLabel' | 'xLabel' | 'yLabel' | 'unitXLabel',
      patch: Partial<TikzAxesLabelConfig>
    ) => {
      updateAx({ [key]: { ...ax[key], ...patch } });
    };

    body = (
      <div className="p-3 flex flex-col gap-2.5 max-h-[65vh] overflow-y-auto">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Gốc O (x)</span>
            <input
              type="number"
              step="0.25"
              value={ax.originX}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) updateAx({ originX: round2(v) });
              }}
              className="px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Gốc O (y)</span>
            <input
              type="number"
              step="0.25"
              value={ax.originY}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) updateAx({ originY: round2(v) });
              }}
              className="px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Đơn vị X (cm)</span>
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
              className="px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Đơn vị Y (cm)</span>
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
              className="px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        </div>

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Kiểu chia vạch</span>
          <select
            value={ax.tickStyle}
            onChange={(e) => updateAx({ tickStyle: e.target.value as TikzAxes['tickStyle'] })}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="ticks_and_one">Vạch chia + số 1 (SGK)</option>
            <option value="all_numbers">Đầy đủ các số nguyên</option>
            <option value="ticks_only">Chỉ vẽ vạch chia</option>
          </select>
        </label>

        <div className="flex items-center justify-between text-[11px] text-slate-600">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(ax.lockUnitRatio)}
              onChange={(e) =>
                updateAx({
                  lockUnitRatio: e.target.checked,
                  unitY: e.target.checked ? ax.unitX : ax.unitY,
                })
              }
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Khóa tỉ lệ X = Y</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(ax.showGrid)}
              onChange={(e) => updateAx({ showGrid: e.target.checked })}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Lưới bên trong</span>
          </label>
        </div>

        <div className="pt-1.5 border-t border-slate-100 flex flex-col gap-1.5">
          <span className="text-[11px] font-medium text-slate-600">Chữ nhãn trục</span>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={ax.originLabel.text}
              onChange={(e) => updateAxLbl('originLabel', { text: e.target.value })}
              placeholder="Gốc $O$"
              className="px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded"
            />
            <input
              type="text"
              value={ax.unitXLabel.text}
              onChange={(e) => updateAxLbl('unitXLabel', { text: e.target.value })}
              placeholder="Đơn vị $1$"
              className="px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded"
            />
            <input
              type="text"
              value={ax.xLabel.text}
              onChange={(e) => updateAxLbl('xLabel', { text: e.target.value })}
              placeholder="Trục $x$"
              className="px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded"
            />
            <input
              type="text"
              value={ax.yLabel.text}
              onChange={(e) => updateAxLbl('yLabel', { text: e.target.value })}
              placeholder="Trục $y$"
              className="px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded"
            />
          </div>
          <button
            type="button"
            onClick={() =>
              updateAx({
                originLabel: { ...ax.originLabel, offset: undefined },
                xLabel: { ...ax.xLabel, offset: undefined },
                yLabel: { ...ax.yLabel, offset: undefined },
                unitXLabel: { ...ax.unitXLabel, offset: undefined },
                unitYLabel: ax.unitYLabel
                  ? { ...ax.unitYLabel, offset: undefined }
                  : undefined,
              })
            }
            className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
          >
            Đặt lại vị trí toàn bộ nhãn trục
          </button>
        </div>

        {renderColorRow(ax.color || '#0f172a', (hex) => updateAx({ color: hex }))}
        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'plot') {
    const pl = (state.plots ?? []).find((p) => p.id === target.id);
    if (!pl) return null;
    const isParametric = pl.plotType === 'parametric';
    title = isParametric
      ? `Đồ thị (${pl.xExpression || 'x(t)'}; ${pl.expression})`
      : `Đồ thị y = ${pl.expression}`;
    const linkedAx = pl.axesId ? state.axes?.find((a) => a.id === pl.axesId) : undefined;
    const round4 = (n: number) => Math.round(n * 10000) / 10000;

    const resamplePlot = (expr: string, dMin: number, dMax: number) => {
      const res = sampleFunctionPlot(
        expr,
        dMin,
        dMax,
        linkedAx ? { min: linkedAx.yMin, max: linkedAx.yMax } : undefined
      );
      if (res.error || res.branches.length === 0) {
        onChangeState(
          {
            ...state,
            plots: (state.plots ?? []).map((item) =>
              item.id === pl.id ? { ...item, expression: expr } : item
            ),
          },
          true
        );
        return;
      }
      onChangeState(
        recomputeConstraints({
          ...state,
          plots: (state.plots ?? []).map((item) =>
            item.id === pl.id
              ? {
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
        }),
        true
      );
    };

    const resampleParametricPlot = (
      xExpr: string,
      yExpr: string,
      tMin: number,
      tMax: number
    ) => {
      const res = sampleParametricPlot(
        xExpr,
        yExpr,
        tMin,
        tMax,
        linkedAx
          ? { xMin: linkedAx.xMin, xMax: linkedAx.xMax, yMin: linkedAx.yMin, yMax: linkedAx.yMax }
          : undefined
      );
      if (res.error || res.branches.length === 0) {
        onChangeState(
          {
            ...state,
            plots: (state.plots ?? []).map((item) =>
              item.id === pl.id ? { ...item, xExpression: xExpr, expression: yExpr } : item
            ),
          },
          true
        );
        return;
      }
      onChangeState(
        recomputeConstraints({
          ...state,
          plots: (state.plots ?? []).map((item) =>
            item.id === pl.id
              ? {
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
        }),
        true
      );
    };

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        {isParametric ? (
          <>
            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
              <span>Biểu thức x(t) =</span>
              <input
                type="text"
                value={pl.xExpression ?? ''}
                onChange={(e) =>
                  resampleParametricPlot(
                    e.target.value,
                    pl.expression,
                    pl.domainMin,
                    pl.domainMax
                  )
                }
                className="px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
            </label>
            <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
              <span>Biểu thức y(t) =</span>
              <input
                type="text"
                value={pl.expression}
                onChange={(e) =>
                  resampleParametricPlot(
                    pl.xExpression ?? '',
                    e.target.value,
                    pl.domainMin,
                    pl.domainMax
                  )
                }
                className="px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
              />
            </label>
          </>
        ) : (
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Biểu thức y =</span>
            <input
              type="text"
              value={pl.expression}
              onChange={(e) => resamplePlot(e.target.value, pl.domainMin, pl.domainMax)}
              className="px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </label>
        )}

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Kiểu nét</span>
          <select
            value={pl.style}
            onChange={(e) => {
              const st = e.target.value as SegmentStyle;
              onChangeState(
                {
                  ...state,
                  plots: (state.plots ?? []).map((item) =>
                    item.id === pl.id ? { ...item, style: st } : item
                  ),
                },
                true
              );
            }}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="solid">Nét liền</option>
            <option value="dashed">Nét đứt</option>
            <option value="dotted">Chấm</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Nhãn đồ thị</span>
          <input
            type="text"
            value={pl.label?.text ?? ''}
            placeholder="VD: $y=x^2-2x$"
            onChange={(e) => {
              const text = e.target.value;
              onChangeState(
                {
                  ...state,
                  plots: (state.plots ?? []).map((item) =>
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
                },
                true
              );
            }}
            className="px-2 py-1 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </label>

        {renderColorRow(pl.color, (hex) =>
          onChangeState(
            {
              ...state,
              plots: (state.plots ?? []).map((item) =>
                item.id === pl.id ? { ...item, color: hex } : item
              ),
            },
            true
          )
        )}

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'inequality') {
    const iq = (state.inequalities ?? []).find((item) => item.id === target.id);
    if (!iq) return null;
    title = `BPT: ${formatInequalityLabel(iq)}`;
    const updateIq = (patch: Partial<typeof iq>) =>
      onChangeState(
        {
          ...state,
          inequalities: (state.inequalities ?? []).map((item) =>
            item.id === iq.id ? { ...item, ...patch } : item
          ),
        },
        true
      );

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Dấu BPT</span>
            <select
              value={iq.operator}
              onChange={(e) => updateIq({ operator: e.target.value as InequalityOperator })}
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value=">=">≥ (nét liền)</option>
              <option value="<=">≤ (nét liền)</option>
              <option value=">">&gt; (nét đứt)</option>
              <option value="<">&lt; (nét đứt)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Miền gạch</span>
            <select
              value={iq.shadeMode}
              onChange={(e) => updateIq({ shadeMode: e.target.value as InequalityShadeMode })}
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="exclude">Gạch phần loại</option>
              <option value="include">Tô miền nghiệm</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Kiểu tô / gạch</span>
          <select
            value={iq.fillStyle ?? 'hatch_ne'}
            onChange={(e) => updateIq({ fillStyle: e.target.value as InequalityFillStyle })}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            <option value="hatch_ne">Gạch / (NE)</option>
            <option value="hatch_nw">Gạch \ (NW)</option>
            <option value="hatch_h">Gạch ngang</option>
            <option value="hatch_v">Gạch dọc</option>
            <option value="hatch_cross">Lưới</option>
            <option value="dots">Chấm</option>
            <option value="solid">Tô màu</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={iq.labelVisible !== false}
            onChange={(e) => updateIq({ labelVisible: e.target.checked })}
            className="accent-blue-600 rounded cursor-pointer"
          />
          <span>Hiển thị nhãn phương trình</span>
        </label>

        {renderColorRow(iq.color || '#2563eb', (hex) => updateIq({ color: hex }))}
        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  } else if (target.type === 'number_line') {
    const nl = (state.numberLines ?? []).find((item) => item.id === target.id);
    if (!nl) return null;
    title = `Trục số: ${nl.resultName || defaultResultName(nl.sets, nl.operation)}`;
    const updateNl = (patch: Partial<typeof nl>) =>
      onChangeState(
        {
          ...state,
          numberLines: (state.numberLines ?? []).map((item) =>
            item.id === nl.id ? { ...item, ...patch } : item
          ),
        },
        true
      );

    body = (
      <div className="p-3 flex flex-col gap-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Hiển thị trục</span>
            <select
              value={nl.displayMode}
              onChange={(e) => updateNl({ displayMode: e.target.value as NumberLineDisplayMode })}
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="stacked">Xếp chồng</option>
              <option value="merged">Gộp chung</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
            <span>Trục kết quả</span>
            <select
              value={nl.resultDetailMode ?? 'full'}
              onChange={(e) =>
                updateNl({ resultDetailMode: e.target.value as 'full' | 'result_only' })
              }
              className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            >
              <option value="full">Hiện đầy đủ</option>
              <option value="result_only">Chỉ kết quả</option>
            </select>
          </label>
        </div>

        <label className="flex flex-col gap-1 text-[11px] font-medium text-slate-600">
          <span>Kiểu mũi tên</span>
          <select
            value={nl.arrowStyle ?? 'stealth'}
            onChange={(e) => updateNl({ arrowStyle: e.target.value as NumberLineArrowStyle })}
            className="px-2 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          >
            {NUMBER_LINE_ARROW_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={nl.showSetNames !== false}
            onChange={(e) => updateNl({ showSetNames: e.target.checked })}
            className="accent-blue-600 rounded cursor-pointer"
          />
          <span>Hiện tên tập hợp</span>
        </label>

        {renderVisibilityAndDeleteButtons(target)}
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      style={{ left: clampedLeft, top: clampedTop, width: menuWidth, ...dragStyle }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden text-slate-800"
    >
      {renderHeader(title)}
      {body}
    </div>
  );
};
