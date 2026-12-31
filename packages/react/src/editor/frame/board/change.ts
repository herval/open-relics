// What a hand does to a whiteboard, as patches of its rows. No DOM here, so what's made can be looked at alone.

import { FAR, POINTS_MAX, strokeBox } from "../../../board-shape.js";
import { COLUMN, FILLS, GROUPS_MAX, INKS, LARGEST, SMALLEST, ends, pageOf, pathOf } from "../../../board.js";
import type { Board, Data, TableEl } from "../../../board.js";
import { middle } from "../../../board-route.js";
import type { Head } from "../../../board-route.js";
import { letters, nextId } from "./rules.js";
import { GONE, isObj } from "../../rows.js";
import type { RowChanges } from "../../rows.js";
import { PAD, TITLE, about, around, holds } from "./scene.js";
import type { Item, Scene } from "./scene.js";
import type { Point, Rect } from "../../../board-route.js";

export const whole = (n: number): number => Math.max(-FAR, Math.min(FAR, Math.round(n)));
export const spot = ([x, y]: Point): [x: number, y: number] => [whole(x), whole(y)];
export const sized = (n: number, least = SMALLEST): number => Math.max(least, Math.min(LARGEST, Math.round(n)));
type Fields = [id: string, set: Data][];
export const changed = (list: Fields): RowChanges => Object.fromEntries(list.map(([id, set]) => [pathOf(id), { set }]));
export const added = (list: [id: string, data: Data][]): RowChanges =>
  Object.fromEntries(list.map(([id, put]) => [pathOf(id), { put }]));

// Those picked, with all that's in the sections among them: what a drag takes along. Locked ones stay where they are.
export function along(s: Scene, ids: Iterable<string>): Set<string> {
  const all = new Set<string>();
  for (const id of ids) {
    const i = s.by.get(id);
    if (!i || i.el.locked) continue;
    all.add(id);
    if (i.el.type === "container")
      for (const o of s.items)
        if (!o.el.locked && o.id !== id && o.el.type !== "arrow" && holds(i.box, o.box)) all.add(o.id);
  }
  // An arrow's own ends go with it, or with the section they're in.
  for (const o of s.items) {
    if (o.el.type !== "arrow" || o.el.locked || all.has(o.id)) continue;
    const ends = [o.el.from, o.el.to];
    if (
      ends.some((e) => typeof e !== "string") &&
      ends.every((e) =>
        typeof e === "string"
          ? all.has(e)
          : [...all].some(
              (id) =>
                s.by.get(id)?.el.type === "container" && holds(s.by.get(id)!.box, { x: e[0], y: e[1], w: 0, h: 0 }),
            ),
      )
    )
      all.add(o.id);
  }
  return all;
}
// Where one is that may not say.
const at = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
export function moved(s: Scene, ids: ReadonlySet<string>, dx: number, dy: number): RowChanges {
  if (!Math.round(dx) && !Math.round(dy)) return {};
  const out: Fields = [];
  for (const { id, el, data } of s.items) {
    if (el.locked) continue;
    if (el.type !== "arrow") {
      if (ids.has(id)) out.push([id, { x: whole(at(data.x) + dx), y: whole(at(data.y) + dy) }]);
      continue;
    }
    // An arrow follows what it joins. Its own places go with it, and its turns when both of its ends go.
    const to: Data = {};
    for (const k of ["from", "to"] as const) {
      const end = el[k];
      if (typeof end !== "string" && ids.has(id)) to[k] = [whole(end[0] + dx), whole(end[1] + dy)];
    }
    if (el.bends && [el.from, el.to].every((end) => ids.has(typeof end === "string" ? end : id)))
      to.bends = turned(el.bends, dx, dy);
    if (Object.keys(to).length) out.push([id, to]);
  }
  return changed(out);
}
// An arrow's turns, as far along as its ends: across and down by turns.
const turned = ([first, ...at]: readonly unknown[], dx: number, dy: number): unknown[] => [
  first,
  ...at.map((n, i) => Math.round((n as number) + ((first === "h") === (i % 2 === 0) ? dx : dy))),
];

// A box pulled by one of its handles ("n", "se", …). `square`: its shape stays.
export function pulled(b: Rect, by: string, dx: number, dy: number, square = false): Rect {
  let [l, t, r, d] = [b.x, b.y, b.x + b.w, b.y + b.h];
  const fit = (n: number) => sized(n, SMALLEST * 2);
  if (by.includes("e")) r = l + fit(b.w + dx);
  if (by.includes("w")) l = r - fit(b.w - dx);
  if (by.includes("s")) d = t + fit(b.h + dy);
  if (by.includes("n")) t = d - fit(b.h - dy);
  if (square && by.length === 2) {
    const k = Math.max((r - l) / b.w, (d - t) / b.h);
    const [w, h] = [fit(b.w * k), fit(b.h * k)];
    if (by.includes("w")) l = r - w;
    else r = l + w;
    if (by.includes("n")) t = d - h;
    else d = t + h;
  }
  return { x: whole(l), y: whole(t), w: r - l, h: d - t };
}
export function resized({ id, el, box }: Item, by: string, dx: number, dy: number, square = false): RowChanges {
  if (el.locked || el.type === "arrow" || el.type === "table") return {};
  const to = pulled(box, by, dx, dy, square);
  if (el.turn) {
    // It turns about its middle, which has gone: what wasn't pulled stays where it was seen.
    const [[x, y], [cx, cy]] = [middle(box), middle(to)];
    const [tx, ty] = about([0, 0], [x - cx, y - cy], el.turn);
    [to.x, to.y] = spot([to.x + x - cx - tx, to.y + y - cy - ty]);
  }
  // Words with no box have a width to wrap at, and are as tall as that makes them.
  const text = { x: to.x, ...(el.turn ? { y: to.y } : {}), wrap: Math.max(24, to.w) };
  return changed([
    [id, el.type === "stroke" ? scaled(el.points, el.width, to) : el.type === "text" ? text : { ...to }],
  ]);
}
// A pen line as large as a box, its pen the same.
function scaled(points: readonly Point[], width: number, to: Rect): Data {
  const was = strokeBox(points, width);
  const [kx, ky] = (
    [
      ["w", was.w],
      ["h", was.h],
    ] as const
  ).map(([k, w]) => (w - width > 0.5 ? Math.max(0.01, (to[k] - width) / (w - width)) : 1));
  return lineFrom(
    points.map(([x, y]): Point => [
      to.x + width / 2 + (x - was.x - width / 2) * kx,
      to.y + width / 2 + (y - was.y - width / 2) * ky,
    ]),
  );
}
// Points on the board as a pen line keeps them: from its first one.
function lineFrom(points: readonly Point[]): { x: number; y: number; points: number[] } {
  const [x, y] = [whole(points[0][0]), whole(points[0][1])];
  return { x, y, points: points.flatMap((p) => [tenth(p[0] - x), tenth(p[1] - y)]) };
}
const tenth = (n: number): number => Math.round(n * 10) / 10;
// One drawn by hand, as it's kept: its points no nearer one another than `near`, and the shake of a hand taken out.
export function drawnLine(points: readonly Point[], near: number): { x: number; y: number; points: number[] } {
  const last = points[points.length - 1];
  let some: Point[] = [];
  for (let by = near; ; by *= 1.5) {
    some = [points[0]];
    for (const p of points)
      if (Math.hypot(p[0] - some[some.length - 1][0], p[1] - some[some.length - 1][1]) >= by) some.push(p);
    if (some.length < POINTS_MAX) break;
  }
  if (some.length < 2 || some[some.length - 1] !== last) some.push(last);
  return lineFrom(
    some.map((p, i): Point =>
      i && i < some.length - 1
        ? [(some[i - 1][0] + 2 * p[0] + some[i + 1][0]) / 4, (some[i - 1][1] + 2 * p[1] + some[i + 1][1]) / 4]
        : p,
    ),
  );
}
export const columnPulled = (i: Item, n: number, dx: number): RowChanges => {
  const c = i.el.type === "table" ? i.el.cols[n] : null;
  const w = c && Math.max(COLUMN.min, Math.min(COLUMN.max, Math.round(c.w + dx)));
  return c ? changed([[i.id, { cols: { [c.id]: { w } } }]]) : {};
};
export const without = (ids: Iterable<string>): RowChanges =>
  Object.fromEntries([...ids].map((id) => [pathOf(id), null]));

// Another of each, with the arrows between them, and where they go: beside, or on another page. An arrow of which only one
// end comes along stays joined to the other, when that's on the page they go to.
export function copied(b: Board, ids: Iterable<string>): [id: string, data: Data][] {
  const take = new Set([...ids].filter((id) => b.elements.has(id)));
  for (const [id, d] of b.elements)
    if (d.type === "arrow" && ends(d).length === 2 && ends(d).every((e) => take.has(e))) take.add(id);
  return [...take].map((id) => [id, b.elements.get(id)!]);
}
export function pasted(
  b: Board,
  what: [id: string, data: Data][],
  dx: number,
  dy: number,
  page: string,
  locks = false, // those that are locked are there too
): [id: string, data: Data][] {
  const has = new Set(b.elements.keys());
  const now = new Map<string, string>();
  for (const [id] of what) {
    const to = nextId(has);
    has.add(to);
    now.set(id, to);
  }
  const groups = new Map<unknown, string>();
  const end = (e: unknown) =>
    Array.isArray(e)
      ? [whole(e[0] + dx), whole(e[1] + dy)]
      : typeof e === "string"
        ? (now.get(e) ?? (b.elements.has(e) && pageOf(b, e) === page ? e : null))
        : null;
  const out: [string, Data][] = [];
  for (const [id, d] of what) {
    const { locked, page: _, ...data } = d;
    if (locks && locked) data.locked = locked;
    if (typeof d.x === "number") data.x = whole(d.x + dx);
    if (typeof d.y === "number") data.y = whole(d.y + dy);
    if (d.type === "arrow") {
      Object.assign(data, { from: end(d.from), to: end(d.to) });
      if (!data.from || !data.to || data.from === data.to) continue;
      // Its turns go with it, and not without what it joined.
      if (Array.isArray(d.bends) && ends(d).every((e) => now.has(e))) data.bends = turned(d.bends, dx, dy);
      else delete data.bends;
    }
    if (page !== "p1") data.page = page;
    if (Array.isArray(d.groups))
      data.groups = d.groups.map((g) => {
        if (!groups.has(g)) groups.set(g, newGroup());
        return groups.get(g);
      });
    out.push([now.get(id)!, data]);
  }
  return out;
}
const newGroup = (): string => `g${letters(8)}`;

// Grouped: what's picked goes as one from then on. The last group an element names is the one round all the others.
export function grouped(items: Item[]): RowChanges {
  const g = newGroup();
  const some = items.filter((i) => i.el.groups.length < GROUPS_MAX);
  return changed(some.map((i) => [i.id, { groups: [...i.el.groups, g] }]));
}
export const ungrouped = (items: Item[]): RowChanges =>
  changed(
    items
      .filter((i) => i.el.groups.length)
      .map((i) => [i.id, { groups: i.el.groups.length > 1 ? i.el.groups.slice(0, -1) : GONE }]),
  );
// The ones that go with those picked, as they're in a group with one of them.
export function together(s: Scene, ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const of = new Set<string>();
  for (const id of ids) {
    const g = s.by.get(id)?.el.groups.at(-1);
    if (g) of.add(g);
    else if (s.by.has(id)) out.add(id);
  }
  if (of.size) for (const i of s.items) if (of.has(i.el.groups.at(-1) || "")) out.add(i.id);
  return out;
}

const FILLED = new Set(["shape", "note", "container", "table"]);
const INKED = new Set(["arrow", "text", "stroke"]);
// What colors there are to pick for these: fills when any has one, inks when they're all lines and words.
export const colorsFor = (items: Item[]): { names: readonly string[]; fill: boolean } | null =>
  items.some((i) => FILLED.has(i.el.type))
    ? { names: FILLS, fill: true }
    : items.some((i) => INKED.has(i.el.type))
      ? { names: INKS, fill: false }
      : null;
export const colored = (items: Item[], color: string): RowChanges =>
  withField(items, colorsFor(items)?.fill ? FILLED : INKED, { color });
export const withField = (items: Item[], types: ReadonlySet<string>, data: Data): RowChanges =>
  changed(items.filter((i) => types.has(i.el.type)).map((i) => [i.id, data]));
// Its heads by the name they have in the format, and not by the older one.
export const headed = (items: Item[], heads: [Head, Head]): RowChanges =>
  changed(items.map((i) => [i.id, { heads, ...("head" in i.data ? { head: GONE } : {}) }]));

/* ---------- a table ---------- */

const key = (of: object, letter: string): string => {
  let n = 1;
  while (Object.hasOwn(of, `${letter}${n}`)) n++;
  return `${letter}${n}`;
};
// Its columns or rows as they'd be numbered with room for one at `n`.
function between(d: Data, k: "cols" | "rows", ids: string[], n: number): { at: number; others: Data } {
  const of = d[k] as Record<string, Data>;
  const at = ids.map((id) => (typeof of[id].at === "number" ? (of[id].at as number) : NaN));
  const [p, q] = [at[n - 1] ?? (at[0] ?? 1) - 2, at[n] ?? (at.at(-1) ?? 0) + 2];
  if (at.every((x, i) => Number.isFinite(x) && (!i || x > at[i - 1])) && (p + q) / 2 > p && (p + q) / 2 < q)
    return { at: (p + q) / 2, others: {} };
  return { at: n + 1, others: Object.fromEntries(ids.map((id, i) => [id, { at: i < n ? i + 1 : i + 2 }])) };
}
export function rowAdded(i: Item, t: TableEl, n: number): RowChanges {
  const { at, others } = between(
    i.data,
    "rows",
    t.rows.map((r) => r.id),
    n,
  );
  return changed([[i.id, { rows: { ...others, [key(i.data.rows as object, "r")]: { at } } }]]);
}
export function columnAdded(i: Item, t: TableEl, n: number): RowChanges {
  const { at, others } = between(
    i.data,
    "cols",
    t.cols.map((c) => c.id),
    n,
  );
  const w = t.cols[n - 1]?.w || t.cols[0]?.w || COLUMN.new;
  return changed([[i.id, { cols: { ...others, [key(i.data.cols as object, "c")]: { at, w } } }]]);
}
// What a table says of one of its rows or columns, taken out of it.
const said = (of: unknown, id: string): Data => (isObj(of) && Object.hasOwn(of, id) ? { [id]: GONE } : {});
// The last row or column there is stays.
export const rowRemoved = (i: Item, t: TableEl, id: string): RowChanges =>
  t.rows.length < 2 ? {} : changed([[i.id, { rows: { [id]: GONE }, fills: said(i.data.fills, id) }]]);
export function columnRemoved(i: Item, t: TableEl, id: string): RowChanges {
  if (t.cols.length < 2) return {};
  const inEach = (of: unknown): Data =>
    Object.fromEntries(
      Object.entries(isObj(of) ? of : {}).flatMap(([row, cells]) => {
        const cell = said(cells, id);
        return Object.keys(cell).length ? [[row, cell]] : [];
      }),
    );
  const { rows, fills, aligns } = i.data;
  return changed([
    [i.id, { cols: { [id]: GONE }, rows: inEach(rows), fills: inEach(fills), aligns: said(aligns, id) }],
  ]);
}
export const blankTable = (cols = 3, rows = 3): Data => ({
  type: "table",
  cols: Object.fromEntries(Array.from({ length: cols }, (_, i) => [`c${i + 1}`, { at: i + 1, w: COLUMN.new }])),
  rows: Object.fromEntries(Array.from({ length: rows }, (_, i) => [`r${i + 1}`, { at: i + 1 }])),
});
export function cellAt(i: Item, [x, y]: Point): { row: number; col: number } | null {
  if (!i.grid) return null;
  // The last that starts before it.
  const at = (from: number[], p: number) => Math.max(0, from.slice(1, -1).filter((n) => n <= p).length);
  return { row: at(i.grid.ys, y), col: at(i.grid.xs, x) };
}
export const cellBox = (i: Item, row: number, col: number): Rect => {
  const { xs, ys } = i.grid!;
  return {
    x: xs[col] + PAD.x,
    y: ys[row] + PAD.y,
    w: xs[col + 1] - xs[col] - 2 * PAD.x,
    h: ys[row + 1] - ys[row] - 2 * PAD.y,
  };
};
// The box a section's title is typed in.
export const titleBox = (b: Rect): Rect => ({ x: b.x + 2, y: b.y - TITLE + 3, w: Math.max(80, b.w - 4), h: 20 });

/* ---------- lining up ---------- */

export interface Guide {
  x?: number;
  y?: number;
  from: number;
  to: number;
}
// How much more a box goes to line up with another's edge or middle, and the lines that shows.
export function lined(b: Rect, others: Rect[], near: number): { dx: number; dy: number; guides: Guide[] } {
  const marks = (p: number, size: number) => [p, p + size / 2, p + size];
  const guides: Guide[] = [];
  const best = (of: (r: Rect) => number[]): number => {
    let d = Infinity;
    for (const o of others) for (const p of of(o)) for (const q of of(b)) if (Math.abs(p - q) < Math.abs(d)) d = p - q;
    return Math.abs(d) <= near ? d : 0;
  };
  const across = (r: Rect) => marks(r.x, r.w);
  const down = (r: Rect) => marks(r.y, r.h);
  const [dx, dy] = [best(across), best(down)];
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
