import React from 'react';
import { Check, GripHorizontal, RotateCcw, RotateCw, X } from 'lucide-react';
import { TikzSceneState } from '../types/tikz';
import { round2 } from '../utils/geometry';
import { usePanelDrag } from '../utils/usePanelDrag';

interface TransformPanelProps {
  state: TikzSceneState;
  angleDeg: number;
  translateX: number;
  translateY: number;
  mode: 'bake' | 'scope';
  onChangeMode: (mode: 'bake' | 'scope') => void;
  onChangeAngle: (deg: number) => void;
  onChangeTranslate: (dx: number, dy: number) => void;
  onCommitBake: () => void;
  onResetTransform: () => void;
  onClose: () => void;
}

export const TransformPanel: React.FC<TransformPanelProps> = ({
  state,
  angleDeg,
  translateX,
  translateY,
  mode,
  onChangeMode,
  onChangeAngle,
  onChangeTranslate,
  onCommitBake,
  onResetTransform,
  onClose,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();

  if (state.points.length === 0) {
    return (
      <div
        ref={panelRef}
        style={dragStyle}
        {...dragHandleProps}
        className="absolute top-3 left-3 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-md px-3.5 py-2.5 text-xs text-slate-600 z-20 flex items-center gap-2 cursor-move select-none"
      >
        <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        <span>Chưa có điểm nào trên bảng vẽ để xoay hoặc tịnh tiến.</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tắt bảng xoay"
          className="p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 w-76 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-3.5 z-20 flex flex-col gap-3"
    >
      <div
        {...dragHandleProps}
        onDoubleClick={resetPosition}
        title="Kéo để di chuyển bảng (nhấp đúp để đặt lại vị trí)"
        className="flex items-center justify-between cursor-move select-none"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <RotateCw className="w-3.5 h-3.5 text-blue-600" />
          <span>Xoay & Tịnh tiến hình</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onResetTransform}
            title="Đặt lại về 0°"
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-900 px-1.5 py-0.5 rounded hover:bg-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Đặt lại</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Tắt bảng xoay & tịnh tiến"
            aria-label="Tắt bảng xoay & tịnh tiến"
            className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Switch: Direct Coordinate Update vs Scope */}
      <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg text-[11px]">
        <button
          type="button"
          onClick={() => onChangeMode('bake')}
          className={`px-2 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'bake'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Tính lại tọa độ
        </button>
        <button
          type="button"
          onClick={() => onChangeMode('scope')}
          className={`px-2 py-1.5 rounded-md font-medium transition-colors cursor-pointer ${
            mode === 'scope'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Bọc [rotate=...]
        </button>
      </div>

      {/* Angle Slider */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-600 font-medium">Góc xoay quanh tâm</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min="0"
              max="360"
              step="1"
              value={round2(angleDeg)}
              onChange={(e) => {
                const v = parseFloat(e.target.value);
                if (!Number.isNaN(v)) onChangeAngle(((v % 360) + 360) % 360);
              }}
              className="w-14 px-1.5 py-0.5 text-right text-xs font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
            />
            <span className="text-slate-500">°</span>
          </div>
        </div>
        <input
          type="range"
          min="0"
          max="360"
          step="1"
          value={((angleDeg % 360) + 360) % 360}
          onChange={(e) => onChangeAngle(parseFloat(e.target.value))}
          className="w-full accent-blue-600 cursor-pointer"
        />
      </div>

      {/* Translate Inputs */}
      <div className="grid grid-cols-2 gap-2">
        <label className="flex items-center justify-between gap-1.5 px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs">
          <span className="text-slate-500 font-mono">Δx</span>
          <input
            type="number"
            step="0.25"
            value={round2(translateX)}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) onChangeTranslate(round2(v), translateY);
            }}
            className="w-16 text-right font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
          />
        </label>
        <label className="flex items-center justify-between gap-1.5 px-2 py-1 bg-slate-50 border border-slate-200 rounded-md text-xs">
          <span className="text-slate-500 font-mono">Δy</span>
          <input
            type="number"
            step="0.25"
            value={round2(translateY)}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) onChangeTranslate(translateX, round2(v));
            }}
            className="w-16 text-right font-mono tabular-nums text-slate-900 bg-transparent focus:outline-none"
          />
        </label>
      </div>

      <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={onCommitBake}
          title={
            mode === 'bake'
              ? 'Khóa tọa độ mới và lưu vào lịch sử'
              : 'Áp dụng xoay & tịnh tiến'
          }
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
  );
};
