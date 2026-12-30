// A chart while it's changed: its lines of cells, what goes along with one of them, and why it can't be as it is. The cells
// are kept by ids (refs.ts), and said by addresses.

import { cellNumber } from "../../sheet-cells.js";
import { LINE_MAX } from "../../sheet-chart-data.js";
import { put } from "../rows.js";
import type { Row } from "../rows.js";
import { keyed, rowsIn, tabIn, withFields } from "./book.js";
import type { Book, Keyed } from "./book.js";
import { cellOf, keyBetween, keysBetween, letters, meet, newId, PLACE, SERIES_MAX, valueOf } from "./cells.js";
import type { Area, Cell, Tab } from "./cells.js";
import { seriesOf, withSeries } from "./looks.js";
import { areaIn, isKept, rangeAt, rangeSaid } from "./refs.js";

export const TITLE_MAX = 200;
export const NAME_MAX = 100;
export const KINDS = ["bar", "stacked", "line", "scatter"] as const;
export type Kind = (typeof KINDS)[number];
/** A chart's kind, as it's drawn. */
export const kindOf = (chart: Row): Kind => KINDS.find((kind) => kind === chart.kind) ?? "line";
export { seriesOf };

/* ---------- its series ---------- */

/** Some of them, in order, as a chart has them while it's edited. */
export function seriesFrom(list: readonly Row[]): Keyed {
  const places = keysBetween(null, null, list.length);
  return keyed(list.map((one, i) => [`s${i + 1}`, { [PLACE]: places[i], ...one }]));
}
/** With one of them changed, or taken out. */
export const withOne = (chart: Row, name: string, to: Row | null): Row =>
  withSeries(chart, (one, its) => (its === name ? to && withFields(one, to) : one));
/** With one more, after the others. */
export function withMore(chart: Row, more: Row, name = newId("s")): Row {
  const all = seriesOf(chart);
  if (Array.isArray(chart.series)) return { ...chart, series: [...(chart.series as unknown[]), more] };
  const place = keyBetween((all.at(-1)?.[1][PLACE] as string | undefined) ?? null, null);
  return { ...chart, series: put({ ...(chart.series as Row) }, name, { [PLACE]: place, ...more }) };
}

/* ---------- one line of cells ---------- */

/** One row or one column of cells, as the reader takes them: `across` a row, from `first` to `last`. */
export interface Line {
  readonly tab: string;
  readonly area: Area;
  readonly open: boolean; // down to the last row, wherever that is
  readonly across: boolean;
  readonly first: number;
  readonly last: number;
}
/** null: it's gone, or isn't a range. */
export function lineAt(range: unknown, own: string, book: Book): Line | null {
  const at = isKept(range) ? areaIn(range, own, book) : null;
  if (!at) return null;
  const { top, bottom, left, right } = at.area;
  const across = !at.open && top === bottom && right > left;
  return { ...at, across, first: across ? left : top, last: across ? right : bottom };
}
function cellsOf(line: Line, book: Book): (Cell | undefined)[] {
  const [rows, columns] = [rowsIn(book, line.tab), tabIn(book, line.tab)!.columns];
  const { top, bottom, left, right } = line.area;
  return line.across
    ? columns.slice(left, right + 1).map(({ id }) => cellOf(rows[top], id))
    : rows.slice(top, bottom + 1).map((r) => cellOf(r, columns[left]?.id ?? ""));
}
export const isNumber = (c: Cell | undefined): boolean => cellNumber(c) !== null;
export const isFilled = (c: Cell | undefined): boolean => valueOf(c) !== null;

// Of a chart (""), or of one of its lines: its labels ("x"), or a series by its name.
interface Problem {
  readonly of: string;
  readonly says: string;
  /** The lines that it's about. */
  readonly lines: readonly string[];
}
function problemsOf(book: Book, tab: Tab, chart: Row): Problem[] {
  const all = seriesOf(chart);
  const whole = (says: string): Problem[] => [{ of: "", says, lines: [] }];
  if (!all.length) return whole("A chart shows one series at least.");
  if (all.length > SERIES_MAX) return whole(`A chart has up to ${SERIES_MAX} series.`);
  const count = (n: number) => n.toLocaleString("en-US");
  const read = (range: unknown, isNumbers: boolean): { line: Line; said: string } | string => {
    const line = lineAt(range, tab.id, book);
    const said = isKept(range) ? rangeSaid(range, tab.id, book) : null;
    if (!line || !said) return "Some of the chart's cells are gone.";
    const { area, open } = line;
    const [rows, on] = [rowsIn(book, line.tab), tabIn(book, line.tab)!];
    if (area.left !== area.right && (open || area.top !== area.bottom))
      return `${said} is several rows and columns: each line of a chart is one row, or one column.`;
    if (area.right >= on.columns.length) return `${said} is past the last column, ${letters(on.columns.length - 1)}.`;
    if (!open && area.bottom >= rows.length)
      return rows.length ? `${said} is past the last row, ${count(rows.length)}.` : `There's nothing in ${said}.`;
    const n = line.last - line.first + 1;
    if (n > LINE_MAX) return `${said} has ${count(n)} cells: a chart shows up to ${count(LINE_MAX)}.`;
    const cells = cellsOf(line, book);
    if (isNumbers && cells.some(isFilled) && !cells.some(isNumber)) return `There are no numbers in ${said}.`;
    return { line, said };
  };
  const isScatter = kindOf(chart) === "scatter";
  if (isScatter && chart.x === undefined) return whole("A scatter chart needs numbers for the bottom axis too.");
  const x = chart.x === undefined ? null : read(chart.x, isScatter);
  const out: Problem[] = typeof x === "string" ? [{ of: "x", says: x, lines: ["x"] }] : [];
  for (const [of, { values }] of all) {
    const one = read(values, true);
    if (typeof one === "string") out.push({ of, says: one, lines: [of] });
    if (!x || typeof x === "string" || typeof one === "string") continue;
    const [labels, numbers] = [x, one].map(({ line }) => line.last - line.first + 1);
    if (labels === numbers) continue;
    const cells = `${count(labels)} ${labels === 1 ? "cell" : "cells"}`;
    const says = `${x.said} has ${cells} and ${one.said} has ${count(numbers)}: each number has one label.`;
    out.push({ of, says, lines: ["x", of] });
  }
  return out;
}
const lineIn = (chart: Row, of: string): unknown =>
  of === "x" ? chart.x : seriesOf(chart).find(([name]) => name === of)?.[1].values;
/**
 * Why a chart can't be as it is, in words for whoever changed it, or null. `was`: as it was before. What was wrong with some
 * of its lines then is nobody's fault who leaves those alone. `changed`: the line that they changed. What's wrong with that
 * comes before what went along with it.
 */
export function chartProblem(book: Book, tab: Tab, chart: Row, was?: Row, changed?: string): string | null {
  const all = problemsOf(book, tab, chart);
  if (!all.length) return null;
  const had = new Map(was && problemsOf(book, tab, was).map(({ of, says }) => [of, says]));
  const isAsItWas = (line: string) => lineIn(chart, line) === lineIn(was!, line);
  const isOld = ({ of, says, lines }: Problem) =>
    had.get(of) === says || (had.has(of) && lines.length > 0 && lines.every(isAsItWas));
  const fresh = all.filter((one) => !isOld(one));
  return (fresh.find(({ of }) => of === changed) ?? fresh[0])?.says ?? null;
}

/* ---------- one of its lines changes ---------- */

/**
 * A chart of another kind. A scatter has numbers along the bottom too: its first series, where its labels are none.
 */
export function withKind(book: Book, tab: Tab, chart: Row, kind: Kind): Row {
  const [first, ...others] = seriesOf(chart);
  const x = lineAt(chart.x, tab.id, book);
  if (kind !== "scatter" || !others.length || (x && cellsOf(x, book).some(isNumber))) return { ...chart, kind };
  return { ...withOne(chart, first[0], null), kind, x: first[1].values };
}
/** The numbers beside a chart's, of the same rows (or columns), that it doesn't have yet: the next of them. */
export function nextLine(book: Book, tab: Tab, chart: Row): string | null {
  const all = seriesOf(chart).flatMap(([, { values }]) => lineAt(values, tab.id, book) ?? []);
  const last = all.at(-1);
  if (!last) return null;
  const has = (area: Area) =>
    [...all, lineAt(chart.x, tab.id, book)].some((line) => line?.tab === last.tab && meet(line.area, area));
  const most = last.across ? rowsIn(book, last.tab).length : tabIn(book, last.tab)!.columns.length;
  const from = last.across ? last.area.top : last.area.left;
  for (let n = 1; n < most; n++) {
    const i = (from + n) % most;
    const area = last.across ? { ...last.area, top: i, bottom: i } : { ...last.area, left: i, right: i };
    if (has(area) || !cellsOf({ ...last, area }, book).some(isNumber)) continue;
    return rangeAt(area, last.tab, book, last.tab !== tab.id, last.open);
  }
  return null;
}
