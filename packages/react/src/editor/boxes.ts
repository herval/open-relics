// Boxes, on a whiteboard or a canvas: what's around some, and how one that's moved lines up with the others. No DOM.

import type { Rect } from "../board-route.js";

export const union = (a: Rect, b: Rect): Rect => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const around = (boxes: readonly Rect[]): Rect | null => (boxes.length ? boxes.reduce(union) : null);
export const holds = (a: Rect, b: Rect): boolean =>
  b.x >= a.x - 0.5 && b.y >= a.y - 0.5 && b.x + b.w <= a.x + a.w + 0.5 && b.y + b.h <= a.y + a.h + 0.5;
export const meets = (a: Rect, b: Rect, by = 0): boolean =>
  a.x + by < b.x + b.w && a.x + a.w - by > b.x && a.y + by < b.y + b.h && a.y + a.h - by > b.y;

/** `box`, or as near as there's room for it: past what's in its way, to the right or down. */
export function free(things: readonly Rect[], box: Rect, way: "right" | "down", gap: number): Rect {
  let at = box;
  for (;;) {
    const by = things.find((thing) => meets(thing, at));
    if (!by) return at;
    at = way === "right" ? { ...at, x: by.x + by.w + gap } : { ...at, y: by.y + by.h + gap };
  }
}

export interface Guide {
  x?: number;
  y?: number;
  from: number;
  to: number;
}
/**
 * How much more a box goes to line up with another's edge or middle, and the lines that shows. `also`: how much more it may
 * go to be somewhere else that it belongs.
 */
export function lined(
  b: Rect,
  others: readonly Rect[],
  near: number,
  also: { readonly x: readonly number[]; readonly y: readonly number[] } = { x: [], y: [] },
): { dx: number; dy: number; guides: Guide[] } {
  const marks = (p: number, size: number) => [p, p + size / 2, p + size];
  const guides: Guide[] = [];
  const best = (of: (r: Rect) => number[], also: readonly number[]): number => {
    let d = Infinity;
    for (const o of others) for (const p of of(o)) for (const q of of(b)) if (Math.abs(p - q) < Math.abs(d)) d = p - q;
    for (const by of also) if (Math.abs(by) < Math.abs(d)) d = by;
    return Math.abs(d) <= near ? d : 0;
  };
  const across = (r: Rect) => marks(r.x, r.w);
  const down = (r: Rect) => marks(r.y, r.h);
  const [dx, dy] = [best(across, also.x), best(down, also.y)];
  const now = { ...b, x: b.x + dx, y: b.y + dy };
  for (const [of, k] of [
    [across, "x"],
    [down, "y"],
  ] as const)
    for (const q of of(now)) {
      const on = others.filter((o) => of(o).some((p) => Math.abs(p - q) < 0.6));
      if (!on.length) continue;
      const all = around([now, ...on])!;
      guides.push(k === "x" ? { x: q, from: all.y, to: all.y + all.h } : { y: q, from: all.x, to: all.x + all.w });
    }
  return { dx, dy, guides };
}
