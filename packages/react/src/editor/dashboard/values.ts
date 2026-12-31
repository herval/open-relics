// What a panel's data says, as somebody types it: a table's cells, a chart's numbers, a list's lines. Each change gives new
// data, with all that it isn't about as it was. No React and no DOM.

import { kindOf as knownKind, type ChartKind } from "../../charts/index.js";
import { record, scalar, single, type Panel } from "../../data.js";
import type { PanelData, Params } from "../../registry.js";
import { own, same } from "../rows.js";
import { numberIn } from "../view/number.js";

export { numberIn };
export type { ChartKind };
type Data = PanelData;
export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
export const wordsOf = (value: unknown): string => (scalar(value) ? String(value) : "");
export const swapped = <T>(all: readonly T[], from: number, to: number): T[] => {
  const out = [...all];
  const [one] = out.splice(from, 1);
  out.splice(to, 0, one);
  return out;
};
export const without = <T>(all: readonly T[], i: number): T[] => all.filter((_, k) => k !== i);
export const put = <T>(all: readonly T[], i: number, ...some: T[]): T[] => [...all.slice(0, i), ...some, ...all.slice(i)];
export const changed = <T>(all: readonly T[], i: number, value: T): T[] => all.map((one, k) => (k === i ? value : one));
/** `fields` that are undefined, and those that say nothing, go. */
export function withFields(row: Record<string, unknown>, fields: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === "") delete out[key];
    else out[key] = value;
  }
  return out;
}

/* ---------- numbers ---------- */

const isPlain = (text: string) => /^-?(?:0|[1-9]\d{0,14})(?:\.\d{1,12})?$/.test(text) && String(Number(text)) === text;
/** What's typed is a number when it's written as one, unless what was there before is one that's kept as words. */
export const typedAs = (typed: string, was: unknown): string | number =>
  isPlain(typed) && !(typeof was === "string" && was && numberIn(was) != null) ? Number(typed) : typed;

/** An address, as far as it's typed: undefined when it isn't one. One that's typed without its beginning gets that. */
export function addressIn(typed: string): string | undefined {
  const said = typed.trim();
  if (/^[a-z][a-z0-9+.-]*:\S+$/i.test(said) && !/^(?:javascript|vbscript):/i.test(said)) return said;
  return /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+(?::\d+)?(?:[/?#]\S*)?$/u.test(said) ? `https://${said}` : undefined;
}

/* ---------- what's shown for the filters as they are ---------- */

/** Where a panel's data is from: all of it, or what it has for one value of a filter, which goes over that. */
export interface Shown {
  data: Data;
  per?: { filter: string; value: string };
}
export function shownOf(panel: Panel, params: Params): Shown {
  const base = panel.data ?? {};
  let out: Shown = { data: base };
  for (const [filter, picked] of Object.entries(params)) {
    const value = single(picked);
    if (value === undefined) continue;
    const over = perOf(panel, filter, String(value));
    if (over) out = { data: { ...out.data, ...over }, per: { filter, value: String(value) } };
  }
  return out;
}
export function perOf(panel: Panel, filter: string, value: string): Record<string, unknown> | undefined {
  const all = record(panel.data?.per) ? own(panel.data.per, filter) : undefined;
  const over = record(all) ? own(all, value) : undefined;
  return record(over) ? over : undefined;
}
/** The types whose saved data may follow a filter. */
export const FOLLOWS: ReadonlySet<string> = new Set(["metric", "chart", "table", "list"]);

/* ---------- a table ---------- */

export const columnsOf = (data: Data): string[] => {
  const said = list(data.columns).filter(scalar).map(String);
  return said.length ? said : Object.keys(list(data.rows).find(record) ?? {});
};
export const rowsOf = (data: Data): readonly unknown[] => list(data.rows);
const cellIn = (row: unknown, columns: readonly string[], c: number): unknown =>
  Array.isArray(row) ? row[c] : record(row) ? own(row, columns[c]) : undefined;
export const cellAt = (data: Data, r: number, c: number): unknown => cellIn(rowsOf(data)[r], columnsOf(data), c);
/** A cell's words: of one with a status, those beside it, and of a bar, how long it is. */
export function cellWords(cell: unknown): string {
  if (!record(cell)) return wordsOf(cell);
  return wordsOf(cell.meter ?? cell.text ?? (cell.status ? "" : undefined));
}
export type CellKind = "words" | "ok" | "warn" | "bad" | "idle" | "meter";
export const kindOf = (cell: unknown): CellKind => {
  if (!record(cell)) return "words";
  if (typeof cell.meter === "number") return "meter";
  return ["ok", "warn", "bad", "idle"].includes(String(cell.status)) ? (cell.status as CellKind) : "words";
};
/** A cell with this typed in it, or undefined when it can't be that. */
export function typedCell(typed: string, was: unknown): unknown {
  if (!record(was)) return typedAs(typed, was);
  if (kindOf(was) !== "meter") return { ...was, text: typedAs(typed, was.text) };
  const n = numberIn(typed);
  return n === undefined || n === null ? undefined : { ...was, meter: Math.max(0, Math.min(100, n)) };
}
export function asKind(cell: unknown, kind: CellKind): unknown {
  const words = cellWords(cell);
  if (kind === "meter") return { meter: Math.max(0, Math.min(100, numberIn(words) ?? 50)) };
  if (kind === "words") return typedAs(words, undefined);
  return { ...(record(cell) && kindOf(cell) !== "meter" ? cell : { text: words }), status: kind };
}
export const ROWS_MAX = 500;
// A row that's as long as it needs to be, for a cell in it.
const wide = (row: readonly unknown[], n: number): unknown[] => [...row, ...Array.from({ length: Math.max(0, n - row.length) }, () => "")];
/** `r` one past the last: there's one more row. */
export function withCell(data: Data, r: number, c: number, value: unknown): Data {
  const [columns, rows] = [columnsOf(data), rowsOf(data)];
  if (r > rows.length || (r === rows.length && r >= ROWS_MAX)) return data;
  const was = rows[r];
  // Rows by their columns' names stay so.
  const named = was === undefined ? rows.length > 0 && rows.every(record) : record(was);
  const row = named ? { ...(was as object), [columns[c]]: value } : changed(wide(list(was), was === undefined ? columns.length : c + 1), c, value);
  return { ...data, rows: was === undefined ? [...rows, row] : changed(rows, r, row) };
}
/** undefined: that can't be typed in it. */
export function typeCell(data: Data, r: number, c: number, typed: string): Data | undefined {
  const value = typedCell(typed, cellAt(data, r, c));
  return value === undefined ? undefined : withCell(data, r, c, value);
}
export const addRow = (data: Data, at: number): Data => {
  const rows = rowsOf(data);
  if (rows.length >= ROWS_MAX) return data;
  const columns = columnsOf(data);
  const blank = rows.length && rows.every(record) ? Object.fromEntries(columns.map((name) => [name, ""])) : columns.map(() => "");
  return { ...data, rows: put(rows, at, blank) };
};
export const dropRow = (data: Data, r: number): Data => ({ ...data, rows: without(rowsOf(data), r) });
export const moveRow = (data: Data, r: number, to: number): Data => ({ ...data, rows: swapped(rowsOf(data), r, to) });

// A change to a table's columns, which goes for the rows that it has for a filter's value too. A row is a list of its cells, or
// has them by its columns' names: it stays what it is, with all that it says besides.
interface Restructure {
  /** Its columns after it. */
  columns: (all: readonly string[]) => string[];
  list: (cells: readonly unknown[]) => readonly unknown[];
  named: (row: Record<string, unknown>) => Record<string, unknown>;
  /** What a column is called from then on, by its place before. undefined: it's gone. */
  name: (c: number) => string | undefined;
  /** The one that it's about, by its place, and that one's name in a table that has columns of its own. */
  about?: number;
}
const isNamed = (rows: unknown): boolean => list(rows).some(record);
function restructured(data: Data, make: (columns: readonly string[], c?: number) => Restructure, about?: number): Data {
  const columns = columnsOf(data);
  const rowsAs = (rows: readonly unknown[], to: Restructure) => rows.map((row) => (Array.isArray(row) ? to.list(row) : record(row) ? to.named(row) : row));
  const to = make(columns, about);
  const out: Record<string, unknown> = { ...data, columns: to.columns(columns) };
  if (Array.isArray(data.rows)) out.rows = rowsAs(data.rows, to);
  const renamed = (said: string) => {
    const c = columns.indexOf(said);
    return c < 0 ? said : to.name(c);
  };
  if (typeof data.sort === "string") {
    const [, sign, name] = /^(-?)(.*)$/s.exec(data.sort)!;
    const now = renamed(name);
    if (now === undefined) delete out.sort;
    else out.sort = sign + now;
  }
  if (record(data.match)) {
    const match = Object.entries(data.match).flatMap(([filter, name]) => {
      const now = scalar(name) ? renamed(String(name)) : name;
      return now === undefined ? [] : [[filter, now]];
    });
    if (match.length) out.match = Object.fromEntries(match);
    else delete out.match;
  }
  if (record(data.formats)) {
    const formats = Object.entries(data.formats).flatMap(([name, format]) => {
      const now = renamed(name);
      return now === undefined ? [] : [[now, format]];
    });
    if (formats.length) out.formats = Object.fromEntries(formats);
    else delete out.formats;
  }
  if (record(data.per))
    out.per = mapped(data.per, (values) =>
      !record(values)
        ? values
        : mapped(values, (over) => {
            if (!record(over) || (!Array.isArray(over.rows) && !Array.isArray(over.columns))) return over;
            if (!Array.isArray(over.columns)) return { ...over, rows: rowsAs(list(over.rows), to) };
            // Its own columns may be others, or in another order: it's the one of that name there.
            const names = over.columns.map(String);
            const c = about === undefined ? undefined : names[about] === columns[about] ? about : names.indexOf(columns[about]);
            if (c === -1) return over;
            const its = make(names, c);
            return { ...over, columns: its.columns(names), ...(Array.isArray(over.rows) && { rows: rowsAs(over.rows, its) }) };
          }),
    );
  return out;
}
const mapped = (all: Record<string, unknown>, make: (one: unknown) => unknown): Record<string, unknown> =>
  Object.fromEntries(Object.entries(all).map(([key, one]) => [key, make(one)]));
// Whether some of its rows go by its columns' names, which are each another one then.
const byName = (data: Data): boolean =>
  isNamed(data.rows) || (record(data.per) && Object.values(data.per).some((values) => record(values) && Object.values(values).some((over) => record(over) && isNamed(over.rows))));
const freeName = (names: readonly string[], like: string): string => {
  let name = like;
  for (let n = names.length + 1; names.includes(name); n++) name = `Column ${n}`;
  return name;
};
/** undefined: another column is called that, and its rows go by their columns' names. */
export function nameColumn(data: Data, c: number, typed: string): Data | undefined {
  const name = typed.slice(0, 80);
  const all = columnsOf(data);
  if (byName(data) && all.some((one, k) => k !== c && one === name)) return undefined;
  return restructured(
    data,
    (columns, at = c) => ({
      columns: (all) => changed(all, at, name),
      list: (cells) => cells,
      // In its place among what a row says.
      named: (row) => (Object.hasOwn(row, columns[at]) ? Object.fromEntries(Object.entries(row).map(([key, value]) => [key === columns[at] ? name : key, value])) : row),
      name: (k) => (k === at ? name : columns[k]),
    }),
    c,
  );
}
export const addColumn = (data: Data, at: number, name = ""): Data => {
  const said = byName(data) ? freeName(columnsOf(data), name || `Column ${columnsOf(data).length + 1}`) : name;
  return restructured(data, (columns) => ({
    columns: (all) => put(all, at, said),
    list: (cells) => (cells.length < at ? cells : put(cells, at, "")),
    named: (row) => row,
    name: (k) => columns[k],
  }));
};
export const dropColumn = (data: Data, c: number): Data =>
  restructured(
    data,
    (columns, at = c) => ({
      columns: (all) => without(all, at),
      list: (cells) => without(cells, at),
      named: ({ [columns[at]]: _, ...row }) => row,
      name: (k) => (k === at ? undefined : columns[k]),
    }),
    c,
  );
export const moveColumn = (data: Data, c: number, to: number): Data =>
  restructured(
    data,
    (columns, at = c) => ({
      columns: (all) => swapped(all, at, to + at - c),
      list: (cells) => (cells.length > Math.min(at, to + at - c) ? swapped(wide(cells, Math.max(at, to + at - c) + 1), at, to + at - c) : cells),
      named: (row) => row,
      name: (k) => columns[k],
    }),
    c,
  );
/** Rows of words that are pasted in, from one cell on. `r` -1: the first of them are the columns' names. */
export function fillTable(data: Data, r: number, c: number, grid: readonly (readonly string[])[]): Data {
  let out = data;
  const most = Math.max(...grid.map((row) => row.length));
  while (columnsOf(out).length < c + most) out = addColumn(out, columnsOf(out).length);
  let rows = grid;
  if (r < 0) {
    grid[0].forEach((name, k) => (out = nameColumn(out, c + k, name) ?? nameColumn(out, c + k, freeName(columnsOf(out), name)) ?? out));
    [rows, r] = [grid.slice(1), 0];
  }
  rows.forEach((row, i) => row.forEach((typed, k) => (out = typeCell(out, r + i, c + k, typed) ?? out)));
  return out;
}
/** The order that they had, by what they go by: without what's gone, and with what's new before what it's before in `all`. */
export function inOrder(had: readonly string[], all: readonly string[]): string[] {
  const there = new Set(all);
  const out = had.filter((one) => there.has(one));
  if (out.length === all.length) return out;
  const known = new Set(out);
  for (let i = all.length - 1; i >= 0; i--) {
    if (known.has(all[i])) continue;
    const at = out.indexOf(all[i + 1]);
    out.splice(at < 0 ? out.length : at, 0, all[i]);
  }
  return out;
}
/** The order that its reader shows its rows in. */
export function sortedBy(data: Data): { col: number; down: boolean } | undefined {
  const sort = scalar(data.sort) ? String(data.sort) : "";
  const col = sort ? columnsOf(data).indexOf(sort.replace(/^-/, "")) : -1;
  return col < 0 ? undefined : { col, down: sort.startsWith("-") };
}

/** How a column shows its numbers and dates. undefined: as they're written. */
export function withFormat(data: Data, name: string, format: Record<string, unknown> | undefined): Data {
  const all = { ...(record(data.formats) ? data.formats : {}) };
  if (format) all[name] = format;
  else delete all[name];
  return withFields(data, { formats: Object.keys(all).length ? all : undefined });
}
export const formatOf = (data: Data, name: string): Record<string, unknown> | undefined => {
  const said = record(data.formats) ? own(data.formats, name) : undefined;
  return record(said) ? said : undefined;
};

/* ---------- a chart ---------- */

/** undefined: one of a later version, or of another product. */
export const chartKind = (data: Data): ChartKind | undefined => knownKind(data);
/** The kinds that have a number for one thing only, and those with a row for each. */
const ONE: ReadonlySet<unknown> = new Set(["pie", "donut", "funnel", "waterfall", "calendar"]);
export const seriesMax = (kind: ChartKind | undefined): number => (ONE.has(kind) ? 1 : kind === "heatmap" || kind === "multiples" ? 60 : 8);
export const isDots = (kind: ChartKind | undefined): boolean => kind === "scatter" || kind === "bubble";
export const POINTS_MAX = 400;
type Series = Record<string, unknown>;
export const seriesOf = (data: Data): Series[] => list(data.series).filter(record);
export const labelsOf = (data: Data): readonly unknown[] => list(data.x);
export const lengthOf = (data: Data): number => Math.max(labelsOf(data).length, ...seriesOf(data).map((one) => list(one.values).length));
export const longer = <T>(all: readonly T[], n: number, blank: T): T[] => [...all, ...Array.from({ length: Math.max(0, n - all.length) }, () => blank)];
export function withLabel(data: Data, r: number, typed: string): Data {
  if (r >= Math.max(POINTS_MAX, lengthOf(data))) return data;
  const was = labelsOf(data)[r];
  const now = typedAs(typed, was);
  const x = changed(longer(labelsOf(data), r + 1, ""), r, now);
  // What's marked on it is marked by its label.
  if (was === undefined || same(was, now) || !markerAt(data, was) || x.some((one) => same(one, was))) return { ...data, x };
  return { ...data, x, markers: list(data.markers).map((one) => (record(one) && same(one.x, was) ? { ...one, x: now } : one)) };
}
export const withSeries = (data: Data, s: number, fields: Record<string, unknown>): Data => ({
  ...data,
  series: changed(seriesOf(data), s, { ...withFields(seriesOf(data)[s], fields), name: fields.name ?? seriesOf(data)[s].name ?? "" }),
});
export function withValue(data: Data, r: number, s: number, value: number | null): Data {
  if (r >= Math.max(POINTS_MAX, lengthOf(data))) return data;
  const out = withSeries(data, s, { values: changed(longer(list(seriesOf(data)[s].values), r + 1, null), r, value) });
  // There's a label for each number.
  return labelsOf(data).length > r ? out : { ...out, x: longer(labelsOf(data), r + 1, "") };
}
export const addSeries = (data: Data, at: number, name = ""): Data =>
  seriesOf(data).length >= seriesMax(chartKind(data)) ? data : { ...data, series: put(seriesOf(data), at, isDots(chartKind(data)) ? { name, points: [] } : { name, values: [] }) };
export const dropSeries = (data: Data, s: number): Data => ({ ...data, series: without(seriesOf(data), s) });
export const moveSeries = (data: Data, s: number, to: number): Data => ({ ...data, series: swapped(seriesOf(data), s, to) });
const eachRow = (data: Data, make: (all: unknown[], blank: unknown) => unknown[]): Data => {
  const n = lengthOf(data);
  return {
    ...data,
    x: make(longer(labelsOf(data), n, ""), ""),
    series: seriesOf(data).map((one) => ({ ...one, values: make(longer(list(one.values), n, null), null) })),
  };
};
export const addPoint = (data: Data, at: number): Data => (lengthOf(data) >= POINTS_MAX ? data : eachRow(data, (all, blank) => put(all, at, blank)));
export const dropPoint = (data: Data, r: number): Data => {
  const label = labelsOf(data)[r];
  const out = eachRow(data, (all) => without(all, r));
  return label === undefined || labelsOf(out).some((one) => same(one, label)) ? out : withMarker(out, label, undefined);
};
export const movePoint = (data: Data, r: number, to: number): Data => eachRow(data, (all) => swapped(all, r, to));
/** Rows from a spreadsheet. `c` 0 are the labels. Words where there would be numbers are what the lines are called. */
export function fillChart(data: Data, r: number, c: number, grid: readonly (readonly string[])[]): Data {
  let out = data;
  const most = Math.max(...grid.map((row) => row.length));
  while (seriesOf(out).length < Math.min(seriesMax(chartKind(data)), c + most - 1)) out = addSeries(out, seriesOf(out).length);
  const numbers = grid[0].slice(c ? 0 : 1);
  const named = r <= 0 && numbers.length > 0 && numbers.every((typed) => numberIn(typed) === undefined);
  if (named || r < 0) numbers.forEach((name, k) => seriesOf(out)[k + Math.max(0, c - 1)] && (out = withSeries(out, k + Math.max(0, c - 1), { name })));
  const from = Math.max(0, r);
  (named || r < 0 ? grid.slice(1) : grid).forEach((row, i) =>
    row.forEach((typed, k) => {
      const s = c + k - 1;
      if (s < 0) out = withLabel(out, from + i, typed);
      else if (seriesOf(out)[s]) out = withValue(out, from + i, s, numberIn(typed) ?? null);
    }),
  );
  return out;
}
/** A moment that's marked on it. undefined takes it off. */
export function withMarker(data: Data, x: unknown, label: string | undefined): Data {
  const markers = list(data.markers).filter(record);
  const i = markers.findIndex((one) => same(one.x, x));
  if (label === undefined) return i < 0 ? data : { ...data, markers: without(markers, i) };
  const one = { ...(markers[i] ?? {}), x, label };
  return { ...data, markers: i < 0 ? [...markers, one] : changed(markers, i, one) };
}
export const markerAt = (data: Data, x: unknown): Record<string, unknown> | undefined =>
  list(data.markers).filter(record).find((one) => same(one.x, x));

/** A chart of points has them by group: which group, how far along, how high, and what it's called. */
export interface Point {
  s: number;
  i: number;
  point: Record<string, unknown>;
}
export const pointsOf = (data: Data): Point[] =>
  seriesOf(data).flatMap(({ points }, s) => list(points).flatMap((point, i) => (record(point) ? [{ s, i, point }] : [])));
export function withPoint(data: Data, r: number, fields: Record<string, unknown>): Data {
  const at = pointsOf(data)[r];
  const series = seriesOf(data);
  if (!at) {
    if (pointsOf(data).length >= POINTS_MAX * seriesMax(chartKind(data))) return data;
    const s = Math.max(0, series.length - 1);
    const all = series.length ? series : [{ name: "" }];
    return { ...data, series: changed(all, s, { ...all[s], points: [...list(all[s].points), withFields({ x: 0, y: 0 }, fields)] }) };
  }
  const { s, i, point } = at;
  return withSeries(data, s, { points: changed(list(series[s].points), i, { ...withFields(point, fields), x: fields.x ?? point.x, y: fields.y ?? point.y }) });
}
export function dropDot(data: Data, r: number): Data {
  const at = pointsOf(data)[r];
  return at ? withSeries(data, at.s, { points: without(list(seriesOf(data)[at.s].points), at.i) }) : data;
}
/** It's in the group of that name from then on, which may be a new one. `r` one past the last: there's one more dot. */
export function regroup(data: Data, r: number, name: string): Data {
  const at = pointsOf(data)[r];
  const to = seriesOf(data).findIndex((one) => wordsOf(one.name) === name);
  if (!at) {
    const all: Series[] = to < 0 ? [...seriesOf(data).filter(({ points }) => list(points).length), { name, points: [] }] : seriesOf(data);
    if (all.length > seriesMax(chartKind(data)) || pointsOf(data).length >= POINTS_MAX * seriesMax(chartKind(data))) return data;
    const s = to < 0 ? all.length - 1 : to;
    return { ...data, series: changed(all, s, { ...all[s], points: [...list(all[s].points), { x: 0, y: 0 }] }) };
  }
  if (to === at.s) return data;
  const out = dropDot(data, r);
  const all = to < 0 ? [...seriesOf(out), { name, points: [] as unknown[] }] : seriesOf(out);
  if (all.length > seriesMax(chartKind(data))) return data;
  const s = to < 0 ? all.length - 1 : to;
  const series = changed(all as Series[], s, { ...all[s], points: [...list(all[s].points), at.point] });
  return { ...out, series: series.filter((one, k) => k !== at.s || list(one.points).length) };
}
/** What a dot says, by its column where they're typed in. The first is its group. */
export const dotFields = (data: Data): readonly string[] => (chartKind(data) === "bubble" ? ["", "x", "y", "size", "label"] : ["", "x", "y", "label"]);
/** What's typed for one of these, or undefined when it can't be that. */
export function typedDot(field: string, typed: string): string | number | undefined {
  if (field === "x" || field === "y") return numberIn(typed) ?? undefined;
  if (field !== "size") return typed;
  const n = numberIn(typed);
  return n === null ? "" : n === undefined || n < 0 ? undefined : n;
}
/** Rows of dots from a spreadsheet, from one of these columns on. */
export function fillDots(data: Data, r: number, c: number, grid: readonly (readonly string[])[]): Data {
  let out = data;
  const fields = dotFields(data);
  grid.forEach((row, i) =>
    row.forEach((typed, k) => {
      const field = fields[c + k];
      const value = field ? typedDot(field, typed) : undefined;
      if (field && value !== undefined) out = withPoint(out, r + i, { [field]: value });
    }),
  );
  if (c) return out;
  // Each has its place in the list by its group: by itself from here on.
  const dots = grid.map((_, i) => pointsOf(out)[r + i]?.point);
  grid.forEach(([group], i) => {
    const all = pointsOf(out);
    if (group || dots[i]) out = regroup(out, dots[i] ? all.findIndex(({ point }) => point === dots[i]) : all.length, group);
  });
  return out;
}
/* ---------- lines, options, boxes and arrows ---------- */

/** One may be no more than its words. */
export const itemsOf = (data: Data): Record<string, unknown>[] =>
  list(data.items).map((item) => (record(item) ? item : { text: wordsOf(item) }));
export function withItem(data: Data, i: number, fields: Record<string, unknown>): Data {
  const items = list(data.items);
  const was = items[i];
  const now = withFields(record(was) ? was : { text: wordsOf(was) }, fields);
  // Its words stay, with nothing in them.
  if ("text" in fields) now.text = fields.text;
  const plain = was !== undefined && !record(was) && Object.keys(now).length === 1 && "text" in now;
  const item = plain ? now.text : now;
  return { ...data, items: was === undefined ? [...items, item] : changed(items, i, item) };
}
/** An option has a name, with nothing in it too. */
export function withOption(data: Data, i: number, fields: Record<string, unknown>): Data {
  const items = list(data.items);
  const was = record(items[i]) ? items[i] : { name: wordsOf(items[i]) };
  return { ...data, items: changed(items, i, { ...withFields(was, fields), name: fields.name ?? was.name ?? "" }) };
}
export const addItem = (data: Data, at: number, ...some: unknown[]): Data => ({ ...data, items: put(list(data.items), at, ...some) });
export const dropItem = (data: Data, i: number): Data => ({ ...data, items: without(list(data.items), i) });
export const moveItem = (data: Data, i: number, to: number): Data => ({ ...data, items: swapped(list(data.items), i, to) });

export const boxesOf = (data: Data): Record<string, unknown>[] => list(data.nodes).filter(record);
export const arrowsOf = (data: Data): Record<string, unknown>[] => list(data.edges).filter(record);
/** What arrows know a box by. */
export const boxId = (box: Record<string, unknown>): string => wordsOf(box.id) || wordsOf(box.title);
// A name that no box has.
function freeBox(boxes: readonly Record<string, unknown>[]): string {
  const taken = new Set(boxes.map(boxId));
  let n = boxes.length + 1;
  while (taken.has(`n${n}`)) n++;
  return `n${n}`;
}
export function addBox(data: Data, title = ""): Data {
  const boxes = boxesOf(data);
  return boxes.length >= 30 ? data : { ...data, nodes: [...boxes, { id: freeBox(boxes), title }] };
}
export function withBox(data: Data, i: number, fields: Record<string, unknown>): Data {
  const boxes = boxesOf(data);
  const box = boxes[i];
  const now: Record<string, unknown> = { ...withFields(box, fields), title: fields.title ?? box.title ?? "" };
  // One that arrows know by its title keeps the name that they have. And none is without one, or has another's.
  const used = arrowsOf(data).some(({ from, to }) => from === boxId(box) || to === boxId(box));
  const others = boxes.filter((one) => one !== box).map(boxId);
  if (!wordsOf(box.id) && (used || !boxId(now) || others.includes(boxId(now)))) now.id = boxId(box) || freeBox(boxes);
  return { ...data, nodes: changed(boxes, i, now) };
}
export function dropBox(data: Data, i: number): Data {
  const boxes = boxesOf(data);
  const id = boxId(boxes[i]);
  return { ...data, nodes: without(boxes, i), edges: arrowsOf(data).filter(({ from, to }) => from !== id && to !== id) };
}
export const moveBox = (data: Data, i: number, to: number): Data => ({ ...data, nodes: swapped(boxesOf(data), i, to) });
export const addArrow = (data: Data, from: string, to: string): Data =>
  arrowsOf(data).length >= 60 ? data : { ...data, edges: [...arrowsOf(data), { from, to }] };
export const withArrow = (data: Data, i: number, fields: Record<string, unknown>): Data => ({ ...data, edges: changed(arrowsOf(data), i, withFields(arrowsOf(data)[i], fields)) });
export const dropArrow = (data: Data, i: number): Data => ({ ...data, edges: without(arrowsOf(data), i) });
/** An arrow with another end. One that would go back to the box it's from is turned around instead. */
export function bent({ from, to }: { from?: unknown; to?: unknown }, end: "from" | "to", box: string): { from: unknown; to: unknown } {
  const [other, now] = end === "from" ? [to, from] : [from, to];
  if (box === other && now !== other) return { from: to, to: from };
  return end === "from" ? { from: box, to } : { from, to: box };
}
/** The boxes that an end of an arrow may go to: not where another arrow is already, which it would lie on. */
export function endsOf(data: Data, i: number, end: "from" | "to"): string[] {
  const arrows = arrowsOf(data);
  const taken = (one: { from: unknown; to: unknown }) => arrows.some(({ from, to }, n) => n !== i && from === one.from && to === one.to);
  return boxesOf(data).map(boxId).filter((box) => box === arrows[i][end] || !taken(bent(arrows[i], end, box)));
}
/** Where a new arrow goes: between the last two boxes if none is there, or else between the first two that have none. */
export function freeArrow(data: Data): [from: string, to: string] | undefined {
  const all = boxesOf(data).map(boxId);
  const pairs = all.flatMap((from, i) => all.slice(i + 1).map((to): [string, string] => [from, to]));
  const taken = new Set(arrowsOf(data).map(({ from, to }) => JSON.stringify([from, to])));
  return [...pairs.slice(-1), ...pairs, ...pairs.map(([a, b]): [string, string] => [b, a])].find((pair) => !taken.has(JSON.stringify(pair)));
}

/* ---------- a new one ---------- */

export interface Sort {
  /** The only one that it may have. */
  id?: string;
  type: string;
  label: string;
  icon: string;
  width?: Panel["width"];
  data: Data;
}
export const SORTS: readonly Sort[] = [
  { type: "note", label: "Note", icon: "text", width: "third", data: { text: "" } },
  { type: "metric", label: "Number", icon: "figure", width: "quarter", data: { value: "" } },
  { type: "chart", label: "Chart", icon: "chart", width: "half", data: { kind: "bar", x: [], series: [{ name: "", values: [] }] } },
  { type: "table", label: "Table", icon: "table", width: "half", data: { columns: ["Name", "Value"], rows: [] } },
  { type: "list", label: "List", icon: "bullet", width: "third", data: { items: [] } },
  { type: "tasks", label: "Tasks", icon: "todo", width: "half", data: { items: [] } },
  { type: "doc", label: "Text", icon: "doc", width: "two-thirds", data: { text: "" } },
  { type: "link", label: "Link", icon: "link", width: "third", data: { url: "https://" } },
  { type: "options", label: "Options to pick from", icon: "choice", width: "two-thirds", data: { items: [] } },
  { type: "diagram", label: "Boxes and arrows", icon: "diagram", width: "half", data: { nodes: [], edges: [] } },
  { type: "filter", label: "Filter", icon: "filter", data: { values: [], all: "All" } },
  { type: "filter", label: "Search box", icon: "search", data: { kind: "search" } },
  { type: "html", label: "Live block", icon: "code", width: "half", data: { html: "" } },
];
/** What queries that ask by time go by. */
export const TIME: Sort = { id: "range", type: "filter", label: "Time filter", icon: "date", data: { kind: "time", values: ["24h", "7d", "30d"] } };
/** What a panel is called where it has no title. */
export const sortOf = ({ type, data }: Pick<Panel, "type" | "data">): string => {
  const all = SORTS.filter((sort) => sort.type === type);
  return (all.find((sort) => sort.data.kind === data?.kind) ?? all[0])?.label ?? type;
};

/* ---------- what's pasted ---------- */

/** Rows and cells of a spreadsheet, or of a CSV file. undefined: it's words. */
export function gridIn(text: string): string[][] | undefined {
  const said = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  if (said.includes("\t")) return split(said, "\t");
  if (!said.includes("\n")) return undefined;
  const rows = split(said, ",");
  const wide = rows[0].length;
  return wide > 1 && rows.every((row) => row.length === wide) ? rows : split(said, "\t");
}
// A cell in quotes may have line breaks in it, and a quote that's written twice.
function split(text: string, by: string): string[][] {
  const rows: string[][] = [[]];
  for (let at = 0; ; ) {
    const quoted = text[at] === '"' ? /^"((?:[^"]|"")*)"(?=[\t,\n]|$)/.exec(text.slice(at)) : null;
    let cell;
    if (quoted) {
      cell = quoted[1].replaceAll('""', '"');
      at += quoted[0].length;
    } else {
      const end = [text.indexOf(by, at), text.indexOf("\n", at)].filter((i) => i >= 0);
      const to = end.length ? Math.min(...end) : text.length;
      cell = text.slice(at, to);
      at = to;
    }
    rows.at(-1)!.push(cell.trim());
    if (at >= text.length) return rows;
    if (text[at] === "\n") rows.push([]);
    at++;
  }
}
/** The lines of a list that's pasted, without what they begin with. */
export const linesIn = (text: string): string[] =>
  text
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/^\s*(?:[-*+•]\s+(?:\[[ xX]\]\s+)?|\[[ xX]\]\s+|\d{1,3}[.)]\s+)/, "").trim())
    .filter(Boolean);
