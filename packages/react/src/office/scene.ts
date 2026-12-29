import type { Picture } from "./pictures.js";

// What a slide shows, in its own pixels and from back to front: what the page's measurements become, and what the
// PowerPoint file is written from.
export type Point = [x: number, y: number];
export type Box = { x: number; y: number; w: number; h: number };
export type Color = { hex: string; alpha: number };
/** Its angle runs clockwise from left to right. One with a center is round, and ends at the farthest corner. */
export type Gradient = { stops: [at: number, color: Color][]; angle?: number; center?: Point };
export type Paint = Color | Gradient;
/** A picture and where all of it would be, of which its shape shows a part. */
export type Placed = { picture: Picture; at: Box; alpha?: number; gray?: boolean };
export type Line = {
  width: number;
  color: Color;
  dash?: "dash" | "sysDash" | "sysDot";
  round?: boolean;
  start?: boolean;
  end?: boolean;
};
export type Command =
  | [name: "M" | "L", x: number, y: number]
  | [name: "C", x1: number, y1: number, x2: number, y2: number, x: number, y: number]
  | [name: "Z"];
export type Geometry = { preset: string; adjust?: number[] } | { path: Command[] };
export type Shadow = { x: number; y: number; blur: number; color: Color };

export type Run = {
  text: string;
  font: string;
  size: number;
  color: Paint;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  caps: boolean;
  spacing: number;
  raise: number;
  mark?: Color;
  shadow?: Shadow;
  href?: string;
  /** The slide's own number, which PowerPoint keeps right. */
  number?: boolean;
};
export type Bullet = { text?: string; number?: string; start?: number; color: Color; size: number; font?: string };
export type Paragraph = {
  runs: Run[];
  align: "l" | "ctr" | "r" | "just";
  rtl: boolean;
  /** Room above it, where its lines start and its first one, and how far apart they are as a share of PowerPoint's own. */
  before: number;
  left: number;
  indent: number;
  spacing: number;
  /** How far apart its tab stops are, when it has tabs. */
  tab?: number;
  /** How many lists it's in, past the first. */
  level?: number;
  bullet?: Bullet;
  enter?: number;
  leave?: number;
};
export type Body = {
  paragraphs: Paragraph[];
  /** Left, top, right, bottom. */
  insets: [number, number, number, number];
  anchor: "t" | "ctr";
  wrap: boolean;
  upright?: "vert" | "vert270" | "eaVert";
};
export type Cell = {
  body: Body;
  across: number;
  down: number;
  fill?: Color;
  /** Left, right, top, bottom. */
  edges: (Line | undefined)[];
};

export type Item = Box & {
  name?: string;
  /** Its id in the page, by which one slide's follows from another's. */
  id?: string;
  alt?: string;
  href?: string;
  turn?: number;
  /** The clicks it comes in and leaves at. */
  enter?: number;
  leave?: number;
} & (
    | {
        kind: "shape";
        geometry: Geometry;
        fill?: Paint | Placed;
        line?: Line;
        shadow?: Shadow;
        soft?: number;
        body?: Body;
        title?: boolean;
      }
    | { kind: "line"; line: Line; from: Point; to: Point }
    | { kind: "table"; columns: number[]; rows: number[]; cells: (Cell | "across" | "down" | "both")[][] }
    | { kind: "group"; items: Item[] }
  );
export type Shape = Extract<Item, { kind: "shape" }>;
export type Scene = { ground?: Paint | Placed; items: Item[]; size: [number, number] };

export const isColor = (paint: object): paint is Color => "hex" in paint;
export const isPlaced = (paint: object): paint is Placed => "picture" in paint;

const CURVE = 0.5523;
/** A box with a radius for each corner, from the top left and clockwise. */
export function rounded({ x, y, w, h }: Box, [a, b, c, d]: Point[]): Command[] {
  const k = 1 - CURVE;
  const right = x + w;
  const bottom = y + h;
  return [
    ["M", x + a[0], y],
    ["L", right - b[0], y],
    ["C", right - b[0] * k, y, right, y + b[1] * k, right, y + b[1]],
    ["L", right, bottom - c[1]],
    ["C", right, bottom - c[1] * k, right - c[0] * k, bottom, right - c[0], bottom],
    ["L", x + d[0], bottom],
    ["C", x + d[0] * k, bottom, x, bottom - d[1] * k, x, bottom - d[1]],
    ["L", x, y + a[1]],
    ["C", x, y + a[1] * k, x + a[0] * k, y, x + a[0], y],
    ["Z"],
  ];
}
export const polygon = (points: Point[]): Command[] => [
  ...points.map(([x, y], i): Command => [i ? "L" : "M", x, y]),
  ["Z"],
];

/** The points along a path, close enough together to pass for its curves. */
export function flatten(path: Command[]): Point[] {
  const points: Point[] = [];
  for (const command of path) {
    if (command[0] === "Z") continue;
    if (command[0] !== "C") {
      points.push([command[1], command[2]]);
      continue;
    }
    const [, x1, y1, x2, y2, x, y] = command;
    const [x0, y0] = points[points.length - 1];
    if (x0 === x && y0 === y) continue;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const at = (a: number, b: number, c: number, d: number) =>
        a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3;
      points.push([at(x0, x1, x2, x), at(y0, y1, y2, y)]);
    }
  }
  return points;
}

const side = ([ax, ay]: Point, [bx, by]: Point, [x, y]: Point) =>
  ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / (Math.hypot(bx - ax, by - ay) || 1);
export const inside = (points: Point[], area: Point[], slack = 0.75) =>
  points.every((p) => area.every((a, i) => side(a, area[(i + 1) % area.length], p) >= -slack));
/** The part of a shape that's in an area without dents, whose corners go clockwise. */
export function cut(points: Point[], area: Point[]): Point[] {
  return area.reduce((left, a, i) => {
    const b = area[(i + 1) % area.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) return left;
    return left.flatMap((p, j) => {
      const q = left[(j + 1) % left.length];
      const from = side(a, b, p);
      const to = side(a, b, q);
      const kept: Point[] = from >= 0 ? [p] : [];
      if (from >= 0 !== to >= 0) {
        const t = from / (from - to);
        kept.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
      return kept;
    });
  }, points);
}
export function bounds(points: Point[]): Box {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export const pathPoints = (path: Command[]): Point[] =>
  path.flatMap((c): Point[] =>
    c[0] === "Z"
      ? []
      : c[0] === "C"
        ? [
            [c[1], c[2]],
            [c[3], c[4]],
            [c[5], c[6]],
          ]
        : [[c[1], c[2]]],
  );
export const mapPath = (path: Command[], map: (x: number, y: number) => Point): Command[] =>
  path.map((c): Command => {
    if (c[0] === "Z") return c;
    if (c[0] === "C") return ["C", ...map(c[1], c[2]), ...map(c[3], c[4]), ...map(c[5], c[6])];
    return [c[0], ...map(c[1], c[2])];
  });

/** Where a point goes in a turn around another. */
export function turned([px, py]: Point, x: number, y: number, angle: number): Point {
  const a = (angle * Math.PI) / 180;
  const [dx, dy] = [px - x, py - y];
  return [x + dx * Math.cos(a) - dy * Math.sin(a), y + dx * Math.sin(a) + dy * Math.cos(a)];
}
/** Turns something around a point. */
export function turn(item: Item, x: number, y: number, angle: number) {
  const middle: Point = [item.x + item.w / 2, item.y + item.h / 2];
  const [cx, cy] = turned(middle, x, y, angle);
  move(item, cx - middle[0], cy - middle[1]);
  item.turn = ((item.turn ?? 0) + angle) % 360;
}
function move(item: Item, dx: number, dy: number) {
  const shift = (x: number, y: number): Point => [x + dx, y + dy];
  [item.x, item.y] = shift(item.x, item.y);
  if (item.kind === "group") for (const each of item.items) move(each, dx, dy);
  if (item.kind === "line") {
    item.from = shift(...item.from);
    item.to = shift(...item.to);
  }
  if (item.kind === "shape") {
    if ("path" in item.geometry) item.geometry = { path: mapPath(item.geometry.path, shift) };
    if (item.fill && isPlaced(item.fill)) {
      const { picture, at } = item.fill;
      const [px, py] = shift(at.x, at.y);
      item.fill = { picture, at: { ...at, x: px, y: py } };
    }
  }
}
