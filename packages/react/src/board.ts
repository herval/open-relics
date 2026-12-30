// A whiteboard as the reader and the editor have it: its elements (board-element.schema.json) with what they lack filled in,
// its pages, what lies over what, and the marks in its words. A row is kept as it came, whatever else it says.

import type { Course, Head, Side } from "./board-route.js";
import { FAR, KINDS, pointsOf, strokeBox } from "./board-shape.js";
import type { Kind } from "./board-shape.js";
import { record as isObj } from "./data.js";
import { natural } from "./paths.js";

export const BOARD_JSON = "board.json";
const META = "board/meta"; // the row of what board.json says, where an app keeps one
export const PAGES = "board/pages"; // and the row of what its pages are
const ELEMENTS = "elements/";

export const ELEMENTS_MAX = 3000;
export const ROWS_MAX = 3.5 * 1024 * 1024; // bytes of all its rows
export const ROW_MAX = 200 * 1024; // and of one
export const WORDS_MAX = 4000; // characters of one element's text, or of a table's cell
export const LABEL_MAX = 200;
export const NAME_MAX = 120; // of a page's name
export const SMALLEST = 8;
export const LARGEST = 8000;
const BENDS_MAX = 12;
export const GROUPS_MAX = 8;
export const COLUMN = { min: 48, max: 800, new: 160 };
const CELLS_MAX = 20_000; // of one table: a small row can say it has millions, and those past this aren't drawn

export type Data = Record<string, unknown>;
const ID = /^(?!\.{1,40}$)[A-Za-z0-9_.~:@+-]{1,40}$/;
const PAGE_ID = /^[a-z][a-z0-9]{0,23}$/;
const HEX = /^#[0-9a-f]{6}$/i;

/* ---------- what an element says ---------- */

export const FILLS = ["yellow", "peach", "pink", "green", "blue", "purple", "white"] as const;
export const INKS = ["ink", "terracotta", "blue", "green", "purple"] as const;
// Other names a color goes by: what each is kept as.
const FILL_ALSO: Record<string, string> = {
  gray: "white",
  grey: "white",
  orange: "peach",
  red: "#f49090",
  teal: "#77ddc7",
};
const INK_ALSO: Record<string, string> = {
  gray: "#797979",
  grey: "#797979",
  red: "#dc3c3d",
  orange: "#d25f25",
  yellow: "#f2a600",
  teal: "#019c7f",
  pink: "#ce447d",
};
export const SIZES = { small: 14, body: 16, large: 28, title: 48, huge: 96 } as const;
export const SIDES: readonly Side[] = ["top", "right", "bottom", "left"];
export type Align = "left" | "center" | "right";
export const ALIGNS: readonly Align[] = ["left", "center", "right"];
export type End = string | [x: number, y: number]; // an element, or a place
export const LINE = 1.35; // a line's height, by its text's size
// A text's weight by its size, and a bold's.
export const weightOf = (size: number, bold?: boolean): number =>
  size >= 40 ? (bold ? 700 : 600) : bold ? 650 : size >= 24 ? 500 : 400;

interface Any {
  id: string;
  page: string;
  locked: boolean;
  groups: string[]; // innermost first
  turn: number; // degrees, about the middle of its box
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ShapeEl extends Any, Box {
  type: "shape";
  kind: Kind;
  color: string;
  text: string;
  size: number;
  align: Align;
  ink: string;
  stroke: string;
  hollow: boolean;
}
export interface NoteEl extends Any, Box {
  type: "note";
  color: string;
  text: string;
  size: number;
  align: Align;
  ink: string;
  tilt: number;
  author: string;
}
export interface TextEl extends Any {
  type: "text";
  x: number;
  y: number;
  text: string;
  size: number;
  color: string;
  wrap: number; // 0: each line as long as it is
  align: Align;
  hint: string;
}
// What the format calls a container, and the editor a section.
export interface SectionEl extends Any, Box {
  type: "container";
  color: string;
  text: string;
}
export interface ArrowEl extends Any, Course {
  type: "arrow";
  from: End;
  to: End;
  heads: [Head, Head];
  dash: boolean;
  color: string;
  label: string;
  weight: number;
}
export interface TableEl extends Any {
  type: "table";
  x: number;
  y: number;
  cols: { id: string; w: number }[];
  rows: { id: string; cells: Record<string, string> }[];
  head: boolean;
  color: string;
  size: number;
  align: Align;
  aligns: Record<string, Align>;
  fills: Record<string, Record<string, string>>;
}
// It fills its box and is cut where it doesn't fit; `crop` brings it closer, `x` and `y` what of it shows then.
export interface ImageEl extends Any, Box {
  type: "image";
  src: string;
  alt: string;
  href: string;
  crop: Crop | null;
}
export interface Crop {
  zoom: number;
  x: number; // 0 to 1: 0.5 is its middle
  y: number;
}
// A line drawn by hand. Its box goes round all of it, as wide as the pen.
export interface StrokeEl extends Any, Box {
  type: "stroke";
  points: [x: number, y: number][]; // places on the board
  color: string;
  width: number;
  brush: string; // "" for a pen
}
export interface OtherEl extends Any, Box {
  type: "other";
  name: string;
}
export type El = ShapeEl | NoteEl | TextEl | SectionEl | ArrowEl | TableEl | ImageEl | StrokeEl | OtherEl;
const BOXES = ["shape", "note", "container", "image", "stroke", "other"];
export const hasBox = (e: El): e is ShapeEl | NoteEl | SectionEl | ImageEl | StrokeEl | OtherEl =>
  BOXES.includes(e.type);

const num = (v: unknown, or: number, min = -FAR, max = FAR): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : or;
const str = (v: unknown, max = WORDS_MAX): string => (typeof v === "string" ? v.slice(0, max) : "");
const one = <T extends string>(v: unknown, of: readonly T[], or: T): T => (of.includes(v as T) ? (v as T) : or);
export const pxOf = (v: unknown, or: number = SIZES.body): number =>
  typeof v === "string" && Object.hasOwn(SIZES, v) ? SIZES[v as keyof typeof SIZES] : num(v, or, 8, 400);
// A color as it's drawn by name or hex: "" when it's neither.
const colorOf = (v: unknown, names: readonly string[], also: Record<string, string>): string =>
  typeof v !== "string"
    ? ""
    : names.includes(v)
      ? v
      : HEX.test(v)
        ? v.toLowerCase()
        : Object.hasOwn(also, v)
          ? also[v]
          : "";
export const fillOf = (v: unknown): string => colorOf(v, FILLS, FILL_ALSO);
export const inkOf = (v: unknown): string => colorOf(v, INKS, INK_ALSO);
const end = (v: unknown): End | null =>
  typeof v === "string" && ID.test(v)
    ? v
    : Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n))
      ? [num(v[0], 0), num(v[1], 0)]
      : null;
// What it says by names that are anybody's, "constructor" too.
const named = <T>(list: Iterable<readonly [string, T]>): Record<string, T> =>
  Object.assign(Object.create(null), Object.fromEntries(list));
// A table's columns or rows in order: by their `at`, then by name.
const inOrder = (v: unknown): [string, Data][] =>
  Object.entries(isObj(v) ? v : {})
    .filter((x): x is [string, Data] => isObj(x[1]))
    .sort(([a, x], [b, y]) => num(x.at, Infinity) - num(y.at, Infinity) || natural(a, b));

// An element as it's drawn: what it lacks filled in, what's out of bounds brought in. Null: nothing to draw (an arrow with
// no ends, a table with no cells).
export function elementFrom(id: string, d: unknown): El | null {
  if (!isObj(d) || typeof d.type !== "string") return null;
  const any: Any = {
    id,
    page: typeof d.page === "string" && PAGE_ID.test(d.page) ? d.page : FIRST,
    locked: d.locked === true,
    groups: Array.isArray(d.groups)
      ? d.groups.filter((g): g is string => typeof g === "string").slice(0, GROUPS_MAX)
      : [],
    turn: TURNS.includes(d.type) ? num(d.turn, 0, -180, 180) : 0,
  };
  if (d.type === "arrow") {
    const [from, to] = [end(d.from), end(d.to)];
    if (!from || !to) return null;
    const heads =
      Array.isArray(d.heads) && d.heads.length === 2
        ? (d.heads.map((h) => one<Head>(h, ["none", "arrow", "circle"], "none")) as [Head, Head])
        : d.head === "both"
          ? (["arrow", "arrow"] as [Head, Head])
          : d.head === "none"
            ? (["none", "none"] as [Head, Head])
            : (["none", "arrow"] as [Head, Head]);
    const bends =
      Array.isArray(d.bends) &&
      (d.bends[0] === "h" || d.bends[0] === "v") &&
      d.bends.length <= BENDS_MAX + 1 &&
      d.bends.slice(1).every((n) => Number.isFinite(n))
        ? (d.bends as ["h" | "v", ...number[]])
        : null;
    return {
      ...any,
      type: "arrow",
      from,
      to,
      fromSide: one<Side | "">(d.fromSide, SIDES, ""),
      toSide: one<Side | "">(d.toSide, SIDES, ""),
      heads,
      dash: d.dash === true,
      color: inkOf(d.color) || "ink",
      label: str(d.label, LABEL_MAX).replace(/\s*\n\s*/g, " "),
      bends,
      bow: typeof d.bow === "number" ? num(d.bow, 0, -4, 4) : null,
      bowAt: num(d.bowAt, 0.5, -0.25, 1.25),
      weight: num(d.weight, 2, 1, 6),
    };
  }
  const at = { x: num(d.x, 0), y: num(d.y, 0) };
  const [w, h] = SIZE[d.type] ?? [200, 120];
  const box = (): Box => ({
    ...at,
    w: num(d.w, w, SMALLEST, LARGEST),
    h: num(d.h, h, SMALLEST, LARGEST),
  });
  if (d.type === "shape")
    return {
      ...any,
      type: "shape",
      ...box(),
      kind: one(d.kind, KINDS, "rounded"),
      color: fillOf(d.color) || "green",
      text: str(d.text),
      size: pxOf(d.size),
      align: one(d.textAlign, ALIGNS, "center"),
      ink: inkOf(d.ink),
      stroke: inkOf(d.stroke),
      hollow: d.hollow === true,
    };
  if (d.type === "note")
    return {
      ...any,
      type: "note",
      ...box(),
      color: fillOf(d.color) || "yellow",
      text: str(d.text),
      size: pxOf(d.size),
      align: one(d.textAlign, ALIGNS, "left"),
      ink: inkOf(d.ink),
      tilt: num(d.tilt, 0, -2, 2),
      author: str(d.author, 80),
    };
  if (d.type === "container")
    return {
      ...any,
      type: "container",
      ...box(),
      color: fillOf(d.color) || "white",
      text: str(d.text).replace(/\s*\n\s*/g, " "),
    };
  if (d.type === "text")
    return {
      ...any,
      type: "text",
      ...at,
      text: str(d.text),
      size: pxOf(d.size),
      color: inkOf(d.color) || "ink",
      wrap: typeof d.wrap === "number" ? num(d.wrap, 0, 16, LARGEST) : 0,
      align: one(d.textAlign, ALIGNS, "left"),
      hint: str(d.placeholder, 200),
    };
  if (d.type === "table") {
    const cols = inOrder(d.cols)
      .slice(0, CELLS_MAX)
      .map(([k, c]) => ({ id: k, w: num(c.w, COLUMN.new, COLUMN.min, COLUMN.max) }));
    const rows = inOrder(d.rows)
      .slice(0, Math.max(1, Math.floor(CELLS_MAX / cols.length)))
      .map(([k, r]) => ({
        id: k,
        cells: named(cols.map((c) => [c.id, typeof r[c.id] === "number" ? String(r[c.id]) : str(r[c.id])])),
      }));
    if (!cols.length || !rows.length) return null;
    const aligns = named(
      Object.entries(isObj(d.aligns) ? d.aligns : {}).filter((x): x is [string, Align] =>
        ALIGNS.includes(x[1] as Align),
      ),
    );
    const fills = named(
      Object.entries(isObj(d.fills) ? d.fills : {})
        .filter((x): x is [string, Data] => isObj(x[1]))
        .map(([r, of]) => [r, named(Object.entries(of).flatMap(([c, v]) => (fillOf(v) ? [[c, fillOf(v)]] : [])))]),
    );
    return {
      ...any,
      type: "table",
      ...at,
      cols,
      rows,
      head: d.head !== false,
      color: fillOf(d.color) || "white",
      size: pxOf(d.size),
      align: one(d.textAlign, ALIGNS, "left"),
      aligns,
      fills,
    };
  }
  if (d.type === "image" && isPicture(d.src))
    return {
      ...any,
      type: "image",
      ...box(),
      src: d.src as string,
      alt: altOf(d.alt),
      href: LINK.test(str(d.href)) ? str(d.href) : "",
      crop: cropOf(d.crop),
    };
  const line = d.type === "stroke" ? pointsOf(d.points) : null;
  if (line) {
    const brush = one(d.brush, BRUSHES, "");
    const width = num(d.width, 4, 1, brush === "highlighter" ? 400 : 40);
    return {
      ...any,
      type: "stroke",
      ...strokeBox(line, width, at),
      points: line.map(([x, y]) => [at.x + x, at.y + y]),
      color: inkOf(d.color) || "ink",
      width,
      brush,
    };
  }
  return { ...any, type: "other", name: nameOf(d), ...box() };
}
const TURNS = ["shape", "note", "text", "image", "stroke"];
export const BRUSHES = ["", "pencil", "marker", "watercolor", "highlighter"] as const;
// How much some of them cover.
export const PAINT: Record<string, number> = { pencil: 0.85, watercolor: 0.5 };
const LINK = /^(https?:\/\/|#)\S{1,1990}$/;
const altOf = (v: unknown): string => str(v, 500).replace(/\s+/g, " ").trim();
const cropOf = (v: unknown): Crop | null =>
  isObj(v)
    ? ((c) => (c.zoom === 1 && c.x === 0.5 && c.y === 0.5 ? null : c))({
        zoom: num(v.zoom, 1, 1, 50),
        x: num(v.x, 0.5, 0, 1),
        y: num(v.y, 0.5, 0, 1),
      })
    : null;
const OTHER = named(
  Object.entries({
    image: "Picture",
    stroke: "Pen line",
    sticker: "Sticker",
    html: "Embed",
    timer: "Timer",
    link: "Link",
  }),
);
// How large one is that doesn't say.
const SIZE = named<[w: number, h: number]>(
  Object.entries({
    shape: [180, 120],
    note: [180, 180],
    container: [400, 300],
    image: [200, 140],
    sticker: [56, 56],
    html: [400, 300],
    timer: [200, 80],
    link: [320, 56],
  }),
);
// What one that isn't drawn is called on its box: "Picture: the new logo".
export function nameOf(d: Data): string {
  const what = OTHER[String(d.type)] || `${String(d.type)[0]?.toUpperCase() || "?"}${String(d.type).slice(1, 40)}`;
  const said = [d.alt, d.title, d.label, d.url, d.href].find((v) => typeof v === "string" && v.trim()) as
    string | undefined;
  return said ? `${what}: ${said.trim().replace(/\s+/g, " ").slice(0, 120)}` : what;
}

const isPicture = (src: unknown): boolean =>
  typeof src === "string" &&
  (/^\/?_blob\/[\w-]{1,64}(\.[a-z0-9]{2,5})?$/i.test(src) ||
    /^data:image\/(png|jpeg|webp|gif|svg\+xml)[;,]/i.test(src));

/* ---------- a board ---------- */

export const FIRST = "p1";
export interface BoardPage {
  id: string;
  name: string;
  under: string; // the page it's a page of
}
export interface Board {
  elements: ReadonlyMap<string, Data>; // each as its row is: the same object while it doesn't change
  order: readonly string[]; // back to front, those that are named
  pages: Data;
  // The rows that say its order: board.json, and board/meta where there is one, which goes before it.
  says: readonly string[];
}
export const isElement = (path: string): boolean =>
  path.startsWith(ELEMENTS) && !path.slice(ELEMENTS.length).includes("/");
export const pathOf = (id: string): string => ELEMENTS + id;
export const idOf = (path: string): string => path.slice(ELEMENTS.length);
export function boardFrom(rows: ReadonlyMap<string, unknown>): Board {
  const elements = new Map<string, Data>();
  for (const [path, row] of rows) if (isElement(path) && isObj(row)) elements.set(idOf(path), row);
  const [file, row, more] = [rows.get(BOARD_JSON), rows.get(META), rows.get(PAGES)];
  const order = (isObj(row) ? row.order : undefined) ?? (isObj(file) ? file.order : undefined);
  return {
    elements,
    order: Array.isArray(order) ? order.filter((id): id is string => typeof id === "string") : [],
    pages: isObj(more) && isObj(more.pages) ? more.pages : {},
    says: row === undefined ? [BOARD_JSON] : [BOARD_JSON, META],
  };
}

// Its elements back to front: those its order doesn't name, by their ids, and then the ones it does.
export function stacked(b: Board): string[] {
  const named = new Set(b.order);
  return [
    ...[...b.elements.keys()].filter((id) => !named.has(id)).sort(natural),
    ...[...named].filter((id) => b.elements.has(id)),
  ];
}
// Its pages in order, each with those under it after it. The first is always there.
export function pagesOf(b: Board): BoardPage[] {
  const said = Object.entries(b.pages).filter((x): x is [string, Data] => PAGE_ID.test(x[0]) && isObj(x[1]));
  const here = said.filter(([, p]) => p.gone !== true);
  if (!said.some(([id]) => id === FIRST)) here.unshift([FIRST, { at: -Infinity }]);
  const ids = new Set(here.map(([id]) => id));
  const at = (id: string, p: Data) => (typeof p.at === "number" ? p.at : id === FIRST ? -Infinity : Infinity);
  here.sort(([a, x], [b, y]) => (at(a, x) === at(b, y) ? natural(a, b) : at(a, x) - at(b, y)));
  const out: BoardPage[] = [];
  const add = (under: string, deep: number) => {
    for (const [id, p] of here) {
      const parent = typeof p.parent === "string" && ids.has(p.parent) && p.parent !== id ? p.parent : "";
      if (parent !== under || deep > 8 || out.some((x) => x.id === id)) continue;
      const name = str(p.name, NAME_MAX).replace(/\s+/g, " ").trim();
      out.push({ id, name: name || `Page ${id === FIRST ? 1 : id.replace(/^\D+/, "") || id}`, under });
      add(id, deep + 1);
    }
  };
  add("", 0);
  return out.length ? out : [{ id: FIRST, name: "Page 1", under: "" }];
}
// The page an element is on: an arrow's is the one of what it joins. Null: on a page that was deleted.
export function pageOf(b: Board, id: string, d: Data = b.elements.get(id) || {}): string | null {
  const joined = d.type === "arrow" ? ends(d).find((e) => e !== id && b.elements.has(e)) : undefined;
  const { page } = joined ? b.elements.get(joined)! : d;
  if (typeof page !== "string" || !PAGE_ID.test(page) || page === FIRST) return FIRST;
  const said = b.pages[page];
  return !isObj(said) ? FIRST : said.gone === true ? null : page;
}
// The ids of the elements that an arrow joins.
export const ends = (d: Data): string[] => [d.from, d.to].filter((e): e is string => typeof e === "string");

/* ---------- its words ---------- */

// Marks in an element's text: **bold**, *italic*, ***both***, `code` and [label](link), never one in another. A line that
// starts "- " or "1. " is an item.
export interface Run {
  text: string;
  bold?: true;
  italic?: true;
  code?: true;
  link?: string;
}
export interface Line {
  item: string; // "•" or "1."; "" for any other line
  runs: Run[];
}
const MARKS =
  /\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\s][^*\n]*?)\*|`([^`\n]+)`|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:|#)[^\s)]+)\)/g;
export function runsIn(text: string): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const m of text.matchAll(MARKS)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    at = m.index + m[0].length;
    if (m[1]) out.push({ text: m[1], bold: true, italic: true });
    else if (m[2]) out.push({ text: m[2], bold: true });
    else if (m[3]) out.push({ text: m[3], italic: true });
    else if (m[4]) out.push({ text: m[4], code: true });
    else out.push({ text: m[5], link: m[6] });
  }
  if (at < text.length || !out.length) out.push({ text: text.slice(at) });
  return out;
}
export const linesIn = (text: string): Line[] =>
  text.split("\n").map((line) => {
    // Markdown's own break is two spaces at a line's end.
    const l = line.trimEnd();
    const m = /^\s*(?:([-*•])|(\d{1,3})[.)])\s+(.*)$/.exec(l);
    return m ? { item: m[1] ? "•" : `${m[2]}.`, runs: runsIn(m[3]) } : { item: "", runs: runsIn(l) };
  });
export const plain = (text: string): string =>
  linesIn(text)
    .map((l) => (l.item ? `${l.item} ` : "") + l.runs.map((r) => r.text).join(""))
    .join("\n");
