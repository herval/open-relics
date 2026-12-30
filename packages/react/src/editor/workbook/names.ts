// What a chart's series are called: what the cell right before their numbers says, as the reader has it, or a name of their
// own. The editor gives one such a name where that cell doesn't say it: what a header further up does, or where its numbers
// are. That name goes on saying so, whatever happens to them, and goes once that cell does.

import { cellText } from "../../sheet-cells.js";
import { LINE_MAX } from "../../sheet-chart-data.js";
import type { Row } from "../rows.js";
import { inTurn, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, formatOf, isHead, letters, meet } from "./cells.js";
import type { Tab } from "./cells.js";
import { isFilled, isNumber, NAME_MAX } from "./chart.js";
import { isLabel, isYear, tableAt } from "./filled.js";
import { cellAt, chartIn, lineAt, listOf, valuesOf, withChart, withTab } from "./lines.js";
import type { Line } from "./lines.js";
import { mergedOf, seriesOf, withSeries } from "./looks.js";
import { indexOf, isKept, startingAt } from "./refs.js";

/** A cell's words as a chart has them. */
export function wordsAt(book: Book, tab: Tab, y: number, x: number): string {
  const [row, column] = [rowsIn(book, tab.id)[y], tab.columns[x]];
  return column ? cellText(cellOf(row, column.id), isHead(row) ? "" : formatOf(column), book.locale) : "";
}
const asName = (says: string): string => says.trim().slice(0, NAME_MAX);
// What a line's cells are in a place along it, or before it.
const wordsIn = (book: Book, line: Line, i: number): string =>
  line.along === "rows"
    ? wordsAt(book, tabIn(book, line.tab)!, i, line.left)
    : wordsAt(book, tabIn(book, line.tab)!, line.top, i);
/** Its own name, "" where it has none. */
const ownOf = (one: Row | undefined): string => (typeof one?.name === "string" ? one.name : "");

/* ---------- a name for one ---------- */

// Whether a cell before some numbers may be their header.
const isHeader = (book: Book, line: Line, i: number): boolean => {
  const c = cellAt(line, i, book);
  if (line.along === "columns") return isFilled(c) && isLabel(c);
  return isFilled(c) && (isHead(rowsIn(book, line.tab)[i]) || !isNumber(c) || isYear(c));
};
// The nearest header before a line, whatever is in between, and down to `least`. null: there's none.
function headBefore(book: Book, line: Line, least = 0): number | null {
  let i = line.first - 1;
  while (i >= least && !isHeader(book, line, i)) i--;
  return i >= least ? i : null;
}
/** What a line's header says, "" where it has none, and whether that's the cell right before it, which it's called by anyway. */
export interface Header {
  readonly says: string;
  readonly before: boolean;
}
const headerAt = (book: Book, line: Line, i: number): Header => ({
  says: asName(wordsIn(book, line, i)),
  before: i === line.first - 1,
});
export function headerOf(book: Book, line: Line | null): Header {
  const table = line && tableAt(book, tabIn(book, line.tab)!, line);
  const i = table && headBefore(book, line, line.along === "rows" ? table.top : table.left);
  return i === null ? { says: "", before: false } : headerAt(book, line!, i);
}
/** What a line is called by where it is. */
export const placeName = ({ along, top, left }: Pick<Line, "along" | "top" | "left">): string =>
  along === "rows" ? `Column ${letters(left)}` : `Row ${top + 1}`;
/**
 * The name that a chart's line needs for what its header says, or undefined where the cell right before it says that. Without
 * one it's called by where it is, where it's one of `several`, or would be called what another cell before it holds.
 */
export function nameFor(book: Book, line: Line | null, several: boolean): string | undefined {
  const { says, before } = headerOf(book, line);
  if (!line || before || says) return before ? undefined : says || undefined;
  return several || isFilled(cellAt(line, line.first - 1, book)) ? placeName(line) : undefined;
}

/* ---------- a name that isn't anybody's own ---------- */

/** Some cells in a book. */
export interface Where {
  readonly book: Book;
  readonly line: Line;
}
// The header before a line that says a name, whatever is in between. null: none does.
function headFor(name: unknown, { book, line }: Where): number | null {
  if (!name) return null;
  for (let i = line.first - 1; i >= Math.max(0, line.first - LINE_MAX); i--)
    if (isHeader(book, line, i) && asName(wordsIn(book, line, i)) === name) return i;
  return null;
}
// What the header at `head`, before some cells `from`, says of other ones, or of the same as they are now. null: it isn't
// theirs, or it's gone.
function headerNow(head: number, from: Where, { book, line }: Where): Header | null {
  if (line.tab !== from.line.tab || line.along !== from.line.along) return null;
  const [had, at] = [listOf(from.book, from.line), indexOf(listOf(book, line))];
  const [i, first] = [head, from.line.first].map((n) => at.get(had[n]?.id));
  if (i === undefined || i >= line.first || !isHeader(book, line, i)) return null;
  // These may have another one, further down.
  return headBefore(book, line, first ?? line.first) === null ? headerAt(book, line, i) : null;
}
// Whether a line has a cell still that it had: nobody picked other ones for it.
function isStill(from: Where, { book, line }: Where): boolean {
  if (line.tab !== from.line.tab || line.along !== from.line.along) return false;
  const beside = ({ book, line }: Where): string | undefined =>
    line.along === "rows" ? tabIn(book, line.tab)!.columns[line.left]?.id : rowsIn(book, line.tab)[line.top]?.id;
  if (beside(from) !== beside({ book, line })) return false;
  const at = indexOf(listOf(book, line));
  return listOf(from.book, from.line)
    .slice(from.line.first, from.line.last + 1)
    .some(({ id }) => (at.get(id) ?? -1) >= line.first && at.get(id)! <= line.last);
}
// The nearest header before a line, and what it says. "": there's none.
function nearest({ book, line }: Where): string {
  const i = headBefore(book, line);
  return i === null ? "" : `${listOf(book, line)[i].id} ${wordsIn(book, line, i)}`;
}
// Whether a name says as much of the same numbers in two books: what's right before them is the same, and so is the nearest
// header, or where they are.
function isAlike(name: string, from: Where, to: Where): boolean {
  if (name === placeName(from.line) && name !== placeName(to.line)) return false;
  const last = ({ book, line }: Where) => listOf(book, line)[line.first - 1]?.id;
  return last(from) === last(to) && nearest(from) === nearest(to);
}
/**
 * The name that a series needs whose numbers were at `from` and are at `to` now, "" for one that had none. One that only said
 * what its header does, or where they were, says that of these, or goes where the cell before them does. Another one is
 * somebody's. `isSame`: they're the same numbers, wherever they went.
 */
export function nameNow(
  name: string,
  from: Where,
  to: Where,
  several: boolean,
  isSame = isStill(from, to),
): string | undefined {
  const last = from.line.first - 1;
  const head = name ? headFor(name, from) : last >= 0 && isHeader(from.book, from.line, last) ? last : null;
  if (name && head === null && name !== placeName(from.line)) return name;
  if (head !== null) {
    const header = headerNow(head, from, to);
    // A file may have it as a name though the cell before says it.
    const isTwice = !!name && isSame && head === last;
    if (header) return header.before && !isTwice ? undefined : header.says;
    // Without its header it's what the numbers were called.
    if (name && isSame) return name;
  }
  // Nobody has given it a header since.
  if (name && isSame && nearest(from) === nearest(to)) return placeName(to.line);
  return nameFor(to.book, to.line, several);
}
/** The title of a chart with one series, where that only says what the header of its numbers does. */
export function titleNow(title: unknown, from: Where, to: Where): unknown {
  const head = headFor(title, from);
  if (head === null) return title;
  return (headerNow(head, from, to) ?? headerOf(to.book, to.line)).says || undefined;
}

/* ---------- as cells come and go ---------- */

// Where a chart's labels and numbers all start, side by side, or null when they don't.
function startOf(chart: Row, id: string, book: Book): Line | null {
  const [one, ...others] = [chart.x, ...valuesOf(chart)].flatMap((range) => lineAt(range, id, book) ?? []);
  const isBeside = (line: Line) => line.tab === one.tab && line.along === one.along && line.first === one.first;
  return one && others.every(isBeside) ? one : null;
}
// What each of a chart's series is called by the cell just before its numbers. null: it has a name of its own.
function namesOf(chart: Row, id: string, book: Book): Map<string, string | null> {
  const nameOf = (one: Row): string | null => {
    const line = ownOf(one) ? null : lineAt(one.values, id, book);
    if (!line) return null;
    const tab = tabIn(book, line.tab)!;
    const [top, left] = line.along === "rows" ? [line.top - 1, line.left] : [line.top, line.left - 1];
    const over = mergedOf(book, tab).find(({ area }) => meet(area, { top, left, bottom: top, right: left }))?.area;
    return wordsAt(book, tab, over?.top ?? top, over?.left ?? left);
  };
  return new Map(seriesOf(chart).map(([name, one]) => [name, nameOf(one)]));
}
// Whether a series is called what a number says that's right before its own.
function isOff(one: Row | undefined, id: string, book: Book): boolean {
  const line = one && !ownOf(one) ? lineAt(one.values, id, book) : null;
  const cell = line ? cellAt(line, line.first - 1, book) : undefined;
  return isNumber(cell) && !isYear(cell);
}
// A series whose header isn't right before its numbers any more, as something came in between or one of them went elsewhere,
// has what it was called as a name of its own.
function namedAlone(was: readonly Book[], chart: Row, id: string, name: string, now: Book): Row {
  const names = namesOf(chart, id, now);
  const headOf = (book: Book, line: Line) => {
    const head = listOf(book, line)[line.first - 1]?.id;
    return { head, is: `${line.tab} ${line.along} ${head}` };
  };
  return withSeries(chart, (one, its) => {
    const line = names.get(its) === null ? null : lineAt(one.values, id, now);
    if (!line) return one;
    const had = was.flatMap((book) => {
      const before = chartIn(book, id, name);
      const old = before && seriesOf(before).find(([other]) => other === its)?.[1];
      const from = old ? lineAt(old.values, id, book) : null;
      // Of two people, one may have picked other cells for it.
      if (!from || (was.length > 1 && !isStill({ book, line: from }, { book: now, line }))) return [];
      const { head, is } = headOf(book, from);
      const isThere = !!head && !!tabIn(now, from.tab) && indexOf(listOf(now, from)).has(head);
      return [{ is, says: isThere && !isOff(old, id, book) ? asName(namesOf(before!, id, book).get(its) ?? "") : "" }];
    });
    if (had.some(({ is }) => is === headOf(now, line).is)) return one;
    const says = had.find(({ says }) => says)?.says;
    return says && says !== names.get(its) ? { ...one, name: says } : one;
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
      const next =
        (start && withHeader(was, chart, id, name, now, start, put)) ?? namedAlone(was, chart, id, name, now);
      if (next !== chart) out = withTab(out, withChart(tabIn(out, id)!, name, next));
    }
  return out;
}
// One whose lines all begin at `start`: from its header on, whatever came after that. null: that's gone from there.
function withHeader(
  was: readonly Book[],
  chart: Row,
  id: string,
  name: string,
  now: Book,
  start: Line,
  put?: ReadonlySet<string>,
): Row | null {
  const list = listOf(now, start);
  const had = was.flatMap((book) => {
    const before = chartIn(book, id, name);
    const line = before ? startOf(before, id, book) : null;
    return before && line?.tab === start.tab && line.along === start.along ? [{ book, before, line }] : [];
  });
  const isIts = (one: string): boolean =>
    !!put?.has(one) ||
    had.some(({ book, line }) => {
      const at = indexOf(listOf(book, line)).get(one);
      return at !== undefined && at >= line.first && at <= line.last;
    });
  const [last, first] = [list[start.first - 1]?.id, list[start.first]?.id];
  const lasts = had.map(({ book, line }) => [listOf(book, line), line.first] as const);
  // It starts where it did in one of those, and is called by what's there.
  const isNamed = ({ before }: (typeof had)[number]) => seriesOf(before).every(([, one]) => ownOf(one));
  if (lasts.some(([all, at], n) => all[at - 1]?.id === last && all[at]?.id === first && !isNamed(had[n]))) return chart;
  const crossed = was.length > 1 && lasts.every(([all, at]) => all[at - 1]?.id !== last);
  const at = indexOf(list);
  for (const { book, before, line } of had) {
    const head = at.get(listOf(book, line)[line.first - 1]?.id);
    const between = head === undefined ? [] : list.slice(head + 1, start.first);
    if (!between.length || between.some(isHead)) continue;
    if (!crossed && ![...between, list[start.first]].every((one) => isIts(one?.id))) continue;
    const names = namesOf(chart, id, now);
    if ([...namesOf(before, id, book)].every(([name, one]) => !one || (names.get(name) ?? one) === one)) continue;
    const from = (range: unknown) => (isKept(range) ? startingAt(range, start.along, between[0].id) : range);
    const next = withSeries(chart, (one) => ({ ...one, values: from(one.values) }));
    return withFields(next, chart.x === undefined ? {} : { x: from(chart.x) });
  }
  // With another header in between it's called what that says.
  const heads = lasts.map(([all, i]) => at.get(all[i - 1]?.id) ?? -1);
  return heads.length && list.slice(Math.max(...heads) + 1, start.first).some(isHead) ? chart : null;
}
/**
 * Names that the editor gave go on saying what they do. And a series isn't called what a number says that has come right
 * before its own: with a row that's new, or as one of two people took its name back while the other picked those cells for it.
 */
export function called(was: readonly Book[], now: Book): Book {
  let out = now;
  for (const { id, charts } of now.shape.tabs)
    for (const [name, chart] of inTurn(charts)) {
      const several = seriesOf(chart).length > 1;
      const next = withSeries(chart, (one, its) => {
        const were = was.flatMap((book) => {
          const before = chartIn(book, id, name);
          const old = before && seriesOf(before).find(([same]) => same === its)?.[1];
          return old ? [{ book, old, line: lineAt(old.values, id, book) }] : [];
        });
        const [own, line] = [ownOf(one), lineAt(one.values, id, now)];
        if (own) {
          const theirs = were.flatMap(({ book, old, line: from }) =>
            from && line && ownOf(old) === own
              ? [{ from: { book, line: from }, isThere: old.values === one.values }]
              : [],
          );
          // It's right where one of them has it, too, and with the same before it.
          const to = { book: now, line: line! };
          if (theirs.some(({ from, isThere }) => isThere && isAlike(own, from, to))) return one;
          for (const { from } of theirs) {
            const next = nameNow(own, from, to, several, true);
            // One that it could do without stays where two people's changes meet: the other may see no reason to drop it.
            const name = next ?? (was.length < 2 ? undefined : headerOf(now, line).says || own);
            if (name !== own) return withFields(one, { name });
          }
          return one;
        }
        if (!line || !isOff(one, id, now) || !were.length || were.some(({ book, old }) => isOff(old, id, book)))
          return one;
        const { says, before } = headerOf(now, line);
        return before ? one : { ...one, name: says || placeName(line) };
      });
      if (next !== chart) out = withTab(out, withChart(tabIn(out, id)!, name, next));
    }
  return out;
}
