// What formulas came with that nothing here comes to: what another program worked out, or a number in words of its own, 5 kg.
// It's right for what the cells said that a formula names. So one that names cells that say the same again has it again: when
// the change to those is undone, say. And one that's moved or brought back here with a value has that only if it was right
// for what those cells say now: whoever did that may not have heard yet what it has come to since.

import { same } from "../rows.js";
import { pathOf, rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill, valueOf, within } from "../workbook/cells.js";
import type { Column, Formula, SheetRow, Value } from "../workbook/cells.js";
import { alikeButPlaces, withoutPlaces } from "../workbook/refs.js";
import type { CellAt } from "../workbook/values.js";
import type { Held } from "./calc.js";
import type { Engine } from "./engine.js";
import { isBlocked, read } from "./one.js";
import type { One } from "./one.js";
import { cellAt, keyOf, placeOf, sizeOf } from "./places.js";
import type { Place, Where } from "./places.js";
import { alike, isError, isWorded } from "./values.js";

// The sheets as they were then have so many rows together, at most: a long one's, each time that something can be undone.
// And so many formulas are remembered, and so many times for what one said. The latest are kept.
const ROWS = 5_000_000;
const MOST = 200_000;
const TIMES = 50;
// How many of those that say the same are looked at for one that was right for the same.
const TRIED = 20;

/** A formula that has such a value: one that's held, or that has it in words of its own. */
export type Its = Pick<One, "tab" | "y" | "x" | "as" | "crowded" | "names" | "fills" | "filled">;
interface Then {
  one: Its;
  book: Book; // the sheet as it was then
  path: string; // and its cell, where that's now
  column: string;
}
interface Had extends Then {
  key: string;
}
/** Those that said one thing, and the next to look at: a column that's moved comes in order. */
interface Alike {
  all: readonly Then[];
  next: number;
}
/** What's changed in a sheet, for the formulas in it. */
export interface Change {
  was: Book;
  /** Those of `was` that nothing here comes to, by their cells' ids. */
  its: ReadonlyMap<string, Its>;
  now: Book;
  /** The cells that have something else in them. */
  touched: readonly Place[];
  /** The cells that were given a value, by their row's path and their column, and whether that was here. */
  given: ReadonlyMap<string, boolean>;
}
/** What some have again, by their places. */
class Again {
  readonly cells = new Map<string, CellAt>();
  #rows = new Set<string>();
  add({ tab, y, x }: Place, cell: CellAt): void {
    this.cells.set(keyOf(tab, y, x), cell);
    this.#rows.add(`${tab} ${y}`);
  }
  drop({ tab, y, x }: Place): void {
    this.cells.delete(keyOf(tab, y, x));
  }
  isIn(tab: string, y: number): boolean {
    return this.#rows.has(`${tab} ${y}`);
  }
}
/** A cell by its row's path and its column. */
export const cellKey = (path: string, column: string): string => `${path}\n${column}`;
/** A formula by what it says, wherever it is. */
const saidBy = ({ formula, value = null }: Formula): string => JSON.stringify([withoutPlaces(formula), value]);
export const pathAndColumn = (book: Book, { tab, y, x }: Place): readonly [path: string, column: string] => [
  pathOf(tab, rowsIn(book, tab)[y].id),
  tabIn(book, tab)!.columns[x].id,
];

export class Theirs {
  // By their cells, and what they said: each time that this was right for something else, the latest last.
  #had = new Map<string, Had[]>();
  // And by the sheets that they were in, the latest last.
  #books = new Map<Book, Set<Had>>();
  // The rows of each of those, by the ones it had: without what's looked up in those.
  #lists = new WeakMap<readonly SheetRow[], readonly SheetRow[]>();

  #keep(then: Then): void {
    const { one, book, path, column } = then;
    const key = `${cellKey(path, column)}\n${saidBy(cellAt(book, one) as Formula)}`;
    const others = (this.#had.get(key) ?? []).filter((had) => !namesTheSame(had, book, one));
    const had = { ...then, key };
    for (const old of this.#had.get(key) ?? []) if (!others.includes(old)) this.#forget(old);
    if (others.length >= TIMES) this.#forget(others.shift()!);
    this.#had.set(key, [...others, had]);
    this.#books.set(book, (this.#books.get(book) ?? new Set()).add(had));
  }
  #forget(had: Had): void {
    const left = this.#had.get(had.key)?.filter((one) => one !== had);
    if (left?.length) this.#had.set(had.key, left);
    else this.#had.delete(had.key);
    const some = this.#books.get(had.book);
    if (some?.delete(had) && !some.size) this.#books.delete(had.book);
  }
  /**
   * Those of `was` that say something else `now`, or aren't there. Or that name the same in another order, as a sum does
   * when a row in it is moved. `formulas`: the ones that there are now, by their places.
   */
  gone(was: Book, its: ReadonlyMap<string, Its>, now: Book, formulas: ReadonlyMap<string, One> = new Map()): void {
    let book: Book | undefined;
    const isIn = (tab: string): boolean => rowsIn(was, tab) === rowsIn(now, tab);
    for (const one of its.values()) {
      if (isIn(one.tab) && one.names.every(({ tab }) => isIn(tab))) continue;
      const [path, column] = pathAndColumn(was, one);
      const to = placeOf(now, path, column);
      const is = to && formulas.get(keyOf(to.tab, to.y, to.x));
      const isSame = (at: Place): boolean => same(cellAt(was, at), cellAt(now, beside(to!, one, at)));
      if (!is || ![one, ...one.filled].every(isSame) || !namesTheSame({ one, book: was }, now, is))
        this.#keep({ one, book: (book ??= this.#copyOf(was)), path, column });
    }
    if (book) this.#lighten();
  }
  #copyOf(book: Book): Book {
    const copy = (list: readonly SheetRow[]): readonly SheetRow[] => {
      let some = this.#lists.get(list);
      if (!some) this.#lists.set(list, (some = [...list]));
      return some;
    };
    return { ...book, rows: new Map([...book.rows].map(([tab, list]) => [tab, copy(list)])) };
  }
  #lighten(): void {
    const lists = new Set<unknown>();
    let [rows, n] = [0, 0];
    for (const [book, some] of [...this.#books].reverse()) {
      for (const list of book.rows.values()) {
        if (!lists.has(list)) rows += list.length;
        lists.add(list);
      }
      n += some.size;
      if (rows > ROWS || n > MOST) for (const had of [...some]) this.#forget(had);
    }
  }
  /**
   * Takes those out of the ones that `came` with a value here that had it before, there or somewhere else: whether they have
   * it still is what `back` says. -> those with one that isn't known: the engine came to that itself, so what it comes to now
   * is right, too. What somebody else's program or editor says stays as it came, as it does when a sheet is opened.
   */
  known(engine: Engine, change: Change, came: Set<string>): ReadonlySet<string> {
    const { now, touched, given } = change;
    const own = new Set<string>();
    let all: Map<string, Alike> | undefined;
    for (const at of touched) {
      const [key, cell] = [keyOf(at.tab, at.y, at.x), cellAt(now, at)];
      if (!isFormula(cell) || valueOf(cell) === null || isError(valueOf(cell))) continue;
      const [path, column] = pathAndColumn(now, at);
      if (!given.get(cellKey(path, column))) continue;
      const says = saidBy(cell);
      const isAsThen = (then: Then) => namesTheSame(then, now, read(engine, now, at, cell));
      const here = this.#had.get(`${cellKey(path, column)}\n${says}`);
      // Another program may have come to the same for something else, too.
      const some = here ? { all: here, next: 0 } : (all ??= this.#alike(change)).get(says);
      if (!some) {
        own.add(key);
        continue;
      }
      const nth = (n: number) => (some.next + n) % some.all.length;
      const most = here ? here.length : Math.min(some.all.length, TRIED);
      let n = 0;
      while (n < most && !isAsThen(some.all[nth(n)])) n++;
      const isRight = n < most;
      const from = nth(isRight ? n : 0);
      some.next = from + 1;
      // Whether there's room for what one fills is looked at where it came.
      if (isRight && some.all[from].one.crowded) continue;
      came.delete(key);
      if (!here) this.#keep({ ...some.all[from], path, column });
    }
    return own;
  }
  // By what they said: first those that aren't where they were, and then the others.
  #alike({ was, its, now }: Change): Map<string, Alike> {
    const isGone = (path: string, column: string): boolean => {
      const [from, to] = [placeOf(was, path, column), placeOf(now, path, column)];
      const [cell, is] = [from && cellAt(was, from), to && cellAt(now, to)];
      return isFormula(cell) && !(isFormula(is) && is.formula === cell.formula);
    };
    const [first, others]: [Then[], Then[]] = [[], []];
    const add = (then: Then) => (isGone(then.path, then.column) ? first : others).push(then);
    let book: Book | undefined;
    for (const one of its.values()) {
      const [path, column] = pathAndColumn(was, one);
      add({ one, book: (book ??= this.#copyOf(was)), path, column });
    }
    for (const some of this.#had.values()) some.forEach(add);
    const out = new Map<string, Then[]>();
    for (const then of [...first, ...others]) {
      const says = saidBy(cellAt(then.book, then.one) as Formula);
      const some = out.get(says);
      if (some) some.push(then);
      else out.set(says, [then]);
    }
    return new Map([...out].map(([says, some]) => [says, { all: some, next: 0 }]));
  }
  /**
   * Those that have it again, with the cells that they fill, and which of them are to be held, by their places. `formulas`:
   * the ones that there are `now`, by theirs. `given`: what some had again already for the same change, and that's no more
   * than once: it may be let go right away.
   */
  back(now: Book, formulas: ReadonlyMap<string, One>, given: Set<unknown>): { cells: CellAt[]; hold: Set<string> } {
    const [again, gives] = [new Again(), new Map<string, readonly [Had, One, Back]>()];
    const all = [...this.#books.values()].reverse().flatMap((some) => [...some]);
    let left = all.flatMap((had) => {
      if (given.has(had)) return [];
      const at = placeOf(now, had.path, had.column);
      const one = at && formulas.get(keyOf(at.tab, at.y, at.x));
      // It came with something since.
      if (!one || one.as === "held" || one.as === "kept") return [];
      // It has had room since, so that it has none now is its own.
      if (had.one.crowded && !isBlocked(valueOf(cellAt(now, one)))) this.#forget(had);
      return [{ had, one }];
    });
    // One may go by another, which is before it or after it.
    for (let n = -1; n !== left.length; left.reverse()) {
      n = left.length;
      left = left.filter(({ had, one }) => {
        if (again.cells.has(one.key)) return false;
        const cells = asThen(had, now, one, again);
        if (!cells) return true;
        // It may have it already.
        if (cells.length) gives.set(one.key, [had, one, cells]);
        for (const [at, cell] of cells) again.add(at, cell);
        return false;
      });
    }
    // What one goes by may have something else again since it was looked at.
    for (let n = -1; n !== gives.size;) {
      n = gives.size;
      for (const [key, [had, one, cells]] of gives) {
        if (namesTheSame(had, now, one, again)) continue;
        for (const [at] of cells) again.drop(at);
        gives.delete(key);
      }
    }
    for (const [had] of gives.values()) given.add(had);
    const held = [...gives].filter(([, [{ one }]]) => one.as === "held" && !one.crowded);
    return { cells: [...again.cells.values()], hold: new Set(held.map(([key]) => key)) };
  }
}
// The cells that one has again, and where they are.
type Back = readonly (readonly [Place, CellAt])[];
// What a formula had, and the cells that it fills, if all's as it was for it. `again`: what others have again.
function asThen(had: Then, now: Book, one: One, again: Again): Back | null {
  const { one: was, book } = had;
  const [then, is] = [cellAt(book, was) as Formula, cellAt(now, one) as Formula];
  const [value, isHeld] = [valueOf(is), was.as === "held"];
  // Where the engine comes to something, it has another reason.
  if (isHeld ? !isError(value) && !was.filled.length : !alike(value, valueOf(then))) return null;
  if (!one.fit || one.others || !alikeButPlaces(then.formula, is.formula)) return null;
  if (!namesTheSame(had, now, one, again)) return null;
  if (was.crowded && !hasRoomAsThen(book, was, now, one)) return null;
  const [{ rows, columns }, all] = [sizeOf(now, one.tab), tabIn(now, one.tab)!.columns];
  const spill = `«${all[one.x].id}.${rowsIn(now, one.tab)[one.y].id}»`;
  const cells: (readonly [Place, CellAt])[] = [];
  for (const at of [was, ...was.filled]) {
    const to = beside(one, was, at);
    const [here, there] = [cellAt(book, at), cellAt(now, to)];
    if (to.y >= rows || to.x >= columns) {
      if (here === undefined) continue;
      return null;
    }
    if (at !== was && there !== undefined && !(isSpill(there) && there.spill === spill)) return null;
    const cell = at === was ? { ...is, value: then.value } : isSpill(here) ? { ...here, spill } : null;
    // Another in words of its own is a later one.
    const isLater = !isHeld && isWorded(valueOf(there));
    if (cell && !isLater) cells.push([to, [to.tab, rowsIn(now, to.tab)[to.y].id, all[to.x].id, cell]]);
  }
  return cells;
}
// Where a cell is that's as far from `to` as another was from `from`.
const beside = (to: Place, from: Place, { y, x }: Place): Place => ({
  ...{ tab: to.tab, y: to.y + y - from.y, x: to.x + x - from.x },
});
// Whether what a formula names says what it did then. One that was moved into that goes round in a circle now.
const namesTheSame = ({ one: was, book }: { one: Its; book: Book }, now: Book, one: Its, again?: Again): boolean =>
  was.names.length === one.names.length &&
  namesItself(was) === namesItself(one) &&
  was.names.every((where, i) => saysTheSame(book, where, now, one.names[i], one.fills, again));
const namesItself = ({ tab, y, x, names }: Its): boolean =>
  names.some(({ tab: on, area }) => on === tab && within({ top: y, left: x, bottom: y, right: x }, area));
// Whether the cells of an area say what those of another did, one after another. A blank one says nothing, so it's all the
// same when a row was put in between: but for one that fills as many cells as it names, they're to be in their places.
function saysTheSame(was: Book, a: Where, now: Book, b: Where, inPlace: boolean, again?: Again): boolean {
  const idsOf = (book: Book, { tab, area }: Where) =>
    (tabIn(book, tab)?.columns ?? []).slice(area.left, area.right + 1).map((c) => c.id);
  const [before, after] = [idsOf(was, a), idsOf(now, b)];
  const isAlike = before.length === after.length && before.every((id, x) => id === after[x]);
  const [rows, others] = [rowsIn(was, a.tab), rowsIn(now, b.tab)];
  const [last, end] = [Math.min(a.area.bottom + 1, rows.length), Math.min(b.area.bottom + 1, others.length)];
  const isAsBig = Math.max(0, last - a.area.top) === Math.max(0, end - b.area.top) && before.length === after.length;
  if (inPlace && !isAsBig) return false;
  const said = (all: (Value | null)[]) => (inPlace ? all : all.filter((v) => v !== null));
  const isIn = (y: number) => !!again?.isIn(b.tab, y);
  const valueNow = (y: number, id: string, x: number): Value | null => {
    const next = isIn(y) ? again!.cells.get(keyOf(b.tab, y, b.area.left + x)) : undefined;
    return valueOf(next ? next[3] : cellOf(others[y], id));
  };
  let [y, z] = [a.area.top, b.area.top];
  // What's left of the rows that they're in.
  let [some, theirs]: [(Value | null)[], (Value | null)[]] = [[], []];
  for (;;) {
    while (isAlike && !some.length && !theirs.length && y < last && z < end && rows[y] === others[z] && !isIn(z))
      [y, z] = [y + 1, z + 1];
    for (; !some.length && y < last; y++) some = said(before.map((id) => valueOf(cellOf(rows[y], id))));
    for (; !theirs.length && z < end; z++) {
      const at = z;
      theirs = said(after.map((id, x) => valueNow(at, id, x)));
    }
    const n = Math.min(some.length, theirs.length);
    if (!n) return some.length === theirs.length;
    for (let i = 0; i < n; i++) if (!same(some[i], theirs[i])) return false;
    [some, theirs] = [some.slice(n), theirs.slice(n)];
  }
}
/**
 * Whether a formula is what it was, wherever the cells are that it names, and those say what they did. And what it `filled`
 * then, too.
 */
export function isAsItWas(
  engine: Engine,
  was: Book,
  at: Place,
  now: Book,
  to: Place,
  filled?: readonly Place[],
): boolean {
  const [cell, is] = [cellAt(was, at), cellAt(now, to)];
  if (!isFormula(cell) || !isFormula(is) || !alikeButPlaces(cell.formula, is.formula)) return false;
  if (!same({ ...cell, formula: "" }, { ...is, formula: "" })) return false;
  if (filled && !filled.every((one) => same(cellAt(was, one), cellAt(now, beside(to, at, one))))) return false;
  const [one, after] = [read(engine, was, at, cell), read(engine, now, to, is)];
  return !after.others && namesTheSame({ one, book: was }, now, after);
}
/** Of those that were held in `was`, those that are in `now` as they were, and fill the cells that they did. */
export function heldStill(
  engine: Engine,
  held: ReadonlyMap<string, Held>,
  was: Book,
  now: Book,
): ReadonlyMap<string, Held> {
  const out = new Map<string, Held>();
  for (const [id, at] of held) {
    const to = placeOf(now, ...pathAndColumn(was, at));
    if (to && isAsItWas(engine, was, at, now, to, at.filled)) out.set(id, { ...at, ...to });
  }
  return out;
}
/** Whether what's right of a formula and below it is blank or not as it was: there's as much room for what it fills. */
export function hasRoomAsThen(was: Book, from: Place, now: Book, to: Place): boolean {
  const columnsAt = (book: Book, { tab, x }: Place) => tabIn(book, tab)!.columns.slice(x);
  const [rows, others] = [rowsIn(was, from.tab).slice(from.y), rowsIn(now, to.tab).slice(to.y)];
  const [columns, theirs] = [columnsAt(was, from), columnsAt(now, to)];
  const isIn = (r: SheetRow | undefined, column: Column | undefined): string | boolean => {
    const cell = column && cellOf(r, column.id);
    return isSpill(cell) ? cell.spill : isFormula(cell) || valueOf(cell) !== null;
  };
  const isAlike = columns.length === theirs.length && columns.every(({ id }, x) => id === theirs[x].id);
  const places = Array.from({ length: Math.max(columns.length, theirs.length) }, (_, x) => x);
  const isSame = (y: number): boolean =>
    (isAlike && rows[y] === others[y]) || places.every((x) => isIn(rows[y], columns[x]) === isIn(others[y], theirs[x]));
  return (rows.length > others.length ? rows : others).every((_, y) => isSame(y));
}
