import React, { useState } from 'react';
import { Box, Check, GripHorizontal, RotateCcw, X } from 'lucide-react';
import { Tikz3DScene } from '../types/tikz';
import { usePanelDrag } from '../utils/usePanelDrag';

export type SolidPreset3DKey = 'pyramid' | 'tetra' | 'box' | 'prism';

interface Panel3DProps {
  scene3D: Tikz3DScene;
  placeZ: number;
  onChangePlaceZ: (z: number) => void;
  onOrbitChange: (yawDeg: number, pitchDeg: number, recordHistory?: boolean) => void;
  onResetOrbit: () => void;
  onSpawnPreset: (key: SolidPreset3DKey) => void;
  onClose: () => void;
}

export const Panel3D: React.FC<Panel3DProps> = ({
  scene3D,
  placeZ,
  onChangePlaceZ,
  onOrbitChange,
  onResetOrbit,
  onSpawnPreset,
  onClose,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();
  const [appliedNotice, setAppliedNotice] = useState<boolean>(false);

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 z-20 w-72 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-3 flex flex-col gap-2.5 text-slate-800"
    >
      <div
        {...dragHandleProps}
        onDoubleClick={resetPosition}
        title="Kéo để di chuyển bảng (nhấp đúp để đặt lại vị trí)"
        className="flex items-center justify-between gap-2 cursor-move select-none"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <Box className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-slate-900">
            Không gian 3D
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onResetOrbit}
            title="Đặt lại góc xoay mặc định"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Đặt lại góc</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Tắt bảng điều khiển 3D"
            aria-label="Tắt bảng điều khiển 3D"
            className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Quick 3D Solid Templates */}
      <div className="grid grid-cols-2 gap-1.5">
        {(
          [
            { key: 'pyramid', label: 'Chóp S.ABCD' },
            { key: 'tetra', label: 'Chóp S.ABC' },
            { key: 'box', label: 'Hình hộp' },
            { key: 'prism', label: 'Lăng trụ' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onSpawnPreset(item.key)}
            className="px-2 py-1.5 text-[11px] font-medium text-slate-700 bg-slate-50 hover:bg-blue-50 hover:text-blue-700 border border-slate-200 hover:border-blue-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Yaw & Pitch Orbit Sliders */}
      <div className="flex flex-col gap-2 pt-1 border-t border-slate-100">
        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-600">Xoay ngang (Yaw)</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {Math.round(scene3D.yawDeg)}°
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="360"
            step="1"
            value={Math.round(((scene3D.yawDeg % 360) + 360) % 360)}
            onChange={(e) => {
              const yaw = parseFloat(e.target.value);
              onOrbitChange(yaw, scene3D.pitchDeg, false);
            }}
            onMouseUp={(e) => {
              const yaw = parseFloat((e.target as HTMLInputElement).value);
              onOrbitChange(yaw, scene3D.pitchDeg, true);
            }}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </label>

        <label className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-600">Nghiêng (Pitch)</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {Math.round(scene3D.pitchDeg)}°
            </span>
          </div>
          <input
            type="range"
            min="-85"
            max="85"
            step="1"
            value={Math.round(scene3D.pitchDeg)}
            onChange={(e) => {
              const pitch = parseFloat(e.target.value);
              onOrbitChange(scene3D.yawDeg, pitch, false);
            }}
            onMouseUp={(e) => {
              const pitch = parseFloat((e.target as HTMLInputElement).value);
              onOrbitChange(scene3D.yawDeg, pitch, true);
            }}
            className="w-full accent-blue-600 cursor-pointer"
          />
        </label>
      </div>

      {/* Placement Z Height for drawing points in 3D */}
      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100">
        <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap">
          Cao độ Z đặt điểm
        </span>
        <div className="flex items-center gap-1">
          {[0, 2, 3.5].map((zVal) => (
            <button
              key={zVal}
              type="button"
              onClick={() => onChangePlaceZ(zVal)}
              className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                Math.abs(placeZ - zVal) < 0.01
                  ? 'bg-blue-600 text-white border-blue-600 font-semibold'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {zVal}
            </button>
          ))}
          <input
            type="number"
            step="0.5"
            value={placeZ}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              if (!Number.isNaN(v)) onChangePlaceZ(v);
            }}
            className="w-12 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-300 rounded focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      <p className="text-[10.5px] leading-snug text-slate-500">
        Kéo vùng trống để xoay 3D (nét đứt tự động cập nhật). Nhấp chuột trái hoặc chuột phải vào đỉnh, cạnh để chỉnh sửa.
      </p>

      <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-emerald-600 min-h-4">
          {appliedNotice ? 'Đã lưu' : ''}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onOrbitChange(scene3D.yawDeg, scene3D.pitchDeg, true);
              setAppliedNotice(true);
              setTimeout(() => setAppliedNotice(false), 1400);
            }}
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
