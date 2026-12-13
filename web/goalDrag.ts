import { useEffect, useRef, useState, type PointerEvent } from 'react';

export type Drop = { target: string } | { level: number; slot: number };
type Drag = { key: string; side: 'left' | 'right'; drop?: Drop };

function hitTest(x: number, y: number, side: Drag['side']): Drop | undefined {
  const hit = document.elementFromPoint(x, y);
  const column = hit?.closest<HTMLElement>('[data-layer]');
  if (!column) return;
  const level = Number(column.dataset.layer);
  const rows = Array.from(column.querySelectorAll<HTMLElement>('[data-vertex]'));
  const row = hit?.closest<HTMLElement>('[data-vertex]');
  if (row) {
    const { top, height } = row.getBoundingClientRect();
    const fraction = (y - top) / height;
    if (side === 'right' || hit?.closest('.drag-handle') || (fraction > .25 && fraction < .75)) {
      return { target: row.dataset.vertex! };
    }
  }
  if (side === 'right') return;
  const next = rows.findIndex(item => {
    const rect = item.getBoundingClientRect();
    return y < rect.top + rect.height / 2;
  });
  return { level, slot: next < 0 ? rows.length : next };
}

export function useGoalDrag(onDrop: (key: string, drop: Drop) => void) {
  const [drag, setDrag] = useState<Drag>();
  const pointer = useRef<{ id: number; handle: HTMLElement; x: number; y: number; key: string; side: Drag['side'] } | undefined>(undefined);
  const guide = useRef<SVGLineElement>(null);
  const moved = useRef(false);

  function preview(x: number, y: number) {
    const start = pointer.current;
    if (!start) return;
    const { key, side, handle } = start;
    const drop = hitTest(x, y, side);
    const line = guide.current!;
    const rect = handle.getBoundingClientRect();
    line.setAttribute('x1', String(rect.left + rect.width / 2));
    line.setAttribute('y1', String(rect.top + rect.height / 2));
    line.setAttribute('x2', String(x));
    line.setAttribute('y2', String(y));
    line.style.visibility = drop && 'slot' in drop ? 'hidden' : 'visible';
    setDrag({ key, side, drop });
  }

  useEffect(() => {
    if (!drag) return;
    let frame: number;
    function scroll() {
      const start = pointer.current;
      if (!start) return;
      const box = start.handle.closest<HTMLElement>('.goal-scroll');
      if (!box || !box.isConnected) return;
      const rect = box.getBoundingClientRect();
      const { x, y } = start;
      const dx = x < rect.left + 25 ? -7 : x > rect.right - 25 ? 7 : 0;
      const dy = y < 40 ? -7 : y > innerHeight - 40 ? 7 : 0;
      const left = box.scrollLeft, top = window.scrollY;
      if (dx) box.scrollLeft += dx;
      if (dy) window.scrollBy(0, dy);
      if (left !== box.scrollLeft || top !== window.scrollY) preview(x, y);
      frame = requestAnimationFrame(scroll);
    }
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [!!drag]);

  function cancel() {
    pointer.current = undefined;
    setDrag(undefined);
    if (guide.current) guide.current.style.visibility = 'hidden';
  }
  function handlers(key: string, side: Drag['side'], activate: () => void) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        if (e.button !== 0 || !e.isPrimary) return;
        moved.current = false;
        pointer.current = { key, side, id: e.pointerId, handle: e.currentTarget, x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture?.(e.pointerId);
      },
      onPointerMove(e: PointerEvent) {
        const start = pointer.current;
        if (!start || start.id !== e.pointerId) return;
        if (!moved.current && Math.hypot(start.x - e.clientX, start.y - e.clientY) < 5) return;
        moved.current = true;
        start.x = e.clientX; start.y = e.clientY;
        preview(start.x, start.y);
      },
      onPointerUp(e: PointerEvent) {
        if (pointer.current?.id !== e.pointerId) return;
        const drop = moved.current && hitTest(e.clientX, e.clientY, side);
        cancel();
        if (drop) onDrop(key, drop);
      },
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
      onClick(e: React.MouseEvent) { if (!moved.current || !e.detail) activate(); },
    };
  }
  return { drag, guide, handlers, cancel };
}
