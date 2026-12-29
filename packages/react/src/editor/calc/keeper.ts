// The calculator's own copy of a sheet: it hears of each change, and says what the formulas come to then. It's in a worker
// (worker.ts), so that whoever types never waits for it.

import { applied, same } from "../rows.js";
import type { RowChanges, Rows } from "../rows.js";
import { bookOf, rowsIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill } from "../workbook/cells.js";
import type { Cell } from "../workbook/cells.js";
import { valued } from "../workbook/values.js";
import { Calc, hasFormulas, TooSlow } from "./calc.js";
import type { Came, Place } from "./calc.js";
import type { Engine } from "./engine.js";

/** `rows`: all of a sheet's. `patches`: what's changed since, in order; none: the clock has gone on. */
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

// To the engine, a cell that another's formula fills is an empty one.
const typedIn = (c: Cell | undefined): Cell | undefined => (isSpill(c) ? undefined : c);
export class Keeper {
  #engine: Engine;
  #rows: Rows = new Map();
  #calc: Calc | null = null;
  constructor(engine: Engine) {
    this.#engine = engine;
  }
  hear(m: ToCalculator): Worked {
    const was = this.#rows;
    let rows: Rows = "rows" in m ? new Map(m.rows) : was;
    if ("patches" in m) for (const patch of m.patches) rows = applied(rows, patch);
    this.#rows = rows;
    try {
      const { cells, needs } = this.#work(bookOf(was), bookOf(rows, was), "rows" in m);
      this.#rows = applied(rows, valued(rows, cells));
      bookOf(this.#rows, rows);
      return { n: m.n, cells, needs, clock: !!this.#calc?.clock };
    } catch (e) {
      this.#drop();
      if (!(e instanceof TooSlow)) throw e;
      return { n: m.n, cells: [], needs: [], clock: false, slow: true };
    }
  }
  #work(was: Book, now: Book, anew: boolean): Came {
    const [touched, sure] = anew ? [[], []] : this.#touched(was, now);
    if (this.#calc && !anew && alike(was, now)) return this.#calc.set(now, touched, sure);
    this.#drop();
    if (!hasFormulas(now)) return { cells: [], needs: [] };
    this.#calc = new Calc(this.#engine, now);
    return this.#calc.load(now, sure);
  }
  #drop(): void {
    this.#calc?.free();
    this.#calc = null;
  }
  // The cells that changed: those that the engine has to hear of, and those whose value to say whatever it is, as whoever
  // changed them may have another one than was here.
  #touched(was: Book, now: Book): [touched: Place[], sure: Place[]] {
    const [touched, sure]: Place[][] = [[], []];
    for (const { id: tab, columns } of now.shape.tabs) {
      const [before, after] = [rowsIn(was, tab), rowsIn(now, tab)];
      if (before === after) continue;
      const had = new Map(before.map((r) => [r.id, r]));
      after.forEach((r, y) => {
        const old = had.get(r.id);
        if (old === r) return;
        columns.forEach(({ id }, x) => {
          const [a, b] = [cellOf(old, id), cellOf(r, id)];
          if (a === b || same(a, b)) return;
          if (b === undefined || isFormula(b) || isSpill(b)) sure.push({ tab, y, x });
          if (isFormula(a) && isFormula(b) && a.formula === b.formula && same(a.value, b.value)) return;
          if (!same(typedIn(a), typedIn(b))) touched.push({ tab, y, x });
        });
      });
    }
    return [touched, sure];
  }
}
