// The draft fields of a sheet that say how its cells look: merged cells, colors, and conditional formats.
import type { CSSProperties } from "react";
import { field, record } from "./data.js";
import { color as fillOf, text } from "./files.js";
import { areaOf, cellNumber, cellText, unwrap, type Area, type Column, type Row, type Tab } from "./sheet-cells.js";

/* ---------- colors ---------- */

const hex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
// Of each hue: as text on a pale fill, and as a chart's line or bar. files.tsx has the fills.
const hues: Record<string, [ink: string, mark: string]> = {
  gray: ["#4b5960", "#7d8b91"],
  red: ["#a02f2c", "#db4a45"],
  orange: ["#8f4510", "#e07526"],
  yellow: ["#735600", "#b98a00"],
  green: ["#186245", "#23945f"],
  teal: ["#0d5f63", "#0f9a94"],
  blue: ["#2358a7", "#3a76d8"],
  purple: ["#6a3da3", "#8559d6"],
  pink: ["#9b2f66", "#d9558f"],
};
const hue = (v: unknown) => (typeof v === "string" && Object.hasOwn(hues, v) ? hues[v] : undefined);
/** A color of the file's for a chart's line or bar. */
export const markOf = (v: unknown) => (hex(v) ? v : hue(v)?.[1]);

const channels = (color: string) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
function mix(from: string, to: string, share: number) {
  const other = channels(to);
  const mixed = channels(from).map((c, i) => Math.round(c + (other[i] - c) * share));
  return "#" + mixed.map((c) => c.toString(16).padStart(2, "0")).join("");
}
function contrast(a: string, b: string) {
  const [low, high] = [a, b]
    .map((color) => {
      const [r, g, b] = channels(color).map((c) => (c <= 10 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
    })
    .sort((x, y) => x - y);
  return high / low;
}
// One of the three always reads (4.5:1), whatever the fill.
const readable = (fill: string) => ["#1f302e", "#ffffff"].find((ink) => contrast(ink, fill) >= 4.5) ?? "#000000";

export type Style = { fill?: unknown; color?: unknown };
export function paint({ fill, color }: Style): CSSProperties | undefined {
  const background = hex(fill) ? fill : hue(fill) && fillOf(fill, "");
  const named = hue(color);
  let ink = hex(color) ? color : undefined;
  if (background) {
    // A hue's dark shade, its pale one on a dark fill, a darker one on a strong fill: the first that reads.
    const shades = named ? [named[0], fillOf(color, ""), mix(named[0], "#000000", 0.45)] : [];
    ink ??= shades.find((shade) => contrast(shade, background) >= 4.5) ?? readable(background);
  }
  // On the host's own paper, light or dark, a hue leans on the text color there.
  else if (named) ink = `color-mix(in srgb, ${named[1]} 62%, var(--or-text, #1f302e))`;
  return background || ink ? { background, color: ink } : undefined;
}

/** What a cell's column, row and own style say, each over the one before. */
export function styleOf(row: Row, column: Column): Style {
  const own = [row.head === true ? undefined : column.style, row.style, field(row.styles, column.id)].filter(record);
  return Object.assign({}, ...own.map(given));
}
// What a style says of the two, so one that names neither changes nothing.
function given(style: Row): Style {
  const known = Object.entries(style).filter(([key, v]) => (key === "fill" || key === "color") && (hex(v) || hue(v)));
  return Object.fromEntries(known);
}

/* ---------- merged cells ---------- */

/** `row` and `col` hold what it says. From `top` it takes up `rows` and `columns` of the cells in view. */
export type Merged = { row: number; col: number; top: number; rows: number; columns: number };
/**
 * The merged cells among rows `from` up to `to`, by each place they take up. One that starts above
 * those rows is drawn from the first of them, so what it says is there on every page it reaches.
 */
export function mergedIn(list: Row[], columns: Column[], from: number, to: number) {
  const places = new Map<string, Merged>();
  const order = new Map(columns.map(({ id }, i) => [id, i]));
  const span = (size: unknown, key: string) => Math.max(1, Math.floor(Number(field(size, key))) || 1);
  // More than any page has: a file that merges the same cells over and over stops here.
  let room = 100_000;
  for (let row = 0; row < Math.min(to, list.length); row++) {
    const merged = list[row].merged;
    if (!record(merged)) continue;
    for (const [id, size] of Object.entries(merged)) {
      const col = order.get(id);
      const down = span(size, "rows"),
        across = span(size, "columns");
      if (col === undefined || (down === 1 && across === 1)) continue;
      const top = Math.max(row, from),
        bottom = Math.min(row + down, to, list.length),
        right = Math.min(col + across, columns.length);
      if (bottom <= top) continue;
      const cell: Merged = { row, col, top, rows: bottom - top, columns: right - col };
      const taken: string[] = [];
      for (let r = top; r < bottom && room > 0; r++) for (let c = col; c < right; c++, room--) taken.push(r + ":" + c);
      if (room <= 0) return places;
      if (!taken.some((place) => places.has(place))) for (const place of taken) places.set(place, cell);
    }
  }
  return places;
}

/* ---------- conditional formats ---------- */

type Measured = [kind: "number" | "date" | "time" | "words" | "boolean", value: number | string];
// What a value is compared by, or nothing for an empty cell. Dates sort as text.
function measure(value: unknown): Measured | undefined {
  if (value === undefined || value === null || value === "") return;
  const n = cellNumber(value);
  if (n !== null) return ["number", n];
  if (typeof value === "boolean") return ["boolean", Number(value)];
  if (record(value)) {
    if (typeof value.date === "string") return ["date", value.date];
    if (typeof value.dateTime === "string") return ["date", (value.dateTime + ":00").slice(0, 19)];
    if (typeof value.time === "string") return ["time", (value.time + ":00").slice(0, 8)];
  }
  return ["words", cellText(value).toLowerCase()];
}
// A date and one with a time are compared by their days.
function to(precision: Measured, [kind, value]: Measured): Measured {
  return [kind, kind === "date" && precision[0] === kind ? String(value).slice(0, String(precision[1]).length) : value];
}

type Check = (cell: Measured, other: Measured) => boolean;
const same: Check = ([a, x], [b, y]) => a === b && x === y;
const ordered = (test: (x: number | string, y: number | string) => boolean): Check => {
  return ([a, x], [b, y]) => a === b && a !== "words" && a !== "boolean" && test(x, y);
};
const compare: Record<string, Check> = {
  "=": same,
  "<>": (cell, other) => !same(cell, other),
  "<": ordered((x, y) => x < y),
  "<=": ordered((x, y) => x <= y),
  ">": ordered((x, y) => x > y),
  ">=": ordered((x, y) => x >= y),
};
const search: Record<string, (words: string, part: string) => boolean> = {
  contains: (words, part) => words.includes(part),
  starts: (words, part) => words.startsWith(part),
  ends: (words, part) => words.endsWith(part),
};

function dayAfter(days: unknown, today: string) {
  if (!Number.isInteger(days) || Math.abs(Number(days)) > 3660) return;
  return { date: new Date(Date.parse(today) + Number(days) * 864e5).toISOString().slice(0, 10) };
}
/** Today's date where the sheet is, or where the viewer is when it doesn't say. */
export function todayIn(timeZone?: string) {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
  let format;
  try {
    format = new Intl.DateTimeFormat("en-US", { ...options, timeZone });
  } catch {
    format = new Intl.DateTimeFormat("en-US", options);
  }
  const part = Object.fromEntries(format.formatToParts(new Date()).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day}`;
}

type Rule = { area: Area; look: (row: Row, column: Column) => Style | undefined };
/** The tab's conditional formats that can be read, each with the look it gives a cell. */
export function rulesOf(tab: Tab, list: Row[], today: string): Rule[] {
  if (!Array.isArray(tab.conditionalFormats)) return [];
  const columns = new Map(tab.columns.map((column) => [column.id, column]));
  const known = (id: unknown) => id === undefined || columns.has(text(id));
  const operand = (v: unknown) =>
    !record(v) || ("column" in v ? known(v.column) : ["date", "time", "dateTime", "today"].some((key) => key in v));

  function passes(test: Row, row: Row, column: Column) {
    const tested = columns.get(text(test.column)) ?? column;
    const cell = measure(unwrap(field(row.cells, tested.id)));
    return Object.entries(test).every(([key, wanted]) => {
      if (key === "column") return true;
      if (key === "empty") return wanted === !cell;
      if (!cell) return false;
      if (Object.hasOwn(search, key))
        return cell[0] === "words" && search[key](String(cell[1]), text(wanted).toLowerCase());
      const other = measure(
        !record(wanted)
          ? wanted
          : "column" in wanted
            ? unwrap(field(row.cells, text(wanted.column)))
            : "today" in wanted
              ? dayAfter(wanted.today, today)
              : wanted,
      );
      return !!other && compare[key](to(other, cell), to(cell, other));
    });
  }
  const usable = (test: unknown): test is Row =>
    record(test) &&
    known(test.column) &&
    Object.keys(test).some((key) => key !== "column") &&
    Object.entries(test).every(
      ([key, v]) =>
        ["column", "empty"].includes(key) ||
        (Object.hasOwn(search, key) && !!text(v)) ||
        (Object.hasOwn(compare, key) && operand(v)),
    );

  function scaled(stops: unknown[], area: Area): Rule["look"] | undefined {
    const colors = stops.map((stop) => {
      const color = field(stop, "color");
      // A hue at full strength would leave its number hard to read.
      return hex(color) ? color : hue(color) && mix("#ffffff", markOf(color)!, 0.62);
    });
    if (stops.length < 2 || stops.length > 3 || !colors.every(hex)) return;
    const inside = new Set(tab.columns.slice(area.left, area.right + 1).map(({ id }) => id));
    let least = Infinity,
      greatest = -Infinity;
    for (const { cells } of list.slice(area.top, area.bottom + 1))
      for (const [id, cell] of Object.entries(record(cells) ? cells : {})) {
        const n = inside.has(id) ? cellNumber(cell) : null;
        if (n === null) continue;
        least = Math.min(least, n);
        greatest = Math.max(greatest, n);
      }
    const said = stops.map((stop) => {
      const at = field(stop, "at");
      return typeof at === "number" && Number.isFinite(at) ? at : undefined;
    });
    const first = said[0] ?? least,
      last = said.at(-1) ?? greatest;
    const points = stops.length === 2 ? [first, last] : [first, said[1] ?? first + (last - first) / 2, last];
    return (row, column) => {
      const n = cellNumber(field(row.cells, column.id));
      if (n === null) return;
      const own = said.indexOf(n),
        next = points.findIndex((point, i) => i > 0 && n <= point);
      if (own >= 0) return { fill: colors[own] };
      if (next < 0) return { fill: colors.at(-1) }; // Past the last color.
      const size = points[next] - points[next - 1];
      const share = size > 0 ? Math.max(0, (n - points[next - 1]) / size) : 0;
      return { fill: mix(colors[next - 1], colors[next], share) };
    };
  }

  // As many as the schema allows.
  return tab.conditionalFormats.slice(0, 100).filter(record).flatMap((rule) => {
    const area = areaOf(rule.range, list.length);
    if (!area) return [];
    if (Array.isArray(rule.scale)) {
      const look = scaled(rule.scale, area);
      return look ? [{ area, look }] : [];
    }
    const tests = [rule.when].flat();
    if (!record(rule.style) || !tests.length || !tests.every(usable)) return [];
    const style = given(rule.style);
    return [{ area, look: (row, column) => (tests.every((test) => passes(test, row, column)) ? style : undefined) }];
  });
}

/** A cell's look: its style, under what the first conditional format to say so gives it. */
export function lookOf(rules: Rule[], row: Row, column: Column, r: number, c: number) {
  const looks = rules
    .filter(({ area }) => r >= area.top && r <= area.bottom && c >= area.left && c <= area.right)
    .map(({ look }) => look(row, column))
    .filter((look) => look !== undefined);
  return paint(Object.assign(styleOf(row, column), ...looks.reverse()));
}
