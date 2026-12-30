// What came of a calculation: which cells come to something else than they have, and which of their numbers are dates.

import { isObj, same } from "../rows.js";
import { rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { isFormula, isSpill, valueOf } from "../workbook/cells.js";
import type { Area, Cell, Formula, Value } from "../workbook/cells.js";
import type { Ref } from "../workbook/refs.js";
import type { CellAt } from "../workbook/values.js";
import type { Cells } from "./dates.js";
import type { One } from "./one.js";
import { cellAt, from, keyOf, Spots, whereIs } from "./places.js";
import type { Place } from "./places.js";
import { alike, isError, isMoment, plain } from "./values.js";

/** What's said of a calculation. */
export interface Came {
  /** The cells that come to something else than they have. */
  cells: CellAt[];
  /** A formula fills more cells than there are: how many rows and columns there would be. */
  needs: { tab: string; rows: number; columns: number }[];
}
/** A number that a formula comes to. */
export interface Numbered {
  at: Place;
  of: One;
  n: number;
  /** What the engine says: it's a date, or a time. */
  tagged: boolean;
  moment: boolean;
}
interface Said {
  at: Place;
  cell: Cell | null;
  /** Its words are the engine's: those that it has are of what was there before. */
  exact: boolean;
}
/** What's come of the cells that were looked at. */
export class Out {
  #book: Book;
  #sure: ReadonlySet<string>;
  #opened: boolean;
  #cells = new Map<string, Said | null>();
  /** Those that may be dates. */
  readonly numbers: Numbered[] = [];
  constructor(book: Book, sure: readonly Place[], opened: boolean) {
    this.#book = book;
    this.#sure = new Set(sure.map(({ tab, y, x }) => keyOf(tab, y, x)));
    this.#opened = opened;
  }
  has(key: string): boolean {
    return this.#cells.has(key);
  }
  /** It's as it was. */
  stay(key: string): void {
    this.#cells.set(key, null);
  }
  say(at: Place, cell: Cell | null, exact: boolean): void {
    this.#cells.set(keyOf(at.tab, at.y, at.x), { at, cell, exact });
  }
  count(at: Place, of: One, value: Value | null): void {
    const [tagged, n] = [isMoment(value), plain(value)];
    // From the year 1 to 9999.
    if (of.dated && typeof n === "number" && n > -693_000 && n < 2_958_466)
      this.numbers.push({ at, of, n, tagged, moment: tagged });
  }
  /** It has another value. */
  turn(at: Place, value: Value): void {
    const said = this.#cells.get(keyOf(at.tab, at.y, at.x))!;
    said.cell = { ...(said.cell as Formula), value };
  }
  valueAt(at: Place): Value | null {
    const said = this.#cells.get(keyOf(at.tab, at.y, at.x));
    return valueOf(said ? said.cell : cellAt(this.#book, at));
  }
  // What's other than it was. `loose`: than it said, in whatever words.
  *#others(loose: boolean): Generator<Said & { there: boolean }> {
    for (const [key, said] of this.#cells) {
      if (!said) continue;
      const { at, cell, exact } = said;
      const [rows, columns] = [rowsIn(this.#book, at.tab), tabIn(this.#book, at.tab)!.columns];
      if (at.y >= rows.length || at.x >= columns.length) {
        if (cell) yield { ...said, there: false };
        continue;
      }
      const had = cellAt(this.#book, at) ?? null;
      const now = loose || !exact ? this.#asItWas(had, cell) : cell;
      if ((!loose && this.#sure.has(key)) || !same(had, now)) yield { ...said, cell: now, there: true };
    }
  }
  // A cell that says the same in other words is as it was.
  #asItWas(had: Cell | null, cell: Cell | null): Cell | null {
    if (isSpill(had) && isSpill(cell)) return had.spill === cell.spill && alike(had.value, cell.value) ? had : cell;
    if (!isFormula(had) || !isFormula(cell) || had.value === undefined) return cell;
    const says = alike(had.value, cell.value) || (this.#opened && isError(had.value) && isError(cell.value));
    return says ? { ...cell, value: had.value } : cell;
  }
  /** The cells that come to something else, without those that are in `heard` as that. They're put there. */
  changed(heard: Map<string, Cell | null>): Spots {
    const out = new Spots();
    for (const { at, cell } of this.#others(true)) {
      const key = keyOf(at.tab, at.y, at.x);
      if (heard.has(key) && same(heard.get(key), cell)) continue;
      heard.set(key, cell);
      out.add(at);
    }
    return out;
  }
  get came(): Came {
    const cells: CellAt[] = [];
    const needs = new Map<string, { rows: number; columns: number }>();
    for (const { at, cell, there } of this.#others(false)) {
      const { tab, y, x } = at;
      if (there) cells.push([tab, rowsIn(this.#book, tab)[y].id, tabIn(this.#book, tab)!.columns[x].id, cell]);
      else {
        const { rows, columns } = needs.get(tab) ?? { rows: 0, columns: 0 };
        needs.set(tab, { rows: Math.max(rows, y + 1), columns: Math.max(columns, x + 1) });
      }
    }
    return { cells, needs: [...needs].map(([tab, need]) => ({ tab, ...need })) };
  }
}
// What a number in a cell is.
const [NUMBER, DATE, TIME] = [1, 2, 3];
interface Column {
  marks: Uint8Array; // by row, 0: none of the three
  rows: Map<number, number[]>; // where each number is, to the second for a time
}
/** The numbers, dates and times that there are in a book, as its cells came out. */
export class Seen {
  #book: Book;
  #out: Out;
  #columns = new Map<string, Column>();
  constructor(book: Book, out: Out) {
    this.#book = book;
    this.#out = out;
  }
  #near = (n: number): number => Math.round(n * 86_400);
  #markOf(v: Value | null): number {
    if (typeof plain(v) !== "number") return 0;
    return !isMoment(v) ? NUMBER : isObj(v) && "time" in v ? TIME : DATE;
  }
  #column(tab: string, x: number): Column {
    const key = `${tab} ${x}`;
    let some = this.#columns.get(key);
    if (!some) {
      const last = rowsIn(this.#book, tab).length;
      some = { marks: new Uint8Array(last), rows: new Map() };
      this.#columns.set(key, some);
      for (let y = 0; y < last; y++) {
        const v = this.#out.valueAt({ tab, y, x });
        some.marks[y] = this.#markOf(v);
        if (!some.marks[y]) continue;
        const n = this.#near(plain(v) as number);
        const rows = some.rows.get(n);
        if (rows) rows.push(y);
        else some.rows.set(n, [y]);
      }
    }
    return some;
  }
  /** One of them is something else now. */
  turned(at: Place): void {
    const column = this.#columns.get(`${at.tab} ${at.x}`);
    if (column && at.y < column.marks.length) column.marks[at.y] = this.#markOf(this.#out.valueAt(at));
  }
  *#in(own: string, r: Ref): Generator<[Column, Area]> {
    const where = whereIs(this.#book, own, r);
    if (!where) return;
    const { tab, area } = where;
    const right = Math.min(area.right, (tabIn(this.#book, tab)?.columns.length ?? 0) - 1);
    for (let x = area.left; x <= right; x++) yield [this.#column(tab, x), area];
  }
  /** As a formula on tab `own` names them. */
  on(own: string): Cells {
    return {
      has: (r, n) => {
        const out = { date: false, number: false };
        for (const [{ marks, rows }, area] of this.#in(own, r)) {
          const some = rows.get(this.#near(n)) ?? [];
          // The same number a thousand times is one kind of thing.
          for (let i = from(some, area.top), to = i + 100; i < to && some[i] <= area.bottom; i++)
            if (marks[some[i]] === NUMBER) out.number = true;
            else out.date = true;
        }
        return out;
      },
      kind: (r) => {
        const found = new Set<number>();
        for (const [{ marks }, area] of this.#in(own, r))
          for (let y = area.top; y <= area.bottom && y < marks.length; y++) {
            if (marks[y] === NUMBER) return "number";
            if (marks[y]) found.add(marks[y]);
          }
        return found.has(DATE) ? "date" : found.has(TIME) ? "time" : "number";
      },
    };
  }
}
