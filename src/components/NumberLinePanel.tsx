import React, { useEffect, useMemo, useState } from 'react';
import { Check, Eye, EyeOff, GripHorizontal, Plus, Trash2, X } from 'lucide-react';
import {
  NumberLineArrowStyle,
  NumberLineDisplayMode,
  NumberLineOperation,
  NumberLineSet,
  TikzNumberLineProblem,
  TikzSceneState,
} from '../types/tikz';
import {
  computeOperation,
  createNumberLineProblem,
  defaultResultName,
  formatIntervalsPlain,
  NUMBER_LINE_ARROW_OPTIONS,
  operationLabelPlain,
  parseIntervalNotation,
  recomputeNumberLineProblem,
  suggestAxisRange,
} from '../utils/numberLines';
import { usePanelDrag } from '../utils/usePanelDrag';
import { round2 } from '../utils/geometry';

interface NumberLinePanelProps {
  state: TikzSceneState;
  onChangeState: (next: TikzSceneState, recordHistory?: boolean) => void;
  onClose: () => void;
  editingId?: string | null;
  onChangeEditingId?: (id: string | null) => void;
}

const OPS: { value: NumberLineOperation; label: string; title?: string }[] = [
  { value: 'single', label: 'Một tập (A)', title: 'Biểu diễn một tập hợp A' },
  { value: 'intersection', label: 'Giao (A ∩ B)', title: 'Các phần tử thuộc cả A và B' },
  { value: 'union', label: 'Hợp (A ∪ B)', title: 'Các phần tử thuộc A hoặc B' },
  { value: 'difference', label: 'A \\ B', title: 'Tập A bỏ các phần tử của B' },
  { value: 'difference_ba', label: 'B \\ A', title: 'Tập B bỏ các phần tử của A' },
  { value: 'complement', label: 'ℝ \\ A', title: 'Phần bù của A trong ℝ' },
  { value: 'complement_b', label: 'ℝ \\ B', title: 'Phần bù của B trong ℝ' },
  { value: 'sym_diff', label: 'A △ B', title: 'Hiệu đối xứng (A \\ B) ∪ (B \\ A)' },
];

const MODES: { value: NumberLineDisplayMode; label: string }[] = [
  { value: 'stacked', label: 'Xếp dọc (SGK)' },
  { value: 'merged', label: 'Một trục' },
];

const renderArrowPreview = (style: NumberLineArrowStyle) => {
  switch (style) {
    case 'stealth':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="2" y1="6" x2="21" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <polygon points="26,6 17,2 19.5,6 17,10" fill="currentColor" />
        </svg>
      );
    case 'latex':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="2" y1="6" x2="21" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 26 6 L 17 2.2 Q 19 6 17 9.8 Z" fill="currentColor" />
        </svg>
      );
    case 'triangle':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="2" y1="6" x2="20" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <polygon points="26,6 18,2 18,10" fill="currentColor" />
        </svg>
      );
    case 'to':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="2" y1="6" x2="25" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M 19 2 Q 22 4.8 25.5 6 Q 22 7.2 19 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'straight_barb':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="2" y1="6" x2="25" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <polyline points="19,2 25.5,6 19,10" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'double_stealth':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="7" y1="6" x2="21" y2="6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <polygon points="2,6 10,2.5 8,6 10,9.5" fill="currentColor" />
          <polygon points="26,6 18,2.5 20,6 18,9.5" fill="currentColor" />
        </svg>
      );
    case 'none':
      return (
        <svg viewBox="0 0 28 12" className="w-6 h-3 shrink-0">
          <line x1="3" y1="6" x2="25" y2="6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
  }
};

export const NumberLinePanel: React.FC<NumberLinePanelProps> = ({
  state,
  onChangeState,
  onClose,
  editingId = null,
  onChangeEditingId,
}) => {
  const { panelRef, dragStyle, dragHandleProps } = usePanelDrag();
  const list = state.numberLines ?? [];
  const editing = editingId ? list.find((p) => p.id === editingId) ?? null : null;

  const [setAInput, setSetAInput] = useState('[-2; 1)');
  const [setBInput, setSetBInput] = useState('(0; 3]');
  const [nameA, setNameA] = useState('A');
  const [nameB, setNameB] = useState('B');
  const [showNameA, setShowNameA] = useState(true);
  const [showNameB, setShowNameB] = useState(true);
  const [showResultName, setShowResultName] = useState(true);
  const [showSetNames, setShowSetNames] = useState(true);
  const [arrowStyle, setArrowStyle] = useState<NumberLineArrowStyle>('stealth');
  const [operation, setOperation] = useState<NumberLineOperation>('intersection');
  const [displayMode, setDisplayMode] = useState<NumberLineDisplayMode>('stacked');
  const [resultDetailMode, setResultDetailMode] = useState<'full' | 'result_only'>('full');
  const [xMinInput, setXMinInput] = useState('-5');
  const [xMaxInput, setXMaxInput] = useState('5');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [appliedNotice, setAppliedNotice] = useState(false);

  useEffect(() => {
    if (!editing) return;
    if (editing.operation === 'complement_b') {
      const b = editing.sets[0];
      if (b) {
        setNameB(b.name);
        setSetBInput(formatIntervalsPlain(b.intervals));
        setShowNameB(b.showName !== false);
      }
    } else {
      const a = editing.sets[0];
      const b = editing.sets[1];
      if (a) {
        setNameA(a.name);
        setSetAInput(formatIntervalsPlain(a.intervals));
        setShowNameA(a.showName !== false);
      }
      if (b) {
        setNameB(b.name);
        setSetBInput(formatIntervalsPlain(b.intervals));
        setShowNameB(b.showName !== false);
      }
    }
    setShowSetNames(editing.showSetNames !== false);
    setShowResultName(editing.showResultName !== false);
    setArrowStyle(editing.arrowStyle ?? 'stealth');
    setOperation(editing.operation);
    setDisplayMode(editing.displayMode);
    setResultDetailMode(editing.resultDetailMode ?? 'full');
    setXMinInput(String(editing.xMin));
    setXMaxInput(String(editing.xMax));
  }, [
    editing?.id,
    editing?.sets,
    editing?.operation,
    editing?.displayMode,
    editing?.arrowStyle,
    editing?.resultDetailMode,
    editing?.showSetNames,
    editing?.showResultName,
    editing?.xMin,
    editing?.xMax,
  ]);

  // First open with empty canvas: seed a sample A ∩ B so the user immediately sees a figure
  useEffect(() => {
    if ((state.numberLines?.length ?? 0) > 0) return;
    const sample = createNumberLineProblem({
      operation: 'intersection',
      displayMode: 'stacked',
    });
    onChangeState({ ...state, numberLines: [sample] }, true);
    onChangeEditingId?.(sample.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const preview = useMemo(() => {
    const sets: NumberLineSet[] = [];
    if (operation !== 'complement_b') {
      const aIv = parseIntervalNotation(setAInput);
      if (!aIv) return null;
      sets.push({ id: 'prev_A', name: nameA || 'A', intervals: aIv, color: '#2563eb' });
    }
    if (operation !== 'single' && operation !== 'complement') {
      const bIv = parseIntervalNotation(setBInput);
      if (!bIv) return null;
      sets.push({ id: 'prev_B', name: nameB || 'B', intervals: bIv, color: '#dc2626' });
    }
    const result = computeOperation(sets, operation);
    return {
      sets,
      result,
      resultName: defaultResultName(sets, operation),
      plain: formatIntervalsPlain(result),
    };
  }, [setAInput, setBInput, nameA, nameB, operation]);

  const showAppliedFeedback = () => {
    setAppliedNotice(true);
    window.setTimeout(() => setAppliedNotice(false), 1200);
  };

  const patchEditing = (updater: (p: TikzNumberLineProblem) => TikzNumberLineProblem) => {
    if (!editing) return;
    onChangeState(
      {
        ...state,
        numberLines: (state.numberLines ?? []).map((p) =>
          p.id === editing.id ? updater(p) : p
        ),
      },
      true
    );
  };

  const buildProblem = (
    overrideOp?: NumberLineOperation,
    overrideMode?: NumberLineDisplayMode
  ): TikzNumberLineProblem | null => {
    const op = overrideOp ?? operation;
    const mode = overrideMode ?? displayMode;
    const sets: NumberLineSet[] = [];
    if (op !== 'complement_b') {
      const aIv = parseIntervalNotation(setAInput);
      if (!aIv) {
        setErrorMsg('Tập A không hợp lệ. Ví dụ: [-2; 1), {1; 2}, (-∞; 2), [1; +∞)');
        return null;
      }
      sets.push({
        id: editing?.sets[0]?.id ?? `set_${Date.now()}_A`,
        name: nameA.trim() || 'A',
        intervals: aIv,
        color: '#2563eb',
        showName: showNameA,
      });
    }
    if (op !== 'single' && op !== 'complement') {
      const bIv = parseIntervalNotation(setBInput);
      if (!bIv) {
        setErrorMsg('Tập B không hợp lệ. Ví dụ: (0; 3], {0; 2}, [1; 5)');
        return null;
      }
      sets.push({
        id:
          (op === 'complement_b' ? editing?.sets[0]?.id : editing?.sets[1]?.id) ??
          `set_${Date.now()}_B`,
        name: nameB.trim() || 'B',
        intervals: bIv,
        color: '#dc2626',
        showName: showNameB,
      });
    }
    let xMin = Number(xMinInput);
    let xMax = Number(xMaxInput);
    if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
      const sug = suggestAxisRange(
        createNumberLineProblem({ sets, operation: op, displayMode: mode })
      );
      xMin = sug.xMin;
      xMax = sug.xMax;
      setXMinInput(String(xMin));
      setXMaxInput(String(xMax));
    }
    const problem = recomputeNumberLineProblem(
      createNumberLineProblem({
        id: editing?.id,
        sets,
        operation: op,
        displayMode: mode,
        arrowStyle,
        showSetNames,
        showResultName,
        resultDetailMode,
        originX: editing?.originX ?? 0,
        originY: editing?.originY ?? 0,
        xMin: round2(xMin),
        xMax: round2(xMax),
        resultName: defaultResultName(sets, op),
      })
    );
    return problem;
  };

  const handleApply = (forceNew = false) => {
    const problem = buildProblem();
    if (!problem) return;
    setErrorMsg(null);
    const existing = state.numberLines ?? [];
    let nextList: TikzNumberLineProblem[];
    if (!forceNew && editing) {
      nextList = existing.map((p) => (p.id === editing.id ? problem : p));
    } else {
      nextList = [...existing, { ...problem, id: `nline_${Date.now()}` }];
      onChangeEditingId?.(null);
    }
    onChangeState({ ...state, numberLines: nextList }, true);
    showAppliedFeedback();
  };

  const handleDelete = (id: string) => {
    onChangeState(
      { ...state, numberLines: (state.numberLines ?? []).filter((p) => p.id !== id) },
      true
    );
    if (editingId === id) onChangeEditingId?.(null);
  };

  const needsA = operation !== 'complement_b';
  const needsB = operation !== 'single' && operation !== 'complement';

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 z-40 w-[360px] max-h-[min(92vh,640px)] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl"
    >
      <div
        {...dragHandleProps}
        className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50 rounded-t-xl shrink-0 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-sm font-semibold text-slate-800 truncate">
            Trục số & Tập hợp
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate-500 hover:bg-slate-200 hover:text-slate-800 cursor-pointer"
          aria-label="Đóng"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 flex flex-col gap-3">
        {/* Operation */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Phép toán</span>
          <div className="grid grid-cols-4 gap-1">
            {OPS.map((op) => (
              <button
                key={op.value}
                type="button"
                title={op.title}
                onClick={() => {
                  setOperation(op.value);
                  if (editing) {
                    const updated = buildProblem(op.value, displayMode);
                    if (updated) {
                      setErrorMsg(null);
                      patchEditing(() => updated);
                    }
                  }
                }}
                className={`px-1.5 py-1 text-[10.5px] font-medium rounded-md border transition-colors truncate cursor-pointer ${
                  operation === op.value
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {op.label}
              </button>
            ))}
          </div>
        </div>

        {/* Display mode & set name visibility */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-600">Kiểu hiển thị</span>
            {(() => {
              const anyNameVisible =
                showSetNames &&
                ((needsA && showNameA) ||
                  (needsB && showNameB) ||
                  (operation !== 'single' && showResultName));
              return (
                <button
                  type="button"
                  onClick={() => {
                    if (anyNameVisible) {
                      setShowSetNames(false);
                      patchEditing((p) => ({ ...p, showSetNames: false }));
                    } else {
                      setShowSetNames(true);
                      setShowNameA(true);
                      setShowNameB(true);
                      setShowResultName(true);
                      patchEditing((p) => ({
                        ...p,
                        showSetNames: true,
                        showResultName: true,
                        sets: p.sets.map((s) => ({ ...s, showName: true })),
                      }));
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border transition-colors cursor-pointer ${
                    anyNameVisible
                      ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                      : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                  }`}
                  title={
                    anyNameVisible
                      ? 'Ẩn tất cả tên tập trên trục số'
                      : 'Hiện tên tập trên trục số'
                  }
                >
                  {anyNameVisible ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3" />
                  )}
                  <span>{anyNameVisible ? 'Hiện tên tập' : 'Ẩn tên tập'}</span>
                </button>
              );
            })()}
          </div>
          <div className="flex gap-1">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => {
                  setDisplayMode(m.value);
                  if (editing) {
                    const updated = buildProblem(operation, m.value);
                    if (updated) {
                      setErrorMsg(null);
                      patchEditing(() => updated);
                    }
                  }
                }}
                className={`flex-1 px-2 py-1 text-[11px] rounded-md border cursor-pointer ${
                  displayMode === m.value
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          {operation !== 'single' && (
            <div className="flex items-center gap-1 mt-1">
              <span className="text-[10.5px] font-medium text-slate-500 mr-1 shrink-0">
                Kết quả:
              </span>
              <button
                type="button"
                title="Chỉ hiển thị phần tử thuộc kết quả, phần tử không liên quan ẩn đi"
                onClick={() => {
                  setResultDetailMode('result_only');
                  patchEditing((p) => ({ ...p, resultDetailMode: 'result_only' }));
                }}
                className={`flex-1 px-2 py-1 text-[11px] rounded-md border cursor-pointer transition-colors ${
                  resultDetailMode === 'result_only'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Kết quả
              </button>
              <button
                type="button"
                title="Hiển thị đầy đủ phần tử kèm ngoặc tương ứng, kể cả phần bị gạch"
                onClick={() => {
                  setResultDetailMode('full');
                  patchEditing((p) => ({ ...p, resultDetailMode: 'full' }));
                }}
                className={`flex-1 px-2 py-1 text-[11px] rounded-md border cursor-pointer transition-colors ${
                  resultDetailMode === 'full'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                Hiện đầy đủ
              </button>
            </div>
          )}
        </div>

        {/* Arrow style */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Kiểu mũi tên</span>
          <div className="grid grid-cols-4 gap-1">
            {NUMBER_LINE_ARROW_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setArrowStyle(opt.value);
                  patchEditing((p) => ({ ...p, arrowStyle: opt.value }));
                }}
                title={opt.label}
                className={`flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 text-[10px] rounded-md border transition-colors cursor-pointer ${
                  arrowStyle === opt.value
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {renderArrowPreview(opt.value)}
                <span className="truncate max-w-full leading-tight">{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Set A */}
        {needsA && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-600">Tập</span>
                <input
                  value={nameA}
                  onChange={(e) => setNameA(e.target.value)}
                  className="w-12 px-1.5 py-0.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !(showSetNames && showNameA);
                  setShowSetNames(true);
                  setShowNameA(next);
                  patchEditing((p) => ({
                    ...p,
                    showSetNames: true,
                    sets: p.sets.map((s, idx) =>
                      idx === 0 ? { ...s, showName: next } : s
                    ),
                  }));
                }}
                title={showSetNames && showNameA ? 'Ẩn tên tập này' : 'Hiện tên tập này'}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer ${
                  showSetNames && showNameA
                    ? 'text-blue-700 bg-blue-50 border-blue-200'
                    : 'text-slate-500 bg-slate-50 border-slate-200'
                }`}
              >
                {showSetNames && showNameA ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <EyeOff className="w-3 h-3" />
                )}
                <span>{showSetNames && showNameA ? 'Hiện tên' : 'Ẩn tên'}</span>
              </button>
            </div>
            <input
              value={setAInput}
              onChange={(e) => setSetAInput(e.target.value)}
              placeholder="[-2; 1) hoặc {1; 2} hoặc [-2; 3] \ {0}"
              className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </div>
        )}

        {/* Set B */}
        {needsB && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-600">Tập</span>
                <input
                  value={nameB}
                  onChange={(e) => setNameB(e.target.value)}
                  className="w-12 px-1.5 py-0.5 text-xs font-mono border border-slate-300 rounded"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !(showSetNames && showNameB);
                  const bIdx = operation === 'complement_b' ? 0 : 1;
                  setShowSetNames(true);
                  setShowNameB(next);
                  patchEditing((p) => ({
                    ...p,
                    showSetNames: true,
                    sets: p.sets.map((s, idx) =>
                      idx === bIdx ? { ...s, showName: next } : s
                    ),
                  }));
                }}
                title={showSetNames && showNameB ? 'Ẩn tên tập này' : 'Hiện tên tập này'}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10.5px] rounded border transition-colors cursor-pointer ${
                  showSetNames && showNameB
                    ? 'text-blue-700 bg-blue-50 border-blue-200'
                    : 'text-slate-500 bg-slate-50 border-slate-200'
                }`}
              >
                {showSetNames && showNameB ? (
                  <Eye className="w-3 h-3" />
                ) : (
                  <EyeOff className="w-3 h-3" />
                )}
                <span>{showSetNames && showNameB ? 'Hiện tên' : 'Ẩn tên'}</span>
              </button>
            </div>
            <input
              value={setBInput}
              onChange={(e) => setSetBInput(e.target.value)}
              placeholder="(0; 3] hoặc {0; 1; 2}"
              className="w-full px-2 py-1.5 text-xs font-mono border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
          </div>
        )}

        {/* Axis range */}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-600">Khoảng hiển thị trục</span>
          <div className="flex items-center gap-1">
            <input
              value={xMinInput}
              onChange={(e) => setXMinInput(e.target.value)}
              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
            />
            <span className="text-slate-400 text-xs">→</span>
            <input
              value={xMaxInput}
              onChange={(e) => setXMaxInput(e.target.value)}
              className="w-full px-2 py-1 text-xs font-mono border border-slate-300 rounded"
            />
          </div>
        </div>

        {/* Preview result */}
        {preview && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-emerald-800 font-medium">
                Kết quả {preview.resultName}
              </div>
              {operation !== 'single' && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !(showSetNames && showResultName);
                    setShowSetNames(true);
                    setShowResultName(next);
                    patchEditing((p) => ({
                      ...p,
                      showSetNames: true,
                      showResultName: next,
                    }));
                  }}
                  title={showSetNames && showResultName ? 'Ẩn tên kết quả' : 'Hiện tên kết quả'}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] rounded border transition-colors cursor-pointer ${
                    showSetNames && showResultName
                      ? 'text-emerald-800 bg-emerald-100/80 border-emerald-300'
                      : 'text-slate-500 bg-white border-slate-200'
                  }`}
                >
                  {showSetNames && showResultName ? (
                    <Eye className="w-3 h-3" />
                  ) : (
                    <EyeOff className="w-3 h-3" />
                  )}
                  <span>{showSetNames && showResultName ? 'Hiện tên' : 'Ẩn tên'}</span>
                </button>
              )}
            </div>
            <div className="text-sm font-mono text-emerald-900 mt-0.5">{preview.plain}</div>
          </div>
        )}

        {errorMsg && (
          <div className="text-[11px] text-red-600 bg-red-50 border border-red-200 rounded-md px-2 py-1.5">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleApply(false)}
            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
          >
            {appliedNotice ? <Check className="w-3.5 h-3.5" /> : null}
            {editing ? 'Cập nhật' : 'Vẽ lên canvas'}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => handleApply(true)}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Thêm mới
            </button>
          )}
        </div>

        {/* Existing problems */}
        {list.length > 0 && (
          <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-medium text-slate-600">Đã có trên hình</span>
            {list.map((p) => (
              <div
                key={p.id}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-md border text-[11px] ${
                  editingId === p.id ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white'
                }`}
              >
                <button
                  type="button"
                  className="flex-1 text-left truncate cursor-pointer"
                  onClick={() => onChangeEditingId?.(p.id)}
                >
                  <span className="font-medium text-slate-800">
                    {p.resultName || operationLabelPlain(p.operation)}
                  </span>
                  <span className="text-slate-500 ml-1">
                    {formatIntervalsPlain(p.resultIntervals ?? [])}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(p.id)}
                  className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                  aria-label="Xóa"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-[10px] text-slate-500 leading-snug">
          Hỗ trợ khoảng <code className="font-mono">[-2; 1)</code>, <code className="font-mono">(-∞; 2)</code>,{' '}
          tập liệt kê <code className="font-mono">{'{1; 2; 3}'}</code>, hợp <code className="font-mono">∪</code> và hiệu <code className="font-mono">\</code>.
        </p>
      </div>
    </div>
  );
};
