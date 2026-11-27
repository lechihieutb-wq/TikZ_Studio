import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Crosshair, Wand2 } from 'lucide-react';
import { CodeJumpTarget } from '../utils/tikzSourceMap';

const LINE_HEIGHT_PX = 20;
const EDITOR_PAD_TOP_PX = 12;

interface CodePaneProps {
  code: string;
  onCodeChange: (newCode: string) => void;
  warnings: string[];
  onAiParseCode: () => void;
  isAiBusy: boolean;
  jumpTarget?: CodeJumpTarget | null;
}

export const CodePane: React.FC<CodePaneProps> = ({
  code,
  onCodeChange,
  warnings,
  onAiParseCode,
  isAiBusy,
  jumpTarget,
}) => {
  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightTrackRef = useRef<HTMLDivElement>(null);
  const [activeHighlight, setActiveHighlight] = useState<CodeJumpTarget | null>(null);

  const lineCount = useMemo(() => Math.max(1, code.split('\n').length), [code]);

  const syncScrollPositions = (scrollTop: number) => {
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
    if (highlightTrackRef.current) {
      highlightTrackRef.current.style.transform = `translateY(${-scrollTop}px)`;
    }
  };

  const handleScroll = () => {
    if (textareaRef.current) {
      syncScrollPositions(textareaRef.current.scrollTop);
    }
  };

  useEffect(() => {
    if (!jumpTarget) return;
    setActiveHighlight(jumpTarget);

    const ta = textareaRef.current;
    if (ta) {
      const targetLineTop = EDITOR_PAD_TOP_PX + (jumpTarget.startLine - 1) * LINE_HEIGHT_PX;
      const desiredScrollTop = Math.max(
        0,
        targetLineTop - Math.max(40, ta.clientHeight * 0.35)
      );
      const maxScroll = Math.max(0, ta.scrollHeight - ta.clientHeight);
      const clampedScrollTop = Math.min(desiredScrollTop, maxScroll);

      // Focus without letting the browser snap scroll unexpectedly, then set selection & scroll
      try {
        ta.focus({ preventScroll: true });
      } catch {
        ta.focus();
      }
      const safeStart = Math.max(0, Math.min(jumpTarget.startOffset, ta.value.length));
      const safeEnd = Math.max(safeStart, Math.min(jumpTarget.endOffset, ta.value.length));
      ta.setSelectionRange(safeStart, safeEnd);
      ta.scrollTop = clampedScrollTop;
      ta.scrollLeft = 0;
      syncScrollPositions(clampedScrollTop);

      // Re-sync after next paint in case browser adjusted focus or scroll on SVG dblclick
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          try {
            textareaRef.current.focus({ preventScroll: true });
          } catch {
            textareaRef.current.focus();
          }
          textareaRef.current.setSelectionRange(safeStart, safeEnd);
          textareaRef.current.scrollTop = clampedScrollTop;
          syncScrollPositions(clampedScrollTop);
        }
      });
    }

    const timer = window.setTimeout(() => {
      setActiveHighlight((prev) => (prev?.nonce === jumpTarget.nonce ? null : prev));
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [jumpTarget]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-white border-b border-slate-200">
      {/* Section Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-xs font-semibold text-slate-800 whitespace-nowrap">
            Mã nguồn TikZ (LaTeX)
          </h2>
          <span className="text-slate-300" aria-hidden="true">·</span>
          {activeHighlight ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 whitespace-nowrap truncate">
              <Crosshair className="w-3 h-3 shrink-0" />
              <span className="truncate">
                Dòng{' '}
                {activeHighlight.startLine === activeHighlight.endLine
                  ? activeHighlight.startLine
                  : `${activeHighlight.startLine}–${activeHighlight.endLine}`}{' '}
                · {activeHighlight.label}
              </span>
            </span>
          ) : (
            <span
              className="text-xs text-slate-500 whitespace-nowrap truncate"
              title="Giữ Ctrl và nhấp đôi chuột lên đối tượng trên hình vẽ để nhảy tới dòng mã tương ứng"
            >
              {lineCount} dòng · Ctrl+nhấp đôi trên hình để định vị mã
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onAiParseCode}
          disabled={isAiBusy || !code.trim()}
          title="Dùng Gemini AI dịch đoạn mã TikZ phức tạp sang hình tương tác"
          className="inline-flex items-center px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Phân tích AI</span>
        </button>
      </div>

      {/* Editor Body with Line Numbers & Flash Highlight Backdrop */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden bg-white">
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-11 py-[12px] pr-2.5 text-right select-none overflow-hidden bg-slate-50/60 border-r border-slate-100 font-mono text-[12px] leading-[20px] text-slate-400 tabular-nums shrink-0"
        >
          {Array.from({ length: lineCount }, (_, idx) => {
            const lineNum = idx + 1;
            const isHighlighted =
              activeHighlight !== null &&
              lineNum >= activeHighlight.startLine &&
              lineNum <= activeHighlight.endLine;
            return (
              <div
                key={idx}
                className={
                  isHighlighted
                    ? 'font-bold text-blue-700 bg-amber-200/75 -mr-2.5 pr-2.5 transition-colors'
                    : undefined
                }
              >
                {lineNum}
              </div>
            );
          })}
        </div>

        <div className="relative flex-1 min-w-0 h-full overflow-hidden bg-white">
          {/* Synchronized Line Highlight Backdrop */}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none overflow-hidden z-0"
          >
            <div ref={highlightTrackRef} className="relative w-full will-change-transform">
              {activeHighlight && (
                <div
                  key={activeHighlight.nonce}
                  style={{
                    top:
                      EDITOR_PAD_TOP_PX +
                      (activeHighlight.startLine - 1) * LINE_HEIGHT_PX,
                    height:
                      (activeHighlight.endLine - activeHighlight.startLine + 1) *
                      LINE_HEIGHT_PX,
                  }}
                  className="absolute left-0 right-0 animate-tikz-line-flash"
                />
              )}
            </div>
          </div>

          <textarea
            ref={textareaRef}
            value={code}
            onChange={(e) => {
              if (activeHighlight) setActiveHighlight(null);
              onCodeChange(e.target.value);
            }}
            onScroll={handleScroll}
            wrap="off"
            spellCheck={false}
            aria-label="Trình soạn thảo mã nguồn TikZ"
            placeholder="\begin{tikzpicture} ... \end{tikzpicture}"
            className="relative z-10 w-full h-full py-[12px] px-3 font-mono text-[12.5px] leading-[20px] text-slate-800 bg-transparent whitespace-pre resize-none focus:outline-none overflow-auto tabular-nums selection:bg-blue-200/80 selection:text-slate-950"
          />
        </div>
      </div>

      {/* Parser Warnings Bar (if pasted code has unsupported syntax) */}
      {warnings.length > 0 && (
        <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-amber-50 border-t border-amber-200 text-xs text-amber-800 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="truncate">
              Một số lệnh TikZ nâng cao chưa được bộ phân tích nhanh hỗ trợ ({warnings.length}).
            </span>
          </div>
          <button
            type="button"
            onClick={onAiParseCode}
            disabled={isAiBusy}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-900 bg-amber-200/70 hover:bg-amber-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Wand2 className="w-3 h-3" />
            <span>Dịch bằng AI</span>
          </button>
        </div>
      )}
    </div>
  );
};

