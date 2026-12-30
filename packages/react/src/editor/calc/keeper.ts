// The calculator's own copy of a sheet: it hears of each change, and says what the formulas come to then. It's in a worker
// (worker.ts), so that whoever types never waits for it.

import { applied, isObj, merged, own, same } from "../rows.js";
import type { Row, RowChanges, Rows } from "../rows.js";
import { bookOf, rowsIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, isFormula, isSpill } from "../workbook/cells.js";
import type { Cell } from "../workbook/cells.js";
import { valued } from "../workbook/values.js";
import { Calc, hasFormulas, heldStill, TooSlow } from "./calc.js";
import type { Hold, Short } from "./calc.js";
import type { Came } from "./came.js";
import type { Engine } from "./engine.js";
import type { Place } from "./places.js";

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
    const [touched, sure] = was === now ? [[], []] : this.#touched(was, now);
    if (this.#calc && alike(was, now)) return this.#calc.set(now, touched, sure);
    this.#drop();
    if (!hasFormulas(now)) return { cells: [], needs: [] };
    const still = held === "all" ? held : heldStill(this.#engine, held, was, now);
    this.#calc = new Calc(this.#engine, now, short);
    return this.#calc.load(now, sure, still, touched);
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
