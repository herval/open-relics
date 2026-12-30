// A sheet's formulas, calculated: its cells in the engine (engine.ts), and which of them come to something else once some
// have changed. It says what changed, and writes nothing.
//
// Some formulas are in the engine as a value, and what goes by them goes by that:
//
//   kept      one that uses a function that nothing here knows has the value it came with, marked; and a random number
//             stays the one it was
//   held      one that the engine makes an error of, though the sheet came with its value: that stays until something
//             that the formula names changes, or there's room for what it fills
//   blocked   one that would fill a cell where there's another that goes by it: #SPILL!
//   endless   one that would fill more cells than there are however many there are, =A2:A in B5: #REF!
//   unread    one that isn't a formula, =SUM(

import { isObj } from "../rows.js";
import { rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import {
  cellOf,
  columnAt,
  COLUMNS_MAX,
  isFormula,
  isSpill,
  ROWS_MAX,
  TEXT_MAX,
  valueOf,
  zoneOf,
} from "../workbook/cells.js";
import type { Area, Cell, Formula, Value } from "../workbook/cells.js";
import { addressed, isKept, LOST } from "../workbook/refs.js";
import type { CellAt } from "../workbook/values.js";
import { Out, Seen } from "./came.js";
import type { Came, Need, Numbered } from "./came.js";
import { isDate, momentOf } from "./dates.js";
import { blankly } from "./dialect.js";
import { LIMIT, workbook } from "./engine.js";
import type { Engine, SheetOf, Workbook } from "./engine.js";
import { textOf } from "./formula.js";
import { register } from "./functions.js";
import { isBlocked, read, SAYS, withRoom } from "./one.js";
import type { One } from "./one.js";
import { areaOf, cellAt, idOf, isWithin, keyOf, placesOf, sizeOf, Spots } from "./places.js";
import type { Place, Size } from "./places.js";
import type { Its } from "./theirs.js";
import { isError, isWorded, toEngine, valueAt } from "./values.js";

// How often it's run again for what came of a change, and what that made of others.
const ROUNDS = 20;
// In a long line of formulas that each go by the one before, it's one more of them each time: after so many it's all at once.
const LONG = ROUNDS / 2;
// How often a formula gets more rows and columns before it's one that never has enough.
const OFTEN = 5;

export class TooSlow extends Error {}
const NONE: ReadonlySet<string> = new Set();

/** The formulas to hold, by their cells' ids: all of them in a sheet that's as its file has it. And where they are. */
export type Hold = "all" | ReadonlyMap<string, Held>;
export interface Held extends Place {
  crowded: boolean;
  /** The cells that it fills. */
  filled: readonly Place[];
}
/** What's other in a sheet than when it was last worked out. */
export interface News {
  /** The cells that have something else in them, for the engine to hear of, */
  touched: readonly Place[];
  /** and those that say something else, so that the value of a formula that names one says nothing any more. */
  other: readonly Place[];
  /** Those to say whatever they come to: whoever changed them may have another value than was here. */
  sure: readonly Place[];
  /** The formulas that have a value of their own still, or came with one: it stays where the engine makes an error of them, */
  came: ReadonlySet<string>;
  /** unless this says that what the engine makes of one is right all the same. */
  isRight?: (at: Place, value: Value | null) => boolean;
  /** Of these it's known already that the engine makes an error. */
  hold?: ReadonlySet<string>;
}
/** Those that asked for more rows or columns, by their cells' ids: what there was then, and how often there was more. */
export type Short = ReadonlyMap<string, Size & { often: number }>;

export class Calc {
  #b: Workbook;
  #engine: Engine;
  #sheets = new Map<string, SheetOf>();
  // The names of the engine's sheets, by their tabs' ids.
  #names = new Map<string, string>();
  #formulas = new Map<string, One>();
  // Those that the engine hasn't worked out since they were told.
  #fresh = new Set<One>();
  #short: Map<string, Size & { often: number }>;
  // What those that fill more than there is need, by their places.
  #needs = new Map<string, Need>();
  // The places of the formulas that fill cells, as those cells say it.
  #anchors = new Map<string, string>();
  // The cells that one fills with a blank: the engine has "" there.
  #blanks = new Map<string, Place>();
  /** Whether a formula goes by the clock. */
  clock = false;

  constructor(engine: Engine, book: Book, short: Short = new Map()) {
    this.#engine = engine;
    this.#short = new Map(short);
    // The engine has no two sheets with one name, in any letters.
    const names = new Set<string>();
    for (const { id, name } of book.shape.tabs) {
      let to = name || id;
      while (names.has(to.toLowerCase())) to += "~";
      names.add(to.toLowerCase());
      this.#names.set(id, to);
    }
    const [first = "Sheet1", ...others] = this.#names.values();
    this.#b = workbook(engine, first, { maxEvalTimeMs: LIMIT, cycleDetection: "runtime", enableChangelog: false });
    register(this.#b, engine.patterns, zoneOf(book.shape));
    for (const name of others) this.#b.addSheet(name);
  }
  free(): void {
    for (const sheet of this.#sheets.values()) sheet.free();
    this.#b.free();
  }
  get short(): Short {
    return this.#short;
  }
  /** By their places. */
  get formulas(): ReadonlyMap<string, One> {
    return this.#formulas;
  }
  #sheet(tab: string): SheetOf {
    let sheet = this.#sheets.get(tab);
    if (!sheet) this.#sheets.set(tab, (sheet = this.#b.sheet(this.#names.get(tab)!)));
    return sheet;
  }

  /** Every cell, for the first time. */
  load(book: Book, news: News, hold: Hold): Came {
    const { touched, other, sure, came } = news;
    const look = new Map(sure.map((at) => [keyOf(at.tab, at.y, at.x), at]));
    const filled = new Map<string, Place[]>(); // by the formula that fills them
    for (const { id: tab, columns } of book.shape.tabs) {
      const values = rowsIn(book, tab).map((r, y) =>
        columns.map((c, x) => {
          const [cell, at] = [cellOf(r, c.id), { tab, y, x }];
          if (cell === undefined) return null;
          if (isFormula(cell)) this.#formulas.set(keyOf(tab, y, x), read(this.#engine, book, at, cell));
          else if (isSpill(cell)) {
            const by = this.#anchor(book, tab, cell.spill);
            const some = filled.get(by);
            if (some) some.push(at);
            else filled.set(by, [at]);
          } else return toEngine(cell);
          look.set(keyOf(tab, y, x), at);
          return null;
        }),
      );
      const name = this.#names.get(tab)!;
      for (let y = 0; y < values.length; y += 5000) this.#b.setValues(name, y + 1, 1, values.slice(y, y + 5000));
    }
    const [changed, says] = [new Spots(touched), new Spots(other)];
    const still: One[] = [];
    for (const one of this.#formulas.values()) {
      const held = hold === "all" ? undefined : hold.get(idOf(book, one));
      const isHeld = !!held;
      one.crowded = !!held?.crowded;
      this.#fill(book, one, filled.get(one.key));
      one.free = !isHeld && !came.has(one.key) && (changed.has(one) || goesBy(one, says));
      if (this.#stays(book, one)) this.#asIs(book, [one], "kept");
      else if (isHeld && !one.crowded) still.push(one);
      else this.#tell(book, one);
    }
    this.#asIs(book, still, "held");
    return this.#settle(book, look, news, hold === "all");
  }
  /** Some cells, as they are in `book` now, with its rows and columns where they were. */
  set(book: Book, news: News): Came {
    const { touched, other, sure, came, hold } = news;
    const look = new Map(sure.map((at) => [keyOf(at.tab, at.y, at.x), at]));
    const held: One[] = [];
    let others = false; // there are other formulas than there were
    const filled = new Map<string, Map<string, Place[]>>(); // by tab, and by the formula that fills them
    const fillAgain = (one: One): void => {
      if (!filled.has(one.tab)) filled.set(one.tab, this.#filledIn(book, one.tab));
      this.#fill(book, one, filled.get(one.tab)!.get(one.key));
    };
    for (const at of touched) {
      const [cell, key, name] = [cellAt(book, at), keyOf(at.tab, at.y, at.x), this.#names.get(at.tab)];
      if (name === undefined) continue;
      const was = this.#formulas.get(key);
      const one = isFormula(cell) ? read(this.#engine, book, at, cell) : undefined;
      const free = !came.has(key);
      if (one) look.set(key, at);
      // One that's in as it is, and has another value: the engine has nothing to hear.
      if (one && was?.as === "itself" && was.text === one.text && !hold?.has(key)) {
        for (const to of was.filled) look.set(keyOf(to.tab, to.y, to.x), to);
        Object.assign(was, { free, worded: was.worded || one.worded });
        if (was.fills && !free) fillAgain(was);
        continue;
      }
      others ||= !!was || !!one;
      if (was) {
        this.#leave(book, was, look);
        this.#formulas.delete(key);
        this.#needs.delete(key);
        this.#fresh.delete(was);
      }
      if (one) {
        one.free = free;
        this.#formulas.set(key, one);
        const stays = this.#stays(book, one);
        // Those that it fills came with it.
        if (stays || (one.fills && !free)) fillAgain(one);
        if (stays) this.#asIs(book, [one], "kept");
        else if (hold?.has(key)) held.push(one);
        else this.#tell(book, one);
      } else this.#b.setValue(name, at.y + 1, at.x + 1, isSpill(cell) ? null : toEngine(cell));
    }
    this.#asIs(book, held, "held");
    const says = new Spots(other);
    this.#letGo(book, says, look, { typed: new Spots(touched), others, came });
    // What goes by the cells that one of the rest fills goes by what the sheet has there now.
    const fills = other.some((at) => isSpill(cellAt(book, at)));
    for (const one of this.#formulas.values()) {
      if (one.as !== "held" && one.as !== "kept") continue;
      if (!(fills && one.fills) && !one.filled.some((at) => says.has(at))) continue;
      this.#clear(book, one);
      fillAgain(one);
      this.#asIs(book, [one], one.as);
    }
    return this.#settle(book, look, news);
  }
  /** Those that are held. */
  held(book: Book): Map<string, Held> {
    const out = new Map<string, Held>();
    for (const one of this.#formulas.values()) {
      const { tab, y, x, crowded, filled } = one;
      if (one.as === "held") out.set(idOf(book, one), { tab, y, x, crowded, filled });
    }
    return out;
  }
  /** Those with a value that the engine doesn't give: they're held, or it says more. */
  theirs(book: Book): Map<string, Its> {
    const out = new Map<string, Its>();
    const says = (at: Place): Value | null => valueOf(cellAt(book, at));
    for (const one of this.#formulas.values()) {
      const { tab, y, x, as, crowded, names, fills, filled } = one;
      const isWordy = as === "itself" && one.worded && [one, ...filled].some((at) => isWorded(says(at)));
      if ((as !== "held" && !isWordy) || one.ticks || says(one) === null) continue;
      out.set(idOf(book, one), { tab, y, x, as, crowded, names, fills, filled });
    }
    return out;
  }

  /* ---------- a formula in the engine ---------- */

  #tell(book: Book, one: One): void {
    const { tab, y, x } = one;
    if (one.as === "held" || one.as === "kept") this.#clear(book, one);
    one.as = "itself";
    this.clock ||= one.ticks;
    const own = one.soft && one.fit ? `=${textOf(blankly(one.fit))}` : one.text;
    for (const text of [own, addressed((cellAt(book, one) as Formula).formula, tab, book, true)])
      try {
        this.#b.setFormula(this.#names.get(tab)!, y + 1, x + 1, text);
        this.#fresh.add(one);
        return;
      } catch {}
    this.#aside(one, "unread");
  }
  // In as an error of its own.
  #aside(one: One, as: keyof typeof SAYS): void {
    one.as = as;
    const value = as === "endless" ? "#REF!" : "#VALUE!";
    this.#b.setValue(this.#names.get(one.tab)!, one.y + 1, one.x + 1, { type: "Error", value });
    this.#fresh.delete(one);
  }
  // In as what the sheet has for them, with the cells that they fill there.
  #asIs(book: Book, all: readonly One[], as: "kept" | "held"): void {
    const cells = new Map<string, [row: number, column: number, value: unknown][]>();
    for (const one of all) {
      one.as = as;
      this.#fresh.delete(one);
      const some = cells.get(one.tab) ?? [];
      if (!some.length) cells.set(one.tab, some);
      for (const at of [one, ...one.filled]) some.push([at.y + 1, at.x + 1, toEngine(cellAt(book, at))]);
    }
    for (const [tab, some] of cells) this.#b.setCells(this.#names.get(tab)!, some);
  }
  // The cells that it fills, as the sheet has them.
  #fill(book: Book, one: One, cells: readonly Place[] = []): void {
    one.filled = cells;
    one.worded ||= cells.some((at) => isWorded(valueOf(cellAt(book, at))));
  }
  // What it filled there is blank to the engine again.
  #clear(book: Book, one: One): void {
    for (const at of one.filled) {
      const cell = cellAt(book, at);
      if (cell == null || isSpill(cell)) this.#b.setValue(this.#names.get(at.tab)!, at.y + 1, at.x + 1, null);
    }
  }
  // One that's gone, or comes to something else: what it filled is looked at again, which isn't among what the engine says
  // changed.
  #leave(book: Book, one: One, look: Map<string, Place>): void {
    if (one.as === "held" || one.as === "kept") this.#clear(book, one);
    // The engine has them filled still where the next formula there names one of them.
    else if (one.filled.length) this.#b.setValue(this.#names.get(one.tab)!, one.y + 1, one.x + 1, null);
    for (const at of one.filled) look.set(keyOf(at.tab, at.y, at.x), at);
  }
  // Whether one is in as the value it has.
  #stays(book: Book, one: One): boolean {
    const value = valueOf(cellAt(book, one));
    return value !== null && !(isError(value) && value.error === "#NAME?") && (one.random || one.lacks);
  }
  // Those that are in as something else and name a cell that says something else, or would fill one of `typed`, are worked
  // out again. And one whose value says more than the engine does has the engine's. `others`: there are other formulas, so
  // what one was in the way of may be gone. `came`: those that have their value all the same. `far`: with those that name one
  // of these, and so on. What had no room is tried again where something else is in one of the cells after it, and has the
  // value it had where there's none still.
  #letGo(
    book: Book,
    changed: Spots,
    look: Map<string, Place>,
    {
      typed = changed,
      others = false,
      came = NONE,
      far = false,
    }: { typed?: Spots; others?: boolean; came?: News["came"]; far?: boolean } = {},
  ): boolean {
    if (changed.none && typed.none) return false;
    const letGo = (one: One): boolean => {
      if (came.has(one.key)) return false;
      const isIn = one.as === "itself";
      if (isIn ? one.free || !one.worded : one.as === "kept" || one.as === "unread") return false;
      const isNamed = goesBy(one, changed);
      const isFreed = (others && one.as === "blocked") || (!isIn && one.filled.some((at) => typed.has(at)));
      const isTried = !isIn && one.crowded && typed.in({ tab: one.tab, area: areaFrom(one, sizeOf(book, one.tab)) });
      if (!isNamed && !isFreed && !isTried) return false;
      if (!isIn) {
        this.#leave(book, one, look);
        this.#tell(book, one);
      }
      for (const at of [one, ...one.filled]) {
        look.set(keyOf(at.tab, at.y, at.x), at);
        if (far) changed.add(at);
      }
      one.free = isNamed || isFreed;
      return true;
    };
    // One may name another that's before it or after it.
    const all = [...this.#formulas.values()];
    let some = false;
    for (let more = true; more; all.reverse()) {
      const n = all.filter(letGo).length;
      some ||= n > 0;
      more = far && n > 0;
    }
    return some;
  }
  // Those that name a cell that another fills with a blank have it as one.
  #soften(book: Book): boolean {
    let some = false;
    if (!this.#blanks.size) return some;
    const blanks = new Spots(this.#blanks.values());
    for (const one of this.#formulas.values()) {
      if (one.as !== "itself" || one.soft || !goesBy(one, blanks)) continue;
      this.#tell(book, Object.assign(one, { soft: true }));
      some = true;
    }
    return some;
  }
  // The place that a filled cell's formula is at.
  #anchor(book: Book, tab: string, spill: string): string {
    const said = `${tab} ${spill}`;
    let key = this.#anchors.get(said);
    if (key === undefined) {
      const at = isKept(spill) ? addressed(`=${spill}`, tab, book).slice(1) : spill;
      const m = /^([A-Z]+)(\d+)$/.exec(at);
      this.#anchors.set(said, (key = m ? keyOf(tab, Number(m[2]) - 1, columnAt(m[1])) : ""));
    }
    return key;
  }
  // The cells of a tab that formulas fill, by the formula's place.
  #filledIn(book: Book, tab: string): Map<string, Place[]> {
    const out = new Map<string, Place[]>();
    const { columns } = tabIn(book, tab)!;
    rowsIn(book, tab).forEach((r, y) =>
      columns.forEach((c, x) => {
        const cell = cellOf(r, c.id);
        if (!isSpill(cell)) return;
        const by = this.#anchor(book, tab, cell.spill);
        const some = out.get(by);
        if (some) some.push({ tab, y, x });
        else out.set(by, [{ tab, y, x }]);
      }),
    );
    return out;
  }

  /* ---------- running it ---------- */

  // Runs it until everything's right, and says what came of that. `all`: every formula came with its value.
  #settle(book: Book, look: Map<string, Place>, { sure, came, isRight }: News, all = false): Came {
    const since = new Spots(sure);
    const isIts = (one: One, value: Value | null): boolean => came.has(one.key) && !isRight?.(one, value);
    const stays: Stays = {
      value: (one, value) => !one.free && (all || one.crowded || isIts(one, value)),
      cell: (at) => all || since.has(at),
    };
    const heard = new Map<string, Cell | null>();
    for (let round = 0; ; round++) {
      for (const at of this.#run(book)) look.set(keyOf(at.tab, at.y, at.x), at);
      const out = new Out(book, sure, all);
      const amiss: Amiss[] = [];
      for (const at of look.values()) this.#look(book, at, out, stays, amiss);
      if (round < ROUNDS) {
        const held: One[] = [];
        for (const [one, as] of round < LONG ? firstOf(amiss) : amiss) {
          for (const at of one.filled) look.set(keyOf(at.tab, at.y, at.x), at);
          if (as === "held") held.push(one);
          else if (as === "endless") this.#aside(one, as);
          else {
            const room = withRoom(book, one.tab, as);
            const { text, fit, names } = read(this.#engine, room, one, cellAt(book, one) as Formula);
            this.#tell(book, Object.assign(one, { text, fit, names, given: as }));
          }
        }
        this.#asIs(book, held, "held");
        // What those came to says nothing of what they fill.
        const far = round >= LONG;
        if (amiss.length || this.#soften(book) || this.#letGo(book, out.changed(heard), look, { far })) continue;
      }
      this.#dates(book, out);
      return out.came(this.#needs);
    }
  }
  // -> the cells that the engine says came to something else.
  #run(book: Book): Place[] {
    const out: Place[] = [];
    // Whether one is where another filled a cell until now.
    const told = new Spots(this.#fresh);
    let over = !told.none && [...this.#formulas.values()].some((one) => one.filled.some((at) => told.has(at)));
    for (let round = 0; ; round++) {
      const all = this.#isFirst();
      const some = this.#evaluate(book);
      for (const at of some) out.push(at);
      if (all || round === ROUNDS) return out;
      // The engine is one change behind with what goes by those that go by a filled cell, and with those that had no room
      // until now. So these are told again.
      const filled = new Spots(some.filter((at) => !this.#formulas.has(keyOf(at.tab, at.y, at.x))));
      if (filled.none && !over) return out;
      const isLate = (one: One) =>
        one.names.some((where) => filled.in(where)) || (one.fills && codeOf(this.#inside(one).value) === SAYS.blocked);
      const late = [...this.#formulas.values()].filter((one) => one.as === "itself" && isLate(one));
      if (!late.length) return out;
      for (const one of late) this.#tell(book, one);
      over = false;
    }
  }
  // Whether the engine has worked out nothing yet.
  #isFirst(): boolean {
    for (const one of this.#formulas.values()) if (one.as === "itself" && !this.#fresh.has(one)) return false;
    return true;
  }
  #evaluate(book: Book): Place[] {
    const ids = new Map([...this.#names].map(([id, name]) => [name, id]));
    const run = (): Place[] => {
      const { changed } = this.#b.evaluateAllWithDelta({ maxDeltaRecords: 200_000 });
      this.#fresh.clear();
      return changed.flatMap((r) => {
        const tab = ids.get(r.sheet);
        return tab === undefined ? [] : [...placesOf({ tab, area: areaOf(r) })];
      });
    };
    try {
      return run();
    } catch (e) {
      if (!goesRound(e)) throw new TooSlow(String((e as Error)?.message ?? e));
    }
    // One that fills cells is in the way of another that it goes by, and the engine goes round and round.
    const until = performance.now() + LIMIT;
    // Those that were taken out together and that it does without going round are put in again.
    const giveBack = (some: readonly One[]): Place[] => {
      if (some.length < 2 || performance.now() > until) return [];
      const half = some.length >> 1;
      return [some.slice(0, half), some.slice(half)].flatMap((part) => {
        for (const one of part) this.#tell(book, one);
        try {
          return run();
        } catch (e) {
          if (!goesRound(e)) throw e;
          this.#takeOut(book, part);
          return [...run(), ...giveBack(part)];
        }
      });
    };
    for (const some of this.#suspects(book)) {
      if (!some.length) continue;
      this.#takeOut(book, some);
      try {
        const came = [...run(), ...giveBack(some)];
        // What it had worked out before it went round isn't among those.
        for (const one of this.#formulas.values()) came.push(one, ...one.filled);
        return came;
      } catch (e) {
        if (!goesRound(e)) break;
      }
    }
    throw new TooSlow("Formulas go round in a circle.");
  }
  #takeOut(book: Book, some: readonly One[]): void {
    for (const one of some) {
      const value = valueOf(cellAt(book, one));
      if (value !== null && !isError(value) && !one.free) this.#asIs(book, [one], "held");
      else this.#aside(one, "blocked");
    }
  }
  // First those that fill, or did, a cell that somebody typed in, and then those that are new.
  #suspects(book: Book): One[][] {
    const all = [...this.#formulas.values()].filter((one) => one.as === "itself" && one.fills);
    const taken = (at: Place) => {
      const cell = cellAt(book, at);
      return cell != null && !isSpill(cell);
    };
    const first = all.filter((one) => one.filled.some(taken) || isBlocked(valueOf(cellAt(book, one))));
    for (const one of first) one.free = true;
    return [first, all.filter((one) => this.#fresh.has(one) && !first.includes(one))];
  }

  /* ---------- what came of it ---------- */

  // What a cell comes to now.
  #look(book: Book, at: Place, out: Out, stays: Stays, amiss: Amiss[]): void {
    const { tab, y, x } = at;
    const key = keyOf(tab, y, x);
    if (out.has(key)) return;
    this.#blanks.delete(key);
    const [had, one] = [cellAt(book, at), this.#formulas.get(key)];
    if (had != null && !isFormula(had) && !isSpill(had)) return;
    if (one && isFormula(had)) {
      const { kept: _, ...rest } = had;
      if (one.as === "held") return out.stay(at);
      if (one.as === "kept") return out.say(at, one.lacks ? { ...had, kept: true } : rest, false);
      if (one.as !== "itself") {
        const came = one.filled.filter(stays.cell);
        const value = { error: SAYS[one.as] };
        if (one.as === "unread" && isLost(book, had, came, value, one) && stays.value(one, value))
          amiss.push([one, "held"]);
        out.say(at, { ...rest, value }, one.free);
        for (const to of one.filled) this.#look(book, to, out, stays, amiss);
        return;
      }
      const cell = this.#inside(at);
      const value = this.#value(at, cell.value);
      const was = one.filled;
      const area = cell.spill?.role === "anchor" ? areaOf(cell.spill.extent) : { top: y, left: x, bottom: y, right: x };
      one.filled = [...placesOf({ tab, area })].filter((to) => to.y !== y || to.x !== x);
      const isHeld = isLost(book, had, was.filter(stays.cell), value, one) && stays.value(one, value);
      const aside = isHeld ? "held" : this.#roomFor(book, one, { rows: area.bottom + 1, columns: area.right + 1 });
      one.crowded = isHeld && isBlocked(value);
      if (aside) {
        one.filled = was;
        amiss.push([one, aside]);
      }
      out.say(at, { ...rest, value }, one.free);
      out.count(at, one, value);
      for (const to of [...one.filled, ...was]) this.#look(book, to, out, stays, amiss);
      return;
    }
    if (isSpill(had)) {
      const by = this.#formulas.get(this.#anchor(book, tab, had.spill));
      // It may be another formula's, that was there before.
      if ((by?.as === "held" || by?.as === "kept") && isFilledBy(by, at)) return out.stay(at);
    }
    const cell = this.#inside(at);
    if (cell.spill?.role !== "member") return out.say(at, null, true);
    const { row, column } = cell.spill.anchor;
    const id = (list: readonly { id: string }[], n: number) => list[n - 1]?.id ?? `#${n}`;
    const value = this.#value(at, cell.value);
    const spill = `«${id(tabIn(book, tab)!.columns, column)}.${id(rowsIn(book, tab), row)}»`;
    const by = this.#formulas.get(keyOf(tab, row - 1, column - 1));
    // A cell that's blank there shows as one here.
    if (value === null) this.#blanks.set(key, at);
    out.say(at, value === null ? null : { spill, value }, !!by?.free, by);
    if (by) out.count(at, by, value);
  }
  // Whether there's room for what one fills, or will be once there are more rows and columns (null). Or how many to see it
  // with, where it fills as many as there are.
  #roomFor(book: Book, one: One, need: Size): Size | "endless" | null {
    const [has, id] = [sizeOf(book, one.tab), idOf(book, one)];
    if (isWithin(need, has)) {
      this.#short.delete(id);
      return null;
    }
    let all = need.rows - has.rows;
    for (const list of book.rows.values()) all += list.length;
    if (all > ROWS_MAX || need.columns > COLUMNS_MAX) return "endless";
    if (one.open && !(one.given && isWithin(need, one.given))) return one.given ? "endless" : need;
    const before = this.#short.get(id);
    const often = (before?.often ?? 0) + (before && !isWithin(has, before) ? 1 : 0);
    this.#short.set(id, { ...has, often });
    return often > OFTEN ? "endless" : null;
  }
  #inside({ tab, y, x }: Place) {
    return this.#b.inspectCell({ sheet: this.#names.get(tab)!, row: y + 1, column: x + 1 }).cell;
  }
  #value({ tab, y, x }: Place, inspected: unknown): Value | null {
    const code = codeOf(inspected);
    if (code) return { error: code };
    const v = this.#sheet(tab).getValue(y + 1, x + 1);
    if (v == null) return null;
    if (typeof v === "boolean") return v;
    if (v instanceof Date) return valueAt(v.getTime());
    // A time alone comes as words, and so does the time between two, where what the engine holds is none.
    if (typeof v === "string" && typeof inspected !== "number") return v ? v.slice(0, TEXT_MAX) : null;
    if (/^\d\d:\d\d:\d\d/.test(String(v))) return { time: String(v).slice(0, 8) };
    const n = typeof v === "number" ? v : inspected;
    return typeof n !== "number" ? String(v).slice(0, TEXT_MAX) : Number.isFinite(n) ? n : { error: "#NUM!" };
  }
  // Which numbers are dates. That goes by which others are: so in the order that they're in, and back again, until no more
  // of them are something else.
  #dates(book: Book, out: Out): void {
    if (!out.numbers.length) return;
    const tabs = new Map(book.shape.tabs.map(({ id }, i) => [id, i]));
    const all = out.numbers.sort(
      ({ at: a }, { at: b }) => tabs.get(a.tab)! - tabs.get(b.tab)! || a.y - b.y || a.x - b.x,
    );
    const seen = new Seen(book, out);
    const kindOf = ({ of, n, at }: Numbered) => isDate(of.dated!, n, seen.on(at.tab));
    // Those that one formula puts in one column.
    const lines = new Map<string, Numbered[]>();
    const lineOf = ({ of, at }: Numbered) => `${of.key} ${at.x}`;
    for (const one of all)
      if (one.of.filled.length) {
        const line = lines.get(lineOf(one));
        if (line) line.push(one);
        else lines.set(lineOf(one), [one]);
      }
    for (let round = 0, some = true; some && round < ROUNDS; round++, all.reverse()) {
      some = false;
      // One that may be either is a date where the others there are.
      const dated = new Map<string, boolean>();
      const isAmongDates = (one: Numbered): boolean => {
        const key = lineOf(one);
        if (!dated.has(key)) {
          const kinds = new Set(lines.get(key)?.map(kindOf));
          dated.set(key, kinds.has(true) && !kinds.has(false));
        }
        return dated.get(key)!;
      };
      for (const one of all) {
        const is = kindOf(one) ?? (one.tagged || isAmongDates(one));
        if (is === one.moment) continue;
        one.moment = is;
        out.turn(one.at, is ? valueAt(momentOf(one.n)) : one.n);
        seen.turned(one.at);
        some = true;
      }
    }
  }
}
// Whether it's one of the cells that a formula fills.
const filledBy = new WeakMap<readonly Place[], Spots>();
function isFilledBy({ filled }: One, at: Place): boolean {
  let all = filledBy.get(filled);
  if (!all) filledBy.set(filled, (all = new Spots(filled)));
  return all.has(at);
}
// All that's after a cell, below it or beside it.
const areaFrom = ({ y, x }: Place, { rows, columns }: Size): Area => ({
  ...{ top: y, left: x, bottom: rows - 1, right: columns - 1 },
});
// Of an error in the engine.
const codeOf = (inspected: unknown): string | undefined =>
  isObj(inspected) && "code" in inspected ? String(inspected.code) : undefined;
// It ran out of tries, and not of time.
const goesRound = (e: unknown): boolean =>
  (e as { resource_reason?: unknown } | null)?.resource_reason === "work_units";
// Whether the engine can't work out what the sheet came with: it's an error now, or fills nothing. `was`: what it filled
// until now, in the sheet or since that was looked at. That's another's that was there before, where it's one that fills
// nothing.
function isLost(
  book: Book,
  { formula, value: had = null }: Formula,
  was: readonly Place[],
  value: Value | null,
  one: One,
): boolean {
  if (isError(had) || formula.includes(LOST)) return false;
  const filled = one.fills && was.some((at) => isSpill(cellAt(book, at)));
  if (had === null && !filled) return false;
  if (isError(value)) return value.error !== "#DIV/0!";
  return filled && !one.filled.length && !one.sized;
}

// What stays as it came where the engine makes something else of it: a formula's value, and the cells that it fills if those
// came with it. The ones that were filled before may be another formula's, which it was until then.
interface Stays {
  /** `value`: what the engine makes of it. */
  value(one: One, value: Value | null): boolean;
  cell(at: Place): boolean;
}
// One that has to be in the engine as something else, or as if there were more rows and columns.
type Amiss = [One, "held" | "endless" | Size];
// Without those that only go by another that's to be held: they come to something once that has its value.
function firstOf(amiss: readonly Amiss[]): readonly Amiss[] {
  const held = new Spots(amiss.flatMap(([one, as]) => (as === "held" ? [one, ...one.filled] : [])));
  const first = held.none ? amiss : amiss.filter(([one, as]) => as !== "held" || !goesBy(one, held));
  return first.length ? first : amiss;
}
// Whether a formula names any of these cells. One that works out what it names may.
const goesBy = (one: One, cells: Spots): boolean =>
  (one.others && !cells.none) || one.names.some((where) => cells.in(where));
/** The cells that a formula filled. */
export const filledIn = (book: Book): CellAt[] =>
  book.shape.tabs.flatMap(({ id: tab }) =>
    rowsIn(book, tab).flatMap((r) =>
      Object.entries(r.cells).flatMap(([id, cell]): CellAt[] => (isSpill(cell) ? [[tab, r.id, id, null]] : [])),
    ),
  );
/** Whether any of a sheet's cells is a formula. */
export const hasFormulas = (book: Book): boolean =>
  book.shape.tabs.some((t) => rowsIn(book, t.id).some((r) => Object.values(r.cells).some(isFormula)));
