// A sheet's formulas, calculated: its cells in the engine (engine.ts), and which of them come to something else once some
// have changed.
//
// It says what changed, and writes nothing. A formula keeps the value it has, marked, when it uses a function that nothing
// here knows; and a random number stays the one it was: both are in the engine as their values, so what goes by them does.

import { plainMarkdown, serialOf } from "../../sheet-values.js";
import { rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf, columnAt, COLUMNS_MAX, isFormula, isSpill, TEXT_MAX, valueOf, zoneOf } from "../workbook/cells.js";
import type { Cell, Formula, Tab, Value } from "../workbook/cells.js";
import { addressed, functionsIn, isKept, refsIn } from "../workbook/refs.js";
import type { CellAt } from "../workbook/values.js";
import { same } from "../rows.js";
import type { Engine, SheetOf, Workbook } from "./engine.js";
import { CLOCKS, RANDOM, register } from "./functions.js";

// The longest that one calculation may take.
const LIMIT = 5000; // ms
// Where the engine has a range with no end end.
const OPEN = 1_048_576;

/** A cell by its place, from 0. */
export interface Place {
  tab: string;
  y: number;
  x: number;
}
export interface Came {
  /** The cells that come to something else than they have. */
  cells: CellAt[];
  /** A formula fills more cells than there are: how many rows and columns there would be. */
  needs: { tab: string; rows: number; columns: number }[];
}
export class TooSlow extends Error {}

const known = new Map<string, boolean>();
// Whether anything here has a function by this name: the engine says #NAME? for one it doesn't.
function knows(engine: Engine, name: string): boolean {
  let has = known.get(name);
  if (has === undefined) {
    const b = new engine({ maxEvalTimeMs: LIMIT, enableChangelog: false });
    try {
      b.addSheet("S");
      register(b, engine.patterns, undefined);
      b.setFormula("S", 1, 1, `=${name}()`);
      b.evaluateAllWithDelta({ maxDeltaRecords: 10 });
      const s = b.sheet("S");
      has = s.getValue(1, 1) !== "#NAME?";
      s.free();
    } catch {
      // It took too long, on a slow machine say, and that says nothing: the formula is calculated, whatever that comes to.
      return true;
    } finally {
      b.free();
    }
    if (known.size > 2000) known.clear();
    known.set(name, has);
  }
  return has;
}

/* ---------- dates ---------- */

// The engine says that a number is a date only where DATE or a cell that holds one goes into a sum, an IF and the like. So a
// call that gives a date (one of these) goes to it as a date and that many days, DATE(1900,1,0) being day 0.
const DATED = /(?<![\p{L}\p{N}_.])(?:EDATE|EOMONTH|WORKDAY(?:\.INTL)?|TODAY|NOW|TO_DATE|EPOCHTODATE)\s*\(/iuy;
export function withDates(formula: string): string {
  let out = "";
  const ends: number[] = []; // how deep each wrapped call is
  let deep = 0;
  for (let i = 0; i < formula.length; i++) {
    const c = formula[i];
    if (c === '"' || c === "'") {
      const to = formula.indexOf(c, i + 1);
      out += formula.slice(i, to < 0 ? undefined : to + 1);
      if (to < 0) break;
      i = to;
      continue;
    }
    DATED.lastIndex = i;
    const m = DATED.exec(formula);
    if (m) {
      out += `(DATE(1900,1,0)+${m[0]}`;
      ends.push(deep++);
      i += m[0].length - 1;
      continue;
    }
    out += c;
    if (c === "(") deep++;
    if (c === ")" && --deep === ends[ends.length - 1]) {
      ends.pop();
      out += ")";
    }
  }
  return out;
}
// And one that gives back a cell of those it's given, as a lookup does, gives its days alone: a date, where one of the
// columns it names holds that date.
const GIVERS =
  "INDEX|VLOOKUP|HLOOKUP|XLOOKUP|LOOKUP|MIN|MAX|MINIFS|MAXIFS|LARGE|SMALL|MODE|MEDIAN|FILTER|SORT|SORTBY|SORTN|UNIQUE|" +
  "TAKE|DROP|CHOOSE|CHOOSEROWS|CHOOSECOLS|TRANSPOSE|VSTACK|HSTACK|TOCOL|TOROW|FLATTEN|ARRAYFORMULA|ARRAY_CONSTRAIN|" +
  "IF|IFS|IFERROR|IFNA|SWITCH|LET";
const GIVES_A_CELL = new RegExp(`^=\\s*(?:(?:${GIVERS})\\s*\\(|[^"(]*$)`, "i");

const DAY = 86_400_000;
const utc = (s: string) => new Date(`${s}${s.includes("T") ? "" : "T00:00:00"}Z`);
const withSeconds = (s: string) => (/(?:^|T)\d\d:\d\d$/.test(s) ? `${s}:00` : s);
const ERRORS = /^#(N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!)$/;
// What a cell is to the engine.
function given(c: Cell | null | undefined): unknown {
  const v = valueOf(c);
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((p) => p.name).join(", ");
  if ("number" in v) return v.number;
  if ("markdown" in v) return plainMarkdown(v.markdown);
  if ("date" in v) return utc(v.date);
  if ("dateTime" in v) return utc(withSeconds(v.dateTime));
  if ("time" in v) return (utc(`1970-01-01T${withSeconds(v.time)}`).getTime() / DAY) % 1;
  if ("error" in v) return { type: "Error", value: ERRORS.test(v.error) ? v.error : "#VALUE!" };
  return v.name;
}
// Without a value that a file may have and a Date doesn't.
const toEngine = (c: Cell | null | undefined): unknown => {
  const v = given(c);
  return v instanceof Date && Number.isNaN(v.getTime()) ? null : (v ?? null);
};

const keyOf = (tab: string, y: number, x: number) => `${tab} ${y} ${x}`;

export class Calc {
  #b: Workbook;
  #engine: Engine;
  #sheets = new Map<string, SheetOf>();
  // The dates in a column, by "tab column", as the engine has them after its last run.
  #dates = new Map<string, Set<number>>();
  // The names of the engine's sheets, by their tabs' ids.
  #names = new Map<string, string>();
  // For each formula that fills other cells, those cells.
  #fills = new Map<string, [y: number, x: number][]>();
  // The formulas that can't be read, "=SUM(": the engine has an error in their place.
  #unread = new Set<string>();
  /** Whether a formula goes by the clock. */
  clock = false;

  constructor(engine: Engine, book: Book) {
    this.#engine = engine;
    this.#b = new engine({ maxEvalTimeMs: LIMIT, cycleDetection: "runtime", enableChangelog: false });
    register(this.#b, engine.patterns, zoneOf(book.shape));
    for (const t of book.shape.tabs) {
      // The engine starts with a "Sheet1", which can't be taken out: a tab of that name, in any letters, is it.
      const name = /^sheet1$/i.test(t.name) ? "Sheet1" : t.name;
      this.#names.set(t.id, name);
      this.#b.addSheet(name);
    }
  }
  free(): void {
    for (const sheet of this.#sheets.values()) sheet.free();
    this.#b.free();
  }
  #sheet(tab: string): SheetOf {
    let sheet = this.#sheets.get(tab);
    if (!sheet) this.#sheets.set(tab, (sheet = this.#b.sheet(this.#names.get(tab)!)));
    return sheet;
  }

  /** Every cell, for the first time. `sure`: those to say whatever they come to. */
  load(book: Book, sure: readonly Place[] = []): Came {
    const look: Place[] = [];
    const stay: Place[] = []; // formulas that are in as their values
    const stays = new Set<string>();
    for (const t of book.shape.tabs) {
      const [rows, name] = [rowsIn(book, t.id), this.#names.get(t.id)!];
      const formulas: [y: number, x: number, f: Formula][] = [];
      const values = rows.map((r, y) =>
        t.columns.map((c, x) => {
          const cell = cellOf(r, c.id);
          if (cell === undefined || isSpill(cell)) return null;
          if (!isFormula(cell)) return toEngine(cell);
          if (this.#stays(cell)) {
            stay.push({ tab: t.id, y, x });
            stays.add(keyOf(t.id, y, x));
            return toEngine(cell);
          }
          formulas.push([y, x, cell]);
          return null;
        }),
      );
      for (let y = 0; y < values.length; y += 5000) this.#b.setValues(name, y + 1, 1, values.slice(y, y + 5000));
      for (const [y, x, f] of formulas) {
        this.#formula({ tab: t.id, y, x }, addressed(f.formula, t.id, book, OPEN));
        look.push({ tab: t.id, y, x });
      }
    }
    // What fills from a formula that stays, stays.
    for (const t of book.shape.tabs)
      rowsIn(book, t.id).forEach((r, y) =>
        t.columns.forEach((c, x) => {
          const cell = cellOf(r, c.id);
          if (!isSpill(cell)) return;
          const from = this.#from(book, t.id, cell.spill);
          if (from && stays.has(keyOf(t.id, ...from)))
            this.#b.setValue(this.#names.get(t.id)!, y + 1, x + 1, toEngine(cell));
          else look.push({ tab: t.id, y, x });
        }),
      );
    this.#run();
    const out = new Out(book, sure);
    for (const at of look) this.#look(book, at, out);
    for (const at of stay) this.#stayed(book, at, out);
    return out.came;
  }
  /** Some cells, as they are in `book` now, with its rows and columns where they were. */
  set(book: Book, cells: readonly Place[], sure: readonly Place[] = []): Came {
    const look: Place[] = [...sure];
    const stay: Place[] = [];
    for (const at of cells) {
      const { tab, y, x } = at;
      const [cell, name] = [cellAt(book, at), this.#names.get(tab)];
      if (name === undefined) continue;
      // What it filled is looked at again: that isn't among what the engine says changed.
      for (const [fy, fx] of this.#fills.get(keyOf(tab, y, x)) ?? []) look.push({ tab, y: fy, x: fx });
      this.#fills.delete(keyOf(tab, y, x));
      this.#unread.delete(keyOf(tab, y, x));
      if (isFormula(cell) && !this.#stays(cell)) {
        this.#formula(at, addressed(cell.formula, tab, book, OPEN));
        look.push(at);
      } else {
        if (isFormula(cell)) stay.push(at);
        this.#b.setValue(name, y + 1, x + 1, isSpill(cell) ? null : toEngine(cell));
      }
    }
    const ids = new Map([...this.#names].map(([id, name]) => [name, id]));
    for (const r of this.#run()) {
      const tab = ids.get(r.sheet);
      if (tab === undefined) continue;
      for (let y = r.startRow - 1; y < r.endRow; y++)
        for (let x = r.startColumn - 1; x < r.endColumn; x++) look.push({ tab, y, x });
    }
    const out = new Out(book, sure);
    for (const at of look) this.#look(book, at, out);
    for (const at of stay) this.#stayed(book, at, out);
    return out.came;
  }

  #formula({ tab, y, x }: Place, formula: string): void {
    const sheet = this.#names.get(tab)!;
    if (functionsIn(formula).some((f) => CLOCKS.includes(f))) this.clock = true;
    try {
      this.#b.setFormula(sheet, y + 1, x + 1, withDates(formula));
    } catch {
      this.#b.setValue(sheet, y + 1, x + 1, { type: "Error", value: "#VALUE!" });
      this.#unread.add(keyOf(tab, y, x));
    }
  }
  #lacks(f: Formula): boolean {
    return functionsIn(f.formula).some((name) => !knows(this.#engine, name));
  }
  // Whether a formula is in as the value it has.
  #stays(f: Formula): boolean {
    const { value } = f;
    if (value == null || (typeof value === "object" && "error" in value && value.error === "#NAME?")) return false;
    return functionsIn(f.formula).some((name) => RANDOM.includes(name)) || this.#lacks(f);
  }
  // One that's in as its value says so where nothing here knows what it uses.
  #stayed(book: Book, at: Place, out: Out): void {
    const cell = cellAt(book, at);
    if (!isFormula(cell)) return;
    const { kept: _, ...rest } = cell;
    out.say(at, this.#lacks(cell) ? { ...cell, kept: true } : rest);
  }
  #run() {
    this.#dates.clear();
    try {
      return this.#b.evaluateAllWithDelta({ maxDeltaRecords: 200_000 }).changed;
    } catch (e) {
      throw new TooSlow(String((e as Error)?.message ?? e));
    }
  }
  // The place that a filled cell's formula is at.
  #from(book: Book, tab: string, spill: string): [y: number, x: number] | null {
    const at = isKept(spill) ? addressed(`=${spill}`, tab, book).slice(1) : spill;
    const m = /^([A-Z]+)(\d+)$/.exec(at);
    return m ? [Number(m[2]) - 1, columnAt(m[1])] : null;
  }
  // What a cell comes to now.
  #look(book: Book, at: Place, out: Out): void {
    if (out.has(at)) return;
    const { tab, y, x } = at;
    const [had, key] = [cellAt(book, at), keyOf(tab, y, x)];
    if (had != null && !isFormula(had) && !isSpill(had)) return;
    const { cell } = this.#b.inspectCell({ sheet: this.#names.get(tab)!, row: y + 1, column: x + 1 });
    if (isFormula(had)) {
      const { kept: _, ...rest } = had;
      if (this.#unread.has(key)) return out.say(at, { ...rest, value: { error: "#ERROR!" } });
      if (cell.formula == null) return this.#stayed(book, at, out); // in as its value
      const value = this.#value(book, at, cell.value, had.formula);
      const was = this.#fills.get(key) ?? [];
      const fills: [number, number][] = [];
      if (cell.spill?.role === "anchor") {
        const { startRow, endRow, startColumn, endColumn } = cell.spill.extent;
        for (let fy = startRow - 1; fy < endRow; fy++)
          for (let fx = startColumn - 1; fx < endColumn; fx++) if (fy !== y || fx !== x) fills.push([fy, fx]);
      }
      if (fills.length) this.#fills.set(key, fills);
      else this.#fills.delete(key);
      out.say(at, { ...rest, value });
      for (const [fy, fx] of [...fills, ...was]) this.#look(book, { tab, y: fy, x: fx }, out);
      return;
    }
    if (cell.spill?.role !== "member") return out.say(at, null);
    const { row, column } = cell.spill.anchor;
    const from = cellAt(book, { tab, y: row - 1, x: column - 1 });
    const id = (list: readonly { id: string }[], n: number) => list[n - 1]?.id ?? `#${n}`;
    // A cell that's blank there shows as one here.
    const value = this.#value(book, at, cell.value, isFormula(from) ? from.formula : "");
    const spill = `«${id(tabIn(book, tab)!.columns, column)}.${id(rowsIn(book, tab), row)}»`;
    out.say(at, value === null ? null : { spill, value });
  }
  // Whether what a formula gives is one of the dates in the columns it names.
  #isDate(book: Book, tab: string, formula: string, n: number): boolean {
    if (n < 1 || n > 2_958_465 || !GIVES_A_CELL.test(formula)) return false;
    const tabCalled = (name: string) => book.shape.tabs.find((t) => t.name.toLowerCase() === name.toLowerCase());
    return refsIn(addressed(formula, tab, book)).some(({ tab: name, area }) => {
      const t = name === null ? tabIn(book, tab) : tabCalled(name);
      if (!t) return false;
      const right = Math.min(area.right, t.columns.length - 1, COLUMNS_MAX);
      for (let x = area.left; x <= right; x++) if (this.#datesIn(book, t, x).has(n)) return true;
      return false;
    });
  }
  #datesIn(book: Book, t: Tab, x: number): Set<number> {
    const key = `${t.id} ${x}`;
    let dates = this.#dates.get(key);
    if (!dates) {
      this.#dates.set(key, (dates = new Set()));
      const last = rowsIn(book, t.id).length;
      const cells = last ? this.#sheet(t.id).readRange(1, x + 1, last, x + 1) : [];
      for (const [v] of cells) if (v instanceof Date) dates.add(serialOf(Math.round(v.getTime() / 1000) * 1000));
    }
    return dates;
  }
  // `formula`: the one that gives it, as it's kept.
  #value(book: Book, { tab, y, x }: Place, inspected: unknown, formula: string): Value | null {
    if (inspected && typeof inspected === "object" && "code" in inspected) return { error: String(inspected.code) };
    let v = this.#sheet(tab).getValue(y + 1, x + 1);
    if (v == null) return null;
    if (typeof v === "number" && this.#isDate(book, tab, formula, v)) v = new Date((v - 25_569) * DAY);
    if (typeof v === "number") return Number.isFinite(v) ? v : { error: "#NUM!" };
    if (typeof v === "boolean") return v;
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) return { error: "#NUM!" };
      const s = new Date(Math.round(v.getTime() / 1000) * 1000).toISOString().slice(0, 19);
      if (!/^\d{4}-/.test(s)) return { error: "#NUM!" };
      return s.endsWith("T00:00:00") ? { date: s.slice(0, 10) } : { dateTime: s };
    }
    const s = String(v);
    // A time alone comes as words, where what the engine holds is none.
    if (/^\d\d:\d\d:\d\d/.test(s) && typeof inspected !== "string") return { time: s.slice(0, 8) };
    return s ? s.slice(0, TEXT_MAX) : null;
  }
}
const cellAt = (book: Book, { tab, y, x }: Place): Cell | undefined => {
  const column = tabIn(book, tab)?.columns[x];
  return column && cellOf(rowsIn(book, tab)[y], column.id);
};

// What's come of the cells that were looked at.
class Out {
  #book: Book;
  #sure: ReadonlySet<string>;
  #seen = new Set<string>();
  #cells: CellAt[] = [];
  #needs = new Map<string, { rows: number; columns: number }>();
  constructor(book: Book, sure: readonly Place[]) {
    this.#book = book;
    this.#sure = new Set(sure.map(({ tab, y, x }) => keyOf(tab, y, x)));
  }
  has({ tab, y, x }: Place): boolean {
    return this.#seen.has(keyOf(tab, y, x));
  }
  say(at: Place, cell: Cell | null): void {
    const { tab, y, x } = at;
    const key = keyOf(tab, y, x);
    this.#seen.add(key);
    const [row, column] = [rowsIn(this.#book, tab)[y], tabIn(this.#book, tab)!.columns[x]];
    if (!row || !column) {
      if (!cell) return;
      const { rows, columns } = this.#needs.get(tab) ?? { rows: 0, columns: 0 };
      this.#needs.set(tab, { rows: Math.max(rows, y + 1), columns: Math.max(columns, x + 1) });
    } else if (this.#sure.has(key) || !same(cellAt(this.#book, at) ?? null, cell))
      this.#cells.push([tab, row.id, column.id, cell]);
  }
  get came(): Came {
    return { cells: this.#cells, needs: [...this.#needs].map(([tab, need]) => ({ tab, ...need })) };
  }
}
/** Whether any of a sheet's cells is a formula. */
export const hasFormulas = (book: Book): boolean =>
  book.shape.tabs.some((t) => rowsIn(book, t.id).some((r) => Object.values(r.cells).some(isFormula)));
