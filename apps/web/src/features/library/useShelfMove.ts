import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as Click,
  type KeyboardEvent as Key,
} from 'react';
import { pulse } from '../../ui/haptics';
import type { ClientRecord } from '../../local/entities';

export function useShelfMove(
  clients: readonly ClientRecord[],
  move: (from: string, to: string) => void,
) {
  const grid = useRef<HTMLUListElement>(null);
  const [held, hold] = useState('');
  const [over, highlight] = useState('');
  const [announcement, announce] = useState('');
  const suppress = useRef(false);
  const rects = useRef(new Map<string, DOMRect>());
  const selected = held && clients.length > 1 && clients.some((c) => c.id === held) ? held : '';
  const finish = useCallback(
    (from: string, to: string) => {
      hold('');
      highlight('');
      if (from === to || !to) return;
      const index = clients.findIndex((c) => c.id === to);
      if (index >= 0) {
        move(from, to);
        announce('Dosar mutat pe poziția ' + (index + 1) + ' din ' + clients.length + '.');
      }
    },
    [clients, move],
  );
  // Animate only movements within a grid of the same size, never scrolls or resizing.
  useLayoutEffect(() => {
    const list = grid.current;
    if (!list) return;
    const previous = rects.current;
    const current = new Map<string, DOMRect>();
    const animate =
      previous.size === clients.length &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for (const slot of list.querySelectorAll<HTMLElement>('[data-slot]')) {
      const id = slot.dataset.slot;
      if (!id) continue;
      const box = new DOMRect(slot.offsetLeft, slot.offsetTop, slot.offsetWidth, slot.offsetHeight);
      current.set(id, box);
      const old = previous.get(id);
      if (animate && old && box.width === old.width && (old.x !== box.x || old.y !== box.y)) {
        slot.animate?.(
          [
            { transform: 'translate(' + (old.x - box.x) + 'px,' + (old.y - box.y) + 'px)' },
            { transform: 'none' },
          ],
          { duration: 245, easing: 'cubic-bezier(.2,.8,.2,1)' },
        );
      }
    }
    rects.current = current;
  }, [clients]);
  // A sync notification can change the records while the long-press timer is running.
  const drop = useEffectEvent((from: string, to: string) => finish(from, to));
  const canMove = clients.length > 1;
  useEffect(() => {
    const list = grid.current;
    if (!list || !canMove) return;
    let timer: number | undefined,
      from = '',
      armed = false,
      x = 0,
      y = 0;
    const folder = (target: EventTarget | null) =>
      target instanceof Element && list.contains(target)
        ? (target.closest<HTMLElement>('[data-slot]')?.dataset.slot ?? '')
        : '';
    const pane = list.closest<HTMLElement>('.dc-library-master');
    const hit = (p: Pick<MouseEvent, 'clientX' | 'clientY'>) =>
      folder(document.elementFromPoint(p.clientX, p.clientY));
    let frame = 0,
      clientX = 0,
      clientY = 0,
      picked: HTMLElement | null = null,
      lift: Animation | undefined;
    let startTop = 0,
      startLeft = 0;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    function follow() {
      frame = 0;
      if (!armed || !picked || !picked.isConnected) return;
      const scroller =
        pane && pane.scrollHeight > pane.clientHeight + 1 ? pane : document.scrollingElement;
      if (scroller) {
        const bounds = scroller === pane ? pane.getBoundingClientRect() : null;
        const old = scroller.scrollTop;
        const edge =
          clientY < (bounds?.top ?? 0) + 56
            ? -1
            : clientY > (bounds?.bottom ?? window.innerHeight) - 80
              ? 1
              : 0;
        if (edge) scroller.scrollTop += edge * 8;
        if (old !== scroller.scrollTop) frame = requestAnimationFrame(follow);
      }
      if (
        !reduced &&
        typeof KeyframeEffect !== 'undefined' &&
        lift?.effect instanceof KeyframeEffect
      ) {
        const rect = picked.parentElement?.getBoundingClientRect();
        if (rect) {
          const dx = clientX - x + startLeft - rect.left,
            dy = clientY - y + startTop - rect.top;
          lift.effect.setKeyframes([
            { transform: 'translate(' + dx + 'px,' + (dy - 10) + 'px) rotate(-3deg) scale(1.04)' },
          ]);
        }
      }
      highlight(hit({ clientX, clientY }));
    }
    function stop() {
      window.clearTimeout(timer);
      cancelAnimationFrame(frame);
      frame = 0;
      picked?.removeAttribute('data-moving');
      picked = null;
      lift?.cancel();
      lift = undefined;
      from = '';
      armed = false;
    }
    function cancel() {
      stop();
      hold('');
      highlight('');
    }
    function start(e: TouchEvent | MouseEvent) {
      if ('touches' in e ? e.touches.length !== 1 : e.button !== 0) {
        cancel();
        return;
      }
      suppress.current = false;
      const p = 'touches' in e ? e.touches[0] : e;
      if (!p || list?.querySelector('[data-held="true"]')) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLElement>('.dc-binder') : null;
      if (!link) return;
      stop();
      from = folder(e.target);
      if (!from) return;
      picked = link;
      const box = picked?.parentElement?.getBoundingClientRect();
      startTop = box?.top ?? 0;
      startLeft = box?.left ?? 0;
      x = p.clientX;
      y = p.clientY;
      timer = window.setTimeout(() => {
        armed = true;
        hold(from);
        pulse(25);
      }, 400);
    }
    function drag(e: TouchEvent | MouseEvent) {
      if (!from) return;
      const p = 'touches' in e ? e.touches[0] : e;
      if (!p) return;
      if (!armed) {
        if (Math.hypot(p.clientX - x, p.clientY - y) > 9) stop();
        return;
      }
      if (e.cancelable) e.preventDefault();
      if (picked && !picked.hasAttribute('data-moving')) {
        picked.setAttribute('data-moving', '');
        if (!reduced) lift = picked.animate?.([], { duration: 1, fill: 'forwards' });
      }
      clientX = p.clientX;
      clientY = p.clientY;
      if (!frame) frame = requestAnimationFrame(follow);
    }
    function end(e: TouchEvent | MouseEvent) {
      if (armed) {
        if (e.cancelable) e.preventDefault();
        suppress.current = true;
        const p = 'changedTouches' in e ? e.changedTouches[0] : e;
        const to = p ? hit(p) : '';
        if (to !== from) drop(from, to);
        else highlight('');
      }
      stop();
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') cancel();
    }
    list.addEventListener('touchstart', start, { passive: true });
    list.addEventListener('touchmove', drag, { passive: false });
    list.addEventListener('touchend', end, { passive: false });
    list.addEventListener('touchcancel', cancel);
    list.addEventListener('mousedown', start);
    window.addEventListener('mousemove', drag);
    window.addEventListener('mouseup', end);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key);
    return () => {
      stop();
      list.removeEventListener('touchstart', start);
      list.removeEventListener('touchmove', drag);
      list.removeEventListener('touchend', end);
      list.removeEventListener('touchcancel', cancel);
      list.removeEventListener('mousedown', start);
      window.removeEventListener('mousemove', drag);
      window.removeEventListener('mouseup', end);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key);
    };
  }, [canMove]);
  function click(e: Click, id: string) {
    if (suppress.current && e.detail > 0) {
      suppress.current = false;
      e.preventDefault();
      return;
    }
    if (selected) {
      e.preventDefault();
      finish(selected, id);
    }
  }
  function keyboard(e: Key, id: string) {
    if (clients.length < 2) return;
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const neighbor =
        clients[clients.findIndex((c) => c.id === id) + (e.key === 'ArrowLeft' ? -1 : 1)];
      if (neighbor) finish(id, neighbor.id);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (selected) finish(selected, id);
      else hold(id);
    }
  }
  return {
    grid,
    held: selected,
    over,
    click,
    keyboard,
    announcement,
    cancel: () => finish('', ''),
  };
}
