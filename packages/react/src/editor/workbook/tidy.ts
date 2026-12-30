// What the format won't have, put right after a change: words under a merged cell or a chart, a header among a chart's
// numbers. Only where the change made it so: what a file came with stays as it is.

import { LINE_MAX } from "../../sheet-chart-data.js";
import { isObj } from "../rows.js";
import type { Row } from "../rows.js";
import { inTurn, isKeyed, keyed, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, CHARTS_MAX, COLUMNS_MAX, isHead, isSpill, meet, SERIES_MAX } from "./cells.js";
import type { Area, Tab } from "./cells.js";
import { Filled } from "./filled.js";
import {
  cellAt,
  chartIn,
  isEven,
  leastOf,
  lineAt,
  linesOf,
  linesTo,
  partOf,
  sizeOf,
  valuesOf,
  withChart,
  withTab,
} from "./lines.js";
import type { Line } from "./lines.js";
import { CELLS, chartsOf, chartWith, mergedOf, overlapsOf, seriesOf, tabWith, withSeries } from "./looks.js";
import type { Merged } from "./looks.js";
import { without } from "./merge.js";
import { called, named } from "./names.js";
import { areaIn, isKept, rangeAt } from "./refs.js";

/**
 * `now`, which `was` was changed to: what isn't right in one of those stays. `had`: what a chart's headers were in. `uneven`:
 * a chart may have more labels than numbers.
 */
export function tidied(was: readonly Book[], now: Book, had = was, uneven = false): Book {
  let out = now;
  const changed = now.shape.tabs.filter((t) =>
    was.every((book) => tabIn(book, t.id) !== t || rowsIn(book, t.id) !== rowsIn(now, t.id)),
  );
  for (const { id } of changed) out = unmerged(was, out, id);
  if (changed.length) {
    out = called(had, named(had, upright(was, out)));
    for (const { id, charts } of now.shape.tabs) if (isKeyed(charts)) out = fitting(was, out, id, uneven);
  }
  for (const { id, charts } of changed) if (isKeyed(charts)) out = apart(was, out, id);
  return out;
}

// Ranges go from their top left to their bottom right. Where two people changed a sheet, one may have moved the last row of
// one before its first, or the last column.
function upright(was: readonly Book[], now: Book): Book {
  const turned = (range: string, id: string, book: Book): string => {
    const at = areaIn(range, id, book);
    if (!at || at.open || (at.area.top <= at.area.bottom && at.area.left <= at.area.right)) return range;
    const [top, bottom] = [at.area.top, at.area.bottom].sort((a, b) => a - b);
    const [left, right] = [at.area.left, at.area.right].sort((a, b) => a - b);
    return rangeAt({ top, bottom, left, right }, at.tab, book, at.tab !== id);
  };
  let out = now;
  for (const tab of now.shape.tabs) {
    const next = tabWith(tab, (range) => turned(range, tab.id, now));
    if (next === tab) continue;
    // One that the file came with stays, too.
    const came = was.map((book) => {
      const all = new Set<string>();
      const before = tabIn(book, tab.id);
      if (before) tabWith(before, (range) => (turned(range, tab.id, book) === range || all.add(range), range));
      return all;
    });
    const isNew = (range: string) => !came.every((all) => all.has(range));
    out = withTab(
      out,
      tabWith(tab, (range) => (isNew(range) ? turned(range, tab.id, now) : range)),
    );
  }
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
  const had = new Set(was.flatMap((book) => rowsIn(book, id)));
  const lay = ({ row, column }: Merged, is: (book: Book, tab: Tab, m: Merged) => boolean): boolean =>
    was.some((book) => {
      const before = tabIn(book, id);
      const all = before ? [...mergedOf(book, before), ...overlapsOf(book, before)] : [];
      return all.some((m) => m.row === row && m.column === column && is(book, before!, m));
    });
  const isOver = (book: Book, on: Tab, m: Merged) => overlapsOf(book, on).includes(m);
  // One that's down to a single cell isn't one. Nor is one that somebody took the first row out of, and put it below the
  // others, while somebody else merged them.
  const single: [row: string, column: string][] = rowsIn(now, id).flatMap((r, y) => {
    if (!isObj(r.merged)) return [];
    return Object.entries(r.merged).flatMap(([column, size]): [string, string][] => {
      const at = isObj(size) && isKept(size[CELLS]) ? areaIn(size[CELLS], id, now)?.area : undefined;
      if (!at) return [];
      const starts = at.top === y && tab.columns[at.left]?.id === column;
      return !starts || (at.top === at.bottom && at.left === at.right && !had.has(r)) ? [[r.id, column]] : [];
    });
  });
  let out = without(now, id, single);
  for (;;) {
    let gone = mergedOf(out, tab).filter((m) => hides(out, tab, m) && !lay(m, hides));
    // Two people merged cells that are partly the same: the one that starts first stays.
    if (!gone.length) gone = overlapsOf(out, tab).filter((m) => !lay(m, isOver));
    if (!gone.length) return out;
    out = without(
      out,
      id,
      gone.map(({ row, column }) => [row, column]),
    );
  }
}

/* ---------- charts ---------- */

/**
 * A chart whose lines have no header among their numbers, and up to `most` cells: of those that go down, the longest part
 * between two headers, the first of its labels with the first of its numbers. The same one when they're right.
 */
export function headless(chart: Row, id: string, book: Book, most = Infinity): Row {
  const heads = new Set<number>();
  let all = 0;
  const isDown = (line: Line) =>
    line.along === "rows" && line.left === line.right && (line.open || line.top < line.bottom);
  for (const range of [chart.x, ...valuesOf(chart)]) {
    const line = lineAt(range, id, book);
    if (!line || !isDown(line)) continue;
    const rows = rowsIn(book, line.tab).slice(line.top, line.bottom + 1);
    rows.forEach((r, i) => isHead(r) && heads.add(i));
    all = Math.max(all, line.bottom - line.top + 1);
  }
  let [skip, n, from] = [0, 0, 0];
  for (const y of [...[...heads].sort((a, b) => a - b), all]) {
    if (y - from > n) [skip, n] = [from, y - from];
    from = y + 1;
  }
  n = Math.min(n, most);
  if (!n || n === all) return chart;
  return linesTo(chart, id, book, (line) => (isDown(line) ? partOf(line, skip, n, id, book) : null));
}
// One with as many labels as numbers: where rows of only some of them are gone, the first ones of each.
function evened(chart: Row, id: string, book: Book): Row {
  const lines = linesOf(chart, id, book);
  if (isEven(lines)) return chart;
  const least = leastOf(lines.values());
  return linesTo(chart, id, book, (line) => (sizeOf(line) > least ? partOf(line, 0, least, id, book) : null));
}
/** The titles of charts that show fewer cells than in `was`, "" for one that has none: some couldn't stay among the others. */
export function shorter(was: Book, now: Book): string[] {
  const held = (chart: Row, id: string, book: Book): number =>
    [chart.x, ...valuesOf(chart)].reduce((sum: number, range) => {
      const line = lineAt(range, id, book);
      let n = 0;
      if (line) for (let i = line.first; i <= line.last; i++) if (cellAt(line, i, book) != null) n++;
      return sum + n;
    }, 0);
  return now.shape.tabs.flatMap(({ id, charts }) =>
    inTurn(charts).flatMap(([name, chart]) => {
      const before = chartIn(was, id, name);
      if (!before || before === chart || held(chart, id, now) >= held(before, id, was)) return [];
      return [typeof chart.title === "string" ? chart.title : ""];
    }),
  );
}
// One whose lines end where the rows and the columns do, or null where that leaves nothing of it: somebody took some of them
// out while somebody else changed the chart.
function ending(chart: Row, id: string, book: Book): Row | null {
  return chartWith(chart, (range, what) => {
    const line = what === "place" ? null : lineAt(range, id, book);
    if (!line || line.open) return range;
    const [rows, columns] = [rowsIn(book, line.tab).length, tabIn(book, line.tab)!.columns.length];
    if (line.top >= rows || line.left >= columns) return null;
    const most = line.along === "rows" ? rows : columns;
    return line.last < most ? range : partOf(line, 0, most - line.first, id, book);
  });
}
// One with up to eight series: two people may each have added the eighth.
function fewer(chart: Row): Row {
  const over = new Set(
    seriesOf(chart)
      .slice(SERIES_MAX)
      .map(([name]) => name),
  );
  return over.size ? withSeries(chart, (one, name) => (over.has(name) ? null : one)) : chart;
}
function fitting(was: readonly Book[], now: Book, id: string, uneven: boolean): Book {
  let tab = tabIn(now, id)!;
  const fitted = (chart: Row, book: Book): Row | null => {
    const its = ending(fewer(chart), id, book);
    const right = its && headless(its, id, book, LINE_MAX);
    return right && !uneven ? evened(right, id, book) : right;
  };
  const less = (names: ReadonlySet<string>): Tab => {
    const left = inTurn(tab.charts).filter(([name]) => !names.has(name));
    return withFields(tab, { charts: left.length ? keyed(left) : undefined });
  };
  // Two people may each have added the last one that there's room for, too.
  const over = inTurn(tab.charts).slice(CHARTS_MAX);
  if (over.length && was.every((book) => inTurn(tabIn(book, id)?.charts).length <= CHARTS_MAX))
    tab = less(new Set(over.map(([name]) => name)));
  for (const { name, chart } of chartsOf(now, tab)) {
    const next = fitted(chart, now);
    if (next === chart) continue;
    const had = was.some((book) => {
      const before = chartIn(book, id, name);
      return !!before && fitted(before, book) !== before;
    });
    if (!had) tab = next ? withChart(tab, name, next) : less(new Set([name]));
  }
  return tab === tabIn(now, id) ? now : withTab(now, tab);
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
/** Where there's room for a chart in a tab. `but`: the one that's to go there. */
export class Room {
  #filled: Filled;
  #others: readonly Area[];
  #columns: number;
  #rows: number;
  constructor(book: Book, tab: Tab, but?: string) {
    this.#filled = new Filled(book, tab);
    this.#others = chartsOf(book, tab).flatMap(({ name, area }) => (name === but ? [] : [area]));
    this.#columns = tab.columns.length;
    this.#rows = Math.max(rowsIn(book, tab.id).length, ...this.#others.map(({ bottom }) => bottom + 1));
  }
  isFree(area: Area): boolean {
    return !this.#filled.under(area) && !this.#others.some((other) => meet(other, area));
  }
  /** The free place that's nearest to one, and as big. */
  near(area: Area): Area {
    if (this.isFree(area)) return area;
    return placeFor(area, this.#filled, this.#others, this.#columns, Math.max(this.#rows, area.bottom + 1));
  }
}
function apart(was: readonly Book[], now: Book, id: string): Book {
  let tab = tabIn(now, id)!;
  const charts = chartsOf(now, tab);
  if (!charts.length) return now;
  // One that lay over some cells as it came, or over another chart, stays there: over those, or that one.
  const lay = (name: string, other?: string): boolean =>
    was.some((book) => {
      const before = tabIn(book, id);
      const had = before ? chartsOf(book, before) : [];
      const [old, its] = [name, other].map((one) => had.find((chart) => chart.name === one)?.area);
      if (!old || (other !== undefined && !its)) return false;
      return its ? meet(its, old) : new Filled(book, before!).under(old);
    });
  const filled = new Filled(now, tab);
  const areas = charts.map(({ area }) => area);
  charts.forEach(({ name, chart, area }, i) => {
    const isOver = charts.some((other, n) => n < i && meet(areas[n], area) && !lay(name, other.name));
    if (!isOver && (!filled.under(area) || lay(name))) return;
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
