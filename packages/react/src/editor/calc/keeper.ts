// The calculator's own copy of a sheet: it hears of each change, and says what the formulas come to then. It's in a worker
// (worker.ts), so that whoever types never waits for it.

import { applied, isObj, merged, own, same } from "../rows.js";
import type { RowChanges, Rows } from "../rows.js";
import { bookOf, cutPath, rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill, valueOf } from "../workbook/cells.js";
import type { Cell, Column, Formula, SheetRow, Value } from "../workbook/cells.js";
import { indexOf, withoutPlaces } from "../workbook/refs.js";
import { covered, valued } from "../workbook/values.js";
import { Calc, filledIn, hasFormulas, heldStill, isAsItWas, TooSlow } from "./calc.js";
import type { Hold, News, Short } from "./calc.js";
import type { Came } from "./came.js";
import type { Engine } from "./engine.js";
import { isBlocked } from "./one.js";
import { cellAt, keyOf } from "./places.js";
import type { Place } from "./places.js";
import { isError, isWorded } from "./values.js";

/**
 * `rows`: all of a sheet's, with its formulas' values as they were last worked out, by whoever that was. `patches`: what's
 * changed since, in order; none: the clock has gone on.
 */
export type ToCalculator =
  { n: number; rows: readonly [string, unknown][] } | { n: number; patches: readonly RowChanges[] };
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
// Rows with a patch in them. Whoever made it may not have heard yet that a formula fills a cell that they typed in: what
// they put there goes in its place, and not into that. Nor that one fills a cell no more: a value alone is of such a cell.
function heard(rows: Rows, patch: RowChanges): Rows {
  const out = applied(rows, patch);
  for (const [path, change] of Object.entries(patch)) {
    const [had, now] = [rows.get(path), out.get(path)];
    const cells = change && "set" in change && change.set.cells;
    if (!isObj(cells) || !isObj(had) || !isObj(now) || !isObj(now.cells)) continue;
    const before = isObj(had.cells) ? had.cells : {};
    const others = Object.entries(cells).flatMap(([id, cell]): [string, unknown][] => {
      if (!isObj(cell) || "spill" in cell) return [];
      const [is, isValue] = [own(before, id), Object.keys(cell).every((key) => key === "value")];
      if (isValue) return is == null ? [[id, { spill: "", value: cell.value }]] : [];
      return isSpill(is) ? [[id, cell]] : [];
    });
    if (others.length) out.set(path, { ...now, cells: { ...now.cells, ...merged({}, Object.fromEntries(others)) } });
  }
  return out;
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
function placeOf(book: Book, path: string, column: string): Place | null {
  const [tab, row] = cutPath(path);
  const [y, x] = [indexOf(rowsIn(book, tab)).get(row), indexOf(tabIn(book, tab)?.columns ?? []).get(column)];
  return y === undefined || x === undefined ? null : { tab, y, x };
}
// Whether what's right of a formula and below it is blank or not as it was: there's as much room for what it fills.
function hasRoomAsThen(was: Book, from: Place, now: Book, to: Place): boolean {
  const columnsAt = (book: Book, { tab, x }: Place) => tabIn(book, tab)!.columns.slice(x);
  const [rows, others] = [rowsIn(was, from.tab).slice(from.y), rowsIn(now, to.tab).slice(to.y)];
  const [columns, theirs] = [columnsAt(was, from), columnsAt(now, to)];
  const isIn = (r: SheetRow | undefined, column: Column | undefined): string | boolean => {
    const cell = column && cellOf(r, column.id);
    return isSpill(cell) ? cell.spill : isFormula(cell) || valueOf(cell) !== null;
  };
  const alike = sameIds(columns, theirs);
  const places = Array.from({ length: Math.max(columns.length, theirs.length) }, (_, x) => x);
  const isSame = (y: number): boolean =>
    (alike && rows[y] === others[y]) || places.every((x) => isIn(rows[y], columns[x]) === isIn(others[y], theirs[x]));
  return (rows.length > others.length ? rows : others).every((_, y) => isSame(y));
}
// Several changes that it hears of at once, `was` to `now`. A formula of those that `came` with a value may have done so in
// one of the first, and something that it names was changed after that: then its value says nothing any more. -> whether
// something may be in the way of one by now that wasn't when it came.
function letOld(
  engine: Engine,
  was: Rows,
  patches: readonly RowChanges[],
  now: Book,
  came: Set<string>,
): (at: Place) => boolean {
  const last = new Map<string, number>(); // which of them gave a cell the value that it has
  const [all, keyFor] = [patches.map(givenIn), (cell: readonly [string, string]) => cell.join("\n")];
  all.forEach((cells, i) => cells.forEach((cell) => last.set(keyFor(cell), i)));
  const from = new Map<string, readonly [Book, Place]>(); // where each was then
  let then = was;
  for (const [i, patch] of patches.slice(0, -1).entries()) {
    then = heard(then, patch);
    for (const cell of all[i]) {
      const to = last.get(keyFor(cell)) === i && placeOf(now, ...cell);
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
// The formulas that were somewhere else before, where the engine worked them out itself. What it makes of them now is right,
// an error too: they came to what they say there, or to that error, and whoever moved one didn't know yet.
class Moved {
  #was: Book;
  #now: Book;
  #held: Hold;
  #left: Map<string, boolean> | undefined; // by what one says, wherever it is: whether it was worked out
  constructor(was: Book, now: Book, held: Hold) {
    [this.#was, this.#now, this.#held] = [was, now, held];
  }
  has(at: Place, value: Value | null): boolean {
    const left = (this.#left ??= this.#gone());
    const cell = cellAt(this.#now, at) as Formula;
    return [cell, { ...cell, value }].some((one) => left.get(this.#key(one)));
  }
  #key = ({ formula, value }: Formula): string => JSON.stringify([withoutPlaces(formula), value]);
  // Those that aren't where they were.
  #gone(): Map<string, boolean> {
    const [out, held] = [new Map<string, boolean>(), this.#held];
    for (const { id: tab } of this.#was.shape.tabs) {
      const [before, after] = [rowsIn(this.#was, tab), rowsIn(this.#now, tab)];
      if (before === after) continue;
      const at = indexOf(after);
      for (const r of before) {
        const is = after[at.get(r.id) ?? -1];
        if (is === r) continue;
        for (const [column, cell] of Object.entries(r.cells)) {
          if (!isFormula(cell) || same(cell, is && cellOf(is, column))) continue;
          const [key, isHeld] = [this.#key(cell), held === "all" || held.has(`${tab}/${r.id}/${column}`)];
          out.set(key, !isHeld && (out.get(key) ?? true));
        }
      }
    }
    return out;
  }
}
export class Keeper {
  #engine: Engine;
  #rows: Rows = new Map();
  // The sheet as it was when it was last worked out: as it came, at first.
  #right: { book: Book; held: Hold; short?: Short } = { book: bookOf(this.#rows), held: "all" };
  #calc: Calc | null = null;
  constructor(engine: Engine) {
    this.#engine = engine;
  }
  hear(m: ToCalculator): Worked {
    const was = this.#rows;
    if ("rows" in m) {
      this.#drop();
      this.#rows = new Map(m.rows);
      this.#right = { book: bookOf(this.#rows), held: "all" };
    } else for (const patch of m.patches) this.#rows = heard(this.#rows, patch);
    const now = "rows" in m ? this.#right.book : bookOf(this.#rows, was);
    try {
      const { cells, needs } = this.#work(now, was, "patches" in m ? m.patches : []);
      const rows = applied(this.#rows, valued(this.#rows, cells));
      this.#right = {
        book: bookOf(rows, this.#rows),
        held: this.#calc?.held(now) ?? new Map(),
        short: this.#calc?.short,
      };
      this.#rows = rows;
      return { n: m.n, cells, needs, clock: !!this.#calc?.clock };
    } catch (e) {
      this.#drop();
      if (!(e instanceof TooSlow)) throw e;
      return { n: m.n, cells: [], needs: [], clock: false, slow: true };
    }
  }
  #work(now: Book, before: Rows, patches: readonly RowChanges[]): Came {
    const { book: was, short } = this.#right;
    let { held } = this.#right;
    const [news, moved, freed] = [this.#news(was, now), new Moved(was, now, held), roomSince(held, was, now)];
    const { came } = news;
    if (freed.size && held !== "all") {
      held = new Map([...held].filter(([id]) => !freed.has(id)));
      news.touched = [...news.touched, ...freed.values()];
    }
    const hasLess = patches.length > 1 && came.size ? letOld(this.#engine, before, patches, now, came) : undefined;
    news.isRight = (at, value) => moved.has(at, value) || (isBlocked(value) && !!hasLess?.(at));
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
    const { held } = this.#right;
    for (const { id: tab, columns } of now.shape.tabs) {
      const [before, after] = [rowsIn(was, tab), rowsIn(now, tab)];
      if (before === after) continue;
      const [down, across] = [indexOf(before), indexOf(tabIn(was, tab)?.columns ?? [])];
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
            if (!isWorded(value) && !(held !== "all" && held.has(`${tab}/${r.id}/${id}`))) return false;
            return isAsItWas(this.#engine, was, { tab, y: down.get(r.id)!, x: across.get(id)! }, now, at);
          };
          if (says && isFormula(a) && !isIts()) return;
          came.add(keyOf(tab, y, x));
        });
      });
    }
    return { touched, other, sure, came };
  }
}
