import React, { useCallback, useRef, useState } from 'react';

export function usePanelDrag() {
  const panelRef = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    minDx: number;
    maxDx: number;
    minDy: number;
    maxDy: number;
  } | null>(null);

  const handleDragPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // Ignore clicks on buttons/inputs inside the header
    const target = e.target as HTMLElement;
    if (target.closest('button, input, select, a')) return;
    if (e.button !== 0) return;

    e.preventDefault();
    e.stopPropagation();

    const el = panelRef.current;
    const parent = el?.offsetParent as HTMLElement | null;
    let minDx = -800;
    let maxDx = 800;
    let minDy = -600;
    let maxDy = 600;

    if (el) {
      const rect = el.getBoundingClientRect();
      const parentRect = parent
        ? parent.getBoundingClientRect()
        : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
      minDx = offset.x - (rect.left - parentRect.left) + 8;
      maxDx = offset.x + (parentRect.right - rect.right) - 8;
      minDy = offset.y - (rect.top - parentRect.top) + 8;
      maxDy = offset.y + (parentRect.bottom - rect.bottom) - 8;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
      minDx,
      maxDx,
      minDy,
      maxDy,
    };
  };

  const handleDragPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.stopPropagation();
    const rawX = d.origX + (e.clientX - d.startX);
    const rawY = d.origY + (e.clientY - d.startY);
    setOffset({
      x: Math.max(d.minDx, Math.min(d.maxDx, rawX)),
      y: Math.max(d.minDy, Math.min(d.maxDy, rawY)),
    });
  };

  const handleDragPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    e.stopPropagation();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const resetPosition = useCallback(() => setOffset({ x: 0, y: 0 }), []);

  return {
    panelRef,
    dragStyle: {
      transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
    } as React.CSSProperties,
    dragHandleProps: {
      onPointerDown: handleDragPointerDown,
      onPointerMove: handleDragPointerMove,
      onPointerUp: handleDragPointerUp,
    },
    resetPosition,
  };
}
