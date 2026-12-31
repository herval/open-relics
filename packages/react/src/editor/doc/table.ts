// A table: its rows are lines of the Markdown, and how it looks is on the line under it. Each cell is written in its own
// place in its row, and the others stay as they are.

import { pairs } from "../pairs.js";
import { lineOf, newId, same, type Line, type Table } from "./blocks.js";
import { escaped as plainly, fresh, inlineOf, readsBy, rewritten, type Names, type Reads, type Words, type Written } from "./words.js";

export type Align = "left" | "center" | "right";
export type Cell = readonly [row: number, column: number];
/** How a table looks: px of its columns, colors of its cells, and those that take up more than their own place. */
export interface Looks {
  readonly widths: readonly number[];
  readonly fills: ReadonlyMap<string, string>;
  readonly spans: ReadonlyMap<string, readonly [columns: number, rows: number]>;
}
const key = (row: number, column: number): string => `${row},${column}`;
const cellOf = (at: string): [number, number] => at.split(",").map(Number) as [number, number];

/* ---------- a list in a cell ---------- */

/** How a line of a cell's list starts, and what that's shown as: a point, its number, or a box that's to do or done. */
export interface Sign {
  readonly at: readonly [from: number, to: number];
  readonly depth: number;
  readonly shows: string;
}
// How an item starts: how far in it is, its sign, and its box.
const ITEM = /^([ \t]*)(?:[-*+]|(\d{1,9})[.)])(?:[ \t]+\[([ xX])\](?=[ \t]|$)[ \t]*|[ \t]+)/;
/** The signs of a cell's list. Each is written as it's read, and looks as nothing but itself. */
export function signsIn(words: Words | Written): Sign[] {
  const { from, to } = words as Partial<Written>;
  const out: Sign[] = [];
  // The number of the next one, by how far in it is.
  const next: (number | undefined)[] = [];
  let start = 0;
  for (const line of words.text.split("\n")) {
    const [all = "", before = "", digits, box] = ITEM.exec(line) ?? [];
    const at = [start, start + all.length] as const;
    start += line.length + 1;
    const own = !!all && words.marks.slice(...at).every((how, i) => !how.length && (!from || !to || to[at[0] + i] - from[at[0] + i] === 1));
    if (!own) {
      next.length = 0;
      continue;
    }
    const depth = Math.min(3, Math.floor(before.length / 2));
    const n = digits === undefined ? undefined : (next[depth] ?? Number(digits));
    next.length = depth;
    next[depth] = n === undefined ? n : n + 1;
    out.push({ at, depth, shows: box ? (box === " " ? " " : "x") : n === undefined ? "•" : `${n}.` });
  }
  return out;
}

/* ---------- its lines ---------- */

// Where each cell is in a row, with the spaces around its words.
function slots(text: string): [from: number, to: number][] {
  const [start, end] = [text.length - text.trimStart().length, text.trimEnd().length];
  const out: [number, number][] = [];
  let [from, escaped] = [start, false];
  for (let i = start; i < end; i++) {
    if (text[i] === "|" && !escaped) {
      out.push([from, i]);
      from = i + 1;
    }
    escaped = text[i] === "\\";
  }
  if (from <= end) out.push([from, end]);
  if (out.length && out[0][0] === out[0][1]) out.shift();
  if (out.length && out.at(-1)![0] === out.at(-1)![1]) out.pop();
  return out;
}
const cells = (text: string): string[] =>
  slots(text).map(([from, to]) => text.slice(from, to).trim().replaceAll("\\|", "|"));
/** Where each letter that a cell is made of is in the text of its row, and where the last ends. */
export function lettersOf(table: Table, row: number, column: number): number[] {
  const { text } = rowsOf(table)[row];
  const [from, to] = slots(text)[column] ?? [0, 0];
  const own = text.slice(from, to);
  const [out, end]: [number[], number] = [[], from + own.trimEnd().length];
  for (let i = from + own.length - own.trimStart().length; i < end; i++) {
    out.push(i);
    if (text.startsWith("\\|", i)) i++;
  }
  return [...out, end];
}
const written = (source: string): string => source.replaceAll("|", "\\|");
const rowOf = (all: readonly string[]): string => `| ${all.map(written).join(" | ")} |`;
const rowsOf = ({ lines }: Table): Line[] => [lines[0], ...lines.slice(2)];
export const sizeOf = (table: Table): { rows: number; columns: number } => ({
  rows: table.lines.length - 1,
  columns: slots(table.lines[1].text).length,
});
// A line that's the first now, or isn't any more, has something else before it.
const from = (table: Table, rows: readonly Line[], rule = table.lines[1]): Table => {
  const [was] = table.lines;
  const place = (line: Line, i: number): Line => {
    if (i ? line !== was : line === was || !table.lines.includes(line)) return line;
    const { lead: _, ...rest } = line;
    return { ...rest, tail: "" };
  };
  return { ...table, lines: [rows[0], rule, ...rows.slice(1)].map(place) };
};
const said = (line: Line, text: string): Line => (line.text === text ? line : { ...line, text });

/** How a cell would be read if it said something. */
export const readsCell = (names: Names): Reads => readsBy(names, (source) => (/\n/.test(source) ? undefined : inlineOf(source, names)));
/** A cell, or undefined when there's none there. */
export function cellAt(table: Table, row: number, column: number, names: Names): { words: Written } | undefined {
  const { rows, columns } = sizeOf(table);
  if (row < 0 || row >= rows || column < 0 || column >= columns) return undefined;
  // Words that can't be shown as such are shown as they're written.
  const source = cells(rowsOf(table)[row].text)[column] ?? "";
  return { words: inlineOf(source, names) ?? inlineOf(plainly(source), names)! };
}
// A row with this in one of its cells.
function rowWith(line: Line, column: number, source: string, columns: number): Line {
  const { text } = line;
  const all = cells(text);
  while (all.length < columns) all.push("");
  if (all[column] === source) return line;
  all[column] = source;
  const slot = slots(text)[column];
  let now = rowOf(all.slice(0, Math.max(columns, cells(text).length)));
  if (slot && /^\s*\|/.test(text)) {
    const was = text.slice(...slot);
    const [before, after] = was.trim() ? /^(\s*).*?(\s*)$/.exec(was)!.slice(1) : [];
    const own = text.slice(0, slot[0]) + (before || " ") + written(source) + (after || " ") + text.slice(slot[1]);
    if (same(cells(own).slice(0, columns), all.slice(0, columns))) now = own;
  }
  return said(line, now);
}
function withSource(table: Table, row: number, column: number, source: string): Table {
  const rows = rowsOf(table);
  const line = rowWith(rows[row], column, source, sizeOf(table).columns);
  if (line === rows[row]) return table;
  rows[row] = line;
  return from(table, rows);
}
export function withCell(table: Table, row: number, column: number, now: Words, names: Names): Table {
  const was = cellAt(table, row, column, names)?.words;
  if (!was) return table;
  const got = rewritten(was, now, readsCell(names), true) ?? fresh(now, readsCell(names), true);
  return got ? withSource(table, row, column, got.source.trim()) : table;
}

/* ---------- how it looks ---------- */

const FIELD = /(\w+)="([^"]*)"/g;
export function looksOf(table: Table): Looks {
  const fields = Object.fromEntries([...(table.attrs?.line.text ?? "").matchAll(FIELD)].map((m) => [m[1], m[2]]));
  // No cell takes up more than there is.
  const { rows, columns } = sizeOf(table);
  const sizes = [...(fields.spans ?? "").matchAll(/(\d+),(\d+):(\d+)x(\d+)/g)].map((all) => all.slice(1).map(Number));
  const spans = sizes.map(([r, c, w, h]) => [r, c, Math.min(w, columns - c), Math.min(h, rows - r)]);
  return {
    widths: fields.widths?.split(",").map((width) => Number(width) || 0) ?? [],
    fills: new Map([...(fields.fills ?? "").matchAll(/(\d+),(\d+):([#\w]+)/g)].map(([, r, c, hue]) => [key(+r, +c), hue])),
    spans: new Map(spans.filter(([, , w, h]) => w > 0 && h > 0).map(([r, c, w, h]) => [key(r, c), [w, h] as const])),
  };
}
export function withLooks(table: Table, now: Partial<Looks>): Table {
  const { widths, fills, spans } = { ...looksOf(table), ...now };
  const fields: Record<string, string> = {
    widths: widths.some(Boolean) ? widths.join(",") : "",
    fills: [...fills].map(([at, hue]) => `${at}:${hue}`).join(" "),
    spans: [...spans].filter(([, [w, h]]) => w > 1 || h > 1).map(([at, [w, h]]) => `${at}:${w}x${h}`).join(" "),
  };
  let text = (table.attrs?.line.text ?? "{:}").replace(FIELD, (all, name: string) => {
    if (!(name in fields)) return all;
    const said = fields[name] && `${name}="${fields[name]}"`;
    delete fields[name];
    return said;
  });
  const more = Object.entries(fields).flatMap(([name, said]) => (said ? [`${name}="${said}"`] : []));
  text = `{: ${[text.replace(/^\{:\s*|\s*\}\s*$/g, "").replace(/ {2,}/g, " ").trim(), ...more].filter(Boolean).join(" ")}}`;
  if (text === "{: }") {
    const { attrs: _, ...rest } = table;
    return rest;
  }
  if (text === table.attrs?.line.text) return table;
  const { gap, line } = table.attrs ?? { line: lineOf("") };
  return { ...table, attrs: { gap, line: { ...line, text } } };
}
/** The cells that aren't seen: another one is over them. */
export function covered(table: Table): Map<string, Cell> {
  const { rows, columns } = sizeOf(table);
  const out = new Map<string, Cell>();
  for (const [at, [w, h]] of looksOf(table).spans) {
    const [r, c] = cellOf(at);
    if (out.has(at)) continue;
    for (let y = r; y < Math.min(r + h, rows); y++)
      for (let x = c; x < Math.min(c + w, columns); x++) if (y !== r || x !== c) out.set(key(y, x), [r, c]);
  }
  return out;
}
/** Those that are seen of the cells in between two, or in a table's whole. */
export function cellsWithin(table: Table, a: Cell | undefined, b: Cell | undefined): [number, number][] {
  const { rows, columns } = sizeOf(table);
  const hidden = covered(table);
  const out: [number, number][] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < columns; c++) {
      if (hidden.has(key(r, c))) continue;
      if (a && b) {
        const [top, bottom] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])];
        const [left, right] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
        if (r < top || r > bottom || c < left || c > right) continue;
      }
      if (a && !b && (r < a[0] || (r === a[0] && c < a[1]))) continue;
      if (b && !a && (r > b[0] || (r === b[0] && c > b[1]))) continue;
      out.push([r, c]);
    }
  return out;
}
/** The next cell that's seen, a step on in reading order, or up and down. */
export function beside(table: Table, [row, column]: Cell, by: 1 | -1, down = false): Cell | undefined {
  const { rows, columns } = sizeOf(table);
  const hidden = covered(table);
  let [r, c] = [row, column];
  for (;;) {
    if (down) r += by;
    else {
      c += by;
      if (c < 0 || c >= columns) [r, c] = [r + by, by > 0 ? 0 : columns - 1];
    }
    if (r < 0 || r >= rows) return undefined;
    const over = hidden.get(key(r, c));
    if (!over) return [r, c];
    if (down && (over[0] !== row || over[1] !== column)) return over;
  }
}

/* ---------- its rows and columns ---------- */

const RULES: Record<Align, string> = { left: ":---", center: ":---:", right: "---:" };
export const alignsOf = (table: Table): (Align | undefined)[] =>
  cells(table.lines[1].text).map((rule) => {
    const [left, right] = [rule.startsWith(":"), rule.endsWith(":")];
    return left && right ? "center" : right ? "right" : left ? "left" : undefined;
  });
export function withAlign(table: Table, column: number, align: Align | undefined): Table {
  const rules = cells(table.lines[1].text);
  rules[column] = align ? RULES[align] : "---";
  return { ...table, lines: table.lines.map((line, i) => (i === 1 ? said(line, rowOf(rules)) : line)) };
}
// Where each row or column went: undefined for one that's gone.
type Move = (i: number) => number | undefined;
function moved(table: Table, row: Move, column: Move, now: Table): Table {
  const { widths, fills, spans } = looksOf(table);
  const place = <T>(all: ReadonlyMap<string, T>): Map<string, T> =>
    new Map(
      [...all].flatMap(([at, one]) => {
        const [r, c] = cellOf(at);
        const [y, x] = [row(r), column(c)];
        return y === undefined || x === undefined ? [] : [[key(y, x), one] as const];
      }),
    );
  // As big as from where its first went to where its last did.
  const sized = new Map(
    [...spans].flatMap(([at, [w, h]]) => {
      const [r, c] = cellOf(at);
      const [ys, xs] = [
        Array.from({ length: h }, (_, i) => row(r + i)).filter((i) => i !== undefined),
        Array.from({ length: w }, (_, i) => column(c + i)).filter((i) => i !== undefined),
      ];
      if (!ys.length || !xs.length) return [];
      const [tall, wide] = [Math.max(...ys) - Math.min(...ys) + 1, Math.max(...xs) - Math.min(...xs) + 1];
      // One that something came in between of by a move is taken apart.
      const [most, wider] = [ys.length === h ? h + 1 : ys.length, xs.length === w ? w + 1 : xs.length];
      if (tall > most || wide > wider) return [];
      return [[key(Math.min(...ys), Math.min(...xs)), [wide, tall] as const] as const];
    }),
  );
  const wide: number[] = [];
  if (widths.length) {
    const { columns } = sizeOf(now);
    for (let c = 0; c < columns; c++) wide.push(0);
    widths.forEach((width, c) => {
      const x = column(c);
      if (x !== undefined && x < columns) wide[x] = width;
    });
    for (let c = 0; c < columns; c++) wide[c] ||= 120;
  }
  return withLooks(now, { widths: wide, fills: place(fills), spans: sized });
}
const stay: Move = (i) => i;
export function addRow(table: Table, at: number): Table {
  const rows = rowsOf(table);
  const { columns } = sizeOf(table);
  rows.splice(at, 0, lineOf(rowOf(Array.from({ length: columns }, () => ""))));
  return moved(table, (r) => (r < at ? r : r + 1), stay, from(table, rows));
}
/** Undefined when nothing's left of it. */
export function dropRow(table: Table, at: number): Table | undefined {
  const rows = rowsOf(table);
  if (rows.length < 2) return undefined;
  rows.splice(at, 1);
  return moved(table, (r) => (r === at ? undefined : r < at ? r : r - 1), stay, from(table, rows));
}
const shift =
  (at: number, to: number): Move =>
  (i) =>
    i === at ? to : at < to ? (i > at && i <= to ? i - 1 : i) : i >= to && i < at ? i + 1 : i;
export function moveRow(table: Table, at: number, to: number): Table {
  const rows = rowsOf(table);
  if (at === to || !rows[to]) return table;
  rows.splice(to, 0, ...rows.splice(at, 1));
  return moved(table, shift(at, to), stay, from(table, rows));
}
// Each row with its cells changed.
function columnsWith(table: Table, change: (all: string[], rule: boolean) => void): Table {
  const { columns } = sizeOf(table);
  const lines = table.lines.map((line, i) => {
    const all = cells(line.text).slice(0, columns);
    while (all.length < columns) all.push("");
    change(all, i === 1);
    return said(line, rowOf(all));
  });
  return { ...table, lines };
}
export const addColumn = (table: Table, at: number): Table =>
  moved(
    table,
    stay,
    (c) => (c < at ? c : c + 1),
    columnsWith(table, (all, rule) => all.splice(at, 0, rule ? "---" : "")),
  );
export function dropColumn(table: Table, at: number): Table | undefined {
  if (sizeOf(table).columns < 2) return undefined;
  const now = columnsWith(table, (all) => all.splice(at, 1));
  return moved(table, stay, (c) => (c === at ? undefined : c < at ? c : c - 1), now);
}
export function moveColumn(table: Table, at: number, to: number): Table {
  if (at === to || to < 0 || to >= sizeOf(table).columns) return table;
  const now = columnsWith(table, (all) => all.splice(to, 0, ...all.splice(at, 1)));
  return moved(table, stay, shift(at, to), now);
}
export function withFill(table: Table, some: readonly Cell[], hue: string | undefined): Table {
  const fills = new Map(looksOf(table).fills);
  for (const [r, c] of some) {
    if (hue) fills.set(key(r, c), hue);
    else fills.delete(key(r, c));
  }
  return withLooks(table, { fills });
}
export function withWidth(table: Table, column: number, width: number, now: readonly number[]): Table {
  const { columns } = sizeOf(table);
  const had = looksOf(table).widths;
  const widths = Array.from({ length: columns }, (_, c) => had[c] || Math.round(now[c]) || 120);
  widths[column] = Math.max(40, Math.round(width));
  return withLooks(table, { widths });
}
/** One cell of all in between two, with the words of each. */
export function merge(table: Table, a: Cell, b: Cell, names: Names): Table {
  const some = cellsWithin(table, a, b);
  if (some.length < 2) return table;
  // All of those that are in it already.
  const spans = new Map(looksOf(table).spans);
  let [top, left, bottom, right] = [Infinity, Infinity, 0, 0];
  for (const [r, c] of some) {
    const [w, h] = spans.get(key(r, c)) ?? [1, 1];
    [top, left] = [Math.min(top, r), Math.min(left, c)];
    [bottom, right] = [Math.max(bottom, r + h - 1), Math.max(right, c + w - 1)];
    spans.delete(key(r, c));
  }
  spans.set(key(top, left), [right - left + 1, bottom - top + 1]);
  const all = some.map(([r, c]) => cells(rowsOf(table)[r].text)[c] ?? "").filter(Boolean);
  let now = table;
  for (const [r, c] of some) now = withSource(now, r, c, r === top && c === left ? all.join("<br>") : "");
  if (!inlineOf(all.join("<br>"), names)) return table;
  return withLooks(now, { spans });
}
export function unmerge(table: Table, at: Cell): Table {
  const spans = new Map(looksOf(table).spans);
  spans.delete(key(...at));
  return withLooks(table, { spans });
}
/** A table with these in its cells from one on, and as many more rows and columns as they need. */
export function filled(table: Table, [row, column]: Cell, grid: readonly (readonly Words[])[], names: Names): Table {
  const [high, wide] = [grid.length, grid.reduce((most, line) => Math.max(most, line.length), 0)];
  let now = table;
  while (sizeOf(now).columns < column + wide) now = addColumn(now, sizeOf(now).columns);
  // One that's as large as some of them would have them under it.
  const spans = [...looksOf(now).spans].filter(([at, [w, h]]) => {
    const [r, c] = cellOf(at);
    return r >= row + high || r + h <= row || c >= column + wide || c + w <= column;
  });
  now = withLooks(now, { spans: new Map(spans) });
  const { columns } = sizeOf(now);
  const rows = rowsOf(now);
  while (rows.length < row + high) rows.push(lineOf(rowOf(Array.from({ length: columns }, () => ""))));
  // Each as it would be read anywhere: there may be thousands.
  const reads = readsCell(names);
  grid.forEach((line, r) =>
    line.forEach((words, c) => {
      const got = fresh(words, reads, true);
      if (got) rows[row + r] = rowWith(rows[row + r], column + c, got.source.trim(), columns);
    }),
  );
  return from(now, rows);
}
/** What's in each cell, row by row. */
export function gridOf(table: Table, names: Names): Words[][] {
  const { rows, columns } = sizeOf(table);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_, c) => cellAt(table, r, c, names)!.words));
}
/** Where a cell is in what became of its table, or undefined when its row or its column is gone. */
export function cellIn(was: Table, now: Table, [row, column]: Cell): Cell | undefined {
  const [a, b] = [was, now].map((table) => rowsOf(table).map(({ text }) => cells(text)));
  const wide = [was, now].map((table) => sizeOf(table).columns);
  // A column by all that's in it, or where there are other rows, by its head.
  const rows = a.length === b.length ? a.length : 1;
  const [x, y] = [a, b].map((all, n) => Array.from({ length: wide[n] }, (_, c) => all.slice(0, rows).map((line) => line[c] ?? "")));
  const columns = pairs(x, y, true);
  // And a row by what's in the columns that are in both.
  const both = columns.flatMap((to, c) => (to < 0 ? [] : [[c, to]]));
  const [p, q] = [a, b].map((all, n) => all.map((line) => both.map((at) => line[at[n]] ?? "")));
  const [r, c] = [pairs(p, q, true)[row] ?? -1, columns[column] ?? -1];
  return r < 0 || c < 0 ? undefined : [r, c];
}
export const newTable = (rows: number, columns: number, more: Partial<Table> = {}): Table => {
  const blank = lineOf(rowOf(Array.from({ length: columns }, () => "")));
  const rule = lineOf(rowOf(Array.from({ length: columns }, () => "---")));
  return { depth: 0, ...more, kind: "table", id: newId(), lines: [blank, rule, ...Array.from({ length: rows - 1 }, () => blank)] };
};
