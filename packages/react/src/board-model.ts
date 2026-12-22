import { field, record } from "./data.js";
import { jsonObject, natural, number, text } from "./files.js";
import type { Rows } from "./registry.js";
import type { Box } from "./viewport.js";

export function readBoard(source: string) {
  const raw = jsonObject(source);
  if (
    raw.v !== 1 ||
    (raw.order !== undefined && (!Array.isArray(raw.order) || !raw.order.every((id) => typeof id === "string")))
  )
    throw Error("Invalid board.");
  return raw;
}

export type Item = Record<string, unknown>;
export type Point = [number, number];
const sizes = new Map([
  ["small", 14],
  ["body", 16],
  ["large", 28],
  ["title", 48],
  ["huge", 96],
]);
export const font = (item: Item) => number(item.size, sizes.get(text(item.size)) ?? 16);
export const point = (p: unknown): Point => (Array.isArray(p) ? [number(p[0]), number(p[1])] : [0, 0]);
export const ordered = (value: unknown) =>
  Object.entries(record(value) ? value : {}).sort(
    ([key, a], [other, b]) => number(field(a, "at")) - number(field(b, "at")) || natural(key, other),
  );
export const colWidth = (col: unknown) => Math.min(800, Math.max(48, number(field(col, "w"), 160)));

export function boardPages(rows: Rows) {
  const extra = field(rows["board/pages"], "pages");
  const entries = ordered({ p1: { at: Number.MIN_SAFE_INTEGER }, ...(record(extra) ? extra : {}) });
  const result: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  function add(parent = "", depth = 0) {
    if (depth > 8) return;
    for (const [id, p] of entries) {
      if (field(p, "gone") || seen.has(id) || text(field(p, "parent")) !== parent) continue;
      seen.add(id);
      result.push({ id, name: "› ".repeat(depth) + text(field(p, "name"), id === "p1" ? "Page 1" : id) });
      add(id, depth + 1);
    }
  }
  add();
  if (!seen.has("p1")) result.unshift({ id: "p1", name: "Page 1" });
  return result;
}

export function boardItems(model: Item, rows: Rows, page: string) {
  const order = field(rows["board/meta"], "order") ?? model.order;
  const ranks = new Map(Array.isArray(order) ? order.map((id, i) => [id, i]) : []);
  const items = new Map<string, Item>();
  for (const [path, row] of Object.entries(rows)) {
    if (!/^elements\/[^/]+$/.test(path) || !record(row) || typeof row.type !== "string") continue;
    if (text(row.page, "p1") === page) items.set(path.slice("elements/".length), row);
  }
  return [...items].sort(([a], [b]) => (ranks.get(a) ?? -1) - (ranks.get(b) ?? -1) || natural(a, b));
}
export function pointBounds(points: Point[]): Box {
  if (!points.length) return { x: 0, y: 0, w: 1, h: 1 };
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  return { x, y, w: Math.max(1, Math.max(...xs) - x), h: Math.max(1, Math.max(...ys) - y) };
}
export function elementBox(item: Item): Box {
  const x = number(item.x),
    y = number(item.y),
    size = font(item);
  if (item.type === "table") {
    const width = ordered(item.cols).reduce((sum, [, col]) => sum + colWidth(col), 0);
    return { x, y, w: width, h: ordered(item.rows).length * (size * 1.5 + 16) };
  }
  if (item.type === "stroke" && Array.isArray(item.points)) return pointBounds(item.points.map(point));
  if (item.type === "text") {
    const lines = text(item.text).split("\n");
    const w = number(item.wrap, Math.max(40, ...lines.map((l) => l.length * size * 0.58)));
    return {
      x,
      y,
      w,
      h:
        lines.reduce((n, line) => n + Math.max(1, Math.ceil((line.length * size * 0.55) / Math.max(w, 1))), 0) *
        size *
        1.4,
    };
  }
  return { x, y, w: number(item.w, 150), h: number(item.h, 80) };
}

const center = (b: Box): Point => [b.x + b.w / 2, b.y + b.h / 2];
function anchor(b: Box, towards: Point, side: unknown): Point {
  const [x, y] = center(b);
  if (side === "left") return [b.x, y];
  if (side === "right") return [b.x + b.w, y];
  if (side === "top") return [x, b.y];
  if (side === "bottom") return [x, b.y + b.h];
  const dx = towards[0] - x,
    dy = towards[1] - y;
  return Math.abs(dx) * b.h >= Math.abs(dy) * b.w ? [dx > 0 ? b.x + b.w : b.x, y] : [x, dy > 0 ? b.y + b.h : b.y];
}
export function connector(row: Item, boxes: Map<string, Box>) {
  const source = typeof row.from === "string" ? boxes.get(row.from) : undefined;
  const target = typeof row.to === "string" ? boxes.get(row.to) : undefined;
  if ((!source && !Array.isArray(row.from)) || (!target && !Array.isArray(row.to))) return;
  const a = source ? anchor(source, target ? center(target) : point(row.to), row.fromSide) : point(row.from);
  const b = target ? anchor(target, source ? center(source) : point(row.from), row.toSide) : point(row.to);
  const [x, y] = a,
    [u, v] = b;
  const middle: Point = [(x + u) / 2, (y + v) / 2];
  if (row.bow) {
    const ratio = number(row.bowAt, 0.5),
      bow = number(row.bow);
    const control: Point = [x + (u - x) * ratio - (v - y) * bow, y + (v - y) * ratio + (u - x) * bow];
    const label: Point = [(control[0] + middle[0]) / 2, (control[1] + middle[1]) / 2];
    return { d: "M" + a + " Q" + control + " " + b, box: pointBounds([a, label, b]), label };
  }
  const points: Point[] = [a];
  if (Array.isArray(row.bends) && row.bends.length) {
    let horizontal = row.bends[0] === "h";
    for (const value of row.bends.slice(1)) {
      const [px, py] = points.at(-1)!;
      points.push(horizontal ? [number(value), py] : [px, number(value)]);
      horizontal = !horizontal;
    }
    const [px, py] = points.at(-1)!;
    points.push(horizontal ? [u, py] : [px, v]);
  } else if (x !== u && y !== v) {
    if (Math.abs(u - x) > Math.abs(v - y)) points.push([middle[0], y], [middle[0], v]);
    else points.push([x, middle[1]], [u, middle[1]]);
  }
  points.push(b);
  const end = Math.floor(points.length / 2);
  const label: Point =
    points.length % 2
      ? points[end]
      : [(points[end - 1][0] + points[end][0]) / 2, (points[end - 1][1] + points[end][1]) / 2];
  return { d: "M" + points.join(" L"), box: pointBounds(points), label };
}
