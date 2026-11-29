import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Check, Copy, Download, Image as ImageIcon, LineChart, Redo2, Undo2 } from 'lucide-react';
import { AiAssistantBar } from './components/AiAssistantBar';
import { CodePane } from './components/CodePane';
import { InteractiveCanvas } from './components/InteractiveCanvas';
import { SolidPreset3DKey } from './components/Panel3D';
import { RightToolbar } from './components/RightToolbar';
import { DrawingTool, SelectableTarget, SelectionTarget, Tikz3DScene, TikzAxes, TikzSceneState } from './types/tikz';
import { downloadPngFile, downloadSvgFile } from './utils/exportUtils';
import { createDefaultTikzAxes, createPlotCoordinateState, ensureOxyAxesInState } from './utils/functionPlot';
import { inferFacesFrom3D, project3DSceneTo2DState } from './utils/geometry3d';
import { isBasicShape2DTool } from './utils/basicShapes';
import { toggleTargetInSelection } from './utils/visibility';
import {
  createBox3DState,
  createEmpty3DScene,
  createPrism3DState,
  createPyramid3DState,
  createTetrahedron3DState,
  DEFAULT_3D_BASIS,
  SCENE_PRESETS,
} from './utils/presets';
import {
  stateToTikz,
  tikzToState,
  updateCoordinateInRichTikz,
} from './utils/tikzParser';
import { parseNumberLinePrompt } from './utils/numberLines';
import {
  CodeJumpTarget,
  findTargetInTikzCode,
  JumpSubPart,
} from './utils/tikzSourceMap';

type WorkspaceMode = '2d' | '3d' | 'plot';

const INITIAL_STATE: TikzSceneState =
  SCENE_PRESETS.find((p) => p.id === 'empty')?.state ?? {
    points: [],
    segments: [],
    circles: [],
    polygons: [],
    labels: [],
    axes: [],
    plots: [],
    transform: { mode: 'bake', rotateDeg: 0, translateX: 0, translateY: 0, pivotX: 0, pivotY: 0 },
  };

export default function App() {
  const [sceneState, setSceneState] = useState<TikzSceneState>(INITIAL_STATE);
  const [codeText, setCodeText] = useState<string>(() => stateToTikz(INITIAL_STATE));
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);

  const [history, setHistory] = useState<TikzSceneState[]>([INITIAL_STATE]);
  const [historyIdx, setHistoryIdx] = useState<number>(0);

  const [activeTool, setActiveTool] = useState<DrawingTool>('select');
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [snapStep, setSnapStep] = useState<number>(0.25);
  const [selectedTargets, setSelectedTargets] = useState<SelectableTarget[]>([]);
  const selection: SelectionTarget =
    selectedTargets.length > 0 ? selectedTargets[selectedTargets.length - 1] : null;
  const handleSelectTarget = useCallback(
    (target: SelectionTarget, additive = false) => {
      if (!target) {
        if (!additive) setSelectedTargets([]);
        return;
      }
      if (!additive) {
        setSelectedTargets([target]);
        return;
      }
      setSelectedTargets((prev) => toggleTargetInSelection(prev, target));
    },
    []
  );
  const lastAxesRef = useRef<TikzAxes[] | null>(null);

  const [isAiBusy, setIsAiBusy] = useState<boolean>(false);
  const [aiMessage, setAiMessage] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [codeJumpTarget, setCodeJumpTarget] = useState<CodeJumpTarget | null>(null);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('2d');
  const [panel2DOpenNonce, setPanel2DOpenNonce] = useState<number>(0);
  const is3DMode = workspaceMode === '3d';
  const showAxes =
    (sceneState.axes?.length ?? 0) > 0 &&
    sceneState.axes!.some((ax) => !ax.hidden);

  // Canvas -> State & Code sync
  const handleCanvasStateChange = useCallback(
    (next: TikzSceneState, recordHistory = true) => {
      setSceneState(next);

      // Keep left-hand TikZ code in sync with the figure on the right.
      // Prefer in-place patch of \coordinate (Name) at (...) so original structure
      // (intersection of, midpoints, comments, …) is preserved when possible.
      let nextCode: string | null = null;
      if (
        !next.scene3D &&
        (sceneState.isRichTikz || next.isRichTikz) &&
        next.segments.length === sceneState.segments.length &&
        next.circles.length === sceneState.circles.length &&
        next.polygons.length === sceneState.polygons.length &&
        (next.plots?.length ?? 0) === (sceneState.plots?.length ?? 0) &&
        (next.axes?.length ?? 0) === (sceneState.axes?.length ?? 0)
      ) {
        const prevByName = new Map(
          sceneState.points.filter((p) => p.name && !p.name.startsWith('_h')).map((p) => [p.name, p])
        );
        let updatedCode = codeText;
        let allPatched = true;
        let anyMoved = false;
        for (const nextPt of next.points) {
          if (!nextPt.name || nextPt.name.startsWith('_h')) continue;
          const prevPt = prevByName.get(nextPt.name);
          if (
            prevPt &&
            (Math.abs(prevPt.x - nextPt.x) > 0.001 || Math.abs(prevPt.y - nextPt.y) > 0.001)
          ) {
            anyMoved = true;
            const patched = updateCoordinateInRichTikz(
              updatedCode,
              nextPt.name,
              nextPt.x,
              nextPt.y
            );
            if (patched) {
              updatedCode = patched;
            } else {
              allPatched = false;
              break;
            }
          }
        }
        if (anyMoved && allPatched) {
          nextCode = updatedCode;
        }
      }

      // Always refresh the code pane: patched original source, or full regenerate.
      setCodeText(nextCode ?? stateToTikz(next));
      setParseWarnings([]);

      if (recordHistory) {
        setHistory((prev) => {
          const sliced = prev.slice(0, historyIdx + 1);
          const updated = [...sliced, next].slice(-40);
          setHistoryIdx(updated.length - 1);
          return updated;
        });
      }
    },
    [historyIdx, sceneState, codeText]
  );

  // Code -> State sync (when user edits code directly)
  const handleCodeChange = (newCode: string) => {
    setCodeText(newCode);
    const { state: parsed, warnings } = tikzToState(newCode);
    setSceneState(parsed);
    setParseWarnings(warnings);
    if (parsed.scene3D) {
      setWorkspaceMode('3d');
    } else if ((parsed.plots && parsed.plots.length > 0) || (parsed.axes && parsed.axes.length > 0)) {
      setWorkspaceMode('plot');
    }
  };

  const handleJumpToCode = useCallback(
    (target: SelectableTarget, subPart?: JumpSubPart) => {
      const found = findTargetInTikzCode(codeText, sceneState, target, subPart);
      if (found) {
        setCodeJumpTarget(found);
      }
    },
    [codeText, sceneState]
  );

  const handleUndo = useCallback(() => {
    if (historyIdx <= 0) return;
    const prevIdx = historyIdx - 1;
    const target = history[prevIdx];
    setHistoryIdx(prevIdx);
    setSceneState(target);
    setWorkspaceMode(
      target.scene3D ? '3d' : target.plots?.length || target.axes?.length ? 'plot' : '2d'
    );
    setCodeText(stateToTikz(target));
    setParseWarnings([]);
    setSelectedTargets([]);
  }, [history, historyIdx]);

  const handleRedo = useCallback(() => {
    if (historyIdx >= history.length - 1) return;
    const nextIdx = historyIdx + 1;
    const target = history[nextIdx];
    setHistoryIdx(nextIdx);
    setSceneState(target);
    setWorkspaceMode(
      target.scene3D ? '3d' : target.plots?.length || target.axes?.length ? 'plot' : '2d'
    );
    setCodeText(stateToTikz(target));
    setParseWarnings([]);
    setSelectedTargets([]);
  }, [history, historyIdx]);

  // Tool & Undo/Redo shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const inInput = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !inInput) {
        e.preventDefault();
        const all: SelectableTarget[] = [];
        for (const p of sceneState.points) {
          if (!p.hidden && !p.name.startsWith('_h')) all.push({ type: 'point', id: p.id });
        }
        for (const s of sceneState.segments) {
          if (!s.hidden && s.color.toLowerCase() !== '#ffffff') all.push({ type: 'segment', id: s.id });
        }
        for (const c of sceneState.circles) {
          if (!c.hidden) all.push({ type: 'circle', id: c.id });
        }
        for (const poly of sceneState.polygons) {
          if (!poly.hidden) all.push({ type: 'polygon', id: poly.id });
        }
        for (const l of sceneState.labels) {
          if (!l.hidden) all.push({ type: 'label', id: l.id });
        }
        for (const el of sceneState.edgeLabels ?? []) {
          if (!el.hidden) all.push({ type: 'edgeLabel', id: el.id });
        }
        for (const ax of sceneState.axes ?? []) {
          if (!ax.hidden) all.push({ type: 'axes', id: ax.id });
        }
        for (const pl of sceneState.plots ?? []) {
          if (!pl.hidden) all.push({ type: 'plot', id: pl.id });
        }
        for (const iq of sceneState.inequalities ?? []) {
          if (!iq.hidden) all.push({ type: 'inequality', id: iq.id });
        }
        for (const nl of sceneState.numberLines ?? []) {
          if (!nl.hidden) all.push({ type: 'number_line', id: nl.id });
        }
        setSelectedTargets(all);
        return;
      }

      if (inInput) return;

      const key = e.key.toLowerCase();
      if (key === 'v') setActiveTool('select');
      else if (key === 'h') setActiveTool('pan');
      else if (key === 'p') setActiveTool('point');
      else if (key === 'a') setActiveTool('point_on_object');
      else if (key === 'm') setActiveTool('midpoint');
      else if (key === 'i') setActiveTool('intersect');
      else if (key === 'l') setActiveTool('segment_solid');
      else if (key === 'd') setActiveTool('segment_dashed');
      else if (key === 'c') setActiveTool('circle');
      else if (key === 'g') setActiveTool('polygon');
      else if (key === 'o') {
        if (is3DMode) setWorkspaceMode('plot');
        setActiveTool('axes');
      }
      else if (key === 'f') {
        setWorkspaceMode('plot');
        setActiveTool('plot');
        if (sceneState.scene3D) {
          handleCanvasStateChange(createPlotCoordinateState(-4, 4.5, -1.8, 4), true);
        } else if (
          sceneState.points.length === 0 &&
          sceneState.segments.length === 0 &&
          (sceneState.axes?.length ?? 0) === 0 &&
          (sceneState.plots?.length ?? 0) === 0
        ) {
          handleCanvasStateChange(createPlotCoordinateState(-4, 4.5, -1.8, 4), true);
        }
      }
      else if (key === 'k') {
        if (is3DMode) setWorkspaceMode('plot');
        setActiveTool('plot_point_perp');
      }
      else if (key === 't') setActiveTool('label');
      else if (key === 'r') setActiveTool('transform');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, sceneState, handleCanvasStateChange, is3DMode]);

  const handleToggle3DMode = (nextEnable?: boolean) => {
    const enable = nextEnable !== undefined ? nextEnable : !is3DMode;
    setSelectedTargets([]);
    setActiveTool('select');
    if (enable) {
      setWorkspaceMode('3d');
      if (sceneState.scene3D) return;
      if (sceneState.points.length === 0 && sceneState.segments.length === 0) {
        const empty3D = project3DSceneTo2DState(createEmpty3DScene(), sceneState);
        handleCanvasStateChange(empty3D, true);
      } else {
        const pts3D = sceneState.points
          .filter((p) => !p.name.startsWith('_h'))
          .map((p) => ({
            id: p.id,
            name: p.name,
            x: p.x,
            y: p.y,
            z: 0,
            labelPos: p.labelPos,
            color: p.color,
          }));
        const edges3D = sceneState.segments
          .filter((s) => s.color.toLowerCase() !== '#ffffff')
          .map((s) => ({
            id: s.id,
            from: s.from,
            to: s.to,
            visibilityMode: (s.style === 'dashed' ? 'dashed' : 'auto') as 'auto' | 'solid' | 'dashed',
            color: s.color,
            arrow: s.arrow,
            thickness: s.thickness,
          }));
        const scene3D: Tikz3DScene = {
          points: pts3D,
          edges: edges3D,
          faces: inferFacesFrom3D(pts3D, edges3D),
          yawDeg: 0,
          pitchDeg: 0,
          ...DEFAULT_3D_BASIS,
        };
        handleCanvasStateChange(project3DSceneTo2DState(scene3D, sceneState), true);
      }
    } else {
      setWorkspaceMode('2d');
      if (sceneState.scene3D) {
        handleCanvasStateChange(
          {
            ...sceneState,
            scene3D: undefined,
            isRichTikz: false,
          },
          true
        );
      }
    }
  };

  const handleEnterPlotMode = (preserveExisting2D = false) => {
    setSelectedTargets([]);
    setWorkspaceMode('plot');
    setActiveTool('plot');
    setAiMessage(null);
    setAiError(null);

    if (sceneState.scene3D) {
      const cleanPlotPage = createPlotCoordinateState(-4, 4.5, -1.8, 4);
      handleCanvasStateChange(cleanPlotPage, true);
      return;
    }

    const hasPlotsOrAxes =
      (sceneState.plots?.length ?? 0) > 0 || (sceneState.axes?.length ?? 0) > 0;
    const isEmptyScene =
      sceneState.points.length === 0 &&
      sceneState.segments.length === 0 &&
      sceneState.circles.length === 0 &&
      sceneState.polygons.length === 0 &&
      sceneState.labels.length === 0 &&
      (sceneState.axes?.length ?? 0) === 0;

    if (hasPlotsOrAxes) {
      const withAxes = ensureOxyAxesInState(
        sceneState,
        sceneState.clipRect?.x1 ?? -4,
        sceneState.clipRect?.x2 ?? 4.5,
        sceneState.clipRect?.y1 ?? -1.8,
        sceneState.clipRect?.y2 ?? 4
      );
      if (withAxes !== sceneState) {
        handleCanvasStateChange(withAxes, true);
      }
      return;
    }

    if (preserveExisting2D && !isEmptyScene) {
      const withAxes = ensureOxyAxesInState(sceneState, -4, 4.5, -1.8, 4);
      if (withAxes !== sceneState) {
        handleCanvasStateChange(withAxes, true);
      }
      return;
    }

    handleCanvasStateChange(createPlotCoordinateState(-4, 4.5, -1.8, 4), true);
  };

  const handleSelectTool = (tool: DrawingTool) => {
    if (tool === 'plot') {
      handleEnterPlotMode(true);
      return;
    }
    if ((tool === 'axes' || tool === 'plot_point_perp') && is3DMode) {
      setWorkspaceMode('plot');
    }
    if (isBasicShape2DTool(tool) && is3DMode) {
      handleToggle3DMode(false);
    }
    setActiveTool(tool);
  };

  const handleSpawn3DPreset = (key: SolidPreset3DKey) => {
    setSelectedTargets([]);
    setWorkspaceMode('3d');
    setActiveTool('select');
    let nextState: TikzSceneState;
    if (key === 'pyramid') nextState = createPyramid3DState();
    else if (key === 'tetra') nextState = createTetrahedron3DState();
    else if (key === 'box') nextState = createBox3DState();
    else nextState = createPrism3DState();
    handleCanvasStateChange(nextState, true);
  };

  const handleAiPrompt = async (prompt: string) => {
    setIsAiBusy(true);
    setAiError(null);
    try {
      // Local fast-path: Vietnamese number-line set problems
      const nlProblem = parseNumberLinePrompt(prompt);
      if (nlProblem) {
        const nextState: TikzSceneState = {
          ...sceneState,
          numberLines: [...(sceneState.numberLines ?? []), nlProblem],
        };
        setSelectedTargets([]);
        setSceneState(nextState);
        setCodeText(stateToTikz(nextState));
        setWorkspaceMode('2d');
        setActiveTool('number_line');
        setParseWarnings([]);
        setHistory((prev) => {
          const sliced = prev.slice(0, historyIdx + 1);
          const updated = [...sliced, nextState].slice(-40);
          setHistoryIdx(updated.length - 1);
          return updated;
        });
        setAiMessage(
          `Đã biểu diễn ${nlProblem.resultName || 'tập hợp'} = ${
            (nlProblem.resultIntervals ?? []).length
              ? 'tập kết quả trên trục số'
              : '∅'
          }.`
        );
        setIsAiBusy(false);
        return;
      }

      const res = await fetch('/api/tikz/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          currentState: sceneState,
          currentCode: codeText,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Không thể xử lý yêu cầu AI.');
      }
      if (data?.tikzCode) {
        setSelectedTargets([]);
        const generatedCode = String(data.tikzCode);
        const { state: parsed, warnings } = tikzToState(generatedCode);
        setCodeText(generatedCode);
        setSceneState(parsed);
        const nextMode: WorkspaceMode = parsed.scene3D
          ? '3d'
          : parsed.plots?.length || parsed.axes?.length
          ? 'plot'
          : '2d';
        setWorkspaceMode(nextMode);
        setActiveTool(nextMode === 'plot' ? 'plot' : 'select');
        setParseWarnings(warnings);
        setHistory((prev) => {
          const sliced = prev.slice(0, historyIdx + 1);
          const updated = [...sliced, parsed].slice(-40);
          setHistoryIdx(updated.length - 1);
          return updated;
        });
        setAiMessage(data.explanation || 'Đã tạo mã TikZ theo quy chuẩn.');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Lỗi kết nối tới dịch vụ AI.';
      setAiError(msg);
    } finally {
      setIsAiBusy(false);
    }
  };

  const handleAiParseCode = () => {
    handleAiPrompt(
      `Dịch đoạn code TikZ sau sang hình tương tác chính xác nhất:\n${codeText}`
    );
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setAiError('Không thể truy cập clipboard.');
    }
  };

  const handleDownloadSvg = () => {
    downloadSvgFile(sceneState, 'tikz-visual-studio.svg');
  };

  const handleDownloadPng = async () => {
    try {
      await downloadPngFile(sceneState, 'tikz-visual-studio.png');
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Lỗi xuất ảnh PNG.');
    }
  };

  const handleCycleSnap = () => {
    setSnapStep((prev) => {
      if (prev === 0.25) return 0.5;
      if (prev === 0.5) return 1;
      if (prev === 1) return 0;
      return 0.25;
    });
  };

  const handleToggleAxes = () => {
    if (is3DMode) {
      setWorkspaceMode('2d');
      setActiveTool('select');
    }
    if (showAxes) {
      if (sceneState.axes && sceneState.axes.length > 0) {
        lastAxesRef.current = sceneState.axes;
      }
      if (selectedTargets.some((t) => t.type === 'axes')) {
        setSelectedTargets((prev) => prev.filter((t) => t.type !== 'axes'));
      }
      handleCanvasStateChange(
        {
          ...sceneState,
          scene3D: is3DMode ? undefined : sceneState.scene3D,
          axes: [],
        },
        true
      );
    } else {
      const existingHidden = (sceneState.axes ?? []).length > 0;
      const nextAxes = existingHidden
        ? sceneState.axes!.map((ax) => ({ ...ax, hidden: false }))
        : lastAxesRef.current && lastAxesRef.current.length > 0
        ? lastAxesRef.current.map((ax) => ({ ...ax, hidden: false }))
        : [createDefaultTikzAxes(-4, 4.5, -1.8, 4)];
      handleCanvasStateChange(
        {
          ...sceneState,
          scene3D: is3DMode ? undefined : sceneState.scene3D,
          axes: nextAxes,
        },
        true
      );
    }
  };

  return (
    <div className="flex flex-col w-screen h-screen bg-slate-50 text-slate-900 overflow-hidden">
      {/* Top Bar (3-zone layout) */}
      <header className="flex items-center justify-between gap-8 px-5 h-14 bg-white border-b border-slate-200 shrink-0">
        {/* Zone 1: Brand wordmark */}
        <h1 className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Vẽ Hình TikZ_viết code Lê Chí Hiếu
        </h1>

        {/* Zone 2: 2D/3D/Plot Mode, Undo/Redo & Export Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              handleToggle3DMode(false);
              setPanel2DOpenNonce((n) => n + 1);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceMode === '2d'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            2D Phẳng
          </button>

          <button
            type="button"
            onClick={() => handleToggle3DMode(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceMode === '3d'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>3D Không gian</span>
          </button>

          <button
            type="button"
            onClick={() => handleEnterPlotMode(false)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceMode === 'plot'
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 hover:text-slate-900'
            }`}
          >
            <LineChart className="w-3.5 h-3.5" />
            <span>Đồ thị hàm số</span>
          </button>

          <div className="hidden sm:flex items-center gap-1 mr-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyIdx <= 0}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 rounded-lg transition-colors cursor-pointer"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={historyIdx >= history.length - 1}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              className="p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 rounded-lg transition-colors cursor-pointer"
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copiedCode ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Đã chép</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Code TikZ</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Tải ảnh SVG</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>Tải ảnh PNG</span>
          </button>
        </div>
      </header>

      {/* Main Split-Screen Workspace */}
      <main className="flex flex-1 flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left Column: TikZ Code Editor + Gemini AI Prompt Bar */}
        <section
          aria-label="Mã nguồn TikZ và Trợ lý AI"
          className="flex flex-col w-full lg:w-[30%] lg:min-w-[290px] lg:max-w-[420px] h-[44vh] lg:h-full border-b lg:border-b-0 lg:border-r border-slate-200 bg-white shrink-0"
        >
          <CodePane
            code={codeText}
            onCodeChange={handleCodeChange}
            warnings={parseWarnings}
            onAiParseCode={handleAiParseCode}
            isAiBusy={isAiBusy}
            jumpTarget={codeJumpTarget}
          />
          <AiAssistantBar
            onSubmitPrompt={handleAiPrompt}
            isBusy={isAiBusy}
            lastMessage={aiMessage}
            errorMessage={aiError}
          />
        </section>

        {/* Right Column: Interactive Canvas + Quick Drawing Toolbar */}
        <section
          aria-label="Bảng vẽ tương tác"
          className="flex flex-1 min-w-0 min-h-0 bg-white"
        >
          <InteractiveCanvas
            state={sceneState}
            onChangeState={handleCanvasStateChange}
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            showGrid={showGrid}
            snapStep={snapStep}
            selection={selection}
            selectedTargets={selectedTargets}
            onSelectTarget={handleSelectTarget}
            onSelectTargets={setSelectedTargets}
            is3DMode={is3DMode}
            isPlotMode={workspaceMode === 'plot'}
            panel2DOpenNonce={panel2DOpenNonce}
            onSpawn3DPreset={handleSpawn3DPreset}
            onJumpToCode={handleJumpToCode}
          />
          <RightToolbar
            activeTool={activeTool}
            onSelectTool={handleSelectTool}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((g) => !g)}
            showAxes={showAxes}
            onToggleAxes={handleToggleAxes}
            snapStep={snapStep}
            onCycleSnap={handleCycleSnap}
            is3DMode={is3DMode}
            onToggle3DMode={() => handleToggle3DMode()}
          />
        </section>
      </main>
    </div>
  );
}
