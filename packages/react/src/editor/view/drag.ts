// A press that may turn out to be a drag, with a mouse or a finger. The page goes along when it's held near an edge.

import type { PointerEvent as Press } from "react";

const NEAR = 56;
const scrollerOf = (el: Element): Element => {
  for (let at = el.parentElement; at; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight + 1) return at;
  return document.scrollingElement ?? document.documentElement;
};
export interface Dragging {
  /** It's a drag from here on. */
  start?: () => void;
  go: (x: number, y: number) => void;
  /** Where it was let go of, or it goes back: by Escape, or since a finger was taken for something else. */
  done: (there: boolean) => void;
  /** It went nowhere. */
  press?: () => void;
}
/** `by`: what has the pointer until it's let go of. */
export function drag(e: Press<HTMLElement>, { start, go, done, press }: Dragging, by: HTMLElement = e.currentTarget): void {
  const [from, id] = [{ x: e.clientX, y: e.clientY }, e.pointerId];
  const page = scrollerOf(by);
  let at = from;
  let on = false;
  let frame = 0;
  const along = () => {
    frame = requestAnimationFrame(along);
    const box = page === document.scrollingElement ? { top: 0, bottom: innerHeight } : page.getBoundingClientRect();
    const [over, under] = [at.y - Math.max(0, box.top) - NEAR, at.y - Math.min(innerHeight, box.bottom) + NEAR];
    const by = over < 0 ? over : under > 0 ? under : 0;
    if (!by) return;
    const was = page.scrollTop;
    page.scrollTop += Math.max(-16, Math.min(16, by / 3));
    if (page.scrollTop !== was) go(at.x, at.y);
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    at = { x: e.clientX, y: e.clientY };
    if (!on) {
      if (Math.hypot(at.x - from.x, at.y - from.y) < 5) return;
      on = true;
      // A click comes of it still, where there was one.
      addEventListener("click", stop, { capture: true, once: true });
      by.setPointerCapture?.(id);
      start?.();
      frame = requestAnimationFrame(along);
    }
    go(at.x, at.y);
  };
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  const end = (there: boolean) => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", off);
    removeEventListener("keydown", key, true);
    // By then there was one, or there'll be none.
    if (on) setTimeout(() => removeEventListener("click", stop, true));
    if (by.hasPointerCapture?.(id)) by.releasePointerCapture(id);
    if (on) done(there);
    else if (there) press?.();
  };
  const up = (e: PointerEvent) => e.pointerId === id && end(true);
  const off = (e: PointerEvent) => e.pointerId === id && end(false);
  const key = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    stop(e);
    end(false);
  };
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", off);
  addEventListener("keydown", key, true);
}
