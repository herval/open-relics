// The calculator's own copy of a sheet: it hears of each change, and says what the formulas come to then. It's in a worker
// (worker.ts), so that whoever types never waits for it.

import { applied, isObj, merged, own, same } from "../rows.js";
import type { Row, RowChanges, Rows } from "../rows.js";
import { bookOf, rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill, valueOf } from "../workbook/cells.js";
import type { Cell, Formula } from "../workbook/cells.js";
import { indexOf, withoutPlaces } from "../workbook/refs.js";
import { covered, valued } from "../workbook/values.js";
import { Calc, filledIn, hasFormulas, heldStill, isAsItWas, TooSlow } from "./calc.js";
import type { Hold, News, Short } from "./calc.js";
import type { Came } from "./came.js";
import type { Engine } from "./engine.js";
import { keyOf } from "./places.js";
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
// they put there goes in its place, and not into that.
function heard(rows: Rows, patch: RowChanges): Rows {
  const out = applied(rows, patch);
  for (const [path, change] of Object.entries(patch)) {
    const [had, now] = [rows.get(path), out.get(path)];
    const cells = change && "set" in change && change.set.cells;
    if (!isObj(cells) || !isObj(had) || !isObj(had.cells) || !isObj(now) || !isObj(now.cells)) continue;
    const typed = Object.entries(cells).filter(
      ([id, cell]) =>
        isSpill(own(had.cells as Row, id)) &&
        isObj(cell) &&
        !("spill" in cell) &&
        Object.keys(cell).some((key) => key !== "value"),
    );
    if (typed.length) out.set(path, { ...now, cells: { ...now.cells, ...merged({}, Object.fromEntries(typed)) } });
  }
  return out;
}
// The formulas that were somewhere else before, where they came to what they say: the engine worked that out itself. So what
// it makes of them now is right, an error too.
class Moved {
  #was: Book;
  #now: Book;
  #held: Hold;
  #left: Map<string, boolean> | undefined; // by what one says, wherever it is: whether it was worked out
  constructor(was: Book, now: Book, held: Hold) {
    [this.#was, this.#now, this.#held] = [was, now, held];
  }
  has(cell: Formula): boolean {
    this.#left ??= this.#gone();
    return this.#left.get(this.#key(cell)) ?? false;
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
      const { cells, needs } = this.#work(now);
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
  #work(now: Book): Came {
    const { book: was, held, short } = this.#right;
    const news = this.#news(was, now);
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
  #news(was: Book, now: Book): News {
    const [touched, other, sure]: Place[][] = [[], [], []];
    const [came, worked] = [new Set<string>(), new Set<string>()];
    if (was === now) return { touched, other, sure, came, worked };
    const { held } = this.#right;
    const moved = new Moved(was, now, held);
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
          if (moved.has(b)) worked.add(keyOf(tab, y, x));
        });
      });
    }
    return { touched, other, sure, came, worked };
  }
}
