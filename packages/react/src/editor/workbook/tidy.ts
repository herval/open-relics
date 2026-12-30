// What the format won't have, put right after a change: words under a merged cell or a chart, a header among a chart's
// numbers. Only where the change made it so: what a file came with stays as it is.

import { LINE_MAX } from "../../sheet-chart-data.js";
import { isObj, put } from "../rows.js";
import type { Row } from "../rows.js";
import { inTurn, isKeyed, keyed, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, CHARTS_MAX, COLUMNS_MAX, isHead, isSpill, meet, SERIES_MAX, shown } from "./cells.js";
import type { Area, Cell, SheetRow, Tab } from "./cells.js";
import { isNumber, NAME_MAX } from "./chart.js";
import { Filled, headerOf, isYear } from "./filled.js";
import { CELLS, chartsOf, chartWith, mergedOf, overlapsOf, seriesOf, tabWith, withSeries } from "./looks.js";
import type { Merged } from "./looks.js";
import { without } from "./merge.js";
import { areaIn, indexOf, isKept, rangeAt, startingAt } from "./refs.js";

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
    out = called(had, named(had, upright(was, out)));
    for (const { id, charts } of now.shape.tabs) if (isKeyed(charts)) out = fitting(was, out, id);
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

export const withChart = (tab: Tab, name: string, chart: Row): Tab =>
  withFields(tab, { charts: put({ ...(tab.charts as Row) }, name, chart) });
export const chartIn = (book: Book, tab: string, name: string): Row | undefined => {
  const charts = tabIn(book, tab)?.charts;
  const chart = isKeyed(charts) && Object.hasOwn(charts, name) ? charts[name] : undefined;
  return isObj(chart) ? chart : undefined;
};
// One row or one column of cells, as the reader takes them.
interface Run extends Area {
  tab: string;
  along: "rows" | "columns";
  first: number;
  last: number;
  open: boolean; // down to the last row, wherever that is
}
function runOf(range: unknown, own: string, book: Book): Run | null {
  const at = isKept(range) ? areaIn(range, own, book) : null;
  if (!at) return null;
  const { top, left, bottom, right } = at.area;
  const across = !at.open && top === bottom && right > left;
  return {
    ...{ ...at.area, tab: at.tab, open: at.open },
    ...(across ? { along: "columns", first: left, last: right } : { along: "rows", first: top, last: bottom }),
  };
}
const valuesOf = (chart: Row): unknown[] => seriesOf(chart).map(([, one]) => one.values);
// A chart whose labels and numbers are what `to` makes of them: null leaves one as it is.
function linesTo(chart: Row, id: string, book: Book, to: (run: Run) => string | null): Row {
  const now = (range: unknown): unknown => {
    const run = runOf(range, id, book);
    return (run && to(run)) ?? range;
  };
  const next = withSeries(chart, (one) => (one.values === undefined ? one : { ...one, values: now(one.values) }));
  return chart.x === undefined ? next : withFields(next, { x: now(chart.x) });
}
// A line without its first `skip` cells, and with up to `n` of the others: null when that's none.
function partOf(run: Run, skip: number, n: number, id: string, book: Book): string | null {
  const { top, bottom, left, right } = run;
  const [first, last] = [run.first + skip, Math.min(run.last, run.first + skip + n - 1)];
  if (first > last) return null;
  const area =
    run.along === "rows" ? { top: first, bottom: last, left, right } : { top, bottom, left: first, right: last };
  return rangeAt(area, run.tab, book, run.tab !== id, run.open && last === run.last);
}
/**
 * A chart whose lines have no header among their numbers, and up to `most` cells: of those that go down, the longest part
 * between two headers, the first of its labels with the first of its numbers. The same one when they're right.
 */
export function headless(chart: Row, id: string, book: Book, most = Infinity): Row {
  const heads = new Set<number>();
  let all = 0;
  const isDown = (run: Run) => run.along === "rows" && run.left === run.right && (run.open || run.top < run.bottom);
  for (const range of [chart.x, ...valuesOf(chart)]) {
    const run = runOf(range, id, book);
    if (!run || !isDown(run)) continue;
    const rows = rowsIn(book, run.tab).slice(run.top, run.bottom + 1);
    rows.forEach((r, i) => isHead(r) && heads.add(i));
    all = Math.max(all, run.bottom - run.top + 1);
  }
  let [skip, n, from] = [0, 0, 0];
  for (const y of [...[...heads].sort((a, b) => a - b), all]) {
    if (y - from > n) [skip, n] = [from, y - from];
    from = y + 1;
  }
  n = Math.min(n, most);
  if (!n || n === all) return chart;
  return linesTo(chart, id, book, (run) => (isDown(run) ? partOf(run, skip, n, id, book) : null));
}
const sizeOf = (run: Run): number => run.last - run.first + 1;
// Its labels ("x") and its numbers, by the names of their series, which there are as many of. None where it has no labels.
function runsOf(chart: Row, id: string, book: Book): Map<string, Run> {
  const out = new Map<string, Run>();
  if (runOf(chart.x, id, book) === null) return out;
  for (const [name, range] of [
    ["x", chart.x] as const,
    ...seriesOf(chart).map(([name, one]) => [name, one.values] as const),
  ]) {
    const run = runOf(range, id, book);
    if (run && sizeOf(run) > 0) out.set(name, run);
  }
  return out;
}
const leastOf = (runs: Iterable<Run>): number => Math.min(...[...runs].map(sizeOf));
const isEven = (runs: ReadonlyMap<string, Run>): boolean => {
  const least = leastOf(runs.values());
  return [...runs.values()].every((run) => sizeOf(run) === least);
};
// One with as many labels as numbers: where rows of only some of them are gone, the first ones of each.
function evened(chart: Row, id: string, book: Book): Row {
  const runs = runsOf(chart, id, book);
  if (isEven(runs)) return chart;
  const least = leastOf(runs.values());
  return linesTo(chart, id, book, (run) => (sizeOf(run) > least ? partOf(run, 0, least, id, book) : null));
}
// What a line has in a place along it, and past its end.
const cellAt = ({ tab, along, top, left }: Run, i: number, book: Book): Cell | undefined => {
  const [y, x] = along === "rows" ? [i, left] : [top, i];
  return cellOf(rowsIn(book, tab)[y], tabIn(book, tab)!.columns[x]?.id ?? "");
};
// How many rows of a tab have to stay: those after them are blank, were there in `was`, and are in no merged cell and no line
// of a chart that ends there.
function staying(was: Book, now: Book, tab: string): number {
  const rows = rowsIn(now, tab);
  const had = indexOf(rowsIn(was, tab));
  const isBlank = ({ id, at, cells, ...more }: SheetRow) =>
    had.has(id) && !Object.keys(more).length && Object.values(cells).every((cell) => cell == null);
  let n = rows.length;
  while (n && isBlank(rows[n - 1])) n--;
  for (const { area } of mergedOf(now, tabIn(now, tab)!)) n = Math.max(n, area.bottom + 1);
  for (const { id, charts } of now.shape.tabs)
    for (const [, chart] of inTurn(charts))
      for (const range of [chart.x, ...valuesOf(chart)]) {
        const run = runOf(range, id, now);
        if (run?.tab === tab && !run.open) n = Math.max(n, run.bottom + 1);
      }
  return Math.min(n, rows.length);
}
/** What gives a chart as many cells in each line again: `n` in each, and tabs with that many rows. */
interface Evening {
  readonly tab: string;
  readonly name: string;
  readonly n: number;
  readonly rows: ReadonlyMap<string, number>;
}
/**
 * The first chart that has fewer cells in some lines than in others now, as it hadn't in `was`, and can have as many in each
 * without losing one that somebody filled. Where a line got more, the others go on over the blank cells after them, and at a
 * tab's end over blank rows that come there. Where one got fewer, blank cells at the end of the others aren't needed: a line
 * that goes on to the end of its tab ends with that, so blank rows go there. `left`: how many rows there may be yet.
 */
export function uneven(
  was: Book,
  now: Book,
  left: number,
  isDone: (tab: string, name: string) => boolean,
): Evening | null {
  for (const { id, charts } of now.shape.tabs)
    for (const [name, chart] of inTurn(charts)) {
      const runs = runsOf(chart, id, now);
      if (isEven(runs) || isDone(id, name)) continue;
      const before = chartIn(was, id, name);
      const had = before ? runsOf(before, id, was) : new Map<string, Run>();
      const all = [...runs.values()];
      const least = leastOf(all);
      // One cell of a line that went across doesn't say so any more.
      const isTurned = [...runs].some(([line, run]) => run.along !== (had.get(line) ?? run).along);
      if (!isEven(had) || isTurned) continue;
      const grew = [...runs].some(([line, run]) => sizeOf(run) > (had.has(line) ? sizeOf(had.get(line)!) : 0));
      const needs = (run: Run): number => {
        if (run.open) return grew ? sizeOf(run) : Math.max(0, staying(was, now, run.tab) - run.first);
        let n = sizeOf(run);
        while (n && cellAt(run, run.first + n - 1, now) == null) n--;
        return n;
      };
      const goesTo = (run: Run): number => {
        const list = listOf(now, run);
        let end = run.last + 1;
        while (end < list.length && cellAt(run, end, now) == null && !isHead(list[end])) end++;
        return end === list.length && run.along === "rows" ? Infinity : end - run.first;
      };
      const most = Math.min(LINE_MAX, Math.max(least, ...all.map(needs)));
      let n = Math.min(most, ...all.flatMap((run) => (sizeOf(run) < most ? goesTo(run) : [])));
      // How many rows its tabs have to have for that.
      const down = all.filter(({ along }) => along === "rows");
      const long = (n: number) => {
        const out = new Map<string, number>();
        for (const { tab, first } of down) out.set(tab, Math.max(first + n, out.get(tab) ?? 0));
        return out;
      };
      const lacks = (n: number) =>
        [...long(n)].reduce((sum, [tab, rows]) => sum + Math.max(0, rows - rowsIn(now, tab).length), 0);
      while (n > least && lacks(n) > left) n--;
      const ends = new Set(down.flatMap((run) => (run.open && sizeOf(run) > n && needs(run) <= n ? [run.tab] : [])));
      const rows = [...long(n)].filter(([tab, many]) => many > rowsIn(now, tab).length || ends.has(tab));
      if (n > least || rows.length) return { tab: id, name, n, rows: new Map(rows) };
    }
  return null;
}
/** A chart with `n` cells in each line, from where that starts. */
export const asLong = (chart: Row, id: string, book: Book, n: number): Row =>
  linesTo(chart, id, book, (run) => {
    const last = run.first + n - 1;
    if (run.last === last) return null;
    const area = run.along === "rows" ? { bottom: last } : { right: last };
    return rangeAt({ ...run, ...area }, run.tab, book, run.tab !== id);
  });
/** The titles of charts that show fewer cells than in `was`, "" for one that has none: some couldn't stay among the others. */
export function shorter(was: Book, now: Book): string[] {
  const held = (chart: Row, id: string, book: Book): number =>
    [chart.x, ...valuesOf(chart)].reduce((sum: number, range) => {
      const run = runOf(range, id, book);
      let n = 0;
      if (run) for (let i = run.first; i <= run.last; i++) if (cellAt(run, i, book) != null) n++;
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
    const run = what === "place" ? null : runOf(range, id, book);
    if (!run || run.open) return range;
    const [rows, columns] = [rowsIn(book, run.tab).length, tabIn(book, run.tab)!.columns.length];
    if (run.top >= rows || run.left >= columns) return null;
    const most = run.along === "rows" ? rows : columns;
    return run.last < most ? range : partOf(run, 0, most - run.first, id, book);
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
function fitting(was: readonly Book[], now: Book, id: string): Book {
  let tab = tabIn(now, id)!;
  const fitted = (chart: Row, book: Book): Row | null => {
    const its = ending(fewer(chart), id, book);
    return its && evened(headless(its, id, book, LINE_MAX), id, book);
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

const listOf = (book: Book, { tab, along }: Run): readonly { readonly id: string; readonly head?: unknown }[] =>
  along === "rows" ? rowsIn(book, tab) : tabIn(book, tab)!.columns;
// Where a chart's labels and numbers all start, side by side, or null when they don't.
function startOf(chart: Row, id: string, book: Book): Run | null {
  const [one, ...others] = [chart.x, ...valuesOf(chart)].flatMap((range) => runOf(range, id, book) ?? []);
  const isBeside = (run: Run) => run.tab === one.tab && run.along === one.along && run.first === one.first;
  return one && others.every(isBeside) ? one : null;
}
// What each of a chart's series is called by the cell just before its numbers. null: it has a name of its own.
function namesOf(chart: Row, id: string, book: Book): Map<string, string | null> {
  const nameOf = (one: Row): string | null => {
    const run = typeof one.name === "string" && one.name ? null : runOf(one.values, id, book);
    if (!run) return null;
    const tab = tabIn(book, run.tab)!;
    const [top, left] = run.along === "rows" ? [run.top - 1, run.left] : [run.top, run.left - 1];
    const over = mergedOf(book, tab).find(({ area }) => meet(area, { top, left, bottom: top, right: left }))?.area;
    return shown(cellOf(rowsIn(book, tab.id)[over?.top ?? top], tab.columns[over?.left ?? left]?.id ?? ""));
  };
  return new Map(seriesOf(chart).map(([name, one]) => [name, nameOf(one)]));
}
// Whether a series is called what a number says that's right before its own.
function isOff(one: Row | undefined, id: string, book: Book): boolean {
  const run = one && !(typeof one.name === "string" && one.name) ? runOf(one.values, id, book) : null;
  if (!run || !run.first) return false;
  const [y, x] = run.along === "rows" ? [run.first - 1, run.left] : [run.top, run.first - 1];
  const cell = cellOf(rowsIn(book, run.tab)[y], tabIn(book, run.tab)!.columns[x]?.id ?? "");
  return isNumber(cell) && !isYear(cell);
}
// One whose labels and numbers aren't side by side: where something came between a header and its numbers, that can't be the
// chart's as well, as the others have nothing beside it. The series has what it was called as a name of its own then.
function namedAlone(was: readonly Book[], chart: Row, id: string, name: string, now: Book): Row {
  const names = namesOf(chart, id, now);
  return withSeries(chart, (one, its) => {
    const run = names.get(its) === null ? null : runOf(one.values, id, now);
    if (!run) return one;
    const list = listOf(now, run);
    const [head, first] = [list[run.first - 1]?.id, list[run.first]?.id];
    const had = was.flatMap((book) => {
      const before = chartIn(book, id, name);
      const old = before && seriesOf(before).find(([other]) => other === its)?.[1];
      const from = old ? runOf(old.values, id, book) : null;
      if (!from || from.tab !== run.tab || from.along !== run.along) return [];
      const all = listOf(book, from);
      const says = isOff(old, id, book) ? "" : (namesOf(before!, id, book).get(its) ?? "").trim();
      return [{ head: all[from.first - 1]?.id, first: all[from.first]?.id, says }];
    });
    // It starts where it did in one of those.
    if (had.some((there) => there.head === head && there.first === first)) return one;
    const at = indexOf(list);
    const says = had.find(({ head, says }) => says && (at.get(head!) ?? Infinity) < run.first - 1)?.says;
    return says && says !== names.get(its) ? { ...one, name: says.slice(0, NAME_MAX) } : one;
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
      const start = startOf(chart, id, now);
      if (!start) {
        const next = namedAlone(was, chart, id, name, now);
        if (next !== chart) out = withTab(out, withChart(tabIn(out, id)!, name, next));
        continue;
      }
      const list = listOf(now, start);
      const had = was.flatMap((book) => {
        const before = chartIn(book, id, name);
        const run = before ? startOf(before, id, book) : null;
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
        if ([...namesOf(before, id, book)].every(([name, one]) => !one || (names.get(name) ?? one) === one)) continue;
        const from = (range: unknown) => (isKept(range) ? startingAt(range, start.along, between[0].id) : range);
        const next = withSeries(chart, (one) => ({ ...one, values: from(one.values) }));
        const x = chart.x === undefined ? {} : { x: from(chart.x) };
        out = withTab(out, withChart(tabIn(out, id)!, name, withFields(next, x)));
        break;
      }
    }
  return out;
}

// One has other cells for a series, with what their header says as its name, while the other takes that name back: it isn't
// called what the number before them says.
function called(was: readonly Book[], now: Book): Book {
  if (was.length < 2) return now;
  let out = now;
  for (const { id, charts } of now.shape.tabs)
    for (const [name, chart] of inTurn(charts)) {
      const next = withSeries(chart, (one, its) => {
        if (!isOff(one, id, now)) return one;
        const were = was.flatMap((book) => {
          const before = chartIn(book, id, name);
          return before
            ? seriesOf(before)
                .filter(([same]) => same === its)
                .map(([, one]) => isOff(one, id, book))
            : [];
        });
        const { says, before } = headerOf(now, tabIn(now, id)!, one.values);
        return were.includes(true) || before || !says ? one : { ...one, name: says };
      });
      if (next !== chart) out = withTab(out, withChart(tabIn(out, id)!, name, next));
    }
  return out;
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
