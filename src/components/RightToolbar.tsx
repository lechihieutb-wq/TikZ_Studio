import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Circle,
  Compass,
  Grid,
  Hand,
  Hexagon,
  LineChart,
  Minus,
  MoreHorizontal,
  MousePointer2,
  MoveUpRight,
  PlusCircle,
  RotateCw,
  Ruler,
  Triangle,
  Type as TypeIcon,
} from 'lucide-react';
import { DrawingTool } from '../types/tikz';
import {
  isQuadTool,
  isTriangleTool,
  QUAD_SHAPE_OPTIONS,
  QuadToolId,
  TRIANGLE_SHAPE_OPTIONS,
  TriangleToolId,
} from '../utils/basicShapes';

interface RightToolbarProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  showGrid: boolean;
  onToggleGrid: () => void;
  showAxes: boolean;
  onToggleAxes: () => void;
  snapStep: number;
  onCycleSnap: () => void;
  is3DMode: boolean;
  onToggle3DMode: () => void;
}

interface ToolDef {
  id: DrawingTool;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}

const PointOnObjectIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="3" y1="16" x2="17" y2="4" />
    <circle cx="10" cy="10" r="2.7" fill="#0284c7" stroke="#ffffff" strokeWidth="1.1" />
  </svg>
);

const MidpointIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="3.5" y1="16.5" x2="16.5" y2="3.5" />
    <circle cx="3.5" cy="16.5" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="16.5" cy="3.5" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="10" cy="10" r="2.4" fill="#ef4444" stroke="currentColor" strokeWidth="1.2" />
  </svg>
);

const IntersectIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="3" y1="16" x2="17" y2="4" />
    <line x1="4" y1="4" x2="16" y2="16" />
    <circle cx="10" cy="10" r="2.4" fill="#ef4444" stroke="currentColor" strokeWidth="1.2" />
  </svg>
);

const LineInfIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="2.5" y1="17.5" x2="17.5" y2="2.5" />
    <circle cx="6.5" cy="13.5" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="13.5" cy="6.5" r="1.8" fill="currentColor" stroke="none" />
  </svg>
);

const RayIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="4.5" y1="15.5" x2="17.5" y2="2.5" />
    <circle cx="4.5" cy="15.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="12" cy="8" r="1.8" fill="currentColor" stroke="none" />
  </svg>
);

const PerpendicularIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="2.5" y1="15.5" x2="17.5" y2="15.5" />
    <line x1="10" y1="3" x2="10" y2="15.5" />
    <polyline points="10,11.5 14,11.5 14,15.5" strokeWidth="1.3" />
    <circle cx="10" cy="5" r="1.7" fill="currentColor" stroke="none" />
  </svg>
);

const ParallelIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="3" y1="12.5" x2="14.5" y2="3" />
    <line x1="5.5" y1="17" x2="17" y2="7.5" />
    <circle cx="11.2" cy="12.2" r="1.7" fill="currentColor" stroke="none" />
  </svg>
);

const PerpBisectorIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <line x1="3" y1="14.5" x2="17" y2="14.5" />
    <line x1="10" y1="2.5" x2="10" y2="17.5" strokeDasharray="2.5 2" />
    <circle cx="3" cy="14.5" r="1.6" fill="currentColor" stroke="none" />
    <circle cx="17" cy="14.5" r="1.6" fill="currentColor" stroke="none" />
  </svg>
);

const AngleBisectorIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <polyline points="16.5,4.5 4,15 17,15" />
    <line x1="4" y1="15" x2="17" y2="9.5" strokeDasharray="2.5 2" />
    <path d="M 8.5 11.2 A 5.5 5.5 0 0 1 9.5 15" strokeWidth="1.3" />
  </svg>
);

const TangentIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <circle cx="8" cy="11.5" r="5" />
    <line x1="10" y1="2.5" x2="17.5" y2="14.5" />
    <circle cx="12.2" cy="8.5" r="1.7" fill="currentColor" stroke="none" />
  </svg>
);

const ReflectIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
    <line x1="10" y1="2.5" x2="10" y2="17.5" strokeDasharray="2.5 2" />
    <circle cx="4.5" cy="10" r="2" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="10" r="2" strokeWidth="1.6" />
  </svg>
);

const TranslateIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="4.5" cy="14.5" r="2" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="5.5" r="2" strokeWidth="1.6" />
    <line x1="6.3" y1="13" x2="13.5" y2="7.1" stroke="#2563eb" />
    <polyline points="10.2,6.8 13.7,6.9 12.8,10.2" stroke="#2563eb" />
  </svg>
);

const DilateIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="3.5" cy="16" r="1.6" fill="currentColor" stroke="none" />
    <line x1="3.5" y1="16" x2="17" y2="12.5" strokeDasharray="2 2" strokeWidth="1.2" />
    <line x1="3.5" y1="16" x2="12.5" y2="3.5" strokeDasharray="2 2" strokeWidth="1.2" />
    <polygon points="8.5,14.7 10.6,10.6 6.8,11.5" fill="currentColor" fillOpacity="0.25" />
    <polygon points="13.2,13.5 16.5,6.8 10.6,8.2" stroke="#2563eb" />
  </svg>
);

const RotateIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9.5" cy="15" r="1.7" fill="currentColor" stroke="none" />
    <circle cx="15.5" cy="12.5" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="6.5" cy="5.5" r="1.8" strokeWidth="1.6" />
    <path d="M 15.2 10.2 A 7.2 7.2 0 0 0 8.5 5.6" stroke="#2563eb" />
    <polyline points="11.2,4.2 8.2,5.6 10.4,7.8" stroke="#2563eb" />
  </svg>
);

const AngleMarkIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
    <polyline points="15.5,4.5 4.5,15.5 16.5,15.5" />
    <path d="M 9.5 10.5 A 6.5 6.5 0 0 1 11 15.5" strokeWidth="1.5" />
  </svg>
);

const OxyAxesIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <line x1="2.5" y1="12.5" x2="17.5" y2="12.5" />
    <polyline points="15.2,10.5 17.5,12.5 15.2,14.5" />
    <line x1="7.5" y1="17.5" x2="7.5" y2="2.5" />
    <polyline points="5.5,4.8 7.5,2.5 9.5,4.8" />
    <line x1="12" y1="11.2" x2="12" y2="13.8" />
    <line x1="6.2" y1="8" x2="8.8" y2="8" />
    <circle cx="7.5" cy="12.5" r="1.4" fill="currentColor" stroke="none" />
  </svg>
);

const PlotPointPerpIcon = () => (
  <svg viewBox="0 0 20 20" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <line x1="2.5" y1="16" x2="17.5" y2="16" />
    <line x1="4.5" y1="17.5" x2="4.5" y2="2.5" />
    <path d="M 5.5 14 Q 10.5 13 16 4" stroke="#2563eb" strokeWidth="1.6" />
    <line x1="12.2" y1="9.2" x2="12.2" y2="16" strokeDasharray="2 2" strokeWidth="1.3" />
    <line x1="4.5" y1="9.2" x2="12.2" y2="9.2" strokeDasharray="2 2" strokeWidth="1.3" />
    <circle cx="12.2" cy="9.2" r="2.2" fill="#0284c7" stroke="#ffffff" strokeWidth="0.9" />
  </svg>
);

const renderTriangleIcon = (kind: TriangleToolId) => {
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

const renderQuadIcon = (kind: QuadToolId) => {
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

const PINNED_TOP_TOOLS: ToolDef[] = [
  { id: 'select', label: 'Chọn & Kéo điểm', shortcut: 'V', icon: <MousePointer2 className="w-4 h-4" /> },
  { id: 'pan', label: 'Di chuyển vùng nhìn', shortcut: 'H', icon: <Hand className="w-4 h-4" /> },
];

const TOOL_GROUPS: { title: string; tools: ToolDef[] }[] = [
  {
    title: 'Điểm & Chọn',
    tools: [
      { id: 'point', label: 'Điểm tự do', shortcut: 'P', icon: <PlusCircle className="w-4 h-4" /> },
      { id: 'point_on_object', label: 'Điểm thuộc đối tượng', shortcut: 'A', icon: <PointOnObjectIcon /> },
      { id: 'midpoint', label: 'Trung điểm (2 điểm / đoạn)', shortcut: 'M', icon: <MidpointIcon /> },
      { id: 'intersect', label: 'Giao điểm (2 đối tượng)', shortcut: 'I', icon: <IntersectIcon /> },
      { id: 'reflect', label: 'Đối xứng tâm / trục', icon: <ReflectIcon /> },
      { id: 'translate', label: 'Phép tịnh tiến (theo véc-tơ)', icon: <TranslateIcon /> },
      { id: 'dilate', label: 'Phép vị tự (tâm & tỉ số k)', icon: <DilateIcon /> },
      { id: 'rotate', label: 'Phép quay (tâm & góc α)', icon: <RotateIcon /> },
    ],
  },
  {
    title: 'Đường & Hình',
    tools: [
      { id: 'segment_solid', label: 'Đoạn thẳng nét liền', shortcut: 'L', icon: <Minus className="w-4 h-4 -rotate-45" /> },
      { id: 'segment_dashed', label: 'Đoạn thẳng nét đứt', shortcut: 'D', icon: <MoreHorizontal className="w-4 h-4 -rotate-45" /> },
      { id: 'line', label: 'Đường thẳng qua 2 điểm', icon: <LineInfIcon /> },
      { id: 'ray', label: 'Tia (gốc & hướng)', icon: <RayIcon /> },
      { id: 'vector', label: 'Véc-tơ có hướng', icon: <MoveUpRight className="w-4 h-4" /> },
      { id: 'circle', label: 'Đường tròn (tâm & điểm)', shortcut: 'C', icon: <Circle className="w-4 h-4" /> },
      { id: 'circle_compass', label: 'Compa (tâm & bán kính R)', icon: <Compass className="w-4 h-4" /> },
      { id: 'polygon', label: 'Đa giác tô màu', shortcut: 'G', icon: <Hexagon className="w-4 h-4" /> },
      { id: 'regular_polygon', label: 'Đa giác đều (n cạnh)', icon: <Triangle className="w-4 h-4" /> },
      { id: 'plot', label: 'Vẽ đồ thị hàm số y = f(x)', shortcut: 'F', icon: <LineChart className="w-4 h-4" /> },
      { id: 'plot_point_perp', label: 'Điểm thuộc đồ thị & Chiếu vuông góc 2 trục', shortcut: 'K', icon: <PlotPointPerpIcon /> },
      { id: 'inequality', label: 'Miền nghiệm BPT hai ẩn (ax+by+c)', shortcut: 'N', icon: <Grid className="w-4 h-4" /> },
      { id: 'number_line', label: 'Trục số & Tập hợp (Giao, Hợp, Hiệu, Phần bù)', shortcut: 'L', icon: <Ruler className="w-4 h-4" /> },
      { id: 'label', label: 'Ghi nhãn / Công thức', shortcut: 'T', icon: <TypeIcon className="w-4 h-4" /> },
    ],
  },
  {
    title: 'Dựng hình GSP',
    tools: [
      { id: 'perpendicular', label: 'Đường vuông góc & Chân đường cao', icon: <PerpendicularIcon /> },
      { id: 'parallel', label: 'Đường song song', icon: <ParallelIcon /> },
      { id: 'perp_bisector', label: 'Đường trung trực', icon: <PerpBisectorIcon /> },
      { id: 'angle_bisector', label: 'Đường phân giác góc', icon: <AngleBisectorIcon /> },
      { id: 'tangent', label: 'Tiếp tuyến đường tròn', icon: <TangentIcon /> },
      { id: 'angle_mark', label: 'Đánh dấu góc / góc vuông', icon: <AngleMarkIcon /> },
      { id: 'measure', label: 'Đo độ dài / số đo góc', icon: <Ruler className="w-4 h-4" /> },
      { id: 'transform', label: 'Xoay & Tịnh tiến hình', shortcut: 'R', icon: <RotateCw className="w-4 h-4" /> },
    ],
  },
];

type OpenShapeListKind = 'triangle' | 'quad' | null;

export const RightToolbar: React.FC<RightToolbarProps> = ({
  activeTool,
  onSelectTool,
  showGrid,
  onToggleGrid,
  showAxes,
  onToggleAxes,
  snapStep,
  onCycleSnap,
  is3DMode,
  onToggle3DMode,
}) => {
  const [lastTriTool, setLastTriTool] = useState<TriangleToolId>('tri_general');
  const [lastQuadTool, setLastQuadTool] = useState<QuadToolId>('quad_general');
  const [openShapeList, setOpenShapeList] = useState<OpenShapeListKind>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number }>({ top: 120, right: 88 });

  const triBtnRef = useRef<HTMLButtonElement | null>(null);
  const quadBtnRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isTriangleTool(activeTool)) setLastTriTool(activeTool);
    if (isQuadTool(activeTool)) setLastQuadTool(activeTool);
  }, [activeTool]);

  useEffect(() => {
    if (!openShapeList) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        triBtnRef.current?.contains(target) ||
        quadBtnRef.current?.contains(target)
      ) {
        return;
      }
      setOpenShapeList(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenShapeList(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openShapeList]);

  const toggleShapePopover = (
    kind: Exclude<OpenShapeListKind, null>,
    btnEl: HTMLButtonElement | null
  ) => {
    if (openShapeList === kind) {
      setOpenShapeList(null);
      return;
    }
    if (btnEl) {
      const rect = btnEl.getBoundingClientRect();
      const estHeight = kind === 'triangle' ? 210 : 300;
      const top = Math.max(12, Math.min(window.innerHeight - estHeight, rect.top - 4));
      const right = window.innerWidth - rect.left + 8;
      setPopoverPos({ top, right });
    }
    setOpenShapeList(kind);
  };

  const currentTriOption =
    TRIANGLE_SHAPE_OPTIONS.find((o) => o.id === (isTriangleTool(activeTool) ? activeTool : lastTriTool)) ??
    TRIANGLE_SHAPE_OPTIONS[0];
  const currentQuadOption =
    QUAD_SHAPE_OPTIONS.find((o) => o.id === (isQuadTool(activeTool) ? activeTool : lastQuadTool)) ??
    QUAD_SHAPE_OPTIONS[0];

  const isTriActive = isTriangleTool(activeTool);
  const isQuadActive = isQuadTool(activeTool);

  return (
    <aside
      aria-label="Thanh công cụ vẽ nhanh GSP & GeoGebra"
      className="flex flex-col items-center py-2.5 px-1.5 bg-white border-l border-slate-200 shrink-0 select-none z-20"
    >
      {/* Fixed Top Navigation Tools (Select & Pan) */}
      <div className="grid grid-cols-2 gap-1 pb-2 border-b border-slate-200 shrink-0">
        {PINNED_TOP_TOOLS.map((tool, tIdx) => {
          const isActive = activeTool === tool.id;
          const isRightCol = tIdx % 2 === 1;
          const titleText = tool.shortcut
            ? `${tool.label} (${tool.shortcut})`
            : tool.label;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                setOpenShapeList(null);
                onSelectTool(tool.id);
              }}
              title={titleText}
              aria-label={tool.label}
              aria-pressed={isActive}
              className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
                isActive
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {tool.icon}
              <span
                className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute ${
                  isRightCol ? 'right-full mr-11' : 'right-full mr-2'
                } px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50`}
              >
                {titleText}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Drawing & Construction Tools */}
      <div className="flex-1 min-h-0 flex flex-col items-center gap-2 overflow-y-auto overflow-x-visible py-2 pr-0.5">
        {TOOL_GROUPS.map((group, gIdx) => (
          <div
            key={group.title}
            className={`grid grid-cols-2 gap-1 ${
              gIdx > 0 ? 'pt-2 border-t border-slate-200' : ''
            }`}
          >
            {group.tools.map((tool, tIdx) => {
              const isActive = activeTool === tool.id;
              const isRightCol = tIdx % 2 === 1;
              const titleText = tool.shortcut
                ? `${tool.label} (${tool.shortcut})`
                : tool.label;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setOpenShapeList(null);
                    onSelectTool(tool.id);
                  }}
                  title={titleText}
                  aria-label={tool.label}
                  aria-pressed={isActive}
                  className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {tool.icon}
                  <span
                    className={`pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute ${
                      isRightCol ? 'right-full mr-11' : 'right-full mr-2'
                    } px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50`}
                  >
                    {titleText}
                  </span>
                </button>
              );
            })}

            {/* 2D Basic Shapes Lists: Tam giác list & Tứ giác list */}
            {group.title === 'Đường & Hình' && (
              <>
                <button
                  ref={triBtnRef}
                  type="button"
                  onClick={() => toggleShapePopover('triangle', triBtnRef.current)}
                  title={`Tam giác (2D): ${currentTriOption.label}`}
                  aria-label="Danh sách Tam giác 2D"
                  aria-expanded={openShapeList === 'triangle'}
                  aria-pressed={isTriActive}
                  className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
                    isTriActive || openShapeList === 'triangle'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {renderTriangleIcon(currentTriOption.id)}
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] ${
                      isTriActive || openShapeList === 'triangle'
                        ? 'border-b-white'
                        : 'border-b-slate-500'
                    }`}
                  />
                  {openShapeList !== 'triangle' && (
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-11 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50">
                      Tam giác (2D): {currentTriOption.label} ▾
                    </span>
                  )}
                </button>

                <button
                  ref={quadBtnRef}
                  type="button"
                  onClick={() => toggleShapePopover('quad', quadBtnRef.current)}
                  title={`Tứ giác (2D): ${currentQuadOption.label}`}
                  aria-label="Danh sách Tứ giác 2D"
                  aria-expanded={openShapeList === 'quad'}
                  aria-pressed={isQuadActive}
                  className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
                    isQuadActive || openShapeList === 'quad'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {renderQuadIcon(currentQuadOption.id)}
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-1 right-1 w-0 h-0 border-l-[4px] border-l-transparent border-b-[4px] ${
                      isQuadActive || openShapeList === 'quad'
                        ? 'border-b-white'
                        : 'border-b-slate-500'
                    }`}
                  />
                  {openShapeList !== 'quad' && (
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-2 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50">
                      Tứ giác (2D): {currentQuadOption.label} ▾
                    </span>
                  )}
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      {/* Floating 2D Basic Shapes List Popover */}
      {openShapeList && (
        <div
          ref={popoverRef}
          role="menu"
          aria-label={openShapeList === 'triangle' ? 'Danh sách Tam giác 2D' : 'Danh sách Tứ giác 2D'}
          style={{ top: popoverPos.top, right: popoverPos.right }}
          className="fixed z-50 w-56 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 text-slate-800"
        >
          <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-100 mb-1">
            {openShapeList === 'triangle' ? 'Hình Tam giác (2D)' : 'Hình Tứ giác (2D)'}
          </div>
          <div className="flex flex-col gap-0.5">
            {openShapeList === 'triangle'
              ? TRIANGLE_SHAPE_OPTIONS.map((opt) => {
                  const selected = activeTool === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setLastTriTool(opt.id);
                        onSelectTool(opt.id);
                        setOpenShapeList(null);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-50 text-blue-700 font-semibold'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`shrink-0 ${
                          selected ? 'text-blue-600' : 'text-slate-600'
                        }`}
                      >
                        {renderTriangleIcon(opt.id)}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs leading-tight">{opt.label}</span>
                        <span className="text-[10px] text-slate-500 font-normal truncate">
                          {opt.description}
                        </span>
                      </div>
                    </button>
                  );
                })
              : QUAD_SHAPE_OPTIONS.map((opt) => {
                  const selected = activeTool === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setLastQuadTool(opt.id);
                        onSelectTool(opt.id);
                        setOpenShapeList(null);
                      }}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-blue-50 text-blue-700 font-semibold'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span
                        className={`shrink-0 ${
                          selected ? 'text-blue-600' : 'text-slate-600'
                        }`}
                      >
                        {renderQuadIcon(opt.id)}
                      </span>
                      <div className="flex flex-col min-w-0">
                        <span className="text-xs leading-tight">{opt.label}</span>
                        <span className="text-[10px] text-slate-500 font-normal truncate">
                          {opt.description}
                        </span>
                      </div>
                    </button>
                  );
                })}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1 pt-2 border-t border-slate-200 shrink-0">
        <button
          type="button"
          onClick={onToggleGrid}
          title={showGrid ? 'Ẩn lưới tọa độ' : 'Hiện lưới tọa độ'}
          aria-pressed={showGrid}
          className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
            showGrid
              ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
          }`}
        >
          <Grid className="w-4 h-4" />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-2 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50">
            {showGrid ? 'Lưới: Bật' : 'Lưới: Tắt'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleAxes}
          title={showAxes ? 'Tắt hệ trục tọa độ Oxy' : 'Bật hệ trục tọa độ Oxy'}
          aria-pressed={showAxes}
          className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
            showAxes
              ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-200'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
          }`}
        >
          <OxyAxesIcon />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-11 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50">
            {showAxes ? 'Hệ trục Oxy: Bật' : 'Hệ trục Oxy: Tắt'}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggle3DMode}
          title={is3DMode ? 'Tắt chế độ không gian 3D' : 'Bật chế độ không gian 3D'}
          aria-pressed={is3DMode}
          className={`group relative flex items-center justify-center w-9 h-9 rounded-lg transition-colors cursor-pointer ${
            is3DMode
              ? 'bg-blue-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Box className="w-4 h-4" />
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-2 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-medium rounded-md whitespace-nowrap shadow-md z-50">
            {is3DMode ? 'Chế độ 3D: Bật' : 'Chế độ Không gian 3D'}
          </span>
        </button>

        <button
          type="button"
          onClick={onCycleSnap}
          title="Bắt dính lưới (Snap)"
          className="group relative flex items-center justify-center h-9 rounded-lg text-[10.5px] font-mono font-semibold tabular-nums text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
        >
          {snapStep > 0 ? `${snapStep}` : 'Tự do'}
          <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute right-full mr-11 px-2.5 py-1 bg-slate-900 text-white text-[11px] font-sans font-medium rounded-md whitespace-nowrap shadow-md z-50">
            Bắt dính lưới: {snapStep > 0 ? `${snapStep} đơn vị` : 'Tắt'}
          </span>
        </button>
      </div>
    </aside>
  );
};
