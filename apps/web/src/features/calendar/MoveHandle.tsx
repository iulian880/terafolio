import { useEffect, useRef, type PointerEvent } from 'react';
import { pulse } from '../../ui/haptics';

type Props = {
  label: string;
  highlight: (day: string) => void;
  choose: (day?: string) => void;
};

/** Pointer capture keeps the grip independent of the row's horizontal swipe gesture. */
export function MoveHandle({ label, highlight, choose }: Props) {
  const suppressClick = useRef(false);
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    frame: number;
    grid: Element;
    events: AbortController;
  } | null>(null);
  function cancel() {
    if (!drag.current) return;
    drag.current.events.abort();
    cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    highlight('');
  }
  useEffect(() => {
    return () => {
      if (drag.current) {
        drag.current.events.abort();
        cancelAnimationFrame(drag.current.frame);
        drag.current = null;
        highlight('');
      }
    };
  }, [highlight]);
  function dayAt(grid: Element, x: number, y: number) {
    const day = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-week-date]');
    return day && grid.contains(day) ? (day.dataset.weekDate ?? '') : '';
  }
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (
      event.button !== 0 ||
      drag.current ||
      event.currentTarget.closest('.dc-appt-swipe[data-revealed]')
    )
      return;
    const grid = event.currentTarget.closest('.dc-week-grid');
    if (!grid) return;
    suppressClick.current = false;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const events = new AbortController();
    const stop = () => {
      suppressClick.current = true;
      cancel();
    };
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') stop();
      },
      { signal: events.signal },
    );
    window.addEventListener('blur', stop, { signal: events.signal });
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      grid,
      frame: 0,
      events,
    };
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    if (!suppressClick.current) {
      if (Math.hypot(active.x - x, active.y - y) < 7) return;
      suppressClick.current = true;
      pulse();
    }
    cancelAnimationFrame(active.frame);
    function follow() {
      if (!active || active !== drag.current) return;
      highlight(dayAt(active.grid, x, y));
      const step = y < 64 ? -8 : y > window.innerHeight - 88 ? 8 : 0;
      if (!step) return;
      const before = window.scrollY;
      window.scrollBy(0, step);
      if (window.scrollY !== before) active.frame = requestAnimationFrame(follow);
    }
    follow();
  }
  function up(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    cancel();
    if (!suppressClick.current) return;
    const target = dayAt(active.grid, event.clientX, event.clientY);
    if (target) choose(target);
  }
  return (
    <button
      type="button"
      className="dc-move-grip"
      title="Trage pe altă zi sau apasă pentru a muta"
      aria-label={'Mută programarea · ' + label}
      aria-haspopup="dialog"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onClick={(event) => {
        if (!event.detail || !suppressClick.current) choose();
      }}
    >
      <svg viewBox="0 0 16 24" width="16" height="24" fill="currentColor" aria-hidden="true">
        {[5, 12, 19].flatMap((y) =>
          [5, 11].map((x) => <circle key={x + '-' + y} cx={x} cy={y} r="1.65" />),
        )}
      </svg>
    </button>
  );
}
