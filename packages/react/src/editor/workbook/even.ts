// A chart has as many labels as numbers. Where a row goes in among only some of its lines, or out of them, the others get
// longer with it, or shorter: whoever changes that (edits.ts), and whoever puts two people's changes together (mend.ts).

import { LINE_MAX } from "../../sheet-chart-data.js";
import type { Row } from "../rows.js";
import { inTurn, pathOf, rowsIn, tabIn } from "./book.js";
import type { Book } from "./book.js";
import { idFor, isHead, newId, ROWS_MAX, rowsPlaced } from "./cells.js";
import type { SheetRow } from "./cells.js";
import { cellAt, chartIn, isEven, leastOf, lineAt, linesOf, linesTo, listOf, sizeOf, valuesOf } from "./lines.js";
import { withChart, withTab } from "./lines.js";
import type { Line } from "./lines.js";
import { mergedOf, refsWith } from "./looks.js";
import { addressed, indexOf, inPlace, LOST, placed, rangeAt } from "./refs.js";

/**
 * Each chart has as many cells in each of its lines again, if it had in each of `was`, and can without losing any that
 * somebody filled. `crossed`: two people changed the sheet at once, `was` is what each of them had, and both of them may be
 * doing this now. So no rows go, as somebody may be typing there, and the ones that come are the same for both.
 */
export function even(was: readonly Book[], now: Book, crossed = false): Book {
  let out = now;
  // What one needs may be too much for another that goes by the same tab: they don't go on taking turns.
  const turns = new Map<string, number>();
  for (;;) {
    let left = ROWS_MAX;
    for (const rows of out.rows.values()) left -= rows.length;
    const one = uneven(was, out, left, crossed, (tab, name) => (turns.get(pathOf(tab, name)) ?? 0) > 1);
    if (!one) return out;
    const { tab, name, n, rows } = one;
    for (const [id, many] of rows) out = long(out, id, many, crossed);
    out = withTab(out, withChart(tabIn(out, tab)!, name, asLong(chartIn(out, tab, name)!, tab, out, n)));
    turns.set(pathOf(tab, name), (turns.get(pathOf(tab, name)) ?? 0) + 1);
  }
}

// What gives a chart as many cells in each line again: `n` in each, and tabs with that many rows.
interface Evening {
  readonly tab: string;
  readonly name: string;
  readonly n: number;
  readonly rows: ReadonlyMap<string, number>;
}
// The first chart that has fewer cells in some lines than in others now, as it hadn't before, and can have as many in each
// without losing one that somebody filled. Where a line got more, the others go on over the blank cells after them, and at a
// tab's end over blank rows that come there. Where one got fewer, blank cells at the end of the others aren't needed: a line
// that goes on to the end of its tab ends with that, so blank rows go there. `left`: how many rows there may be yet.
function uneven(
  was: readonly Book[],
  now: Book,
  left: number,
  crossed: boolean,
  isDone: (tab: string, name: string) => boolean,
): Evening | null {
  for (const { id, charts } of now.shape.tabs)
    for (const [name, chart] of inTurn(charts)) {
      const lines = linesOf(chart, id, now);
      if (isEven(lines) || isDone(id, name)) continue;
      const had = was.flatMap((book) => {
        const before = chartIn(book, id, name);
        return before ? [linesOf(before, id, book)] : [];
      });
      // One cell of a line that went across doesn't say so any more.
      const isTurned = [...lines].some(([name, line]) =>
        had.some((all) => line.along !== (all.get(name) ?? line).along),
      );
      if (!had.every(isEven) || isTurned) continue;
      const all = [...lines.values()];
      const least = leastOf(all);
      const grew = [...lines].some(([name, line]) => {
        const before = had[0]?.get(name);
        return sizeOf(line) > (before ? sizeOf(before) : 0);
      });
      const needs = (line: Line): number => {
        if (line.open) return crossed || grew ? sizeOf(line) : Math.max(0, staying(was[0], now, line.tab) - line.first);
        let n = sizeOf(line);
        while (n && cellAt(line, line.first + n - 1, now) == null) n--;
        return n;
      };
      const goesTo = (line: Line): number => {
        const list = listOf(now, line);
        // In the rows of another line beside it, it goes on over what's there: a label is typed with its number.
        const beside = all.filter(
          (one) => one.tab === line.tab && one.along === line.along && one.first === line.first && one.last > line.last,
        );
        const to = Math.max(-1, ...beside.map(({ last }) => last));
        let end = line.last + 1;
        while (end < list.length && !isHead(list[end]) && (end <= to || cellAt(line, end, now) == null)) end++;
        return end === list.length && line.along === "rows" ? Infinity : end - line.first;
      };
      const most = Math.min(LINE_MAX, Math.max(least, ...all.map(needs)));
      let n = Math.min(most, ...all.flatMap((line) => (sizeOf(line) < most ? goesTo(line) : [])));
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
      const isOver = (line: Line) => !crossed && line.open && sizeOf(line) > n && needs(line) <= n;
      const ends = new Set(down.filter(isOver).map(({ tab }) => tab));
      const rows = [...long(n)].filter(([tab, many]) => many > rowsIn(now, tab).length || ends.has(tab));
      if (n > least || rows.length) return { tab: id, name, n, rows: new Map(rows) };
    }
  return null;
}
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
        const line = lineAt(range, id, now);
        if (line?.tab === tab && !line.open) n = Math.max(n, line.bottom + 1);
      }
  return Math.min(n, rows.length);
}
// A chart with `n` cells in each line, from where that starts.
const asLong = (chart: Row, id: string, book: Book, n: number): Row =>
  linesTo(chart, id, book, (line) => {
    const last = line.first + n - 1;
    if (line.last === last) return null;
    const area = line.along === "rows" ? { bottom: last } : { right: last };
    return rangeAt({ ...line, ...area }, line.tab, book, line.tab !== id);
  });
// Blank rows come at the end of a tab, or go there, and it has `n`. What names one names the same place then. `alike`:
// whoever has the same tab gets the same rows.
function long(book: Book, tab: string, n: number, alike: boolean): Book {
  const rows = rowsIn(book, tab);
  const at = indexOf(rows);
  const more: SheetRow[] = [];
  for (let i = 0; rows.length + more.length < n; i++) {
    const id = alike ? idFor("r", `${tab}/${rows.at(-1)?.id ?? ""}/${i}`) : newId("r");
    if (!at.has(id)) more.push({ id, at: "", cells: {} });
  }
  const next = rowsPlaced([...rows.slice(0, n), ...more]);
  const now = { ...book, rows: new Map(book.rows).set(tab, next) };
  if (more.length) return refsWith(now, (ref, own) => placed(ref, own, now, tab, 0, 0));
  const isGone = (ref: string, own: string) => addressed(ref, own, now).includes(LOST);
  return refsWith(now, (ref, own) => (isGone(ref, own) ? inPlace(ref, own, book, now) : ref));
}
