// What someone does in a sheet, as edits (../../workbook/edits.ts): words typed, a block pasted, cells filled down, rows and
// columns put in, moved and taken out. Cells are named here by where they're shown: a line of the grid and a column, both
// from 0. A line or a column past the last is made on the way. Of a merged cell, only the first place has a cell.

import { msFrom } from "../../../sheet-values.js";
import { same } from "../../rows.js";
import { rowsIn, tabIn } from "../../workbook/book.js";
import type { Book } from "../../workbook/book.js";
import {
  cellOf,
  COLUMNS_MAX,
  frozenOf,
  inPlaceOf,
  isFormula,
  isHead,
  isSpill,
  meet,
  newId,
  typeOf,
  valueOf,
} from "../../workbook/cells.js";
import type { Area, Cell, Column, Formula, NewColumn, SheetRow, Tab, Value } from "../../workbook/cells.js";
import { sortable, sortedBy } from "../../workbook/edits.js";
import type { CellAt, Edit } from "../../workbook/edits.js";
import { chartOf, placeBeside } from "../../workbook/guess.js";
import { addressed, areaIn, hasIds, indexOf, isKept, kept, rangeAt, shifted } from "../../workbook/refs.js";
import { LOOKS } from "../../workbook/style.js";
import type { Look } from "../../workbook/style.js";
import { Room } from "../../workbook/tidy.js";
import { Typed } from "../../workbook/typed.js";
import type { Grid } from "./grid.js";
import type { Store } from "./store.js";

/** What goes in a cell: words as they're typed (`marks`: Markdown's are in them), or a cell that's made (null clears it). */
export type Put = { line: number; x: number } & ({ text: string; marks?: boolean } | { cell: Cell | null });
/** What's copied here: its cells, and where they were in the sheet as it was then. Pasted, they go by where they are now. */
export interface Copied {
  /** It's on the clipboard with the words, so that what comes from there is known to be this. */
  id: string;
  cells: (Cell | null)[][];
  book: Book;
  tab: string;
  rows: (string | null)[]; // null: a blank one past the last
  columns: string[];
  /** It isn't copied but moved, once it's pasted. */
  cut: boolean;
}

export class Change {
  #store: Store;
  #grid: Grid;
  #tab: () => Tab;
  constructor(store: Store, grid: Grid, tab: () => Tab) {
    this.#store = store;
    this.#grid = grid;
    this.#tab = tab;
  }
  get #rows(): readonly SheetRow[] {
    return rowsIn(this.#store.book, this.#tab().id);
  }
  // Which row a line is, for one past the last too.
  #y(line: number): number {
    const { lines } = this.#grid.view;
    return lines[line]?.y ?? this.#rows.length + (line - lines.length);
  }
  // The rows of some lines and the columns there are, and the edits that make those that aren't there yet.
  #room(line: number, x: number): { edits: Edit[]; row: (line: number) => string; columns: NewColumn[] } {
    const t = this.#tab();
    const rows = this.#rows;
    const { lines } = this.#grid.view;
    const fresh = (n: number, prefix: string) => Array.from({ length: Math.max(0, n) }, () => ({ id: newId(prefix) }));
    const down = fresh(this.#y(line) + 1 - rows.length, "r");
    const across = fresh(Math.min(x + 1, COLUMNS_MAX) - t.columns.length, "c");
    const edits: Edit[] = [];
    if (down.length) edits.push({ kind: "insertRows", tab: t.id, after: rows.at(-1)?.id ?? null, rows: down });
    if (across.length) edits.push({ kind: "insertColumns", tab: t.id, after: t.columns.at(-1)!.id, columns: across });
    return {
      edits,
      row: (l) => lines[l]?.row?.id ?? down[this.#y(l) - rows.length].id,
      columns: [...t.columns, ...across],
    };
  }
  // The line that has a place's cell: of a merged one, its row may be out of sight.
  #home(line: number, x: number): { row: SheetRow | null; x: number } {
    const home = this.#grid.home(line, x);
    return { row: home.line?.row ?? null, x: home.x };
  }

  /** Words, or cells, where they go: all as one edit. `over`: a merged cell comes apart for what's put under it. */
  put(all: readonly Put[], over = false): boolean {
    const t = this.#tab();
    const { lines } = this.#grid.view;
    // No row or column is made to have nothing in it.
    const isThere = (p: Put) => !!lines[p.line]?.row && p.x < t.columns.length;
    const puts = all.filter((p) => ("text" in p ? p.text !== "" : p.cell !== null) || isThere(p));
    if (!puts.length) return false;
    const { edits, row, columns } = this.#room(Math.max(...puts.map((p) => p.line)), Math.max(...puts.map((p) => p.x)));
    const places = puts.flatMap((p) => {
      const covered = this.#grid.covered(p.line, p.x);
      if (covered && over) return [{ p, was: this.#grid.view.lines[p.line].row, x: p.x }];
      return covered ? [] : [{ p, was: this.#home(p.line, p.x).row, x: p.x }];
    });
    const words = new Typed(
      this.#store.book,
      t.id,
      places.flatMap(({ was }) => (was ? [was.id] : [])),
    );
    const cells: CellAt[] = [];
    for (const { p, was, x } of places) {
      const col = columns[x] as Column | undefined;
      if (!col) continue;
      const made = "text" in p ? inPlaceOf(words.words(p.text, col, isHead(was)), cellOf(was, col.id)) : p.cell;
      const cell = "text" in p && p.marks && typeof made === "string" ? { markdown: made } : made;
      cells.push([was?.id ?? row(p.line), col.id, cell]);
    }
    edits.push(...words.formats(), { kind: "writeCells", tab: t.id, cells });
    return !!this.#store.make(edits);
  }
  // The places of an area that have a cell, a merged one's first.
  #places(a: Area): { line: number; x: number }[] {
    const out: { line: number; x: number }[] = [];
    const bottom = Math.min(a.bottom, this.#grid.view.lines.length - 1);
    for (let line = a.top; line <= bottom; line++)
      for (let x = a.left; x <= a.right; x++) if (!this.#grid.covered(line, x)) out.push({ line, x });
    return out;
  }
  clear(a: Area): void {
    const some = this.#places(a).filter(({ line, x }) => this.#grid.cellAt(line, x) != null);
    this.put(some.map((place) => ({ ...place, cell: null })));
  }
  /** Whether a cell is one to tick: a checkbox's, or one that says true or false. */
  ticks(line: number, x: number): boolean {
    const home = this.#grid.home(line, x);
    const cell = this.#grid.cellAt(line, x);
    if (!home.line?.row || isHead(home.line.row) || isFormula(cell) || isSpill(cell)) return false;
    return (
      typeof valueOf(cell) === "boolean" || (cell == null && typeOf(this.#grid.view.columns[home.x]) === "checkbox")
    );
  }
  /** The ticks of some cells: all on, or all off when they are on. */
  tick(a: Area): void {
    const some = this.#places(a).filter(({ line, x }) => this.ticks(line, x));
    const on = some.every(({ line, x }) => valueOf(this.#grid.cellAt(line, x)) === true);
    this.put(some.map((place) => ({ ...place, cell: !on })));
  }

  /* ---------- copying and filling ---------- */

  copy(a: Area, cut: boolean): Copied {
    const [grid, book, tab] = [this.#grid, this.#store.book, this.#tab()];
    const rows = grid.view.lines.slice(a.top, a.bottom + 1).map((l) => l.row?.id ?? null);
    const columns = tab.columns.slice(a.left, a.right + 1).map((c) => c.id);
    const [some, across] = [new Set(rows), new Set(columns)];
    // What a formula fills that's copied with it, it fills again.
    const isFilled = (spill: string): boolean => {
      const at = isKept(spill) ? areaIn(spill, tab.id, book)?.area : undefined;
      return !!at && some.has(rowsIn(book, tab.id)[at.top].id) && across.has(tab.columns[at.left].id);
    };
    // Of a merged cell, the row that has it may be out of sight, and then there's nothing here to move.
    let whole = !some.has(null);
    const cells = rows.map((row, i) =>
      columns.map((_, j) => {
        const [line, x] = [a.top + i, a.left + j];
        if (grid.covered(line, x)) return null;
        const c = grid.cellAt(line, x) ?? null;
        whole &&= c === null || grid.home(line, x).line?.row?.id === row;
        return !isSpill(c) ? c : isFilled(c.spill) ? null : c.value;
      }),
    );
    return { id: newId("copied-"), cells, book, tab: tab.id, rows, columns, cut: cut && whole };
  }
  /** Where that is among what's shown of its tab. */
  areaOf({ rows, columns }: Copied): Area | null {
    const { lines, columns: all } = this.#grid.view;
    const [some, across] = [new Set(rows), new Set(columns)];
    const [down, right] = [
      lines.flatMap((l, i) => (l.row && some.has(l.row.id) ? [i] : [])),
      all.flatMap((c, x) => (across.has(c.id) ? [x] : [])),
    ];
    if (!down.length || !right.length) return null;
    return { top: down[0], bottom: down.at(-1)!, left: right[0], right: right.at(-1)! };
  }
  /** Whether what's cut is there still, as it was then: what's been typed there since doesn't go along. */
  isCut(what: Copied): boolean {
    const { book } = this.#store;
    const t = tabIn(book, what.tab);
    if (!what.cut || !t) return false;
    const [rows, columns] = [rowsIn(book, t.id), indexOf(t.columns)];
    const at = indexOf(rows);
    const isSame = (now: Cell | null, then: Cell | null): boolean =>
      isFormula(then) ? isFormula(now) && now.formula === then.formula : isSpill(now) || same(now, then);
    return (
      what.columns.every((id) => columns.has(id)) &&
      what.rows.every((id, i) => {
        const row = rows[at.get(id!) ?? -1];
        return !!row && what.columns.every((c, j) => isSame(cellOf(row, c) ?? null, what.cells[i][j]));
      })
    );
  }
  /** A block at a corner; one cell goes in all that's selected. -> where it went, or null when it can't. */
  paste(what: Copied | readonly (readonly string[])[]): Area | null {
    const grid = this.#grid;
    const copied = "cells" in what ? what : null;
    const block = copied ? copied.cells : (what as readonly (readonly string[])[]);
    const [h, w] = [block.length, Math.max(0, ...block.map((r) => r.length))];
    if (!h || !w) return null;
    // A merged cell is one, however many it takes up.
    const { at, many } = grid;
    const a = many ? grid.area : { top: at.line, bottom: at.line, left: at.x, right: at.x };
    if (copied && this.isCut(copied)) return this.#move(copied, a);
    const { lines, columns } = grid.view;
    // As often as there's room for it in what's selected. Where that's all there is, rows that are blank still don't count,
    // and only a single line of it is meant for the rest.
    const times = (size: number, n: number, all: boolean) => (all && n > 1 ? 1 : size % n === 0 ? size / n : 1);
    const all = [a.top === 0 && a.bottom === lines.length - 1, a.left === 0 && a.right === columns.length - 1];
    const last = all[0] ? Math.max(1, lines.filter((l) => l.row).length) - 1 : a.bottom;
    const [down, across] = [times(last - a.top + 1, h, all[0]), times(a.right - a.left + 1, w, all[1])];
    const goes = copied && this.#again(copied);
    const puts: Put[] = [];
    for (let i = 0; i < h * down; i++)
      for (let j = 0; j < w * across; j++) {
        const [line, x] = [a.top + i, a.left + j];
        if (x >= COLUMNS_MAX) continue;
        const v = block[i % h][j % w];
        if (goes) puts.push({ line, x, cell: goes(i % h, j % w, line, x) });
        else puts.push({ line, x, text: (v as string | undefined) ?? "" });
      }
    if (!this.put(puts, h * w > 1)) return null;
    return { top: a.top, left: a.left, bottom: a.top + h * down - 1, right: a.left + w * across - 1 };
  }
  // What's cut goes where it's pasted, once.
  #move({ tab, rows, columns }: Copied, a: Area): Area | null {
    const to = { ...a, bottom: a.top + rows.length - 1, right: a.left + columns.length - 1 };
    const room = this.#room(to.bottom, to.right);
    const there = {
      tab: this.#tab().id,
      rows: rows.map((_, i) => room.row(a.top + i)),
      columns: room.columns.slice(to.left, to.right + 1).map((c) => c.id),
    };
    const from = { tab, rows: rows as string[], columns };
    return this.#store.make([...room.edits, { kind: "moveCells", from, to: there }]) && to;
  }
  // What a cell of what's copied is at another place.
  #again(copied: Copied): (i: number, j: number, line: number, x: number) => Cell | null {
    const { tab, rows, columns, cells } = copied;
    // From where it is now. When some of it is gone, from where it was.
    const isThere = (book: Book): boolean => {
      const t = tabIn(book, tab);
      const [down, across] = [indexOf(rowsIn(book, tab)), t && indexOf(t.columns)];
      return !!across && columns.every((id) => across.has(id)) && rows.every((id) => id === null || down.has(id));
    };
    const book = isThere(this.#store.book) ? this.#store.book : copied.book;
    const [down, across] = [indexOf(rowsIn(book, tab)), indexOf(tabIn(book, tab)!.columns)];
    return (i, j, line, x) => {
      const cell = cells[i][j];
      if (!isFormula(cell)) return cell;
      const from = { tab, book, y: down.get(rows[i]!)!, x: across.get(columns[j])! };
      return this.#formula(cell, from, this.#y(line), x);
    };
  }
  // A formula at another place: what it names without a $ is as far from there as it was from here.
  #formula(f: Formula, from: { tab: string; book: Book; y: number; x: number }, y: number, x: number): Formula {
    const tab = this.#tab().id;
    const said = shifted(addressed(f.formula, from.tab, from.book), y - from.y, x - from.x);
    const formula = kept(said, tab, this.#store.book);
    // It comes to what that does, if it's the same one.
    const isSame = formula === f.formula && (tab === from.tab || !hasIds(formula));
    return {
      formula,
      value: isSame ? f.value : null,
      ...(f.format ? { format: f.format } : {}),
      ...(isSame && f.kept ? { kept: true } : {}),
    };
  }
  /**
   * What's in `from` goes on through `to`, which holds it: numbers and dates that go up evenly go on so, formulas move, and
   * the rest is said again. `same`: nothing goes up.
   */
  fill(from: Area, to: Area, same = false): void {
    const { book } = this.#store;
    const [t, grid] = [this.#tab(), this.#grid];
    const down = to.bottom > from.bottom || to.top < from.top;
    const [first, last] = down ? [from.top, from.bottom] : [from.left, from.right];
    const [start, end] = down ? [to.top, to.bottom] : [to.left, to.right];
    const n = last - first + 1;
    const puts: Put[] = [];
    for (let k = down ? from.left : from.top; k <= (down ? from.right : from.bottom); k++) {
      const place = (i: number) => (down ? { line: i, x: k } : { line: k, x: i });
      const under = (i: number) => grid.covered(place(i).line, place(i).x);
      const line = Array.from({ length: n }, (_, i) => grid.cellAt(place(first + i).line, place(first + i).x));
      const step = same ? null : stepOf(line.map((c) => (c == null || isFormula(c) ? null : valueOf(c))));
      for (let i = start; i <= end; i++) {
        if (i >= first && i <= last) continue;
        const j = (((i - first) % n) + n) % n;
        if (under(first + j)) continue;
        const c = line[j];
        if (isFormula(c)) {
          const at = (n: number): [y: number, x: number] => [this.#y(place(n).line), place(n).x];
          const [y, x] = at(first + j);
          puts.push({ ...place(i), cell: this.#formula(c, { tab: t.id, book, y, x }, ...at(i)) });
        } else puts.push({ ...place(i), cell: step ? step(i - first) : isSpill(c) ? c.value : (c ?? null) });
      }
    }
    this.put(puts);
  }
  /** What an area begins with goes on through the rest of it: its lines that hold something, or the first of them. */
  fillRest(a: Area, down: boolean): void {
    const [first, last] = down ? [a.top, a.bottom] : [a.left, a.right];
    const [from, to] = down ? [a.left, a.right] : [a.top, a.bottom];
    const has = (i: number): boolean => {
      for (let k = from; k <= to; k++)
        if ((down ? this.#grid.cellAt(i, k) : this.#grid.cellAt(k, i)) != null) return true;
      return false;
    };
    let end = first;
    while (end < last && has(end + 1)) end++;
    if (end === last) end = first;
    this.fill(down ? { ...a, bottom: end } : { ...a, right: end }, a);
  }

  /* ---------- how cells look, and charts of them ---------- */

  // Whether whole rows are selected, and whether whole columns.
  #whole(a: Area): { rows: boolean; columns: boolean } {
    const { lines, columns } = this.#grid.view;
    return {
      rows: columns.length > 1 && a.left === 0 && a.right === columns.length - 1,
      columns: lines.length > 1 && a.top === 0 && a.bottom === lines.length - 1,
    };
  }
  /** Other colors. Whole columns have them for the rows that come too, as long as no filter leaves some of theirs out. */
  dye(a: Area, to: Look): boolean {
    const [t, whole] = [this.#tab(), this.#whole(a)];
    const { lines } = this.#grid.view;
    const edit = { kind: "setStyle", tab: t.id, to } as const;
    const columns = whole.rows ? null : t.columns.slice(a.left, a.right + 1).map((c) => c.id);
    if (whole.columns && lines.filter((l) => l.row).length === this.#rows.length)
      return !!this.#store.make([{ ...edit, rows: null, columns }]);
    let { bottom } = a;
    // A blank line past the last has no color to take off.
    if (LOOKS.every((key) => !to[key])) while (bottom >= a.top && !lines[bottom].row) bottom--;
    if (bottom < a.top) return false;
    const { edits, row } = this.#room(bottom, a.right);
    const rows = Array.from({ length: bottom - a.top + 1 }, (_, i) => row(a.top + i));
    return !!this.#store.make([...edits, { ...edit, rows, columns }]);
  }
  /** Whether what's selected may be one cell. Whole columns have no end. */
  merges(a: Area): boolean {
    return this.#grid.many && !this.#whole(a).columns;
  }
  /** Whether there's a merged cell in it. */
  splits(a: Area): boolean {
    return this.#grid.view.merged.some(({ area }) => meet(area, a));
  }
  merge(a: Area): void {
    const { edits, row, columns } = this.#room(a.bottom, a.right);
    const rows = Array.from({ length: a.bottom - a.top + 1 }, (_, i) => row(a.top + i));
    const across = columns.slice(a.left, a.right + 1).map((c) => c.id);
    if (this.#store.make([...edits, { kind: "mergeCells", tab: this.#tab().id, rows, columns: across }]))
      this.#grid.go(a.top, a.left, { show: false });
  }
  split(a: Area): void {
    const t = this.#tab();
    const columns = t.columns.slice(a.left, a.right + 1).map((c) => c.id);
    if (this.#store.make([{ kind: "splitCells", tab: t.id, rows: this.#ids(a), columns }]))
      this.#grid.go(a.top, a.left, { to: { line: a.bottom, x: a.right }, show: false });
  }
  /**
   * A chart of what's selected, or of the table that you're in, in a free place beside that. `width`: how much of the sheet
   * is in view. -> its name, or null, and why not.
   */
  chart(a: Area, width: number): { name: string | null; why?: string } {
    const [t, { book }] = [this.#tab(), this.#store];
    const { columns } = this.#whole(a);
    const last = this.#rows.length - 1;
    const some = { ...a, top: this.#y(a.top), bottom: columns ? last : this.#y(a.bottom) };
    const all = { top: 0, left: 0, bottom: last, right: t.columns.length - 1 };
    const { many } = this.#grid;
    const made =
      chartOf(book, t, some, { alone: !many, open: columns }) ?? (many ? null : chartOf(book, t, all, { alone: true }));
    if (!made) return { name: null, why: "Select cells with numbers in them to make a chart." };
    const at = new Room(book, t).near(placeBeside(t, made.table, width));
    const [id, chart] = [newId("chart-"), { ...made.chart, at: rangeAt(at, t.id, book) }];
    if (!this.#store.make([{ kind: "addChart", tab: t.id, id, chart }])) return { name: null };
    return {
      name: id,
      ...(made.cut ? { why: "A chart shows up to 1,000 rows, so this one has the first of them." } : {}),
    };
  }

  /* ---------- rows and columns ---------- */

  #ids(a: Area): string[] {
    return this.#grid.view.lines.slice(a.top, a.bottom + 1).flatMap((l) => (l.row ? [l.row.id] : []));
  }
  insertRows(a: Area, above: boolean): void {
    const t = this.#tab();
    const rows = this.#rows;
    const i = above ? this.#y(a.top) : this.#y(a.bottom) + 1;
    // Among the blank ones, there's nothing to put a row between.
    if (i > rows.length) return;
    const n = a.bottom - a.top + 1;
    const fresh = Array.from({ length: n }, () => ({ id: newId("r") }));
    const held = frozenOf(t).rows;
    const edits: Edit[] = [{ kind: "insertRows", tab: t.id, after: rows[i - 1]?.id ?? null, rows: fresh }];
    // Rows put among the frozen ones are frozen too.
    if (i < held) edits.push({ kind: "setFrozen", tab: t.id, rows: held + n });
    if (!this.#store.make(edits)) return;
    const line = this.#grid.view.lines.findIndex((l) => l.row?.id === fresh[0].id);
    if (line >= 0) this.#grid.go(line, this.#grid.at.x);
  }
  deleteRows(a: Area): void {
    const t = this.#tab();
    const rows = this.#ids(a);
    if (!rows.length) return;
    const held = frozenOf(t).rows;
    const less = this.#grid.view.lines.slice(a.top, a.bottom + 1).filter((l) => l.row && l.y < held).length;
    const edits: Edit[] = [{ kind: "deleteRows", tab: t.id, rows }];
    if (less) edits.push({ kind: "setFrozen", tab: t.id, rows: held - less });
    this.#store.make(edits);
  }
  /** Rows or columns dragged before another. */
  drop(what: "row" | "letter", a: Area, to: number): void {
    const t = this.#tab();
    if (what === "letter") {
      const columns = t.columns.slice(a.left, a.right + 1).map((c) => c.id);
      if (!this.#store.make([{ kind: "moveColumns", tab: t.id, columns, after: t.columns[to - 1]?.id ?? null }]))
        return;
      const x = to > a.right ? to - columns.length : to;
      this.#grid.select({ line: 0, x, what: "letter" });
      if (columns.length > 1) this.#grid.select({ line: 0, x: x + columns.length - 1, what: "letter" }, true);
      return;
    }
    const rows = this.#ids(a);
    const before = this.#grid.view.lines.slice(0, to).filter((l) => l.row);
    if (!rows.length) return;
    if (!this.#store.make([{ kind: "moveRows", tab: t.id, rows, after: before.at(-1)?.row?.id ?? null }])) return;
    const line = this.#grid.view.lines.findIndex((l) => l.row?.id === rows[0]);
    if (line < 0) return;
    this.#grid.select({ line, x: 0, what: "row" });
    if (rows.length > 1) this.#grid.select({ line: line + rows.length - 1, x: 0, what: "row" }, true);
  }
  insertColumns(at: number, n = 1): void {
    const t = this.#tab();
    const columns = Array.from({ length: n }, () => ({ id: newId("c") }));
    this.#store.make([{ kind: "insertColumns", tab: t.id, after: t.columns[at - 1]?.id ?? null, columns }]);
  }
  deleteColumns(a: Area): void {
    const t = this.#tab();
    const columns = t.columns.slice(a.left, a.right + 1).map((c) => c.id);
    this.#store.make([{ kind: "deleteColumns", tab: t.id, columns }]);
  }
  setColumn(x: number, to: Extract<Edit, { kind: "setColumn" }>["to"], more: readonly Edit[] = []): void {
    const t = this.#tab();
    this.#store.make([{ kind: "setColumn", tab: t.id, column: t.columns[x].id, to }, ...more]);
  }
  sort(x: number, down: boolean): void {
    const t = this.#tab();
    const rows = sortable(this.#store.book, t.id);
    const order = sortedBy(rows, t.columns[x].id, down, this.#store.book.locale);
    if (order.some((id, i) => rows[i].id !== id)) this.#store.make([{ kind: "orderRows", tab: t.id, rows: order }]);
  }
  /** A header, down to a row: those rows stay in view, and sorting and filters leave them out. Or none. */
  header(line: number): void {
    const t = this.#tab();
    const row = this.#grid.view.lines[line]?.row;
    if (!row) return;
    const rows = this.#rows;
    const head = !isHead(row);
    const all = head ? rows.slice(0, rows.indexOf(row) + 1) : rows.filter(isHead);
    this.#store.make([
      { kind: "setHeader", tab: t.id, rows: all.map((r) => r.id), head },
      { kind: "setFrozen", tab: t.id, rows: head ? all.length : 0 },
    ]);
  }
}

/* ---------- a series ---------- */

const DAY = 86_400_000;
const saidDay = (ms: number): Cell => ({ date: new Date(ms).toISOString().slice(0, 10) });
const dayOf = (month: number, day: number): number => Date.UTC(1970, month - 1970 * 12, day);
// The same day of other months, or the last of each: the nth one after the first.
function monthsOf(dates: readonly number[]): ((n: number) => Cell) | null {
  const parts = dates.map((ms) => {
    const at = new Date(ms);
    const [month, day] = [at.getUTCFullYear() * 12 + at.getUTCMonth(), at.getUTCDate()];
    return { month, day, isLast: new Date(ms + DAY).getUTCDate() === 1 };
  });
  const [{ month, day }] = parts;
  const by = parts.length > 1 ? parts[1].month - month : 0;
  if (!by || parts.some((p, i) => p.month !== month + by * i)) return null;
  const isLast = parts.every((p) => p.isLast);
  if (!isLast && parts.some((p) => p.day !== day)) return null;
  return (n) => {
    const at = month + by * n;
    const last = new Date(dayOf(at + 1, 0)).getUTCDate();
    return saidDay(dayOf(at, isLast ? last : Math.min(day, last)));
  };
}
// How numbers or dates go on, when they do: the nth of them, counted from the first.
function stepOf(values: (Value | null)[]): ((n: number) => Cell) | null {
  const dates = values.flatMap((v) => (v != null && typeof v === "object" && "date" in v ? [msFrom(v)!] : []));
  if (values.length && dates.length === values.length) {
    const months = monthsOf(dates);
    if (months) return months;
    const by = dates.length > 1 ? dates[1] - dates[0] : DAY;
    if (dates.some((d, i) => i && d - dates[i - 1] !== by)) return null;
    return (n) => saidDay(dates[0] + by * n);
  }
  const nums = values.filter((v) => typeof v === "number");
  if (nums.length < 2 || nums.length !== values.length) return null;
  const by = nums[1] - nums[0];
  if (nums.some((v, i) => i && Math.abs(v - nums[i - 1] - by) > 1e-9 * Math.max(1, Math.abs(v)))) return null;
  return (n) => Number((nums[0] + by * n).toPrecision(15));
}
