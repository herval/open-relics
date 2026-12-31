// What somebody means by the cells that they select, when they ask for a chart of them.

import { cellNumber } from "../../sheet-cells.js";
import { LINE_MAX } from "../../sheet-chart-data.js";
import { isObj } from "../rows.js";
import type { Row } from "../rows.js";
import { rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isHead, SERIES_MAX, valueOf, WIDTH, widthOf } from "./cells.js";
import type { Area, Cell, SheetRow, Tab } from "./cells.js";
import { isFilled, isNumber, NAME_MAX, seriesFrom, seriesOf, withMore } from "./chart.js";
import type { Kind } from "./chart.js";
import { sortable } from "./edits.js";
import { isLabel, isYear, tableAt } from "./filled.js";
import { cellAt, cellsOf, lineAt, partOf, sizeOf } from "./lines.js";
import type { Line } from "./lines.js";
import { withSeries } from "./looks.js";
import { nameFor, nameNow, placeName, titleNow, wordsAt } from "./names.js";
import { addressed, rangeAt, refsIn } from "./refs.js";

const BARS = 24; // more of them can't be told apart

const isMoment = (c: Cell | undefined): boolean => {
  const v = valueOf(c);
  return isObj(v) && ("date" in v || "time" in v || "dateTime" in v);
};
type Placed = readonly [y: number, row: SheetRow];
// Whether a column adds up the ones before it: each formula in it is of several cells in its own row.
function sumsUp(book: Book, tab: Tab, x: number, body: readonly Placed[]): boolean {
  const cells = body.map(([y, r]) => [y, cellOf(r, tab.columns[x].id)] as const).filter(([, c]) => isFilled(c));
  return cells.every(
    ([y, c]) =>
      isFormula(c) &&
      refsIn(addressed(c.formula, tab.id, book)).some(
        ({ tab: on, area }) =>
          on === null && area.top === y && area.bottom === y && area.right < x && area.right > area.left,
      ),
  );
}

export interface Made {
  readonly chart: Row;
  /** The table that its cells are in: a new chart lies beside that. */
  readonly table: Area;
  /** There were more rows than a chart shows: it has the first ones. */
  readonly cut: boolean;
}
/**
 * A chart of some cells, or null where there are no numbers. The first column of words or dates has its labels, and each
 * column of numbers is a series, called what's above it. Where that would be more series than numbers in one, the rows are
 * the series. `alone`: a cell by itself, which stands for its table. `open`: the cells go on to the last row, wherever that
 * is. In either there may be rows that sum up the others, and those stay out.
 */
export function chartOf(book: Book, tab: Tab, some: Area, { alone = false, open = false } = {}): Made | null {
  const list = rowsIn(book, tab.id);
  const table = tableAt(book, tab, some);
  const at = alone ? table : some;
  if (!table || !at) return null;
  const [until, right] = [Math.min(at.bottom, list.length - 1), Math.min(at.right, tab.columns.length - 1)];
  const across = Array.from({ length: Math.max(0, right - at.left + 1) }, (_, i) => at.left + i);
  const cell = (y: number, x: number): Cell | undefined => cellOf(list[y], tab.columns[x]?.id ?? "");
  const numbersIn = (y: number): number[] => across.filter((x) => isNumber(cell(y, x)));
  const isData = (y: number): boolean => {
    const all = isHead(list[y]) ? [] : numbersIn(y);
    // A header of years has numbers too.
    const next = y < until ? numbersIn(y + 1) : [];
    return all.length > 0 && !(all.every((x) => isYear(cell(y, x))) && next.some((x) => !isYear(cell(y + 1, x))));
  };

  // From the first row with numbers to the last before another header.
  let top = at.top;
  while (top <= until && !isData(top)) top++;
  if (top > until) return null;
  let bottom = top;
  for (let y = top; y <= until && !isHead(list[y]); y++) if (numbersIn(y).length) bottom = y;
  if (alone || open) {
    const ids = new Set(sortable(book, tab.id).map(({ id }) => id));
    let last = bottom;
    while (last > top && !ids.has(list[last].id)) last--;
    if (ids.has(list[last].id)) bottom = last;
  }
  const cut = bottom - top >= LINE_MAX;
  if (cut) bottom = top + LINE_MAX - 1;
  const body = list.slice(top, bottom + 1).map((r, i): Placed => [top + i, r]);
  const count = (x: number, is: (c: Cell | undefined) => boolean): number =>
    body.filter(([, r]) => is(cellOf(r, tab.columns[x].id))).length;
  const isNumbers = (x: number): boolean => count(x, isNumber) > 0 && count(x, isNumber) * 2 >= count(x, isFilled);
  const isLabels = (x: number): boolean => count(x, isLabel) * 2 >= body.length && !isNumbers(x);

  let numbers = across.filter(isNumbers);
  let labels = across.find(isLabels);
  // Years, or 1, 2, 3 …: a first column that counts what's beside it.
  if (numbers.length > 1 && body.length > 1 && (labels === undefined || numbers[0] < labels)) {
    const all = body.map(([, r]) => cellNumber(cellOf(r, tab.columns[numbers[0]].id)) ?? NaN);
    const step = all[1] - all[0];
    if (step > 0 && all.every((n, i) => Number.isInteger(n) && (!i || n - all[i - 1] === step))) {
      if (labels === undefined) labels = numbers[0];
      if (labels === numbers[0] || step === 1) numbers = numbers.slice(1);
    }
  }
  if (!numbers.length) return null;
  // The labels beside the numbers, when those alone were selected.
  for (let x = at.left - 1; labels === undefined && x >= table.left; x--) if (isLabels(x)) labels = x;
  if (alone && numbers.length > 1 && sumsUp(book, tab, numbers.at(-1)!, body)) numbers = numbers.slice(0, -1);

  // What the columns are called, which other rows of the table may come after.
  const [first, last] = [numbers[0], numbers.at(-1)!];
  let names = top - 1;
  const isNames = (y: number): boolean =>
    numbers.filter((x) => isFilled(cell(y, x))).length * 2 >= numbers.length &&
    (isHead(list[y]) || numbers.every((x) => !isNumber(cell(y, x)) || isYear(cell(y, x))));
  while (names >= table.top && !isNames(names)) names--;
  const isNamed = names >= table.top;
  const word = (y: number, x: number): string => wordsAt(book, tab, y, x).trim().slice(0, NAME_MAX);

  const turned = isNamed && numbers.length > body.length;
  const goesOn = open && !turned && at.bottom >= list.length - 1 && bottom === list.length - 1;
  const range = (area: Area): string => rangeAt(area, tab.id, book, false, goesOn);
  // By what's right before its numbers, or else by a name of its own. Where nothing says what one has, it isn't called what
  // the cell before says of that one, and several are called by where they are.
  const named = (name: string, before: boolean, area: Area): { name: string; said: boolean; area: Area } => ({
    ...{ name, area },
    said: !before && !!name,
  });
  const lines = turned
    ? body
        .filter(([y]) => numbers.some((x) => isNumber(cell(y, x))))
        .map(([y], _, { length }) => {
          const name = labels === undefined ? "" : word(y, labels);
          const area = { top: y, bottom: y, left: first, right: last };
          const other =
            !name && (length > 1 || isFilled(cell(y, first - 1))) ? placeName({ along: "columns", ...area }) : "";
          return named(name || other, !!name && labels === first - 1, area);
        })
    : numbers.map((x) => {
        const name = isNamed ? word(names, x) : "";
        const area = { top, bottom, left: x, right: x };
        const other =
          !name && (numbers.length > 1 || isFilled(cell(top - 1, x))) ? placeName({ along: "rows", ...area }) : "";
        return named(name || other, !!name && names === top - 1, area);
      });
  const x = turned
    ? { top: names, bottom: names, left: first, right: last }
    : labels !== undefined && { top, bottom, left: labels, right: labels };
  const said = turned
    ? Array.from({ length: last - first + 1 }, (_, i) => cell(names, first + i))
    : body.map(([y]) => (labels === undefined ? undefined : cell(y, labels)));
  // Along a time, or a number, it's a line.
  const goes = said.filter(isFilled);
  const isLine = goes.length > 0 && goes.every((c) => isMoment(c) || isNumber(c));
  const kind: Kind = isLine || said.length > BARS ? "line" : "bar";
  const title = lines.length > 1 || !isNamed ? "" : lines[0].name;
  return {
    ...{ table, cut },
    chart: {
      kind,
      ...(title ? { title } : {}),
      ...(x ? { x: range(x) } : {}),
      series: seriesFrom(
        lines.slice(0, SERIES_MAX).map(({ name, said, area }) => ({ ...(said ? { name } : {}), values: range(area) })),
      ),
    },
  };
}

const WIDE = 540; // pixels
const HIGH = 10; // rows
const LONG = 30;
/**
 * Where a new chart goes: right of its table, or under it where that's out of sight and the table isn't long. `width`: how
 * much of the sheet is in view.
 */
export function placeBeside(tab: Tab, table: Area, width: number): Area {
  const widthAt = (x: number): number => (tab.columns[x] ? widthOf(tab.columns[x]) : WIDTH);
  const wide = Math.min(WIDE, width - 60);
  let before = 0;
  for (let x = 0; x <= table.right + 1; x++) before += widthAt(x);
  const isUnder = before + wide > width && table.bottom < LONG;
  const [top, left] = isUnder ? [table.bottom + 2, table.left] : [table.top, table.right + 2];
  let right = left;
  for (let w = widthAt(left) + widthAt(left + 1); w <= wide; w += widthAt(right + 1)) right++;
  return { top, left, bottom: top + HIGH - 1, right };
}

/* ---------- other cells for a line of one ---------- */

/**
 * The cells that somebody picks for a line, without the header that many pick along with them: a row that's one, or a word
 * at the top of the table. Over `labels`, which may all be words, that's one where the numbers beside them have a word too,
 * or where there's one more of them than there are numbers.
 */
function pastHeader(
  book: Book,
  tab: Tab,
  picked: string,
  labels?: { readonly numbers: readonly Line[]; readonly isBeside: (line: Line) => boolean },
): string {
  const line = lineAt(picked, tab.id, book);
  if (!line) return picked;
  let i = line.first;
  if (line.along === "rows") while (i < line.last && isHead(rowsIn(book, line.tab)[i])) i++;
  if (i === line.first && i < line.last && isLabel(cellAt(line, i, book))) {
    const table = tableAt(book, tabIn(book, line.tab)!, line);
    const isTop = (line.along === "rows" ? table?.top : table?.left) === i;
    const beside = labels?.numbers.filter(labels.isBeside) ?? [];
    const isOver = !labels
      ? cellsOf(line, book).some(isNumber)
      : beside.length
        ? beside.every((one) => isLabel(cellAt(one, i, book)))
        : labels.numbers.some((one) => sizeOf(line) === sizeOf(one) + 1);
    if (isTop && isOver) i++;
  }
  return i > line.first ? (partOf(line, i - line.first, Infinity, tab.id, book) ?? picked) : picked;
}
/**
 * A chart with other cells for one of its lines: its labels ("x"), or a series, by its name. Those that were beside it, from
 * the same row to the same row, go along: a chart of four more months has their labels too. So does what their headers say,
 * where that's what they're called.
 */
export function withLine(book: Book, tab: Tab, chart: Row, which: string, picked: string): Row {
  const its = which === "x" ? chart.x : seriesOf(chart).find(([name]) => name === which)?.[1].values;
  const was = lineAt(its, tab.id, book);
  const isBeside = (line: Line | null): line is Line =>
    !!was && line?.tab === was.tab && line.along === was.along && line.first === was.first && line.last === was.last;
  const numbers = seriesOf(chart).flatMap(([, { values }]) => lineAt(values, tab.id, book) ?? []);
  const range = pastHeader(book, tab, picked, which === "x" ? { numbers, isBeside } : undefined);
  const now = lineAt(range, tab.id, book);
  const isSame = !!was && !!now && now.first === was.first && now.last === was.last && now.open === was.open;
  const along = (other: unknown): unknown => {
    const line = lineAt(other, tab.id, book);
    if (!was || !now || isSame || !isBeside(line) || line.open !== was.open) return other;
    if (now.along !== was.along) return other;
    const { left, right, top, bottom } = now;
    const area = now.along === "columns" ? { ...line, left, right } : { ...line, top, bottom };
    return rangeAt(area, line.tab, book, line.tab !== tab.id, now.open);
  };
  const all = seriesOf(chart);
  let { title } = chart;
  const next = withSeries(chart, (one, name) => {
    const values = name === which ? range : along(one.values);
    if (values === one.values) return one;
    const [had, has] = [one.values, values].map((cells) => lineAt(cells, tab.id, book));
    const several = all.length > 1;
    if (!had || !has) return { ...one, values };
    const [from, to] = [had, has].map((line) => ({ book, line }));
    if (!several) title = titleNow(title, from, to);
    const own = typeof one.name === "string" ? one.name : "";
    return withFields(one, { values, name: nameNow(own, from, to, several) });
  });
  return withFields(next, { x: which === "x" ? range : along(chart.x), title });
}
/** A chart with one more series, of some cells. The one that it had by itself until then may have needed no name. */
export function withAnother(book: Book, tab: Tab, chart: Row, picked: string, name?: string): Row {
  const had = seriesOf(chart);
  const values = pastHeader(book, tab, picked);
  return withSeries(withMore(chart, { values }, name), (one, its) => {
    const isOld = had.length > 1 && had.some(([other]) => other === its);
    const says = isOld || one.name ? undefined : nameFor(book, lineAt(one.values, tab.id, book), true);
    return says ? { ...one, name: says } : one;
  });
}
