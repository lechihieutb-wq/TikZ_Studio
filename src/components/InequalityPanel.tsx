import React, { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, GripHorizontal, Plus, Trash2, X } from 'lucide-react';
import {
  InequalityFillStyle,
  InequalityOperator,
  InequalityShadeMode,
  TikzInequality,
  TikzSceneState,
} from '../types/tikz';
import {
  createInequality,
  ensureAxesForInequalities,
  formatInequalityLabel,
} from '../utils/inequalities';
import { recomputeConstraints } from '../utils/constructions';
import { TIKZ_PALETTE } from '../utils/tikzColors';
import { usePanelDrag } from '../utils/usePanelDrag';
import { ensureOxyAxesInState, parsePlotDomainBound } from '../utils/functionPlot';
import { round2 } from '../utils/geometry';

interface InequalityPanelProps {
  state: TikzSceneState;
  onChangeState: (next: TikzSceneState, recordHistory?: boolean) => void;
  onClose: () => void;
  editingId?: string | null;
  onChangeEditingId?: (id: string | null) => void;
}

const OPS: { value: InequalityOperator; label: string }[] = [
  { value: '>=', label: '≥' },
  { value: '<=', label: '≤' },
  { value: '>', label: '>' },
  { value: '<', label: '<' },
];

const FILL_STYLES: { value: InequalityFillStyle; label: string }[] = [
  { value: 'hatch_ne', label: 'Gạch / (NE)' },
  { value: 'hatch_nw', label: 'Gạch \\ (NW)' },
  { value: 'hatch_h', label: 'Gạch ngang' },
  { value: 'hatch_v', label: 'Gạch dọc' },
  { value: 'hatch_cross', label: 'Lưới' },
  { value: 'dots', label: 'Chấm' },
  { value: 'solid', label: 'Tô màu' },
];

export const InequalityPanel: React.FC<InequalityPanelProps> = ({
  state,
  onChangeState,
  onClose,
  editingId = null,
  onChangeEditingId,
}) => {
  const { panelRef, dragStyle, dragHandleProps } = usePanelDrag();
  const list = state.inequalities ?? [];
  const editing = editingId ? list.find((i) => i.id === editingId) ?? null : null;
  const activeAxes = state.axes?.[0];

  const [aInput, setAInput] = useState('1');
  const [bInput, setBInput] = useState('1');
  const [cInput, setCInput] = useState('-4');
  const [operator, setOperator] = useState<InequalityOperator>('<=');
  const [shadeMode, setShadeMode] = useState<InequalityShadeMode>('exclude');
  const [color, setColor] = useState('#2563eb');
  const [fillStyle, setFillStyle] = useState<InequalityFillStyle>('hatch_ne');
  const [labelVisible, setLabelVisible] = useState(true);
  const [axXMinInput, setAxXMinInput] = useState(
    String(activeAxes?.xMin ?? -1)
  );
  const [axXMaxInput, setAxXMaxInput] = useState(
    String(activeAxes?.xMax ?? 6)
  );
  const [axYMinInput, setAxYMinInput] = useState(
    String(activeAxes?.yMin ?? -1)
  );
  const [axYMaxInput, setAxYMaxInput] = useState(
    String(activeAxes?.yMax ?? 5)
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState(false);

  useEffect(() => {
    if (activeAxes) {
      setAxXMinInput(String(activeAxes.xMin));
      setAxXMaxInput(String(activeAxes.xMax));
      setAxYMinInput(String(activeAxes.yMin));
      setAxYMaxInput(String(activeAxes.yMax));
    }
  }, [activeAxes?.xMin, activeAxes?.xMax, activeAxes?.yMin, activeAxes?.yMax]);

  useEffect(() => {
    if (!editing) return;
    setAInput(String(editing.a));
    setBInput(String(editing.b));
    setCInput(String(editing.c));
    setOperator(editing.operator);
    setShadeMode(editing.shadeMode);
    setColor(editing.color);
    setFillStyle(editing.fillStyle ?? 'hatch_ne');
    setLabelVisible(editing.labelVisible !== false);
    setErrorMsg(null);
  }, [editingId]);

  const showApplied = () => {
    setAppliedNotice(true);
    setTimeout(() => setAppliedNotice(false), 1400);
  };

  const parseCoeff = (raw: string, fallback: number) => {
    const v = parsePlotDomainBound(raw);
    return Number.isFinite(v) ? v : fallback;
  };

  /** Apply axes frame from inputs; creates Oxy if missing. */
  const applyAxesFrame = (baseState = state): TikzSceneState | null => {
    const xMin = parsePlotDomainBound(axXMinInput);
    const xMax = parsePlotDomainBound(axXMaxInput);
    const yMin = parsePlotDomainBound(axYMinInput);
    const yMax = parsePlotDomainBound(axYMaxInput);
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
      setErrorMsg('Trục x không hợp lệ (cần x min < x max, vd: −1 → 6).');
      return null;
    }
    if (!Number.isFinite(yMin) || !Number.isFinite(yMax) || yMin >= yMax) {
      setErrorMsg('Trục y không hợp lệ (cần y min < y max, vd: −1 → 5).');
      return null;
    }
    setErrorMsg(null);
    let next = ensureOxyAxesInState(baseState, xMin, xMax, yMin, yMax);
    if (next.axes && next.axes.length > 0) {
      next = {
        ...next,
        axes: next.axes.map((a, i) =>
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
    return next;
  };

  const applyAxesOnly = () => {
    const next = applyAxesFrame(state);
    if (!next) return;
    onChangeState(recomputeConstraints(next), true);
    showApplied();
  };

  const applyOne = (forceNew: boolean) => {
    const a = parseCoeff(aInput, 0);
    const b = parseCoeff(bInput, 0);
    const c = parseCoeff(cInput, 0);
    if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) {
      setErrorMsg('Cần a hoặc b khác 0 (đường thẳng bờ ax + by + c = 0).');
      return;
    }

    let next = applyAxesFrame(state);
    if (!next) return;
    next = ensureAxesForInequalities(next);
    const axId = next.axes?.[0]?.id;
    const payload = createInequality({
      id: !forceNew && editing ? editing.id : `ineq_${Date.now()}`,
      a: round2(a),
      b: round2(b),
      c: round2(c),
      operator,
      shadeMode,
      color,
      fillStyle,
      labelVisible,
      axesId: editing?.axesId ?? axId,
      handle1: !forceNew && editing ? editing.handle1 : undefined,
      handle2: !forceNew && editing ? editing.handle2 : undefined,
    });

    if (!forceNew && editing) {
      next = {
        ...next,
        inequalities: (next.inequalities ?? []).map((iq) =>
          iq.id === editing.id ? payload : iq
        ),
      };
    } else {
      next = {
        ...next,
        inequalities: [...(next.inequalities ?? []), payload],
      };
      onChangeEditingId?.(payload.id);
    }
    onChangeState(recomputeConstraints(next), true);
    showApplied();
  };

  const removeOne = (id: string) => {
    const next = {
      ...state,
      inequalities: (state.inequalities ?? []).filter((iq) => iq.id !== id),
    };
    if (editingId === id) onChangeEditingId?.(null);
    onChangeState(recomputeConstraints(next), true);
  };

  const selectRow = (iq: TikzInequality) => {
    onChangeEditingId?.(iq.id);
  };

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 z-30 w-[340px] max-h-[min(92vh,640px)] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
    >
      <div
        {...dragHandleProps}
        className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border-b border-slate-200 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-800 truncate">
            Miền nghiệm BPT hai ẩn
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          aria-label="Đóng"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        <p className="sticky top-0 z-10 -mx-3 -mt-3 px-3 py-1.5 text-[11px] font-bold text-red-600 leading-snug bg-white border-b border-red-100">
          ax + by + c ≥ 0 (hoặc ≤, &gt;, &lt;). Mặc định gạch bỏ miền không nghiệm (SGK).
        </p>

        {/* Axes frame */}
        <div className="flex flex-col gap-1.5 pt-0.5 border-b border-slate-100 pb-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-700">Trục tọa độ Oxy</span>
            <button
              type="button"
              onClick={applyAxesOnly}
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
                  placeholder="-1"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400 shrink-0">→</span>
                <input
                  type="text"
                  value={axXMaxInput}
                  onChange={(e) => setAxXMaxInput(e.target.value)}
                  aria-label="Trục x max"
                  placeholder="6"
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
                  placeholder="-1"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
                <span className="text-[11px] text-slate-400 shrink-0">→</span>
                <input
                  type="text"
                  value={axYMaxInput}
                  onChange={(e) => setAxYMaxInput(e.target.value)}
                  aria-label="Trục y max"
                  placeholder="5"
                  className="w-full px-1.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          </div>
          <p className="text-[10px] text-slate-500 leading-snug">
            Đổi khoảng hiển thị hệ trục (vd: −1 → 6). Vùng gạch và đường bờ tự cắt theo khung mới.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['a', aInput, setAInput],
              ['b', bInput, setBInput],
              ['c', cInput, setCInput],
            ] as const
          ).map(([key, val, setVal]) => (
            <div
              key={key}
              className="flex items-center gap-0.5 px-1.5 py-1 bg-slate-50 border border-slate-300 focus-within:border-blue-500 rounded"
            >
              <span className="text-[10px] font-serif italic text-slate-500 select-none whitespace-nowrap shrink-0">
                {key} =
              </span>
              <input
                type="text"
                value={val}
                onChange={(e) => setVal(e.target.value)}
                className="w-full min-w-0 text-xs font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
              />
            </div>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <span className="text-[11px] text-slate-600 shrink-0">Dấu:</span>
          <div className="flex flex-1 rounded-md border border-slate-200 overflow-hidden">
            {OPS.map((op) => (
              <button
                key={op.value}
                type="button"
                onClick={() => setOperator(op.value)}
                className={`flex-1 px-1.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  operator === op.value
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Chế độ tô</span>
          <div className="flex rounded-md border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setShadeMode('exclude')}
              className={`flex-1 px-2 py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                shadeMode === 'exclude'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Gạch bỏ miền không nghiệm
            </button>
            <button
              type="button"
              onClick={() => setShadeMode('include')}
              className={`flex-1 px-2 py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                shadeMode === 'include'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              Tô miền nghiệm
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Kiểu tô / gạch chéo</span>
          <div className="grid grid-cols-2 gap-1">
            {FILL_STYLES.map((fs) => (
              <button
                key={fs.value}
                type="button"
                onClick={() => setFillStyle(fs.value)}
                className={`px-2 py-1.5 text-[10px] font-medium rounded border transition-colors cursor-pointer text-left ${
                  fillStyle === fs.value
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {fs.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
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
          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={labelVisible}
              onChange={(e) => setLabelVisible(e.target.checked)}
              className="accent-blue-600 rounded cursor-pointer"
            />
            <span>Hiện tên đường</span>
          </label>
        </div>

        {errorMsg && (
          <div className="px-2 py-1.5 text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-md">
            {errorMsg}
          </div>
        )}
        {appliedNotice && (
          <div className="px-2 py-1.5 text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md">
            Đã cập nhật miền nghiệm.
          </div>
        )}

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => applyOne(false)}
            className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
          >
            {editing ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{editing ? 'Cập nhật BPT' : 'Thêm BPT'}</span>
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => applyOne(true)}
              className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm mới</span>
            </button>
          )}
        </div>

        {list.length > 0 && (
          <div className="flex flex-col gap-1 pt-1 border-t border-slate-100">
            <span className="text-[11px] font-semibold text-slate-700">Hệ bất phương trình</span>
            {list.map((iq, idx) => {
              const active = iq.id === editingId;
              return (
                <div
                  key={iq.id}
                  className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[11px] ${
                    active
                      ? 'border-blue-300 bg-blue-50'
                      : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectRow(iq)}
                    className="flex-1 min-w-0 text-left font-mono text-slate-800 truncate cursor-pointer"
                  >
                    ({idx + 1}) {formatInequalityLabel(iq)}
                  </button>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-white shadow-sm"
                    style={{ backgroundColor: iq.color }}
                  />
                  <button
                    type="button"
                    title={iq.labelVisible === false ? 'Hiện tên đường' : 'Ẩn tên đường'}
                    onClick={() => {
                      onChangeState(
                        recomputeConstraints({
                          ...state,
                          inequalities: (state.inequalities ?? []).map((item) =>
                            item.id === iq.id
                              ? { ...item, labelVisible: item.labelVisible === false }
                              : item
                          ),
                        }),
                        true
                      );
                    }}
                    className="p-0.5 text-slate-400 hover:text-blue-600 cursor-pointer"
                    aria-label="Ẩn/hiện tên đường"
                  >
                    {iq.labelVisible === false ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeOne(iq.id)}
                    className="p-0.5 text-slate-400 hover:text-red-600 cursor-pointer"
                    aria-label="Xóa"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 px-3 py-2 border-t border-slate-200 bg-slate-50">
        <button
          type="button"
          onClick={() => {
            applyOne(false);
          }}
          className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          <span>OK</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span>Close</span>
        </button>
      </div>
    </div>
  );
};
