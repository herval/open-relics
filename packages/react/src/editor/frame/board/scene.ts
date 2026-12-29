// A page of a whiteboard set out: each element with its box, its words in their lines, its table's columns and rows, or its
// arrow's path. What's drawn (draw.ts) and what's pressed (edit.ts) is this.

import { elementFrom, hasBox, pageOf, stacked } from "../../../board.js";
import type { Board, Data, El, TableEl } from "../../../board.js";
import { arrowsOf } from "../../../board-arrows.js";
import { middle, offLine, offPoints } from "../../../board-route.js";
import type { Path, Point, Rect } from "../../../board-route.js";
import { room } from "../../../board-shape.js";
import { setText } from "./text.js";
import type { Set as Lines } from "./text.js";

export interface Grid {
  xs: number[]; // where each column starts, and where the last ends
  ys: number[];
  cells: Lines[][];
}
export interface Item {
  id: string;
  el: El;
  data: Data;
  box: Rect;
  // Its words, where they are, and the room there is for them.
  text?: Lines;
  at?: Rect;
  room?: Rect;
  // How much taller its words are than that.
  spills?: number;
  grid?: Grid;
  path?: Path;
  // What an arrow's path was made from: the same again is the same item.
  key?: string;
}
export const PAD = { x: 12, y: 8 }; // in a table's cell
export const TITLE = 28; // a section's title, over its box
export interface Scene {
  page: string;
  items: Item[]; // back to front
  by: Map<string, Item>;
}
export const union = (a: Rect, b: Rect): Rect => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
export const around = (boxes: Rect[]): Rect | null => (boxes.length ? boxes.reduce(union) : null);
export const holds = (a: Rect, b: Rect): boolean =>
  b.x >= a.x - 0.5 && b.y >= a.y - 0.5 && b.x + b.w <= a.x + a.w + 0.5 && b.y + b.h <= a.y + a.h + 0.5;
export const meets = (a: Rect, b: Rect, by = 0): boolean =>
  a.x + by < b.x + b.w && a.x + a.w - by > b.x && a.y + by < b.y + b.h && a.y + a.h - by > b.y;
const inside = (r: Rect, [x, y]: Point, by = 0): boolean =>
  x >= r.x - by && x <= r.x + r.w + by && y >= r.y - by && y <= r.y + r.h + by;

// Words in a box: a size smaller, by 15% at most, when they'd run out of it. The fonts here may not be the ones they were
// measured with.
function fitted(
  text: string,
  size: number,
  at: Rect,
  align: "left" | "center" | "right",
): { text: Lines; spills: number } {
  let best = setText(text, size, at.w, align);
  for (const k of [0.95, 0.9, 0.85]) {
    if (best.h <= at.h + 1 && !best.broken) break;
    const next = setText(text, size * k, at.w, align);
    if (next.h >= best.h && !(best.broken && !next.broken)) continue;
    best = next;
  }
  return { text: best, spills: Math.max(0, Math.round(best.h - at.h - 1)) };
}
export function gridOf(t: TableEl): Grid {
  const xs = [t.x];
  for (const c of t.cols) xs.push(xs.at(-1)! + c.w);
  const ys = [t.y];
  const cells = t.rows.map((r, y) => {
    const row = t.cols.map((c) =>
      setText(r.cells[c.id], t.size, c.w - 2 * PAD.x, t.aligns[c.id] || t.align, t.head && !y),
    );
    ys.push(ys.at(-1)! + Math.max(...row.map((s) => s.h)) + 2 * PAD.y);
    return row;
  });
  return { xs, ys, cells };
}
export function itemOf(id: string, data: Data): Item | null {
  const el = elementFrom(id, data);
  if (!el) return null;
  const item: Item = { id, el, data, box: { x: 0, y: 0, w: 0, h: 0 } };
  if (hasBox(el)) {
    item.box = { x: el.x, y: el.y, w: el.w, h: el.h };
    if (el.type === "shape" || el.type === "note") {
      const r =
        el.type === "shape" ? room(el.kind, el.w, el.h) : { left: 16, right: 16, top: 14, bottom: el.author ? 34 : 14 };
      const at = {
        x: el.x + r.left,
        y: el.y + r.top,
        w: Math.max(8, el.w - r.left - r.right),
        h: Math.max(8, el.h - r.top - r.bottom),
      };
      const { text, spills } = fitted(el.text, el.size, at, el.align);
      // In the middle of a shape, and at the top of a note or where there's too much.
      item.at = { ...at, y: el.type === "shape" && text.h < at.h ? at.y + (at.h - text.h) / 2 : at.y, h: text.h };
      item.text = text;
      item.room = at;
      item.spills = el.text.trim() ? spills : 0;
    }
  } else if (el.type === "text") {
    const text = setText(el.text || el.hint, el.size, el.wrap, el.align);
    item.text = text;
    item.box = { x: el.x, y: el.y, w: Math.max(el.wrap || text.w, el.size), h: text.h };
    item.at = item.box;
  } else if (el.type === "table") {
    item.grid = gridOf(el);
    const { xs, ys } = item.grid;
    item.box = { x: el.x, y: el.y, w: xs.at(-1)! - el.x, h: ys.at(-1)! - el.y };
  }
  return item;
}

// `was`: the one before, whose elements that are the same are used again.
export function sceneOf(board: Board, page: string, was: Scene | null = null): Scene {
  const by = new Map<string, Item>();
  const items: Item[] = [];
  for (const id of stacked(board)) {
    const data = board.elements.get(id)!;
    if (pageOf(board, id, data) !== page) continue;
    const had = was?.by.get(id);
    const item = had && had.data === data ? had : itemOf(id, data);
    if (!item) continue;
    by.set(id, item);
    items.push(item);
  }
  const arrows = arrowsOf(items, was?.by);
  items.forEach((item, n) => {
    const arrow = arrows.get(item.id);
    if (!arrow) {
      // What it joined has gone from the page.
      if (item.path) by.set(item.id, (items[n] = itemOf(item.id, item.data)!));
      return;
    }
    const { path } = arrow;
    const had = was?.by.get(item.id);
    const points = [...path.points, ...(path.curve ? [path.label] : [])];
    items[n] =
      had?.path === path && had.data === item.data
        ? had
        : { ...item, ...arrow, box: around(points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))! };
    by.set(item.id, items[n]);
  });
  return { page, items: items.filter((i) => i.el.type !== "arrow" || i.path), by };
}
// All there is to see of one, its section's title and its arrow's label too.
export const shownBox = (i: Item): Rect =>
  i.el.type === "container"
    ? { ...i.box, y: i.box.y - TITLE, h: i.box.h + TITLE }
    : i.text && i.at
      ? union(i.box, { x: i.at.x, y: i.at.y, w: Math.max(i.text.w, 1), h: i.text.h })
      : i.box;
export const boundsOf = (s: Scene): Rect | null => around(s.items.map(shownBox));

// The one on top at a place. A section is only its edge and its title, so what's in it can be pressed and dragged round;
// `by`: how near a line counts. Of one that's turned, the place it would be at if it weren't.
export function hit(s: Scene, at: Point, by = 6): Item | null {
  for (let n = s.items.length - 1; n >= 0; n--) {
    const i = s.items[n];
    const p = i.el.turn ? about(middle(i.box), at, -i.el.turn) : at;
    if (
      i.el.type === "arrow"
        ? offLine(i.path!, p) <= by
        : i.el.type === "stroke"
          ? offPoints(i.el.points, p) <= by / 2 + i.el.width / 2
          : i.el.type === "container"
            ? inside({ ...i.box, y: i.box.y - TITLE, h: TITLE }, p) ||
              (inside(i.box, p, by) &&
                !inside({ x: i.box.x + by, y: i.box.y + by, w: i.box.w - 2 * by, h: i.box.h - 2 * by }, p))
            : inside(i.box, p, i.el.type === "text" ? 4 : 0)
    )
      return i;
  }
  return null;
}
// A place turned about another.
export function about([cx, cy]: Point, [x, y]: Point, degrees: number): Point {
  const a = (degrees * Math.PI) / 180;
  return [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
}
// What an arrow would join to there: anything but a line or a section.
export function joins(s: Scene, p: Point, not: string[] = []): Item | null {
  for (let n = s.items.length - 1; n >= 0; n--) {
    const i = s.items[n];
    if (
      i.el.type !== "arrow" &&
      i.el.type !== "stroke" &&
      i.el.type !== "container" &&
      !not.includes(i.id) &&
      inside(i.box, p, 4)
    )
      return i;
  }
  return null;
}
