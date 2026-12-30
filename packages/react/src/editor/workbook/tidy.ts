// What the format won't have, put right after a change: words under a merged cell or a chart, a header among a chart's
// numbers. Only where the change made it so: what a file came with stays as it is.

import { LINE_MAX } from "../../sheet-chart-data.js";
import { isObj, put } from "../rows.js";
import type { Row } from "../rows.js";
import { inTurn, isKeyed, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, COLUMNS_MAX, isHead, isSpill, meet, shown, valueOf } from "./cells.js";
import type { Area, SheetRow, Tab } from "./cells.js";
import { CELLS, chartsOf, mergedOf } from "./looks.js";
import type { Merged } from "./looks.js";
import { areaIn, indexOf, isKept, rangeAt, startingAt } from "./refs.js";

const withRows = (book: Book, tab: string, rows: readonly SheetRow[]): Book => ({
  ...book,
  rows: new Map(book.rows).set(tab, rows),
});
const withTab = (book: Book, tab: Tab): Book => ({
  ...book,
  shape: { ...book.shape, tabs: book.shape.tabs.map((t) => (t.id === tab.id ? tab : t)) },
});

/** `now`, which `was` was changed to: what isn't right in one of those stays. `had`: what a chart's headers were in. */
export function tidied(was: readonly Book[], now: Book, had = was): Book {
  let out = now;
  const changed = now.shape.tabs.filter((t) =>
    was.every((book) => tabIn(book, t.id) !== t || rowsIn(book, t.id) !== rowsIn(now, t.id)),
  );
  for (const { id } of changed) out = unmerged(was, out, id);
  if (changed.length) {
    out = named(had, out);
    for (const { id, charts } of now.shape.tabs) if (isKeyed(charts)) out = fitting(was, out, id);
  }
  for (const { id, charts } of changed) if (isKeyed(charts)) out = apart(was, out, id);
  return out;
}

/* ---------- merged cells ---------- */

// Whether somebody typed something in a cell that a merged one covers.
function hides(book: Book, tab: Tab, { area }: Merged): boolean {
  const rows = rowsIn(book, tab.id);
  for (let y = area.top; y <= area.bottom; y++)
    for (let x = area.left; x <= area.right; x++) {
      const cell = y === area.top && x === area.left ? undefined : cellOf(rows[y], tab.columns[x].id);
      if (cell != null && !isSpill(cell)) return true;
    }
  return false;
}
function unmerged(was: readonly Book[], now: Book, id: string): Book {
  const tab = tabIn(now, id)!;
  const hid = ({ row, column }: Merged): boolean =>
    was.some((book) => {
      const before = tabIn(book, id);
      const had = before && mergedOf(book, before).find((m) => m.row === row && m.column === column);
      return !!had && hides(book, before, had);
    });
  const apart = new Map<string, string[]>();
  const gone = (row: string, column: string) => apart.set(row, [...(apart.get(row) ?? []), column]);
  for (const m of mergedOf(now, tab)) {
    if (hides(now, tab, m) && !hid(m)) gone(m.row, m.column);
  }
  // One that's down to a single cell isn't one.
  const [rows, had] = [rowsIn(now, id), new Set(was.flatMap((book) => rowsIn(book, id)))];
  for (const r of rows) {
    if (!isObj(r.merged) || had.has(r)) continue;
    for (const [column, size] of Object.entries(r.merged)) {
      const at = isObj(size) && isKept(size[CELLS]) ? areaIn(size[CELLS], id, now)?.area : undefined;
      if (at && at.top === at.bottom && at.left === at.right) gone(r.id, column);
    }
  }
  if (!apart.size) return now;
  const next = rows.map((r) => {
    const columns = apart.get(r.id);
    if (!columns || !isObj(r.merged)) return r;
    const left = Object.entries(r.merged).filter(([column]) => !columns.includes(column));
    return withFields(r, { merged: left.length ? Object.fromEntries(left) : undefined });
  });
  return withRows(now, id, next);
}

/* ---------- charts ---------- */

const withChart = (tab: Tab, name: string, chart: Row): Tab =>
  withFields(tab, { charts: put({ ...(tab.charts as Row) }, name, chart) });
const chartIn = (book: Book, tab: string, name: string): Row | undefined => {
  const charts = tabIn(book, tab)?.charts;
  const chart = isKeyed(charts) && Object.hasOwn(charts, name) ? charts[name] : undefined;
  return isObj(chart) ? chart : undefined;
};
// The part of a line of numbers that a chart takes: the longest between two headers, and not too long. How many of its cells
// come before that, and how many are in it: null when it's all of it, or there's nothing.
type Part = readonly [skip: number, n: number];
interface Line extends Area {
  tab: string;
  open: boolean;
  heads: readonly number[]; // which of its cells are in headers
}
// One that goes down.
function lineOf(range: unknown, own: string, book: Book): Line | null {
  const at = isKept(range) ? areaIn(range, own, book) : null;
  if (!at || at.area.left !== at.area.right || (!at.open && at.area.top === at.area.bottom)) return null;
  const rows = rowsIn(book, at.tab).slice(at.area.top, at.area.bottom + 1);
  return { ...at.area, tab: at.tab, open: at.open, heads: rows.flatMap((r, i) => (isHead(r) ? [i] : [])) };
}
function partOf(lines: readonly Line[]): Part | null {
  const heads = [...new Set(lines.flatMap((line) => line.heads))].sort((a, b) => a - b);
  const all = Math.max(0, ...lines.map(({ top, bottom }) => bottom - top + 1));
  let [skip, n, from] = [0, 0, 0];
  for (const y of [...heads, all]) {
    if (y - from > n) [skip, n] = [from, y - from];
    from = y + 1;
  }
  n = Math.min(n, LINE_MAX);
  return n && n < all ? [skip, n] : null;
}
function fitting(was: readonly Book[], now: Book, id: string): Book {
  let tab = tabIn(now, id)!;
  for (const { name, chart } of chartsOf(now, tab)) {
    // Its labels go with its numbers: the first of them with the first.
    const lines = (one: Row, book: Book) => [one.x, ...valuesOf(one)].map((range) => lineOf(range, id, book));
    const part = (all: readonly (Line | null)[]) => partOf(all.filter((line) => line !== null));
    const had = was.some((book) => {
      const before = chartIn(book, id, name);
      return !!before && part(lines(before, book)) !== null;
    });
    const all = lines(chart, now);
    const has = had ? null : part(all);
    if (!has) continue;
    const [skip, n] = has;
    const [x, ...values] = all.map((line) => {
      if (!line) return null;
      const { tab: on, open, ...area } = line;
      const [top, bottom] = [area.top + skip, Math.min(area.bottom, area.top + skip + n - 1)];
      if (top > bottom) return null;
      return rangeAt({ ...area, top, bottom }, on, now, on !== id, open && bottom === area.bottom);
    });
    const series = Array.isArray(chart.series)
      ? chart.series.map((one: unknown, i) => (isObj(one) && values[i] !== null ? { ...one, values: values[i] } : one))
      : chart.series;
    tab = withChart(tab, name, withFields(chart, { ...(x === null ? {} : { x }), series }));
  }
  return tab === tabIn(now, id) ? now : withTab(now, tab);
}
const valuesOf = ({ series }: Row): unknown[] =>
  Array.isArray(series) ? series.map((one: unknown) => (isObj(one) ? one.values : undefined)) : [];

// One row or one column of cells, as the reader takes them.
interface Run extends Area {
  tab: string;
  along: "rows" | "columns";
  first: number;
  last: number;
}
function runOf(range: unknown, own: string, book: Book): Run | null {
  const at = isKept(range) ? areaIn(range, own, book) : null;
  if (!at) return null;
  const { top, left, bottom, right } = at.area;
  const across = top === bottom && right > left;
  return {
    ...at.area,
    tab: at.tab,
    ...(across ? { along: "columns", first: left, last: right } : { along: "rows", first: top, last: bottom }),
  };
}
const listOf = (book: Book, { tab, along }: Run): readonly { readonly id: string; readonly head?: unknown }[] =>
  along === "rows" ? rowsIn(book, tab) : tabIn(book, tab)!.columns;
// Where a chart's labels and numbers all start, side by side, or null when they don't.
function startOf(chart: Row, id: string, book: Book): Run | null {
  const [one, ...others] = [chart.x, ...valuesOf(chart)].flatMap((range) => runOf(range, id, book) ?? []);
  const isBeside = (run: Run) => run.tab === one.tab && run.along === one.along && run.first === one.first;
  return one && others.every(isBeside) ? one : null;
}
// What each of a chart's series is called by the cell just before its numbers, or "" where it has a name of its own.
function namesOf(chart: Row, id: string, book: Book): string[] {
  return (chart.series as unknown[]).map((one) => {
    const run = isObj(one) && !(typeof one.name === "string" && one.name) ? runOf(one.values, id, book) : null;
    if (!run) return "";
    const tab = tabIn(book, run.tab)!;
    const [top, left] = run.along === "rows" ? [run.top - 1, run.left] : [run.top, run.left - 1];
    const over = mergedOf(book, tab).find(({ area }) => meet(area, { top, left, bottom: top, right: left }))?.area;
    return shown(cellOf(rowsIn(book, tab.id)[over?.top ?? top], tab.columns[over?.left ?? left]?.id ?? ""));
  });
}
/**
 * A header that a series is called by belongs to its chart as much as the numbers next to it. Where rows or columns came
 * between the two they're the chart's as well, or it would be called what they say: those that were `put` there, those that
 * were the chart's in one of the books that `now` was made of, and those that came there as two books were put together.
 */
export function named(was: readonly Book[], now: Book, put?: ReadonlySet<string>): Book {
  let out = now;
  for (const { id, charts } of now.shape.tabs)
    for (const [name, chart] of inTurn(charts)) {
      const start = Array.isArray(chart.series) ? startOf(chart, id, now) : null;
      if (!start) continue;
      const list = listOf(now, start);
      const had = was.flatMap((book) => {
        const before = chartIn(book, id, name);
        const run = before && Array.isArray(before.series) ? startOf(before, id, book) : null;
        return before && run?.tab === start.tab && run.along === start.along ? [{ book, before, run }] : [];
      });
      const isIts = (one: string): boolean =>
        !!put?.has(one) ||
        had.some(({ book, run }) => {
          const at = indexOf(listOf(book, run)).get(one);
          return at !== undefined && at >= run.first && at <= run.last;
        });
      const [last, first] = [list[start.first - 1]?.id, list[start.first]?.id];
      const lasts = had.map(({ book, run }) => [listOf(book, run), run.first] as const);
      // It starts where it did in one of those.
      if (lasts.some(([all, at]) => all[at - 1]?.id === last && all[at]?.id === first)) continue;
      const crossed = was.length > 1 && lasts.every(([all, at]) => all[at - 1]?.id !== last);
      for (const { book, before, run } of had) {
        const at = indexOf(list).get(listOf(book, run)[run.first - 1]?.id);
        const between = at === undefined ? [] : list.slice(at + 1, start.first);
        if (!between.length || between.some(isHead)) continue;
        if (!crossed && ![...between, list[start.first]].every((one) => isIts(one?.id))) continue;
        const names = namesOf(chart, id, now);
        if (namesOf(before, id, book).every((one, i) => !one || one === names[i])) continue;
        const from = (range: unknown) => (isKept(range) ? startingAt(range, start.along, between[0].id) : range);
        const series = (chart.series as unknown[]).map((one) =>
          isObj(one) ? withFields(one, { values: from(one.values) }) : one,
        );
        const x = chart.x === undefined ? {} : { x: from(chart.x) };
        out = withTab(out, withChart(tabIn(out, id)!, name, withFields(chart, { ...x, series })));
        break;
      }
    }
  return out;
}

// What's in a tab's cells, column by column, with what lies over them.
class Filled {
  #rows: readonly SheetRow[];
  #tab: Tab;
  #merged: readonly Merged[];
  #columns = new Map<number, Set<number>>();
  constructor(book: Book, tab: Tab) {
    this.#rows = rowsIn(book, tab.id);
    this.#tab = tab;
    this.#merged = mergedOf(book, tab).filter(
      ({ area, column }) => valueOf(cellOf(this.#rows[area.top], column)) !== null,
    );
  }
  /** The rows that hold something in a column. */
  in(x: number): ReadonlySet<number> {
    let rows = this.#columns.get(x);
    if (rows) return rows;
    this.#columns.set(x, (rows = new Set()));
    const column = this.#tab.columns[x];
    if (!column) return rows;
    for (let y = 0; y < this.#rows.length; y++) if (valueOf(cellOf(this.#rows[y], column.id)) !== null) rows.add(y);
    for (const { area } of this.#merged)
      if (x >= area.left && x <= area.right) for (let y = area.top; y <= area.bottom; y++) rows.add(y);
    return rows;
  }
  under(a: Area): boolean {
    for (let x = a.left; x <= a.right; x++) {
      const rows = this.in(x);
      if (rows.size) for (let y = a.top; y <= a.bottom; y++) if (rows.has(y)) return true;
    }
    return false;
  }
}
const COLUMN = 3.3; // rows that a column is as wide as
// The free place that's nearest to a chart's, for one as big.
function placeFor(a: Area, filled: Filled, others: readonly Area[], columns: number, rows: number): Area {
  const [height, width] = [a.bottom - a.top + 1, a.right - a.left + 1];
  const at = (top: number, left: number): Area => ({ top, left, bottom: top + height - 1, right: left + width - 1 });
  const free = (top: number, left: number) =>
    !filled.under(at(top, left)) && !others.some((other) => meet(other, at(top, left)));
  let best: { place: Area; far: number } | undefined;
  // The nearest columns first.
  const all = Array.from(
    { length: Math.min(COLUMNS_MAX - width, Math.max(a.left, columns) + 1) + 1 },
    (_, left) => left,
  );
  all.sort((x, y) => Math.abs(x - a.left) - Math.abs(y - a.left) || y - x);
  for (const left of all.slice(0, 80)) {
    const across = Math.abs(left - a.left) * COLUMN;
    for (let far = 0; far <= rows + height; far++) {
      if (best && across + far >= best.far) break;
      const top = [a.top + far, a.top - far].find((y) => y >= 0 && free(y, left));
      if (top === undefined) continue;
      best = { place: at(top, left), far: across + far };
      break;
    }
  }
  return best?.place ?? at(Math.max(rows, ...others.map((other) => other.bottom + 1)), a.left);
}
function apart(was: readonly Book[], now: Book, id: string): Book {
  let tab = tabIn(now, id)!;
  const charts = chartsOf(now, tab);
  if (!charts.length) return now;
  // One that lay over something as it came stays there.
  const lay = (name: string): boolean =>
    was.some((book) => {
      const before = tabIn(book, id);
      const had = before ? chartsOf(book, before) : [];
      const old = had.find((one) => one.name === name);
      if (!old) return false;
      return new Filled(book, before!).under(old.area) || had.some((one) => one !== old && meet(one.area, old.area));
    });
  const filled = new Filled(now, tab);
  const areas = charts.map(({ area }) => area);
  charts.forEach(({ name, chart, area }, i) => {
    const others = areas.filter((_, n) => n < i);
    if ((!filled.under(area) && !others.some((other) => meet(other, area))) || lay(name)) return;
    const most = Math.max(rowsIn(now, id).length, ...areas.map(({ bottom }) => bottom + 1));
    areas[i] = placeFor(
      area,
      filled,
      areas.filter((_, n) => n !== i),
      tab.columns.length,
      most,
    );
    tab = withChart(tab, name, { ...chart, at: rangeAt(areas[i], id, now) });
  });
  return tab === tabIn(now, id) ? now : withTab(now, tab);
}
