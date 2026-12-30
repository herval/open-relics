// The calculator's own copy of a sheet: it hears of each change, and says what the formulas come to then. It's in a worker
// (worker.ts), so that whoever types never waits for it.

import { applied, isGone, isObj, merged, own, put, same } from "../rows.js";
import type { Row, RowChanges, Rows } from "../rows.js";
import { bookOf, cutPath, rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill, valueOf } from "../workbook/cells.js";
import type { Cell } from "../workbook/cells.js";
import { indexOf } from "../workbook/refs.js";
import { covered, valued } from "../workbook/values.js";
import type { CellAt } from "../workbook/values.js";
import { Calc, filledIn, hasFormulas, TooSlow } from "./calc.js";
import type { Hold, News, Short } from "./calc.js";
import type { Came } from "./came.js";
import type { Engine } from "./engine.js";
import { isBlocked } from "./one.js";
import { cellAt, keyOf, placeOf } from "./places.js";
import type { Place } from "./places.js";
import { cellKey, hasRoomAsThen, heldStill, isAsItWas, pathAndColumn, Theirs } from "./theirs.js";
import type { Its } from "./theirs.js";
import { isError } from "./values.js";

// How often it's worked out again for what formulas have again.
const ROUNDS = 20;

/**
 * `rows`: all of a sheet's, with its formulas' values as they were last worked out, by whoever that was. `patches`: what's
 * changed since, in order; none: the clock has gone on. `here`: which of them were made in the editor that asks. No formula
 * comes with a value there that nobody here knew: it had it when it was moved, or when what's undone was done.
 */
export type ToCalculator =
  | { n: number; rows: readonly [string, unknown][] }
  | { n: number; patches: readonly RowChanges[]; here?: readonly boolean[] };
export interface Worked extends Came {
  /** What it has heard of. */
  n: number;
  /** Whether a formula goes by the clock. */
  clock: boolean;
  /** It took too long, so formulas keep what they had. */
  slow?: true;
}

// Whether everything is where it was.
function alike(was: Book, now: Book): boolean {
  const [a, b] = [was.shape, now.shape];
  if (a !== b) {
    if (a.locale !== b.locale || a.timeZone !== b.timeZone || a.tabs.length !== b.tabs.length) return false;
    const sameTab = (i: number): boolean => {
      const [s, t] = [a.tabs[i], b.tabs[i]];
      return s === t || (s.id === t.id && s.name === t.name && sameIds(s.columns, t.columns));
    };
    if (!a.tabs.every((_, i) => sameTab(i))) return false;
  }
  return b.tabs.every(({ id }) => sameIds(rowsIn(was, id), rowsIn(now, id)));
}
const sameIds = (a: readonly { id: string }[], b: readonly { id: string }[]): boolean =>
  a === b || (a.length === b.length && a.every((one, i) => one === b[i] || one.id === b[i].id));

// The cells of a tab that a merged one covers now and didn't, or the other way round: a formula may fill those, or not any
// more.
function coveredAnew(was: Book, now: Book, id: string): Place[] {
  const [before, after] = [was, now].map((book) => {
    const tab = tabIn(book, id);
    return tab ? covered(book, tab) : new Map<string, readonly [string, string]>();
  });
  const others = [...before, ...after].filter(([path]) => !before.has(path) || !after.has(path));
  if (!others.length) return [];
  const [rows, columns] = [indexOf(rowsIn(now, id)), indexOf(tabIn(now, id)!.columns)];
  return others.flatMap(([, [row, column]]) => {
    const [y, x] = [rows.get(row), columns.get(column)];
    return y === undefined || x === undefined ? [] : [{ tab: id, y, x }];
  });
}
// To the engine, a cell that another's formula fills is an empty one.
const typedIn = (c: Cell | undefined): Cell | undefined => (isSpill(c) ? undefined : c);
// A change, and whether it was made in the editor that asks.
interface Made {
  patch: RowChanges;
  here: boolean;
}
// What a change made here says of a cell that a formula fills is what that said once. -> the cell as it is, where that's
// known: one that the same formula filled until now has its value still, and one that's held fills the cells that it did, and
// no other.
function filledStill(
  is: unknown,
  says: Row,
  held: (spill: string) => Cell | null | undefined,
): Cell | null | undefined {
  if (isGone(says)) return isSpill(is) ? (held(is.spill) ?? undefined) : undefined;
  if (!Object.keys(says).every((key) => key === "value" || key === "spill")) return undefined;
  if (isSpill(is) && (says.spill ?? is.spill) === is.spill) return is;
  return isSpill(says) ? held(says.spill) : undefined;
}
// Rows with a change in them. Whoever made it may not have heard yet that a formula fills a cell that they typed in: what
// they put there goes in its place, and not into that. Nor that one fills a cell no more: a value alone is of such a cell.
// `older` hears of each cell that isn't what the change says of it.
function heard(rows: Rows, { patch, here }: Made, held: HeldAt, older?: (cell: CellAt) => void): Rows {
  const out = applied(rows, patch);
  for (const [path, change] of Object.entries(patch)) {
    const [had, now] = [rows.get(path), out.get(path)];
    const isNew = !!change && "put" in change;
    const cells = isNew ? isObj(change.put) && change.put.cells : change?.set.cells;
    if (!isObj(cells) || !isObj(now) || !isObj(now.cells) || (isNew ? !here : !isObj(had))) continue;
    const [before, after]: Row[] = [!isNew && isObj(had) && isObj(had.cells) ? had.cells : {}, { ...now.cells }];
    const [tab, row] = cutPath(path);
    for (const [id, cell] of Object.entries(cells)) {
      if (!isObj(cell)) continue;
      const is = own(before, id);
      // What was there may be what it came to since, which that says nothing of.
      if (isObj(cell.value) && !isGone(cell.value) && isObj(after[id]))
        put(after, id, { ...after[id], value: merged({}, cell.value) });
      const still = here ? filledStill(is, cell, (spill) => held(out, spill, path, id)) : undefined;
      if (still !== undefined) {
        if (!same(still, own(after, id) ?? null)) older?.([tab, row, id, still]);
        if (still === null) delete after[id];
        else put(after, id, still);
      } else if ("spill" in cell || isNew) continue;
      else if (!Object.keys(cell).every((key) => key === "value")) {
        if (isSpill(is) && !isGone(cell)) put(after, id, merged({}, cell));
      } else if (is == null) put(after, id, { spill: "", value: cell.value });
    }
    out.set(path, { ...now, cells: after });
  }
  return out;
}
// What a cell has if the formula that's said to fill it is one that's held, and is as it was when the sheet was worked out:
// what it had then, or null where that one filled none.
type HeldAt = (rows: Rows, spill: string, path: string, id: string) => Cell | null | undefined;
function heldIn(book: Book, held: Hold): HeldAt {
  let all: Map<string, readonly [path: string, column: string, cell: unknown]> | undefined;
  const list = () =>
    [...(held === "all" ? [] : held.values())].map((one) => {
      const [path, column] = pathAndColumn(book, one);
      return [`${one.tab} «${column}.${cutPath(path)[1]}»`, [path, column, cellAt(book, one)]] as const;
    });
  return (rows, spill, path, id) => {
    const [its, column, formula] = (all ??= new Map(list())).get(`${cutPath(path)[0]} ${spill}`) ?? [];
    const row = its !== undefined && rows.get(its);
    if (!isObj(row) || !isObj(row.cells) || !same(own(row.cells, column!), formula)) return undefined;
    const at = placeOf(book, path, id);
    const had = at && cellAt(book, at);
    return isSpill(had) && had.spill === spill ? had : null;
  };
}
// The cells that a change gives a value, each by its row's path and its column.
function givenIn(patch: RowChanges): (readonly [string, string])[] {
  return Object.entries(patch).flatMap(([path, change]) => {
    const row = change && ("set" in change ? change.set : change.put);
    if (!isObj(row) || !isObj(row.cells)) return [];
    return Object.entries(row.cells).flatMap(([id, cell]) =>
      isObj(cell) && cell.value != null ? [[path, id] as const] : [],
    );
  });
}
// Several changes that it hears of at once, `was` to `now`. A formula of those that `came` with a value may have done so in
// one of the first, and something that it names was changed after that: then its value says nothing any more. -> whether
// something may be in the way of one by now that wasn't when it came.
function letOld(
  engine: Engine,
  was: Rows,
  changes: readonly Made[],
  held: HeldAt,
  now: Book,
  came: Set<string>,
): (at: Place) => boolean {
  const last = new Map<string, number>(); // which of them gave a cell the value that it has
  const all = changes.map(({ patch }) => givenIn(patch));
  all.forEach((cells, i) => cells.forEach((cell) => last.set(cellKey(...cell), i)));
  const from = new Map<string, readonly [Book, Place]>(); // where each was then
  let then = was;
  for (const [i, change] of changes.slice(0, -1).entries()) {
    then = heard(then, change, held);
    for (const cell of all[i]) {
      const to = last.get(cellKey(...cell)) === i && placeOf(now, ...cell);
      const key = to && keyOf(to.tab, to.y, to.x);
      if (!key || !came.has(key)) continue;
      const book = bookOf(then, was);
      const at = placeOf(book, ...cell);
      if (at && isAsItWas(engine, book, at, now, to)) from.set(key, [book, at]);
      else came.delete(key);
    }
  }
  return (one) => {
    const [book, at] = from.get(keyOf(one.tab, one.y, one.x)) ?? [];
    return !!book && !!at && !hasRoomAsThen(book, at, now, one);
  };
}
// Those that are held because they had no room, and have cells by now that they fill: they did have room since, so that they
// have none now is their own. By their cells' ids, where they are now.
function roomSince(held: Hold, was: Book, now: Book): Map<string, Place> {
  const out = new Map<string, Place>();
  if (held === "all") return out;
  const crowded = [...held].filter(([, one]) => one.crowded && rowsIn(was, one.tab) !== rowsIn(now, one.tab));
  if (!crowded.length) return out;
  const filled = new Map<string, Set<string>>(); // by tab, by what their cells say of them
  const fills = (book: Book, tab: string, name: string): boolean => {
    const key = `${book === was} ${tab}`;
    const cells = () => rowsIn(book, tab).flatMap((r) => Object.values(r.cells));
    if (!filled.has(key)) filled.set(key, new Set(cells().flatMap((c) => (isSpill(c) ? [c.spill] : []))));
    return filled.get(key)!.has(name);
  };
  for (const [id, { tab, y, x }] of crowded) {
    const [row, column] = [rowsIn(was, tab)[y].id, tabIn(was, tab)!.columns[x].id];
    const [at, name] = [placeOf(now, `${tab}/${row}`, column), `«${column}.${row}»`];
    if (at && fills(now, tab, name) && !fills(was, tab, name)) out.set(id, at);
  }
  return out;
}
export class Keeper {
  #engine: Engine;
  #rows: Rows = new Map();
  // The sheet as it was when it was last worked out: as it came, at first.
  #right: { book: Book; held: Hold; its: Map<string, Its>; short?: Short } = {
    ...{ book: bookOf(this.#rows), held: "all", its: new Map() },
  };
  // The cells that were given a value since, and whether that was here.
  #given = new Map<string, boolean>();
  #theirs = new Theirs();
  #calc: Calc | null = null;
  constructor(engine: Engine) {
    this.#engine = engine;
  }
  hear(m: ToCalculator): Worked {
    const was = this.#rows;
    const said = new Map<string, CellAt>(); // by their ids, as each came out in the end
    const say = (cells: readonly CellAt[]) => cells.forEach((cell) => said.set(cell.slice(0, 3).join("/"), cell));
    const changes: Made[] = "rows" in m ? [] : m.patches.map((patch, i) => ({ patch, here: !!m.here?.[i] }));
    if ("rows" in m) {
      this.#drop();
      this.#rows = new Map(m.rows);
      this.#right = { book: bookOf(this.#rows), held: "all", its: new Map() };
      this.#given.clear();
      this.#theirs = new Theirs();
    }
    const held = heldIn(this.#right.book, this.#right.held);
    for (const change of changes) {
      this.#rows = heard(this.#rows, change, held, (cell) => say([cell]));
      for (const cell of givenIn(change.patch)) this.#given.set(cellKey(...cell), change.here);
    }
    try {
      let { cells, needs } = this.#worked(was, changes);
      say(cells);
      const given = new Set<unknown>();
      for (let round = 0; this.#calc && round < ROUNDS; round++) {
        const back = this.#theirs.back(this.#right.book, this.#calc.formulas, given);
        if (!back.cells.length) break;
        say(back.cells);
        const had = this.#rows;
        this.#rows = applied(had, valued(had, back.cells));
        ({ cells, needs } = this.#worked(had, back.hold));
        say(cells);
      }
      return { n: m.n, cells: [...said.values()], needs, clock: !!this.#calc?.clock };
    } catch (e) {
      this.#drop();
      if (!(e instanceof TooSlow)) throw e;
      return { n: m.n, cells: [...said.values()], needs: [], clock: false, slow: true };
    }
  }
  // Works out what's changed since `was`: by patches, or as some formulas have again what they came with, those to hold by
  // their places.
  #worked(was: Rows, by: readonly Made[] | ReadonlySet<string>): Came {
    const now = bookOf(this.#rows, was);
    const came = this.#work(now, was, by);
    const rows = applied(this.#rows, valued(this.#rows, came.cells));
    const book = bookOf(rows, this.#rows);
    this.#theirs.gone(this.#right.book, this.#right.its, book, this.#calc?.formulas);
    this.#right = {
      book,
      held: this.#calc?.held(book) ?? new Map(),
      its: this.#calc?.theirs(book) ?? new Map(),
      short: this.#calc?.short,
    };
    this.#given.clear();
    this.#rows = rows;
    return came;
  }
  #work(now: Book, before: Rows, by: readonly Made[] | ReadonlySet<string>): Came {
    const { book: was, its, short } = this.#right;
    let { held } = this.#right;
    const news = this.#news(was, now);
    if ("has" in by) news.hold = by;
    else {
      const { came } = news;
      const freed = roomSince(held, was, now);
      if (freed.size && held !== "all") {
        held = new Map([...held].filter(([id]) => !freed.has(id)));
        news.touched = [...news.touched, ...freed.values()];
        for (const id of freed.keys()) its.delete(id);
      }
      const change = { was, its, now, touched: news.touched, given: this.#given };
      const own = this.#theirs.known(this.#engine, change, came);
      const heldAt = heldIn(was, this.#right.held);
      const hasLess = by.length > 1 && came.size ? letOld(this.#engine, before, by, heldAt, now, came) : undefined;
      news.isRight = (at, value) => own.has(keyOf(at.tab, at.y, at.x)) || (isBlocked(value) && !!hasLess?.(at));
    }
    if (this.#calc && alike(was, now)) return this.#calc.set(now, news);
    this.#drop();
    if (!hasFormulas(now)) return { cells: filledIn(now), needs: [] };
    const still = held === "all" ? held : heldStill(this.#engine, held, was, now);
    this.#calc = new Calc(this.#engine, now, short);
    return this.#calc.load(now, news, still);
  }
  #drop(): void {
    this.#calc?.free();
    this.#calc = null;
  }
  // What was changed in it. A formula that came with a value was moved, brought back, or written by a program that worked it
  // out. And one that names other cells than it did, which say what those did, has its value still.
  #news(was: Book, now: Book): News & { came: Set<string> } {
    const [touched, other, sure]: Place[][] = [[], [], []];
    const came = new Set<string>();
    if (was === now) return { touched, other, sure, came };
    const { its } = this.#right;
    for (const { id: tab, columns } of now.shape.tabs) {
      const [before, after] = [rowsIn(was, tab), rowsIn(now, tab)];
      if (before === after) continue;
      const down = indexOf(before);
      sure.push(...coveredAnew(was, now, tab));
      after.forEach((r, y) => {
        const old = before[down.get(r.id) ?? -1];
        if (old === r) return;
        columns.forEach(({ id }, x) => {
          const [a, b] = [cellOf(old, id), cellOf(r, id)];
          if (a === b || same(a, b)) return;
          const at = { tab, y, x };
          if (b === undefined || isFormula(b) || isSpill(b)) sure.push(at);
          const [had, value] = [valueOf(a), valueOf(b)];
          const says = same(had, value);
          if (says && isFormula(a) && isFormula(b) && a.formula === b.formula) return;
          if (!same(typedIn(a), typedIn(b))) touched.push(at);
          if (!says || (isFormula(b) && value === null)) other.push(at);
          if (!isFormula(b) || value === null || isError(value)) return;
          // What another formula there came to says nothing of this one.
          const isIts = (): boolean => {
            const one = its.get(`${tab}/${r.id}/${id}`);
            return !!one && isAsItWas(this.#engine, was, one, now, at, one.filled);
          };
          if (says && isFormula(a) && !isIts()) return;
          came.add(keyOf(tab, y, x));
        });
      });
    }
    return { touched, other, sure, came };
  }
}
