// A sheet while it's edited: its rows as a workbook, the edits made in it, and what its formulas come to (calculator.ts).
//
// Values come a little after what they come of. Those of a change that's made here are saved with it, and aren't a step to
// undo, and so are those that come of two people's changes together. Those that come of anything else (what somebody else
// changed, the clock, or a sheet that says something else as it's opened) are shown, and saved once something is changed
// here: nobody's sheet changes because it was looked at.

import { Live, Refused } from "../live.js";
import type { Of } from "../live.js";
import type { Worked } from "../../calc/keeper.js";
import { applied, changesIn, difference, GONE, isGone, isObj, merged, only, own, put } from "../../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../../rows.js";
import { bookOf, pathOf, patchOf, rowsIn, SHAPE, tabIn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import { COLUMNS_MAX, isFormula, isSpill, newId, ROWS_MAX, valueOf } from "../../workbook/cells.js";
import { applyEdits, EditError } from "../../workbook/edits.js";
import type { Done, Edit } from "../../workbook/edits.js";
import { mendedRows } from "../../workbook/mend.js";
import { hasRange } from "../../workbook/refs.js";
import { valued } from "../../workbook/values.js";
import type { CellAt } from "../../workbook/values.js";
import { Calculator } from "./calculator.js";
import type { Port } from "./calculator.js";
import type { Engine } from "../../messages.js";

const ROW = 256 * 1024; // bytes
const TURNS = 3;

export interface OfSheet extends Of {
  /** `first` and `more` as messages.ts has them. */
  send(n: number, patch: RowChanges, first?: RowChanges, more?: boolean): void;
  /** `undo`: whoever reads it may want to undo what was done last. */
  say(message: string, undo?: boolean): void;
  engine(): Promise<Engine>;
  worker(script: string): Port;
}

const hasFormula = (cells: unknown): boolean => isObj(cells) && Object.values(cells).some(isFormula);
const formulaIn = (patch: RowChanges): boolean =>
  Object.values(patch).some((change) => {
    const row = change && ("set" in change ? change.set : change.put);
    return isObj(row) && hasFormula(row.cells);
  });
const cellsIn = (change: RowChange | undefined): Row | undefined =>
  change && "set" in change && isObj(change.set.cells) ? change.set.cells : undefined;
// The page lets nothing fill a cell that somebody typed in. So where that's undone, the cell is emptied first.
function emptied(patch: RowChanges, was: Rows): RowChanges | undefined {
  const out: Record<string, RowChange> = {};
  for (const [path, change] of Object.entries(patch)) {
    const [had, cells] = [was.get(path), cellsIn(change)];
    if (!cells || !isObj(had) || !isObj(had.cells)) continue;
    for (const [column, cell] of Object.entries(cells)) {
      const before = own(had.cells, column);
      if (!isSpill(cell) || before == null || isSpill(before)) continue;
      out[path] ??= { set: { cells: {} } };
      put(cellsIn(out[path])!, column, GONE);
    }
  }
  return Object.keys(out).length ? out : undefined;
}
// Each of those is put there whole then, and not just what's other than it was.
function filled(patch: RowChanges, first: RowChanges, now: Rows): RowChanges {
  const out: Record<string, RowChange> = { ...patch };
  for (const [path, change] of Object.entries(first)) {
    const [has, to] = [now.get(path), out[path]];
    if (!to || !("set" in to) || !isObj(has) || !isObj(has.cells)) continue;
    const cells: Row = { ...cellsIn(to) };
    for (const column of Object.keys(cellsIn(change)!)) {
      const cell = own(has.cells, column);
      // In the order that one's written in.
      put(cells, column, isSpill(cell) ? Object.assign({ spill: cell.spill }, cell) : cell);
    }
    out[path] = { ...to, set: { ...to.set, cells } };
  }
  return out;
}
// What undoes a change, with each cell as it was then: what its formula has come to since isn't part of it.
function wholeCells(rows: Rows, patch: RowChanges): RowChanges {
  const out: Record<string, RowChange> = { ...patch };
  for (const [path, change] of Object.entries(patch)) {
    const [now, cells] = [rows.get(path), cellsIn(change)];
    if (!cells || !change || !("set" in change) || !isObj(now)) continue;
    const [has, then] = [now.cells, change.over?.cells].map((all) => (isObj(all) ? all : {}));
    const back: Row = {};
    for (const [column, cell] of Object.entries(cells)) {
      const [is, was] = [own(has, column), own(then, column)];
      if (!isObj(cell) || isGone(cell)) put(back, column, cell);
      else {
        const whole = isObj(was) ? merged(was, cell) : cell;
        put(back, column, isObj(is) ? difference(is, whole) : whole);
      }
    }
    out[path] = { ...change, set: { ...change.set, cells: back } };
  }
  return out;
}
const at = (path: string, column: string): string => `${path}\n${column}`;
// The cells that somebody writes with these edits, or with one that's undone.
function writtenIn(edits: readonly Edit[]): Set<string> {
  const out = new Set<string>();
  for (const edit of edits) {
    if (edit.kind === "writeCells") for (const [row, column] of edit.cells) out.add(at(pathOf(edit.tab, row), column));
    if (edit.kind !== "moveCells") continue;
    for (const { tab, rows, columns } of [edit.from, edit.to])
      for (const row of rows) for (const column of columns) out.add(at(pathOf(tab, row), column));
  }
  return out;
}
function backIn(patch: RowChanges): Set<string> {
  const out = new Set<string>();
  for (const [path, change] of Object.entries(patch)) {
    const when = change && "set" in change && change.when;
    for (const column of Object.keys(cellsIn(change) ?? {}))
      if (!when || !Object.hasOwn(when, column)) out.add(at(path, column));
  }
  return out;
}
// The others in a patch that have a formula, or that one fills: what that names is somewhere else, or gone.
function followed(patch: RowChanges, rows: Rows, typed: ReadonlySet<string>): RowChanges {
  const out: Record<string, RowChange> = { ...patch };
  for (const [path, change] of Object.entries(patch)) {
    const [row, cells] = [rows.get(path), cellsIn(change)];
    if (!cells || !isObj(row) || !isObj(row.cells)) continue;
    const when: Record<string, string> = {};
    for (const [column, cell] of Object.entries(cells)) {
      const had = own(row.cells, column);
      if (!isObj(cell) || typed.has(at(path, column))) continue;
      if (isFormula(had) && !isGone(cell)) put(when, column, had.formula);
      else if (isSpill(had)) put(when, column, "");
    }
    if (Object.keys(when).length) out[path] = { ...change!, when } as RowChange;
  }
  return out;
}
// Whether a change is more than what formulas came to.
const isMore = (patch: RowChanges): boolean =>
  Object.values(patch).some((change) => {
    const cells = cellsIn(change);
    if (!cells || Object.keys((change as { set: Row }).set).length > 1) return true;
    return Object.values(cells).some(
      (cell) => !isObj(cell) || Object.keys(cell).some((key) => !["value", "kept", "spill"].includes(key)),
    );
  });
const bytes = (v: unknown): number => new TextEncoder().encode(JSON.stringify(v)).length;

export class Store extends Live<OfSheet> {
  #book!: Book;
  #shown: Rows = new Map(); // the rows that it's made of
  #live: Rows = this.#shown; // and those that they're made of, without what's only shown
  // What formulas come to that isn't saved, by cell.
  #worked = new Map<string, CellAt>();
  #news = false;
  #calculator: Calculator;
  // What formulas come to is going to the page, which the calculator has: whether more goes with it.
  #fixing: { more: boolean } | null = null;
  #n = 0;
  #waits = false; // the page does, for more
  // Something was changed here that isn't calculated yet.
  #owes = false;
  #late = false; // or that waits for a calculator that couldn't be loaded
  #made = false; // and the last of it wasn't undone
  #turns = 0; // values that were saved as others' came
  #went = 0; // the last of ours that the app had then
  // The rows that were made for what a formula fills.
  #spare = new Set<string>();
  constructor(of: OfSheet) {
    super(of);
    this.#calculator = new Calculator({
      engine: () => of.engine(),
      worker: (script) => of.worker(script),
      rows: () => {
        void this.book;
        return this.#shown;
      },
      worked: (w, last) => this.#answer(w, last),
      turned: () => {
        if (this.stuck) {
          this.#late ||= this.#owes;
          this.#settled();
        } else if (this.#late) [this.#owes, this.#late] = [true, false];
        of.changed(); // to say so, for as long as it's so: `stuck`
      },
    });
  }
  /** As it's shown. */
  get book(): Book {
    if (this.#live !== this.rows || this.#news) {
      const live = bookOf(this.rows, this.#live);
      const over = this.#worked.size ? valued(this.rows, this.#worked.values()) : {};
      const rows = Object.keys(over).length ? applied(this.rows, over) : this.rows;
      this.#book = rows === this.rows ? live : bookOf(rows, this.#shown.size ? this.#shown : this.rows);
      [this.#live, this.#shown, this.#news] = [this.rows, rows, false];
    }
    return this.#book;
  }
  /** Whether formulas keep what they have: there's nothing here to calculate them with. */
  get stuck(): boolean {
    return this.#calculator.failed;
  }

  /* ---------- changes ---------- */

  override start(rows: Rows): void {
    this.#worked.clear();
    this.#spare.clear();
    this.#owes = this.#late = this.#waits = this.#made = false;
    this.#news = true;
    super.start(rows);
    const { rows: tabs } = this.book;
    this.#calculator.start(
      rows,
      [...tabs.values()].some((list) => list.some((r) => hasFormula(r.cells))),
    );
  }
  /** Makes edits: all of them, as one to undo, or none. -> what came of them, or null when it can't be. */
  make(edits: readonly Edit[]): Done | null {
    const was = this.book;
    let done: Done;
    try {
      done = applyEdits(was, edits);
    } catch (e) {
      if (!(e instanceof EditError)) throw e;
      this.of.say(e.message);
      return null;
    }
    const patch = followed(patchOf(was, done.book), this.rows, writtenIn(edits));
    if (this.stuck && newFormula(patch)) {
      this.#calculator.hear({}, false); // which has it tried again, if that's a while ago
      this.of.say("What calculates formulas couldn't be loaded, so there can't be new ones yet.");
      return null;
    }
    if (!Object.keys(patch).length) return done;
    this.#keep();
    if (!this.edit(patch)) return null;
    this.#made = true;
    for (const said of done.said) this.of.say(said, true);
    return done;
  }
  override undo(): string[] {
    if (this.undoes) this.#keep();
    this.#made = false;
    return super.undo();
  }
  override redo(): string[] {
    if (this.redoes) this.#keep();
    this.#made = false;
    return super.redo();
  }
  override take(patch: RowChanges, n: number, both?: number): void {
    const was = this.rows;
    super.take(patch, n);
    const change = changesIn(was, this.rows);
    if (!Object.keys(change).length) return;
    const comes = this.#calculator.hear(change, formulaIn(change));
    // What formulas come to with two people's changes is saved by whoever puts those together. For values alone only some
    // times: with those that go by the clock, two editors would go on for ever. While ours don't get out, nobody answers them.
    if (isMore(change)) this.#turns = 0;
    if (!comes || this.#owes || (both === undefined && !this.sends)) return;
    if (both !== this.#went) this.#turns++;
    this.#went = both ?? this.#went;
    if (this.#turns > TURNS) return;
    this.#owes = true;
    this.#made = false;
  }
  // A range that comes back is from one row to another as they were then: somebody else may have moved one since.
  protected override wants(patch: RowChanges): boolean {
    return hasRange(patch);
  }
  protected override fit(rows: Rows, patch: RowChanges, back: boolean, had?: Rows): RowChanges {
    let out = back ? this.#typedIn(rows, wholeCells(rows, patch)) : patch;
    let now: Rows = applied(rows, out);
    const right = had ? mendedRows(now, [rows, had], [rows, had], true) : now;
    if (right !== now) [out, now] = [followed(changesIn(rows, right), rows, backIn(out)), right];
    if (now.size > rows.size && now.size - 1 > ROWS_MAX)
      throw new Refused(`A sheet holds up to ${ROWS_MAX.toLocaleString("en")} rows.`);
    const fuller = (change: RowChange) => change && !("set" in change && !change.set.cells);
    for (const [path, change] of Object.entries(out))
      if (fuller(change) && path !== SHAPE && bytes(now.get(path)) > ROW)
        throw new Refused("That's more than one row holds.");
    return out;
  }
  // The page puts theirs together with what's on its way there once it has that. Until then a range may be the wrong way
  // round here, and somebody may go on from it.
  protected override mend(was: Rows): RowChanges {
    const right = this.sends ? mendedRows(this.rows, [was, this.page], [was, this.page]) : this.rows;
    return right === this.rows ? {} : followed(changesIn(this.rows, right), this.rows, new Set());
  }
  // A row that was made for a formula, and that somebody typed in since, stays when that's undone.
  #typedIn(rows: Rows, patch: RowChanges): RowChanges {
    if (!this.#spare.size) return patch;
    const typed = (path: string): boolean => {
      const row = rows.get(path);
      return isObj(row) && isObj(row.cells) && Object.values(row.cells).some((cell) => !isSpill(cell));
    };
    return only(patch, (path) => patch[path] !== null || !this.#spare.has(path) || !typed(path));
  }
  protected override send(n: number, patch: RowChanges, was: Rows): void {
    this.#n = n;
    if (!this.#fixing) {
      this.#turns = 0;
      this.#owes = this.#calculator.hear(patch, formulaIn(patch));
      this.#late ||= this.stuck;
    }
    this.#waits = this.#fixing?.more ?? this.#owes;
    const first = emptied(patch, was);
    this.of.send(n, first ? filled(patch, first, this.rows) : patch, first, this.#waits);
  }

  /* ---------- what formulas come to ---------- */

  // What was only shown is saved, without a step to undo. `more`: something else goes to the page with it.
  #keep(more = true): void {
    if (!this.#worked.size) return;
    // As one that's made already, of the last one.
    void this.book;
    const values = valued(this.rows, this.#worked.values());
    this.#worked.clear();
    this.#news = true;
    this.#fixing = { more };
    this.fix(values);
    this.#fixing = null;
  }
  #answer(w: Worked, last: boolean): void {
    for (const cell of w.cells) this.#worked.set(cell.slice(0, 3).join("/"), cell);
    this.#news ||= w.cells.length > 0;
    if (this.#owes) {
      const room = this.#room(w);
      this.#keep(!last || room.length > 0);
      if (room.length) {
        // The calculator hasn't heard of these.
        const was = this.book;
        const patch = followed(patchOf(was, applyEdits(was, room).book), this.rows, new Set());
        for (const [path, change] of Object.entries(patch)) if (change && "put" in change) this.#spare.add(path);
        if (this.#made) this.along(patch);
        else this.fix(patch);
      } else if (last) this.#settled();
    }
    if (w.slow) this.of.say("That takes too long to calculate, so formulas have the values they had.", true);
    if (w.cells.length || w.needs.length) this.of.changed();
  }
  // Everything that was changed here is calculated: that's all of it, for the page.
  #settled(): void {
    if (this.#waits) this.of.send(this.#n, {});
    this.#owes = this.#waits = false;
  }
  // More rows and columns, for a formula that fills more than there are, as long as there may be more.
  #room({ needs }: Worked): Edit[] {
    const book = this.book;
    let have = 0;
    for (const list of book.rows.values()) have += list.length;
    const edits: Edit[] = [];
    for (const { tab, rows, columns } of needs) {
      const [on, list] = [tabIn(book, tab), rowsIn(book, tab)];
      if (!on) continue;
      const down = Math.min(rows - list.length, ROWS_MAX - have);
      const right = Math.min(columns, COLUMNS_MAX) - on.columns.length;
      const fresh = (n: number, prefix: string) => Array.from({ length: n }, () => ({ id: newId(prefix) }));
      if (down > 0) edits.push({ kind: "insertRows", tab, after: list.at(-1)?.id ?? null, rows: fresh(down, "r") });
      if (right > 0)
        edits.push({ kind: "insertColumns", tab, after: on.columns.at(-1)!.id, columns: fresh(right, "c") });
      have += Math.max(0, down);
    }
    return edits;
  }
}
// Whether somebody wrote a formula in it, that nothing has calculated.
const newFormula = (patch: RowChanges): boolean =>
  Object.values(patch).some((change) => {
    const row = change && ("set" in change ? change.set : change.put);
    const cells = isObj(row) && isObj(row.cells) ? Object.values(row.cells) : [];
    return cells.some((cell) => isFormula(cell) && valueOf(cell) === null);
  });
