// What someone does in a sheet, as edits (../../workbook/edits.ts): words typed, a block pasted, cells filled down, rows and
// columns put in, moved and taken out. Cells are named here by where they're shown: a line of the grid and a column, both
// from 0. A line or a column past the last is made on the way. Of a merged cell, only the first place has a cell.

import { msFrom } from "../../../sheet-values.js";
import { rowsIn } from "../../workbook/book.js";
import {
  cellOf,
  COLUMNS_MAX,
  frozenOf,
  inPlaceOf,
  isFormula,
  isHead,
  isSpill,
  newId,
  typeOf,
  valueOf,
} from "../../workbook/cells.js";
import type { Area, Cell, Column, Formula, NewColumn, SheetRow, Tab, Value } from "../../workbook/cells.js";
import { sortable, sortedBy } from "../../workbook/edits.js";
import type { CellAt, Edit } from "../../workbook/edits.js";
import { addressed, kept, shifted } from "../../workbook/refs.js";
import { Typed } from "../../workbook/typed.js";
import type { Grid } from "./grid.js";
import type { Store } from "./store.js";

/** What goes in a cell: words as they're typed (`marks`: Markdown's are in them), or a cell that's made (null clears it). */
export type Put = { line: number; x: number } & ({ text: string; marks?: boolean } | { cell: Cell | null });
/** What's copied here: its cells with their formulas by address, and where they were, so pasted they move as they should. */
export interface Copied {
  text: string;
  cells: (Cell | null)[][];
  tab: string;
  y: number;
  x: number;
  // What's cleared once it's pasted.
  cut: CellAt[] | null;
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
  put(puts: readonly Put[], over = false): boolean {
    if (!puts.length) return false;
    const t = this.#tab();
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

  /** Cells as they're copied: formulas by address, and what others fill as it is. */
  copy(a: Area, text: string, cut: boolean): Copied {
    const { grid, book, tab } = { grid: this.#grid, book: this.#store.book, tab: this.#tab() };
    const cells: (Cell | null)[][] = [];
    const clear: CellAt[] = [];
    for (let line = a.top; line <= a.bottom; line++) {
      const row: (Cell | null)[] = [];
      for (let x = a.left; x <= a.right; x++) {
        const c = grid.covered(line, x) ? undefined : grid.cellAt(line, x);
        row.push(
          c == null
            ? null
            : isSpill(c)
              ? c.value
              : isFormula(c)
                ? { ...c, formula: addressed(c.formula, tab.id, book) }
                : c,
        );
        if (c != null && !isSpill(c)) clear.push([this.#home(line, x).row!.id, grid.view.columns[x].id, null]);
      }
      cells.push(row);
    }
    return { text, cells, tab: tab.id, y: grid.home(a.top, a.left).line?.y ?? 0, x: a.left, cut: cut ? clear : null };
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
    const times = (size: number, n: number) => (size % n === 0 ? size / n : 1);
    const [down, across] = [times(a.bottom - a.top + 1, h), times(a.right - a.left + 1, w)];
    const puts: Put[] = [];
    for (let i = 0; i < h * down; i++)
      for (let j = 0; j < w * across; j++) {
        const [line, x] = [a.top + i, a.left + j];
        if (x >= COLUMNS_MAX) continue;
        const v = block[i % h][j % w];
        if (!copied) puts.push({ line, x, text: (v as string | undefined) ?? "" });
        else if (isFormula(v)) {
          const [far, aside] = copied.cut ? [0, 0] : [this.#y(line) - (copied.y + (i % h)), x - (copied.x + (j % w))];
          puts.push({ line, x, cell: this.#moved(v, far, aside) });
        } else puts.push({ line, x, cell: (v as Cell | null | undefined) ?? null });
      }
    const over = h * w > 1;
    if (!copied?.cut) {
      if (!this.put(puts, over)) return null;
    } else {
      // What's cut goes first, so a block that covers part of where it was stays whole.
      const t = this.#tab();
      const room = this.#room(a.top + h * down - 1, a.left + w * across - 1);
      const there = new Map(rowsIn(this.#store.book, copied.tab).map((r) => [r.id, r]));
      const gone = copied.cut.filter(([r, c]) => cellOf(there.get(r), c) != null);
      const cells = puts.flatMap((p): CellAt[] => {
        const covered = grid.covered(p.line, p.x);
        if (covered && !over) return [];
        const own = covered ? null : this.#home(p.line, p.x).row;
        return [[own?.id ?? room.row(p.line), room.columns[p.x].id, "cell" in p ? p.cell : null]];
      });
      const edits: Edit[] = [
        ...room.edits,
        ...(gone.length ? [{ kind: "writeCells" as const, tab: copied.tab, cells: gone }] : []),
        { kind: "writeCells", tab: t.id, cells },
      ];
      if (!this.#store.make(edits)) return null;
    }
    return { top: a.top, left: a.left, bottom: a.top + h * down - 1, right: a.left + w * across - 1 };
  }
  #moved(f: Formula, down: number, right: number): Cell {
    const formula = kept(shifted(f.formula, down, right), this.#tab().id, this.#store.book);
    return { ...(f.format ? { format: f.format } : {}), formula, value: null };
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
          const formula = { ...c, formula: addressed(c.formula, t.id, book) };
          const by = down ? this.#y(i) - this.#y(first + j) : i - (first + j);
          puts.push({ ...place(i), cell: this.#moved(formula, down ? by : 0, down ? 0 : by) });
        } else puts.push({ ...place(i), cell: step ? step(i - first) : isSpill(c) ? c.value : (c ?? null) });
      }
    }
    this.put(puts);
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
// How numbers or dates go on, when they do: the nth of them, counted from the first.
function stepOf(values: (Value | null)[]): ((n: number) => Cell) | null {
  const dates = values.flatMap((v) => (v != null && typeof v === "object" && "date" in v ? [v] : []));
  if (values.length && dates.length === values.length) {
    const days = dates.map((v) => msFrom(v)! / DAY);
    const by = days.length > 1 ? days[1] - days[0] : 1;
    if (days.some((d, i) => i && d - days[i - 1] !== by)) return null;
    return (n) => ({ date: new Date((days[0] + by * n) * DAY).toISOString().slice(0, 10) });
  }
  const nums = values.filter((v) => typeof v === "number");
  if (nums.length < 2 || nums.length !== values.length) return null;
  const by = nums[1] - nums[0];
  if (nums.some((v, i) => i && Math.abs(v - nums[i - 1] - by) > 1e-9 * Math.max(1, Math.abs(v)))) return null;
  return (n) => Number((nums[0] + by * n).toPrecision(15));
}
