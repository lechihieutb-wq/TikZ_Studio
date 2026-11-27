import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, GripHorizontal, Shapes, X } from 'lucide-react';
import { DrawingTool } from '../types/tikz';
import {
  isQuadTool,
  isTriangleTool,
  QUAD_SHAPE_OPTIONS,
  QuadToolId,
  TRIANGLE_SHAPE_OPTIONS,
  TriangleToolId,
} from '../utils/basicShapes';
import { usePanelDrag } from '../utils/usePanelDrag';

interface Panel2DProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  onClose: () => void;
}

const renderTriMiniIcon = (kind: TriangleToolId) => {
  switch (kind) {
    case 'tri_right':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="4,4 4,16 16.5,16" fill="currentColor" fillOpacity="0.1" />
          <polyline points="4,12.5 7.5,12.5 7.5,16" strokeWidth="1.25" />
        </svg>
      );
    case 'tri_isosceles':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="10,3 4.5,16.5 15.5,16.5" fill="currentColor" fillOpacity="0.1" />
          <line x1="6.4" y1="9.2" x2="8.4" y2="10.1" strokeWidth="1.25" />
          <line x1="13.6" y1="9.2" x2="11.6" y2="10.1" strokeWidth="1.25" />
        </svg>
      );
    case 'tri_equilateral':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="10,3.8 3.5,15.5 16.5,15.5" fill="currentColor" fillOpacity="0.12" />
          <circle cx="10" cy="11.3" r="1.3" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="7.5,3.5 3,16 17,14.5" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
  }
};

const renderQuadMiniIcon = (kind: QuadToolId) => {
  switch (kind) {
    case 'quad_parallelogram':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="6,5 17,5 14,15 3,15" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
    case 'quad_square':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="12" height="12" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
    case 'quad_rectangle':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <rect x="2.5" y="5.5" width="15" height="9" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
    case 'quad_trapezoid':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="5,5.5 13,5.5 17,15 3,15" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
    case 'quad_isosceles_trapezoid':
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="6.2,5.5 13.8,5.5 17,15 3,15" fill="currentColor" fillOpacity="0.1" />
          <line x1="3.8" y1="9.8" x2="5.8" y2="10.4" strokeWidth="1.2" />
          <line x1="16.2" y1="9.8" x2="14.2" y2="10.4" strokeWidth="1.2" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <polygon points="5,4.5 15.5,6.5 17,15.5 3.5,14" fill="currentColor" fillOpacity="0.1" />
        </svg>
      );
  }
};

export const Panel2D: React.FC<Panel2DProps> = ({
  activeTool,
  onSelectTool,
  onClose,
}) => {
  const { panelRef, dragStyle, dragHandleProps, resetPosition } = usePanelDrag();
  const [openList, setOpenList] = useState<'triangle' | 'quad' | null>(null);
  const [lastTri, setLastTri] = useState<TriangleToolId>('tri_general');
  const [lastQuad, setLastQuad] = useState<QuadToolId>('quad_general');

  const triDropdownRef = useRef<HTMLDivElement | null>(null);
  const quadDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isTriangleTool(activeTool)) setLastTri(activeTool);
    if (isQuadTool(activeTool)) setLastQuad(activeTool);
  }, [activeTool]);

  useEffect(() => {
    if (!openList) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triDropdownRef.current?.contains(target) ||
        quadDropdownRef.current?.contains(target)
      ) {
        return;
      }
      setOpenList(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenList(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openList]);

  const currentTri =
    TRIANGLE_SHAPE_OPTIONS.find((o) => o.id === (isTriangleTool(activeTool) ? activeTool : lastTri)) ??
    TRIANGLE_SHAPE_OPTIONS[0];
  const currentQuad =
    QUAD_SHAPE_OPTIONS.find((o) => o.id === (isQuadTool(activeTool) ? activeTool : lastQuad)) ??
    QUAD_SHAPE_OPTIONS[0];

  const isTriActive = isTriangleTool(activeTool);
  const isQuadActive = isQuadTool(activeTool);

  return (
    <div
      ref={panelRef}
      style={dragStyle}
      className="absolute top-3 left-3 z-20 w-[276px] bg-white/95 backdrop-blur-sm border border-slate-200 rounded-xl shadow-lg p-3 flex flex-col gap-2.5 text-slate-800"
    >
      <div
        {...dragHandleProps}
        onDoubleClick={resetPosition}
        title="Kéo để di chuyển bảng (nhấp đúp để đặt lại vị trí)"
        className="flex items-center justify-between gap-2 cursor-move select-none"
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <Shapes className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-slate-900">
            2D Phẳng · Hình cơ bản
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Thu gọn bảng hình cơ bản 2D"
          aria-label="Thu gọn bảng hình cơ bản 2D"
          className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tam giác dropdown list */}
      <div ref={triDropdownRef} className="relative flex flex-col gap-1">
        <span className="text-[11px] font-medium text-slate-600">Tam giác</span>
        <button
          type="button"
          onClick={() => setOpenList((v) => (v === 'triangle' ? null : 'triangle'))}
          aria-expanded={openList === 'triangle'}
          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
            isTriActive
              ? 'bg-blue-50 border-blue-400 text-blue-700 font-semibold'
              : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100 font-medium'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className={isTriActive ? 'text-blue-600' : 'text-slate-600'}>
              {renderTriMiniIcon(currentTri.id)}
            </span>
            <span className="truncate">{currentTri.label}</span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${
              openList === 'triangle' ? 'rotate-180 text-blue-600' : 'text-slate-500'
            }`}
          />
        </button>

        {openList === 'triangle' && (
          <div
            role="menu"
            aria-label="Danh sách Tam giác"
            className="absolute top-full left-0 right-0 mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-xl p-1 flex flex-col gap-0.5"
          >
            {TRIANGLE_SHAPE_OPTIONS.map((opt) => {
              const selected = activeTool === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLastTri(opt.id);
                    onSelectTool(opt.id);
                    setOpenList(null);
                  }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-blue-50 text-blue-700 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className={selected ? 'text-blue-600' : 'text-slate-600'}>
                    {renderTriMiniIcon(opt.id)}
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tứ giác dropdown list */}
      <div ref={quadDropdownRef} className="relative flex flex-col gap-1">
        <span className="text-[11px] font-medium text-slate-600">Tứ giác</span>
        <button
          type="button"
          onClick={() => setOpenList((v) => (v === 'quad' ? null : 'quad'))}
          aria-expanded={openList === 'quad'}
          className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-xs transition-colors cursor-pointer ${
            isQuadActive
              ? 'bg-blue-50 border-blue-400 text-blue-700 font-semibold'
              : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100 font-medium'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <span className={isQuadActive ? 'text-blue-600' : 'text-slate-600'}>
              {renderQuadMiniIcon(currentQuad.id)}
            </span>
            <span className="truncate">{currentQuad.label}</span>
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform ${
              openList === 'quad' ? 'rotate-180 text-blue-600' : 'text-slate-500'
            }`}
          />
        </button>

        {openList === 'quad' && (
          <div
            role="menu"
            aria-label="Danh sách Tứ giác"
            className="absolute top-full left-0 right-0 mt-1 z-30 bg-white border border-slate-200 rounded-lg shadow-xl p-1 flex flex-col gap-0.5"
          >
            {QUAD_SHAPE_OPTIONS.map((opt) => {
              const selected = activeTool === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setLastQuad(opt.id);
                    onSelectTool(opt.id);
                    setOpenList(null);
                  }}
                  className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-xs transition-colors cursor-pointer ${
                    selected
                      ? 'bg-blue-50 text-blue-700 font-semibold'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className={selected ? 'text-blue-600' : 'text-slate-600'}>
                    {renderQuadMiniIcon(opt.id)}
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <p className="text-[10.5px] leading-snug text-slate-500 pt-1 border-t border-slate-100">
        Chọn loại hình trong danh sách rồi nhấp trực tiếp lên vùng vẽ để dựng hình chính xác.
      </p>
    </div>
  );
};
