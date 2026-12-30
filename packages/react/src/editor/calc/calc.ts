// A sheet's formulas, calculated: its cells in the engine (engine.ts), and which of them come to something else once some
// have changed. It says what changed, and writes nothing.
//
// Some formulas are in the engine as a value, and what goes by them goes by that:
//
//   kept      one that uses a function that nothing here knows has the value it came with, marked; and a random number
//             stays the one it was
//   held      one that the engine makes an error of, though the sheet came with its value: that stays until something
//             that the formula names changes
//   blocked   one that would fill a cell where there's another that goes by it: #SPILL!
//   endless   one that would fill more cells than there are however many there are, =A2:A in B5: #REF!
//   unread    one that isn't a formula, =SUM(

import { isObj, same } from "../rows.js";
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
import type { Cell, Formula, Value } from "../workbook/cells.js";
import { addressed, isKept, LOST } from "../workbook/refs.js";
import { Out, Seen } from "./came.js";
import type { Came, Numbered } from "./came.js";
import { isDate, momentOf } from "./dates.js";
import { LIMIT, workbook } from "./engine.js";
import type { Engine, SheetOf, Workbook } from "./engine.js";
import { register } from "./functions.js";
import { read, SAYS, withRoom } from "./one.js";
import type { One } from "./one.js";
import { areaOf, cellAt, idOf, isWithin, keyOf, placesIn, placesOf, sizeOf, Spots } from "./places.js";
import type { Place, Size } from "./places.js";
import { isError, isWorded, toEngine, valueAt } from "./values.js";

// How often it's run again for what came of a change, and what that made of others.
const ROUNDS = 20;
// How often a formula gets more rows and columns before it's one that never has enough.
const OFTEN = 5;

export class TooSlow extends Error {}

/** The formulas to hold, by their cells' ids: all of them in a sheet that's as its file has it. And where they are. */
export type Hold = "all" | ReadonlyMap<string, Place>;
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
  // The places of the formulas that fill cells, as those cells say it.
  #anchors = new Map<string, string>();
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
  #sheet(tab: string): SheetOf {
    let sheet = this.#sheets.get(tab);
    if (!sheet) this.#sheets.set(tab, (sheet = this.#b.sheet(this.#names.get(tab)!)));
    return sheet;
  }

  /**
   * Every cell, for the first time. `sure`: those to say whatever they come to. `touched`: those that aren't as they were
   * when the values of what goes by them were worked out.
   */
  load(book: Book, sure: readonly Place[] = [], hold: Hold = new Map(), touched: readonly Place[] = []): Came {
    const look = new Map<string, Place>();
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
    const changed = new Spots(touched);
    for (const one of this.#formulas.values()) {
      one.filled = filled.get(one.key) ?? [];
      one.worded ||= one.filled.some((at) => isWorded(valueOf(cellAt(book, at))));
      one.free = !changed.none && (changed.has(one) || one.names.some((where) => changed.in(where)));
      if (this.#stays(book, one)) this.#asIs(book, one, "kept");
      else if (hold !== "all" && !one.free && hold.has(idOf(book, one))) this.#asIs(book, one, "held");
      else this.#tell(book, one);
    }
    return this.#settle(book, look, sure, hold === "all");
  }
  /** Some cells, as they are in `book` now, with its rows and columns where they were. */
  set(book: Book, cells: readonly Place[], sure: readonly Place[] = []): Came {
    const look = new Map(sure.map((at) => [keyOf(at.tab, at.y, at.x), at]));
    let others = false; // there are other formulas than there were
    for (const at of cells) {
      const [cell, key, name] = [cellAt(book, at), keyOf(at.tab, at.y, at.x), this.#names.get(at.tab)];
      if (name === undefined) continue;
      const was = this.#formulas.get(key);
      others ||= !!was || isFormula(cell);
      if (was) {
        this.#leave(book, was, look);
        this.#formulas.delete(key);
        this.#fresh.delete(was);
      }
      if (isFormula(cell)) {
        const one = read(this.#engine, book, at, cell);
        one.free = true;
        this.#formulas.set(key, one);
        look.set(key, at);
        if (this.#stays(book, one)) {
          one.filled = this.#filledBy(book, one);
          this.#asIs(book, one, "kept");
        } else this.#tell(book, one);
      } else this.#b.setValue(name, at.y + 1, at.x + 1, isSpill(cell) ? null : toEngine(cell));
    }
    this.#letGo(book, new Spots(cells), look, others);
    return this.#settle(book, look, sure, false);
  }
  /** Those that are held. */
  held(book: Book): Map<string, Place> {
    const out = new Map<string, Place>();
    for (const one of this.#formulas.values())
      if (one.as === "held") out.set(idOf(book, one), { tab: one.tab, y: one.y, x: one.x });
    return out;
  }

  /* ---------- a formula in the engine ---------- */

  #tell(book: Book, one: One): void {
    const { tab, y, x } = one;
    if (one.as === "held" || one.as === "kept") this.#clear(book, one);
    one.as = "itself";
    this.clock ||= one.ticks;
    for (const text of [one.text, addressed((cellAt(book, one) as Formula).formula, tab, book, true)])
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
  // In as what the sheet has for it, with the cells that it fills there.
  #asIs(book: Book, one: One, as: "kept" | "held"): void {
    one.as = as;
    const sheet = this.#names.get(one.tab)!;
    for (const at of [one, ...one.filled]) this.#b.setValue(sheet, at.y + 1, at.x + 1, toEngine(cellAt(book, at)));
    this.#fresh.delete(one);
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
  // Those that are in as something else and name a cell that has changed, or would fill it, are worked out again. And one
  // whose value says more than the engine does has the engine's. `others`: there are other formulas, so what one was in the
  // way of may be gone.
  #letGo(book: Book, changed: Spots, look: Map<string, Place>, others = false): boolean {
    let some = false;
    if (changed.none) return some;
    for (const one of this.#formulas.values()) {
      const isIn = one.as === "itself";
      if (isIn ? one.free || !one.worded : one.as === "kept" || one.as === "unread") continue;
      const isNamed = one.names.some((where) => changed.in(where));
      const isFreed = (others && one.as === "blocked") || (!isIn && one.filled.some((at) => changed.has(at)));
      if (!isNamed && !isFreed) continue;
      if (!isIn) {
        this.#leave(book, one, look);
        this.#tell(book, one);
      }
      for (const at of [one, ...one.filled]) look.set(keyOf(at.tab, at.y, at.x), at);
      one.free = some = true;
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
  #filledBy(book: Book, { tab, key }: One): Place[] {
    const columns = tabIn(book, tab)!.columns;
    return rowsIn(book, tab).flatMap((r, y) =>
      columns.flatMap((c, x) => {
        const cell = cellOf(r, c.id);
        return isSpill(cell) && this.#anchor(book, tab, cell.spill) === key ? [{ tab, y, x }] : [];
      }),
    );
  }

  /* ---------- running it ---------- */

  // Runs it until everything's right, and says what came of that. `holds`: a value that the engine makes an error of stays.
  #settle(book: Book, look: Map<string, Place>, sure: readonly Place[], holds: boolean): Came {
    const heard = new Map<string, Cell | null>();
    for (let round = 0; ; round++) {
      for (const at of this.#run(book)) look.set(keyOf(at.tab, at.y, at.x), at);
      const out = new Out(book, sure, holds);
      const amiss: Amiss[] = [];
      for (const at of look.values()) this.#look(book, at, out, holds, amiss);
      if (round < ROUNDS) {
        for (const [one, as] of firstOf(amiss)) {
          for (const at of one.filled) look.set(keyOf(at.tab, at.y, at.x), at);
          if (as === "held") this.#asIs(book, one, as);
          else if (as === "endless") this.#aside(one, as);
          else {
            const { text, names } = read(this.#engine, withRoom(book, one.tab, as), one, cellAt(book, one) as Formula);
            this.#tell(book, Object.assign(one, { text, names, given: as }));
          }
        }
        // What those came to says nothing of what they fill.
        if (amiss.length || this.#letGo(book, out.changed(heard), look)) continue;
      }
      this.#dates(book, out);
      return out.came;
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
      if (value !== null && !isError(value) && !one.free) this.#asIs(book, one, "held");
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
    const isBlocked = (one: One) => {
      const value = valueOf(cellAt(book, one));
      return isError(value) && value.error === SAYS.blocked;
    };
    const first = all.filter((one) => one.filled.some(taken) || isBlocked(one));
    for (const one of first) one.free = true;
    return [first, all.filter((one) => this.#fresh.has(one) && !first.includes(one))];
  }

  /* ---------- what came of it ---------- */

  // What a cell comes to now.
  #look(book: Book, at: Place, out: Out, holds: boolean, amiss: Amiss[]): void {
    const { tab, y, x } = at;
    const key = keyOf(tab, y, x);
    if (out.has(key)) return;
    const [had, one] = [cellAt(book, at), this.#formulas.get(key)];
    if (had != null && !isFormula(had) && !isSpill(had)) return;
    if (one && isFormula(had)) {
      const { kept: _, ...rest } = had;
      if (one.as === "held") return out.stay(key);
      if (one.as === "kept") return out.say(at, one.lacks ? { ...had, kept: true } : rest, false);
      if (one.as !== "itself") {
        if (one.as === "unread" && holds && !one.free && isLost(had, one.filled, { error: SAYS.unread }, one))
          amiss.push([one, "held"]);
        out.say(at, { ...rest, value: { error: SAYS[one.as] } }, one.free);
        for (const to of one.filled) this.#look(book, to, out, holds, amiss);
        return;
      }
      const cell = this.#inside(at);
      const value = this.#value(at, cell.value);
      const was = one.filled;
      const area = cell.spill?.role === "anchor" ? areaOf(cell.spill.extent) : { top: y, left: x, bottom: y, right: x };
      one.filled = [...placesOf({ tab, area })].filter((to) => to.y !== y || to.x !== x);
      const isHeld = holds && !one.free && isLost(had, was, value, one);
      const aside = isHeld ? "held" : this.#roomFor(book, one, { rows: area.bottom + 1, columns: area.right + 1 });
      if (aside) {
        one.filled = was;
        amiss.push([one, aside]);
      }
      out.say(at, { ...rest, value }, one.free);
      out.count(at, one, value);
      for (const to of [...one.filled, ...was]) this.#look(book, to, out, holds, amiss);
      return;
    }
    if (isSpill(had)) {
      const by = this.#formulas.get(this.#anchor(book, tab, had.spill));
      if (by?.as === "held" || by?.as === "kept") return out.stay(key);
    }
    const cell = this.#inside(at);
    if (cell.spill?.role !== "member") return out.say(at, null, true);
    const { row, column } = cell.spill.anchor;
    const id = (list: readonly { id: string }[], n: number) => list[n - 1]?.id ?? `#${n}`;
    const value = this.#value(at, cell.value);
    const spill = `«${id(tabIn(book, tab)!.columns, column)}.${id(rowsIn(book, tab), row)}»`;
    const by = this.#formulas.get(keyOf(tab, row - 1, column - 1));
    // A cell that's blank there shows as one here.
    out.say(at, value === null ? null : { spill, value }, !!by?.free);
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
// Of an error in the engine.
const codeOf = (inspected: unknown): string | undefined =>
  isObj(inspected) && "code" in inspected ? String(inspected.code) : undefined;
// It ran out of tries, and not of time.
const goesRound = (e: unknown): boolean =>
  (e as { resource_reason?: unknown } | null)?.resource_reason === "work_units";
// Whether the engine can't work out what the sheet came with: it's an error now, or fills nothing.
function isLost(
  { formula, value: had = null }: Formula,
  was: readonly Place[],
  value: Value | null,
  one: One,
): boolean {
  if (isError(had) || (had === null && !was.length) || formula.includes(LOST)) return false;
  if (isError(value)) return value.error !== "#DIV/0!";
  return was.length > 0 && !one.filled.length && !one.sized;
}

// One that has to be in the engine as something else, or as if there were more rows and columns.
type Amiss = [One, "held" | "endless" | Size];
// Without those that only go by another that's to be held: they come to something once that has its value.
function firstOf(amiss: readonly Amiss[]): readonly Amiss[] {
  const held = new Spots(amiss.flatMap(([one, as]) => (as === "held" ? [one, ...one.filled] : [])));
  const first = held.none
    ? amiss
    : amiss.filter(([one, as]) => as !== "held" || !one.names.some((where) => held.in(where)));
  return first.length ? first : amiss;
}
/** Of those that were held in `was`, those that are in `now`, where what they name says what it did. */
export function heldStill(
  engine: Engine,
  held: ReadonlyMap<string, Place>,
  was: Book,
  now: Book,
): ReadonlyMap<string, Place> {
  const out = new Map<string, Place>();
  const named = (book: Book, at: Place, cell: Formula) =>
    read(engine, book, at, cell).names.map((where) =>
      [...placesIn(book, where)].map((to) => valueOf(cellAt(book, to))).filter((v) => v !== null),
    );
  for (const [id, at] of held) {
    const { tab } = at;
    const [row, column] = [rowsIn(was, tab)[at.y].id, tabIn(was, tab)!.columns[at.x].id];
    const y = rowsIn(now, tab).findIndex((r) => r.id === row);
    const x = tabIn(now, tab)?.columns.findIndex((c) => c.id === column) ?? -1;
    const [cell, is] = [cellAt(was, at), cellAt(now, { tab, y, x })];
    if (!isFormula(cell) || !isFormula(is) || !same(cell, is)) continue;
    if (same(named(was, at, cell), named(now, { tab, y, x }, is))) out.set(id, { tab, y, x });
  }
  return out;
}
/** Whether any of a sheet's cells is a formula. */
export const hasFormulas = (book: Book): boolean =>
  book.shape.tabs.some((t) => rowsIn(book, t.id).some((r) => Object.values(r.cells).some(isFormula)));
