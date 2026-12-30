// The lines of a chart: its labels, and the numbers of each of its series. Each is a row or a column of cells, by the ids of
// those, and there are as many labels as numbers (even.ts).

import { isObj, put } from "../rows.js";
import type { Row } from "../rows.js";
import { isKeyed, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf } from "./cells.js";
import type { Area, Cell, Tab } from "./cells.js";
import { seriesOf, withSeries } from "./looks.js";
import { areaIn, isKept, rangeAt } from "./refs.js";

export const withTab = (book: Book, tab: Tab): Book => ({
  ...book,
  shape: { ...book.shape, tabs: book.shape.tabs.map((t) => (t.id === tab.id ? tab : t)) },
});
export const withChart = (tab: Tab, name: string, chart: Row): Tab =>
  withFields(tab, { charts: put({ ...(tab.charts as Row) }, name, chart) });
export const chartIn = (book: Book, tab: string, name: string): Row | undefined => {
  const charts = tabIn(book, tab)?.charts;
  const chart = isKeyed(charts) && Object.hasOwn(charts, name) ? charts[name] : undefined;
  return isObj(chart) ? chart : undefined;
};

/* ---------- one line ---------- */

/** One row or one column of cells, as the reader takes them: it goes along rows, or columns, from `first` to `last`. */
export interface Line extends Area {
  readonly tab: string;
  readonly along: "rows" | "columns";
  readonly first: number;
  readonly last: number;
  readonly open: boolean; // down to the last row, wherever that is
}
/** null: it's gone, or isn't a range. */
export function lineAt(range: unknown, own: string, book: Book): Line | null {
  const at = isKept(range) ? areaIn(range, own, book) : null;
  if (!at) return null;
  const { top, left, bottom, right } = at.area;
  const across = !at.open && top === bottom && right > left;
  return {
    ...{ ...at.area, tab: at.tab, open: at.open },
    ...(across ? { along: "columns", first: left, last: right } : { along: "rows", first: top, last: bottom }),
  };
}
export const sizeOf = (line: Line): number => line.last - line.first + 1;
/** The cell that a line has in a place along it, or before it, or past its end. */
export const cellAt = ({ tab, along, top, left }: Line, i: number, book: Book): Cell | undefined => {
  const [y, x] = along === "rows" ? [i, left] : [top, i];
  return cellOf(rowsIn(book, tab)[y], tabIn(book, tab)!.columns[x]?.id ?? "");
};
export const cellsOf = (line: Line, book: Book): (Cell | undefined)[] =>
  Array.from({ length: sizeOf(line) }, (_, i) => cellAt(line, line.first + i, book));
/** The rows, or the columns, that a line goes along. */
export const listOf = (
  book: Book,
  { tab, along }: Line,
): readonly { readonly id: string; readonly head?: unknown }[] =>
  along === "rows" ? rowsIn(book, tab) : tabIn(book, tab)!.columns;
/** A line without its first `skip` cells, and with up to `n` of the others: null when that's none. */
export function partOf(line: Line, skip: number, n: number, id: string, book: Book): string | null {
  const { top, bottom, left, right } = line;
  const [first, last] = [line.first + skip, Math.min(line.last, line.first + skip + n - 1)];
  if (first > last) return null;
  const area =
    line.along === "rows" ? { top: first, bottom: last, left, right } : { top, bottom, left: first, right: last };
  return rangeAt(area, line.tab, book, line.tab !== id, line.open && last === line.last);
}

/* ---------- a chart's ---------- */

export const valuesOf = (chart: Row): unknown[] => seriesOf(chart).map(([, one]) => one.values);
/** A chart whose labels and numbers are what `to` makes of them: null leaves one as it is. */
export function linesTo(chart: Row, id: string, book: Book, to: (line: Line) => string | null): Row {
  const now = (range: unknown): unknown => {
    const line = lineAt(range, id, book);
    return (line && to(line)) ?? range;
  };
  const next = withSeries(chart, (one) => (one.values === undefined ? one : { ...one, values: now(one.values) }));
  return chart.x === undefined ? next : withFields(next, { x: now(chart.x) });
}
/** Its labels ("x") and its numbers, by the names of their series, which there are as many of. None where it has no labels. */
export function linesOf(chart: Row, id: string, book: Book): Map<string, Line> {
  const out = new Map<string, Line>();
  if (lineAt(chart.x, id, book) === null) return out;
  const all = seriesOf(chart).map(([name, one]) => [name, one.values] as const);
  for (const [name, range] of [["x", chart.x] as const, ...all]) {
    const line = lineAt(range, id, book);
    if (line && sizeOf(line) > 0) out.set(name, line);
  }
  return out;
}
export const leastOf = (lines: Iterable<Line>): number => Math.min(...[...lines].map(sizeOf));
export const isEven = (lines: ReadonlyMap<string, Line>): boolean => {
  const least = leastOf(lines.values());
  return [...lines.values()].every((line) => sizeOf(line) === least);
};
