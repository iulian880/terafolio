import { useRef, type TouchEvent } from 'react';

// Never borrow gestures from the OS back edge, form controls, nested scrollers or dialogs.
export function useSectionSwipe(move: (delta: number) => void) {
  const start = useRef<{ id: number; x: number; y: number; at: number } | null>(null);
  function cancel() {
    start.current = null;
  }
  function onTouchStart(event: TouchEvent<HTMLElement>) {
    cancel();
    const target = event.target;
    const touch = event.touches[0];
    if (
      !touch ||
      event.touches.length !== 1 ||
      touch.clientX < 24 ||
      touch.clientX > window.innerWidth - 24 ||
      !(target instanceof Element) ||
      !event.currentTarget.contains(target) ||
      target.closest(
        'a,button:not([role="tab"]),input,select,textarea,summary,[contenteditable],[role="dialog"],[role="slider"],[data-no-swipe]',
      ) ||
      window.getSelection()?.toString()
    )
      return;
    for (
      let node: Element | null = target;
      node && node !== event.currentTarget;
      node = node.parentElement
    ) {
      if (
        node.scrollWidth > node.clientWidth &&
        /auto|scroll/.test(getComputedStyle(node).overflowX)
      )
        return;
    }
    start.current = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      at: event.timeStamp,
    };
  }
  function onTouchMove(event: TouchEvent<HTMLElement>) {
    const point = start.current;
    const touch = event.touches[0];
    if (!point || !touch || event.touches.length > 1 || Math.abs(touch.clientY - point.y) > 42)
      cancel();
  }
  function onTouchEnd(event: TouchEvent<HTMLElement>) {
    const point = start.current;
    cancel();
    const touch = event.changedTouches[0];
    if (!point || !touch || touch.identifier !== point.id || event.timeStamp - point.at > 700)
      return;
    const dx = touch.clientX - point.x;
    const dy = touch.clientY - point.y;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > 2 * Math.abs(dy)) move(dx < 0 ? 1 : -1);
  }
  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: cancel };
}
