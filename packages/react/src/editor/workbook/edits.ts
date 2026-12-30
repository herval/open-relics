// What's done to a sheet: a list of edits, made in order, each on what the ones before it left, and all of them or none.
// They name tabs, rows and columns by id. `applyEdits` makes them in a book (book.ts) and changes nothing it was given.
//
// What names cells is kept by ids (refs.ts), so most of it stays as it is whatever moves. The rest is changed here: a range
// whose end is gone, what a sort moves, and what's left of a merged cell or a chart.

import { msFrom, serialOf } from "../../sheet-values.js";
import { isObj, put, same } from "../rows.js";
import type { Row } from "../rows.js";
import { inTurn, isKeyed, isThing, pathOf, rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import {
  cellOf,
  cellProblem,
  CHARTS_MAX,
  colorOf,
  COLUMNS_MAX,
  frozenOf,
  isFormula,
  isHead,
  isSpill,
  inOrder,
  keyBetween,
  keysBetween,
  letters,
  meet,
  newId,
  nameProblem,
  PLACE,
  room,
  ROWS_MAX,
  shown,
  TABS_MAX,
  valueOf,
  within,
} from "./cells.js";
import type { Area, Cell, Cells, Column, NewColumn, NewTab, SheetRow, Tab, Value } from "./cells.js";
import { chartProblem } from "./chart.js";
import { CELLS, columnsTested, mergedOf, tabWith } from "./looks.js";
import type { For, Merged } from "./looks.js";
import { mergedInto, split, without as apartIn } from "./merge.js";
import { movedCells, movedFormats } from "./move.js";
import type { BlockAt } from "./move.js";
import {
  addressed,
  carrier,
  indexOf,
  inPlace,
  isKept,
  kept,
  LOST,
  mended,
  placed,
  rangeAt,
  rangeKept,
  refsIn,
  shifted,
} from "./refs.js";
import type { Moved } from "./refs.js";
import { styled } from "./style.js";
import type { Look } from "./style.js";
import { asLong, chartIn, headless, named, shorter, tidied, uneven, withChart } from "./tidy.js";

export type CellAt = readonly [row: string, column: string, cell: Cell | null];
export interface NewRow {
  readonly id: string;
  readonly cells?: Cells;
  readonly head?: true;
}
/** `after`: the row, column or tab it goes after; null: first. */
export type Edit =
  | { kind: "writeCells"; tab: string; cells: readonly CellAt[] } // null clears one
  // Cut and pasted: what's there goes over another block as big, and what names it follows.
  | { kind: "moveCells"; from: BlockAt; to: BlockAt }
  | { kind: "insertRows"; tab: string; after: string | null; rows: readonly NewRow[] }
  | { kind: "deleteRows"; tab: string; rows: readonly string[] }
  | { kind: "moveRows"; tab: string; rows: readonly string[]; after: string | null }
  | { kind: "orderRows"; tab: string; rows: readonly string[] } // a sort: these rows, in this order, in the places they have
  | { kind: "setHeader"; tab: string; rows: readonly string[]; head: boolean }
  | { kind: "insertColumns"; tab: string; after: string | null; columns: readonly NewColumn[] }
  | { kind: "deleteColumns"; tab: string; columns: readonly string[] }
  | { kind: "moveColumns"; tab: string; columns: readonly string[]; after: string | null }
  | { kind: "setColumn"; tab: string; column: string; to: { readonly [K in Exclude<keyof NewColumn, "id">]?: unknown } }
  | { kind: "addTab"; tab: NewTab; after: string | null; rows?: readonly NewRow[] }
  | { kind: "renameTab"; tab: string; name: string }
  | { kind: "moveTabs"; tabs: readonly string[]; after: string | null }
  | { kind: "deleteTab"; tab: string }
  | { kind: "setFrozen"; tab: string; rows?: number; columns?: number }
  // Colors. `rows` null: whole columns, with the rows that come. `columns` null: whole rows.
  | { kind: "setStyle"; tab: string; rows: readonly string[] | null; columns: readonly string[] | null; to: Look }
  // Cells next to each other are one, which holds the first thing that they did.
  | { kind: "mergeCells"; tab: string; rows: readonly string[]; columns: readonly string[] }
  | { kind: "splitCells"; tab: string; rows: readonly string[]; columns: readonly string[] } // the merged ones among them
  // A chart as the book has it: the cells that it names by ids. null takes a field out.
  | { kind: "addChart"; tab: string; id: string; chart: Row }
  | { kind: "setChart"; tab: string; chart: string; to: Row }
  | { kind: "deleteChart"; tab: string; chart: string };

/** `said`: what somebody may not see right away: that a chart went with its cells, or what they held as they were merged. */
export interface Done {
  readonly book: Book;
  readonly said: readonly string[];
}
/** Why an edit can't be made, in words for whoever makes it. */
export class EditError extends Error {}
const no = (message: string): never => {
  throw new EditError(message);
};
export const CELLS_MAX = 250_000; // in one go
const count = (n: number) => n.toLocaleString("en-US");

export function applyEdits(book: Book, edits: readonly Edit[]): Done {
  const w = new Work(book);
  for (const e of edits) w.make(e);
  const made = w.now;
  w.even(book);
  let rows = 0;
  for (const list of w.now.rows.values()) rows += list.length;
  if (rows > ROWS_MAX) no(`A sheet holds up to ${count(ROWS_MAX)} rows, and this makes ${count(rows)}.`);
  const out = tidied([book], w.now);
  for (const title of shorter(made, out))
    w.said.push(title ? `The chart “${title}” shows fewer cells now.` : "A chart shows fewer cells now.");
  return { book: out, said: w.said };
}

// `list` with new places for those that lack one, given where they go: spread out again where there's no room.
function withPlaces<T>(list: readonly T[], placeOf: (one: T) => string, to: (one: T, place: string) => T): T[] {
  const out = [...list];
  for (let i = 0; i < out.length; i++) {
    if (placeOf(out[i])) continue;
    let end = i;
    while (end < out.length && !placeOf(out[end])) end++;
    const keys = room(i ? placeOf(out[i - 1]) : null, end < out.length ? placeOf(out[end]) : null, end - i);
    if (!keys) {
      const even = keysBetween(null, null, out.length);
      return out.map((one, n) => (placeOf(one) === even[n] ? one : to(one, even[n])));
    }
    keys.forEach((key, n) => (out[i + n] = to(out[i + n], key)));
    i = end;
  }
  return out;
}
const placeOf = (one: { readonly [PLACE]: string }): string => one[PLACE];
const columnsPlaced = (list: readonly Column[]): Column[] =>
  withPlaces(list, placeOf, (c, place) => ({ ...c, [PLACE]: place }));
const tabsPlaced = (list: readonly Tab[]): Tab[] => withPlaces(list, placeOf, (t, place) => ({ ...t, [PLACE]: place }));
const rowsPlaced = (list: readonly SheetRow[]): SheetRow[] =>
  withPlaces(
    list,
    (r) => r.at,
    (r, at) => ({ ...r, at }),
  );
// Rows in another order than they were. Two that somebody put in at one place at once go by their ids there: with others in
// that place it's one for each.
const rowsInTurn = (list: readonly SheetRow[]): readonly SheetRow[] =>
  list.every((r, y) => !y || inOrder(list[y - 1], r) < 0)
    ? list
    : rowsPlaced(list.map((r, y) => (y && list[y - 1].at === r.at ? { ...r, at: "" } : r)));
// Those at some places, together at another: before the one that's at `to` now.
function moveTo<T>(list: readonly T[], moved: ReadonlySet<number>, to: number): T[] {
  const [before, after, some]: T[][] = [[], [], []];
  list.forEach((one, i) => (moved.has(i) ? some : i < to ? before : after).push(one));
  return [...before, ...some, ...after];
}
const without = <T>(fields: Readonly<Record<string, T>>, keys: ReadonlySet<string>): Readonly<Record<string, T>> => {
  const out: Row = {};
  for (const [key, value] of Object.entries(fields)) if (!keys.has(key)) put(out, key, value);
  return out as Record<string, T>;
};
// A row without what it has in some columns.
function withoutColumns(r: SheetRow, ids: ReadonlySet<string>): SheetRow {
  const less = (fields: unknown): Row | undefined => {
    if (!isObj(fields) || !Object.keys(fields).some((id) => ids.has(id))) return undefined;
    return without(fields, ids);
  };
  const [cells, styles, merged] = [less(r.cells), less(r.styles), less(r.merged)];
  if (!cells && !styles && !merged) return r;
  const some = (fields: Row) => (Object.keys(fields).length ? fields : undefined);
  return withFields(r, {
    ...(cells ? { cells } : {}),
    ...(styles ? { styles: some(styles) } : {}),
    ...(merged ? { merged: some(merged) } : {}),
  });
}
// How two cells are the same to whoever types: a formula, whatever it comes to.
const alike = (a: Cell | undefined, b: Cell): boolean =>
  isFormula(a) && isFormula(b) ? a.formula === b.formula && a.format === b.format : same(a, b);
type What = "formula" | "spill" | "merged" | For;

class Work {
  now: Book;
  said: string[] = [];
  #written = 0;
  constructor(book: Book) {
    this.now = book;
  }

  #tab(id: string): Tab {
    return tabIn(this.now, id) ?? no("That tab is gone.");
  }
  #set(tab: string, rows: readonly SheetRow[]): void {
    this.now = { ...this.now, rows: new Map(this.now.rows).set(tab, rows) };
  }
  #tabs(tabs: readonly Tab[]): void {
    this.now = { ...this.now, shape: { ...this.now.shape, tabs } };
  }
  #change(tab: Tab): void {
    this.#tabs(this.now.shape.tabs.map((t) => (t.id === tab.id ? tab : t)));
  }
  // Where ids are among some, each of which has to be there.
  #places(at: ReadonlyMap<string, number>, ids: readonly string[], what: string): number[] {
    return [...new Set(ids)].map((id) => at.get(id) ?? no(`That ${what} is gone.`)).sort((a, b) => a - b);
  }
  #after(at: ReadonlyMap<string, number>, after: string | null, what: string): number {
    return after === null ? 0 : (at.get(after) ?? no(`That ${what} is gone.`)) + 1;
  }
  #cellsAt(t: Tab, rows: readonly string[], columns: readonly string[]): { ys: number[]; xs: number[] } {
    const ys = this.#places(indexOf(rowsIn(this.now, t.id)), rows, "row");
    return { ys, xs: this.#places(indexOf(t.columns), columns, "column") };
  }

  /* ---------- what names cells ---------- */

  // All of it, as `say` has it now, null for what's gone: formulas, what they fill, merged cells, and the cells of
  // conditional formats and charts. A range comes as a formula has it. `column`: the one whose cell has it.
  #refs(say: (ref: string, tab: string, row: SheetRow | null, what: What, column: string) => string | null): void {
    for (const [tab, rows] of this.now.rows) {
      let next: SheetRow[] | null = null;
      rows.forEach((r, y) => {
        const now = this.#rowWith(r, (ref, what, column) => say(ref, tab, r, what, column));
        if (now !== r) (next ??= [...rows])[y] = now;
      });
      if (next) this.#set(tab, next);
    }
    const tabs = this.now.shape.tabs.map((tab) => {
      const now = tabWith(tab, (range, what) => {
        const said = say(`=${range}`, tab.id, null, what, "");
        return said === null || said.includes(LOST) ? null : said.slice(1);
      });
      this.#lost(tab, now);
      return now;
    });
    if (tabs.some((tab, i) => tab !== this.now.shape.tabs[i])) this.#tabs(tabs);
  }
  #rowWith(r: SheetRow, say: (ref: string, what: What, column: string) => string | null): SheetRow {
    let cells: Row | null = null;
    for (const [id, cell] of Object.entries(r.cells)) {
      if (isFormula(cell)) {
        const formula = say(cell.formula, "formula", id) ?? cell.formula;
        if (formula !== cell.formula) put((cells ??= { ...r.cells }), id, { ...cell, formula });
      } else if (isSpill(cell) && isKept(cell.spill)) {
        const spill = say(`=${cell.spill}`, "spill", id);
        if (spill === null || spill.includes(LOST)) delete (cells ??= { ...r.cells })[id];
        else if (spill.slice(1) !== cell.spill) put((cells ??= { ...r.cells }), id, { ...cell, spill: spill.slice(1) });
      }
    }
    let merged: Row | null = null;
    if (isObj(r.merged))
      for (const [id, size] of Object.entries(r.merged)) {
        if (!isObj(size) || !isKept(size[CELLS])) continue;
        const now = say(`=${size[CELLS]}`, "merged", id);
        if (now === null || now.includes(LOST)) delete (merged ??= { ...r.merged })[id];
        else if (now.slice(1) !== size[CELLS])
          put((merged ??= { ...r.merged }), id, { ...size, [CELLS]: now.slice(1) });
      }
    if (!cells && !merged) return r;
    return withFields(r, {
      ...(cells ? { cells } : {}),
      ...(merged ? { merged: Object.keys(merged).length ? merged : undefined } : {}),
    });
  }
  // Charts that went with their cells.
  #lost(was: Tab, now: Tab): void {
    const [had, has] = [isObj(was.charts) ? was.charts : {}, isObj(now.charts) ? now.charts : {}];
    for (const [name, chart] of Object.entries(had)) {
      if (Object.hasOwn(has, name)) continue;
      const title = isObj(chart) && typeof chart.title === "string" ? chart.title.trim() : "";
      this.said.push(title ? `The chart “${title}” went with its cells.` : "A chart went with its cells.");
    }
  }
  // Rows or columns went from a tab, `less` of them, or away to another place in it.
  #mended(was: Book, tab: string, less: { rows?: number; columns?: number }, moved?: Moved): void {
    const now = this.now;
    this.#refs((ref, own, _, what) => {
      const left = mended(ref, own, was, now, moved && [moved]);
      // A chart stays where it was when all of its cells are gone.
      if (what === "place" && left.includes(LOST)) return inPlace(ref, own, was, now);
      return placed(left, own, now, tab, -(less.rows ?? 0), -(less.columns ?? 0));
    });
  }
  // There are more: what names blank ones past the end names those that are there now, or goes on with the ones it named.
  #more(tab: string, more: { rows?: number; columns?: number }): void {
    const now = this.now;
    this.#refs((ref, own) => placed(ref, own, now, tab, more.rows ?? 0, more.columns ?? 0));
  }
  // Blank rows come at the end of a tab, or go there, and it has `n`. What names one names the same place then.
  #long(tab: string, n: number): void {
    const was = this.now;
    const rows = rowsIn(was, tab);
    const more = Array.from({ length: n - rows.length }, (): SheetRow => ({ id: newId("r"), at: "", cells: {} }));
    this.#set(tab, rowsPlaced([...rows.slice(0, n), ...more]));
    if (more.length) return this.#more(tab, {});
    const now = this.now;
    const isGone = (ref: string, own: string) => addressed(ref, own, now).includes(LOST);
    this.#refs((ref, own) => (isGone(ref, own) ? inPlace(ref, own, was, now) : ref));
  }
  /** Each chart has as many cells in each of its lines again, if it had in `was`, and can without losing any (tidy.ts). */
  even(was: Book): void {
    // What one needs may be too much for another that goes by the same tab: they don't go on taking turns.
    const turns = new Map<string, number>();
    const turn = (tab: string, name: string) => turns.get(pathOf(tab, name)) ?? 0;
    for (;;) {
      let left = ROWS_MAX;
      for (const rows of this.now.rows.values()) left -= rows.length;
      const one = uneven(was, this.now, left, (tab, name) => turn(tab, name) > 1);
      if (!one) return;
      const { tab, name, n, rows } = one;
      for (const [id, many] of rows) this.#long(id, many);
      const chart = chartIn(this.now, tab, name)!;
      this.#change(withChart(this.#tab(tab), name, asLong(chart, tab, this.now, n)));
      turns.set(pathOf(tab, name), turn(tab, name) + 1);
    }
  }
  // Rows or columns are where they weren't: among a chart's, where they're between its names and its numbers.
  #charted(was: Book, ids: readonly string[]): void {
    this.now = named([was], this.now, new Set(ids));
  }

  /* ---------- merged cells ---------- */

  #merged(tab: string): readonly Merged[] {
    return mergedOf(this.now, this.#tab(tab));
  }
  // Rows or columns go somewhere else: a merged cell goes whole or not at all, and nothing goes inside one.
  #whole(tab: string, along: "rows" | "columns", from: readonly number[], to: number): void {
    const moved = new Set(from);
    const [name, one] = along === "rows" ? ["Rows", "row"] : ["Columns", "column"];
    for (const { area } of this.#merged(tab)) {
      const [first, last] = along === "rows" ? [area.top, area.bottom] : [area.left, area.right];
      if (first === last) continue;
      let n = 0;
      for (let i = first; i <= last; i++) if (moved.has(i)) n++;
      const said = (i: number) => (along === "rows" ? String(i + 1) : letters(i));
      const all = `${name} ${said(first)} to ${said(last)} share a merged cell`;
      if (n && n < last - first + 1) no(`${all}: move them together.`);
      if (!n && to > first && to <= last) no(`${all}, so no ${one} goes between them.`);
    }
  }
  // What a merged cell says goes to the next of its rows or columns, when the first is on its way out.
  #handedOn(tab: string, gone: { rows?: ReadonlySet<number>; columns?: ReadonlySet<number> }): void {
    const t = this.#tab(tab);
    const rows = [...rowsIn(this.now, tab)];
    let some = false;
    for (const { area, column } of this.#merged(tab)) {
      const { top, left, bottom, right } = area;
      let [y, x] = [top, left];
      while (y <= bottom && gone.rows?.has(y)) y++;
      while (x <= right && gone.columns?.has(x)) x++;
      if (y > bottom || x > right || (y === top && x === left)) continue;
      const from = rows[top];
      const to = t.columns[x].id;
      const size = {
        ...(from.merged as Record<string, Row>)[column],
        [CELLS]: rangeAt({ ...area, top: y, left: x }, tab, this.now),
      };
      const cell = cellOf(from, column);
      const style = isObj(from.styles) && Object.hasOwn(from.styles, column) ? from.styles[column] : undefined;
      const at = new Set([column]);
      const less = without(isObj(from.merged) ? from.merged : {}, at);
      rows[top] = withFields(from, {
        cells: without(from.cells, at),
        merged: Object.keys(less).length ? less : undefined,
      });
      const next = rows[y];
      rows[y] = withFields(next, {
        cells: cell === undefined ? next.cells : put({ ...next.cells }, to, isSpill(cell) ? cell.value : cell),
        merged: put({ ...(isObj(next.merged) ? next.merged : {}) }, to, size),
        ...(style === undefined ? {} : { styles: put({ ...(isObj(next.styles) ? next.styles : {}) }, to, style) }),
      });
      some = true;
    }
    if (some) this.#set(tab, rows);
  }

  /* ---------- the edits ---------- */

  make(e: Edit): void {
    const was = this.now;
    switch (e.kind) {
      case "writeCells":
        return this.#write(this.#tab(e.tab), e.cells);
      case "moveCells":
        return this.#moveCells(e.from, e.to);
      case "insertRows": {
        const rows = rowsIn(was, this.#tab(e.tab).id);
        const at = indexOf(rows);
        const i = this.#after(at, e.after, "row");
        const last = i === rows.length;
        this.#set(e.tab, rowsPlaced([...rows.slice(0, i), ...this.#fresh(e.tab, e.rows, at), ...rows.slice(i)]));
        this.#more(e.tab, { rows: last ? 0 : e.rows.length });
        return this.#charted(
          was,
          e.rows.map((r) => r.id),
        );
      }
      case "deleteRows": {
        const gone = new Set(this.#places(indexOf(rowsIn(was, this.#tab(e.tab).id)), e.rows, "row"));
        this.#handedOn(e.tab, { rows: gone });
        const before = this.now;
        const list = rowsIn(before, e.tab);
        this.#set(
          e.tab,
          list.filter((_, y) => !gone.has(y)),
        );
        return this.#mended(before, e.tab, { rows: gone.size });
      }
      case "moveRows": {
        const rows = rowsIn(was, this.#tab(e.tab).id);
        const at = indexOf(rows);
        const from = this.#places(at, e.rows, "row");
        const to = this.#after(at, e.after, "row");
        this.#whole(e.tab, "rows", from, to);
        const moved = new Set(from);
        const next = moveTo(rows, moved, to);
        if (next.every((r, y) => r === rows[y])) return;
        this.#set(e.tab, rowsPlaced(next.map((r) => (moved.has(at.get(r.id)!) ? { ...r, at: "" } : r))));
        this.#mended(was, e.tab, {}, { tab: e.tab, rows: new Set(e.rows) });
        return this.#charted(was, e.rows);
      }
      case "orderRows":
        return this.#order(was, e.tab, e.rows);
      case "setHeader": {
        const rows = [...rowsIn(was, this.#tab(e.tab).id)];
        const changed = this.#places(indexOf(rowsIn(was, e.tab)), e.rows, "row").filter(
          (y) => isHead(rows[y]) !== e.head,
        );
        for (const y of changed) rows[y] = withFields(rows[y], { head: e.head || undefined });
        if (changed.length) this.#set(e.tab, rows);
        return;
      }
      case "insertColumns": {
        const t = this.#tab(e.tab);
        const i = this.#after(indexOf(t.columns), e.after, "column");
        const n = e.columns.length;
        if (t.columns.length + n > COLUMNS_MAX) no(`A tab has up to ${COLUMNS_MAX} columns.`);
        const last = i === t.columns.length;
        const fresh = e.columns.map((c) => ({ ...c, [PLACE]: "" }));
        const held = frozenOf(t);
        const columns = columnsPlaced([...t.columns.slice(0, i), ...fresh, ...t.columns.slice(i)]);
        this.#change(withFields(t, { columns }));
        if (i < held.columns) this.#hold(t.id, held.rows, held.columns + n);
        this.#more(e.tab, { columns: last ? 0 : n });
        return this.#charted(
          was,
          e.columns.map((c) => c.id),
        );
      }
      case "deleteColumns": {
        const t = this.#tab(e.tab);
        const gone = new Set(this.#places(indexOf(t.columns), e.columns, "column"));
        if (gone.size === t.columns.length) no("A tab keeps one column at least.");
        this.#handedOn(e.tab, { columns: gone });
        const before = this.now;
        const ids = new Set(e.columns);
        const held = frozenOf(t);
        this.#change(withFields(t, { columns: t.columns.filter((_, x) => !gone.has(x)) }));
        const less = [...gone].filter((x) => x < held.columns).length;
        if (less) this.#hold(t.id, held.rows, held.columns - less);
        const rows = rowsIn(before, e.tab);
        const next = rows.map((r) => withoutColumns(r, ids));
        if (next.some((r, y) => r !== rows[y])) this.#set(e.tab, next);
        this.#untested(e.tab, ids);
        return this.#mended(before, e.tab, { columns: gone.size });
      }
      case "moveColumns": {
        const t = this.#tab(e.tab);
        const at = indexOf(t.columns);
        const from = this.#places(at, e.columns, "column");
        const to = this.#after(at, e.after, "column");
        this.#whole(e.tab, "columns", from, to);
        const moved = new Set(from);
        const next = moveTo(t.columns, moved, to);
        if (next.every((c, x) => c === t.columns[x])) return;
        const columns = columnsPlaced(next.map((c) => (moved.has(at.get(c.id)!) ? { ...c, [PLACE]: "" } : c)));
        this.#change(withFields(t, { columns }));
        this.#mended(was, e.tab, {}, { tab: e.tab, columns: new Set(e.columns) });
        return this.#charted(was, e.columns);
      }
      case "setColumn": {
        const t = this.#tab(e.tab);
        if (!t.columns.some((c) => c.id === e.column)) no("That column is gone.");
        const to = Object.fromEntries(Object.entries(e.to).map(([key, value]) => [key, value ?? undefined]));
        const columns = t.columns.map((c) => (c.id === e.column ? withFields(c, to) : c));
        return this.#change(withFields(t, { columns }));
      }
      case "addTab": {
        const { tabs } = was.shape;
        if (tabs.length >= TABS_MAX) no(`A sheet has up to ${TABS_MAX} tabs.`);
        const wrong = nameProblem(
          e.tab.name,
          tabs.map((t) => t.name),
        );
        if (wrong) no(wrong);
        const i = this.#after(indexOf(tabs), e.after, "tab");
        const columns = columnsPlaced(e.tab.columns.map((c) => ({ ...c, [PLACE]: "" })));
        this.#tabs(tabsPlaced([...tabs.slice(0, i), { ...e.tab, [PLACE]: "", columns }, ...tabs.slice(i)]));
        this.#set(e.tab.id, rowsPlaced(this.#fresh(e.tab.id, e.rows ?? [], new Map())));
        return this.#named(e.tab.name);
      }
      case "renameTab": {
        const t = this.#tab(e.tab);
        const name = e.name.trim();
        const wrong = nameProblem(
          name,
          was.shape.tabs.filter((x) => x !== t).map((x) => x.name),
        );
        if (wrong) no(wrong);
        this.#change(withFields(t, { name }));
        return this.#named(name);
      }
      case "moveTabs": {
        const { tabs } = was.shape;
        const at = indexOf(tabs);
        const moved = new Set(this.#places(at, e.tabs, "tab"));
        const next = moveTo(tabs, moved, this.#after(at, e.after, "tab"));
        if (next.every((t, i) => t === tabs[i])) return;
        return this.#tabs(tabsPlaced(next.map((t) => (moved.has(at.get(t.id)!) ? { ...t, [PLACE]: "" } : t))));
      }
      case "deleteTab": {
        const t = this.#tab(e.tab);
        if (was.shape.tabs.length === 1) no("A sheet keeps one tab at least.");
        const rows = new Map(was.rows);
        rows.delete(t.id);
        this.now = { ...was, shape: { ...was.shape, tabs: was.shape.tabs.filter((x) => x !== t) }, rows };
        return this.#mended(was, t.id, {});
      }
      case "setFrozen": {
        const held = frozenOf(this.#tab(e.tab));
        return this.#hold(e.tab, e.rows ?? held.rows, e.columns ?? held.columns);
      }
      case "setStyle":
        return this.#style(this.#tab(e.tab), e.rows, e.columns, e.to);
      case "mergeCells":
        return this.#merge(this.#tab(e.tab), e.rows, e.columns);
      case "splitCells": {
        const t = this.#tab(e.tab);
        const { ys, xs } = this.#cellsAt(t, e.rows, e.columns);
        const some = this.#merged(e.tab).filter(
          ({ area }) =>
            ys.some((y) => y >= area.top && y <= area.bottom) && xs.some((x) => x >= area.left && x <= area.right),
        );
        if (some.length) this.now = split(was, t, some);
        return;
      }
      case "addChart": {
        const t = this.#tab(e.tab);
        const had = inTurn(t.charts);
        if (had.length >= CHARTS_MAX) no(`A tab has up to ${CHARTS_MAX} charts.`);
        if (had.some(([name]) => name === e.id)) no("That chart is there already.");
        const fresh = headless(e.chart, t.id, was);
        const wrong = chartProblem(was, t, fresh);
        if (wrong) no(wrong);
        const last = had.at(-1)?.[1][PLACE] as string | undefined;
        const chart = { [PLACE]: keyBetween(last ?? null, null), id: e.id, ...fresh };
        return this.#change(withChart(t, e.id, chart));
      }
      case "setChart": {
        const [t, chart] = this.#chart(e.tab, e.chart);
        const to = Object.fromEntries(Object.entries(e.to).map(([key, value]) => [key, value ?? undefined]));
        const now = withFields(chart, to);
        const next = chartProblem(was, t, chart) ? now : headless(now, t.id, was);
        const wrong = chartProblem(was, t, next, chart);
        if (wrong) no(wrong);
        return this.#change(withChart(t, e.chart, next));
      }
      case "deleteChart": {
        const [t] = this.#chart(e.tab, e.chart);
        const left = without(t.charts as Row, new Set([e.chart]));
        return this.#change(withFields(t, { charts: Object.keys(left).length ? left : undefined }));
      }
    }
  }
  #chart(tab: string, name: string): [Tab, Row] {
    const t = this.#tab(tab);
    const chart = isKeyed(t.charts) && Object.hasOwn(t.charts, name) ? t.charts[name] : undefined;
    return [t, isThing(chart) ? chart : no("That chart is gone.")];
  }
  #style(t: Tab, rows: readonly string[] | null, columns: readonly string[] | null, to: Look): void {
    for (const color of [to.fill, to.color]) if (color != null && !colorOf(color)) no("That isn't a color.");
    const { ys, xs } = this.#cellsAt(t, rows ?? [], columns ?? []);
    if (rows && columns && (this.#written += ys.length * xs.length) > CELLS_MAX)
      no(`Up to ${count(CELLS_MAX)} cells change at once.`);
    const under = new Set<number>();
    const at = (y: number, x: number) => y * COLUMNS_MAX + x;
    // Of a merged cell, it's the first one's color that counts.
    for (const { area } of this.#merged(t.id))
      for (let y = area.top; y <= area.bottom; y++)
        for (let x = area.left; x <= area.right; x++) if (y > area.top || x > area.left) under.add(at(y, x));
    const which = { rows: rows && new Set(ys), columns: columns && new Set(xs) };
    this.now = styled(this.now, t.id, { ...which, isUnder: (y, x) => under.has(at(y, x)) }, to);
  }
  #merge(t: Tab, rows: readonly string[], columns: readonly string[]): void {
    const { ys, xs } = this.#cellsAt(t, rows, columns);
    const area: Area = { top: ys[0], bottom: ys.at(-1)!, left: xs[0], right: xs.at(-1)! };
    if (ys.length * xs.length < 2) no("Select two cells or more to merge them.");
    if (area.bottom - area.top >= ys.length || area.right - area.left >= xs.length)
      no("Only cells next to each other can be merged.");
    if (ys.length * xs.length > CELLS_MAX) no(`Up to ${count(CELLS_MAX)} cells are merged at once.`);
    const inside = this.#merged(t.id).filter((m) => meet(m.area, area));
    if (inside.some((m) => within(area, m.area))) return;
    if (inside.some((m) => !within(m.area, area))) no("Some of them are part of a merged cell: select all of that.");
    this.now = apartIn(
      this.now,
      t.id,
      inside.map(({ row, column }) => [row, column]),
    );
    const list = rowsIn(this.now, t.id);
    const typed = ys.flatMap((y) =>
      xs.flatMap((x) => {
        const cell = cellOf(list[y], t.columns[x].id);
        return cell == null || isSpill(cell) ? [] : [{ y, x, cell }];
      }),
    );
    const [first, ...others] = typed;
    // What names the first of them names the merged cell.
    const block = (y: number, x: number): BlockAt => ({ tab: t.id, rows: [list[y].id], columns: [t.columns[x].id] });
    if (first && (first.y > area.top || first.x > area.left))
      this.#moveCells(block(first.y, first.x), block(area.top, area.left), true);
    this.#write(
      this.#tab(t.id),
      others.map(({ y, x }): CellAt => [list[y].id, t.columns[x].id, null]),
    );
    this.now = mergedInto(this.now, this.#tab(t.id), area);
    if (!others.length) return;
    const words = shown(first.cell).replace(/\s+/g, " ").trim();
    const said = words.length > 40 ? `${words.slice(0, 40).trimEnd()}…` : words;
    const cleared = others.length === 1 ? "another one was" : `${count(others.length)} others were`;
    this.said.push(`The merged cell keeps ${said ? `“${said}”` : "the first of them"}, and ${cleared} cleared.`);
  }
  #hold(tab: string, rows: number, columns: number): void {
    const t = this.#tab(tab);
    const had = isObj(t.frozen) ? t.frozen : {};
    const [down, across] = [Math.min(50, Math.max(0, rows)), Math.min(20, Math.max(0, columns))];
    const now = withFields(had, { rows: down || undefined, columns: across || undefined });
    this.#change(withFields(t, { frozen: Object.keys(now).length ? now : undefined }));
  }
  // Rows sorted: they go to each other's places. As spreadsheets have it, a formula that moved names the cells beside where
  // it is now, and what else names cells here, the places that it named, whatever's there now.
  #order(was: Book, tab: string, ids: readonly string[]): void {
    const rows = rowsIn(was, this.#tab(tab).id);
    const at = indexOf(rows);
    const order = [...new Set(ids)].map((id) => at.get(id) ?? no("That row is gone."));
    const slots = [...order].sort((a, b) => a - b);
    const sorted = new Set(slots);
    for (const { area } of this.#merged(tab)) {
      if (area.top === area.bottom) continue;
      for (let y = area.top; y <= area.bottom; y++)
        if (sorted.has(y))
          no(`Rows ${area.top + 1} to ${area.bottom + 1} share a merged cell, so they can't be sorted.`);
    }
    const next = [...rows];
    const down = new Map<string, number>(); // how far each row went
    slots.forEach((y, n) => {
      const r = rows[order[n]];
      if (order[n] === y) return;
      next[y] = { ...r, at: rows[y].at };
      down.set(r.id, y - order[n]);
    });
    if (!down.size) return;
    this.#set(tab, rowsInTurn(next));
    const now = this.now;
    this.#refs((ref, own, row, what) => {
      // What it fills, and its merged cells, are with the row.
      if (what === "spill" || what === "merged" || (own !== tab && !ref.includes(`«${tab}!`))) return ref;
      const by = what === "formula" && own === tab ? (down.get(row!.id) ?? 0) : 0;
      return ref.includes("«") ? kept(shifted(addressed(ref, own, was), by, 0), own, now) : ref;
    });
  }

  // A block goes over another: its cells, how they look, and the merged ones among them. Formulas and charts go on naming
  // the cells that they do, wherever those are now, and so does a conditional format that's for cells in it alone.
  #moveCells(from: BlockAt, to: BlockAt, alone = false): void {
    const [here, there] = [this.#tab(from.tab), this.#tab(to.tab)];
    if (from.columns.length !== to.columns.length) no(`A tab has up to ${COLUMNS_MAX} columns.`);
    if (from.rows.length !== to.rows.length) no("Those aren't as many rows.");
    if ((this.#written += from.rows.length * from.columns.length) > CELLS_MAX)
      no(`Up to ${count(CELLS_MAX)} cells go in at once.`);
    for (const [{ tab, rows, columns }, on] of [[from, here] as const, [to, there] as const]) {
      this.#places(indexOf(rowsIn(this.now, tab)), rows, "row");
      this.#places(indexOf(on.columns), columns, "column");
    }
    const [rows, columns] = [from.rows, from.columns].map((ids, i) => {
      const those = i ? to.columns : to.rows;
      return new Map(ids.map((id, n) => [id, those[n]]));
    });
    const was = this.now;
    const along = carrier(was, { from: here.id, to: there.id, rows, columns });
    this.#refs((ref, own, row, what, column) => {
      // A chart lies where it lay.
      if (what === "place" || what === "format") return ref;
      const goes = own === here.id && !!row && rows.has(row.id) && columns.has(column);
      const on = goes ? there.id : own;
      if (what === "formula" || what === "labels" || what === "values") return along.to(ref, own, on);
      // A merged cell goes whole. And with a formula go the cells that it fills: where they stay, it fills others then.
      if (!along.has(ref, own)) return ref;
      return goes ? along.to(ref, own, on) : what === "spill" ? null : ref;
    });
    this.now = movedCells(was, this.now, from, to, along, alone);
    if (here === there) this.#change(movedFormats(this.#tab(here.id), rows, columns, along));
  }

  // Cells, each checked. One that a formula elsewhere fills is that formula's: clearing it changes nothing.
  #write(t: Tab, cells: readonly CellAt[]): void {
    if ((this.#written += cells.length) > CELLS_MAX) no(`Up to ${count(CELLS_MAX)} cells go in at once.`);
    const rows = rowsIn(this.now, t.id);
    const at = indexOf(rows);
    const columns = indexOf(t.columns);
    const next = new Map<number, Row>();
    for (const [row, column, given] of cells) {
      const y = at.get(row) ?? no("That row is gone.");
      if (!columns.has(column)) no("That column is gone.");
      const line = next.get(y) ?? rows[y].cells;
      const was = Object.hasOwn(line, column) ? (line[column] as Cell) : undefined;
      // One that names a blank cell may name a row that's there since.
      const blank = isFormula(given) && given.formula.includes("#");
      const cell = blank
        ? { ...given, formula: inPlace(given.formula, t.id, this.now, this.now) }
        : given || (given === "" ? null : given);
      if (cell == null ? was == null || isSpill(was) : isSpill(cell) || alike(was, cell)) continue;
      const wrong = cell == null ? null : cellProblem(cell);
      if (wrong) no(`"${t.name}" can't hold that: ${wrong}.`);
      const copy = next.get(y) ?? { ...line };
      if (cell == null) delete copy[column];
      else put(copy, column, cell);
      next.set(y, copy);
    }
    if (!next.size) return;
    const out = [...rows];
    for (const [y, now] of next) out[y] = withFields(rows[y], { cells: now });
    this.#set(t.id, out);
  }
  // New rows, checked. They get their places after.
  #fresh(tab: string, rows: readonly NewRow[], at: ReadonlyMap<string, number>): SheetRow[] {
    const t = this.#tab(tab);
    return rows.map(({ id, cells = {}, head }) => {
      if (at.has(id)) no("That row is there already.");
      for (const cell of Object.values(cells)) {
        const wrong = cellProblem(cell);
        if (wrong) no(`"${t.name}" can't hold that: ${wrong}.`);
      }
      return { id, at: "", cells, ...(head ? { head } : {}) };
    });
  }
  // What names a tab there wasn't, now that there is.
  #named(name: string): void {
    const says = name.toLowerCase().replace(/'/g, "''");
    const now = this.now;
    this.#refs((ref, own, _, what) => {
      if (ref.includes("«") || !ref.includes("!") || !ref.toLowerCase().includes(says)) return ref;
      if (what === "formula") return kept(addressed(ref, own, now), own, now);
      return `=${rangeKept(ref.slice(1), own, now) ?? ref.slice(1)}`;
    });
  }
  // A conditional format goes with a column that it looks at.
  #untested(tab: string, columns: ReadonlySet<string>): void {
    const t = this.#tab(tab);
    if (!isObj(t.conditionalFormats)) return;
    const gone = Object.entries(t.conditionalFormats).filter(
      ([, rule]) => isObj(rule) && columnsTested(rule).some((id) => columns.has(id)),
    );
    if (!gone.length) return;
    const left = without(t.conditionalFormats, new Set(gone.map(([name]) => name)));
    this.#change(withFields(t, { conditionalFormats: Object.keys(left).length ? left : undefined }));
  }
}
/** Places next to each other, as runs: [first, last]. */
export function runsOf(places: Iterable<number>): [number, number][] {
  const out: [number, number][] = [];
  for (const y of [...places].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && last[1] === y - 1) last[1] = y;
    else out.push([y, y]);
  }
  return out;
}

/* ---------- sorting ---------- */

/**
 * A tab's rows that a sort puts in order. It leaves headers and frozen rows where they are, and at the end the ones that sum
 * up the rest: sorted in among them, a total would no longer be of them.
 */
export function sortable(book: Book, tab: string): SheetRow[] {
  const t = tabIn(book, tab);
  if (!t) return [];
  const held = frozenOf(t).rows;
  const at = indexOf(t.columns);
  const rows = rowsIn(book, tab).flatMap((r, y) => (isHead(r) || y < held ? [] : [{ r, y }]));
  const blank = ({ r }: { r: SheetRow }) => Object.values(r.cells).every((c) => !isFormula(c) && valueOf(c) == null);
  // A total is over cells above it in its own column. A running sum, which every row may have, is over another column's.
  const sums = ({ r, y }: { r: SheetRow; y: number }) =>
    Object.entries(r.cells).some(([id, c]) => {
      const x = at.get(id);
      if (x == null || !isFormula(c)) return false;
      return refsIn(addressed(c.formula, tab, book)).some(
        ({ tab: on, area }) =>
          (on == null || on === t.name) &&
          area.left <= x &&
          x <= area.right &&
          area.bottom < y &&
          area.bottom > Math.max(area.top, rows[0].y),
      );
    });
  let n = rows.length;
  while (n && (blank(rows[n - 1]) || sums(rows[n - 1]))) n--;
  return rows.slice(0, n).map(({ r }) => r);
}

const isMoment = (v: unknown): boolean => isObj(v) && ("date" in v || "time" in v || "dateTime" in v);
const rank = (v: Value | null): number => {
  if (v == null) return 9;
  if (typeof v === "number" || isMoment(v) || (isObj(v) && "number" in v)) return 0;
  return typeof v === "boolean" ? 2 : isObj(v) && "error" in v ? 3 : 1;
};
/**
 * Rows in order of what they hold in a column: numbers and dates, then words, then true and false, and blank ones last
 * whichever way it goes. Alike, they stay as they were.
 */
export function sortedBy(rows: readonly SheetRow[], column: string, down: boolean, locale: string): string[] {
  const words = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  const keyOf = (v: Value | null, k: number): number | string => {
    if (k === 2) return Number(v);
    if (k !== 0) return shown(v);
    if (isMoment(v)) return serialOf(msFrom(v as Parameters<typeof msFrom>[0]) ?? 0);
    return typeof v === "number" ? v : (v as { number: number }).number;
  };
  return rows
    .map((r, i) => {
      const v = valueOf(cellOf(r, column));
      const k = rank(v);
      return { id: r.id, i, k, key: keyOf(v, k) };
    })
    .sort((a, b) => {
      if (a.k === 9 || b.k === 9) return a.k === b.k ? a.i - b.i : a.k - b.k;
      const by =
        a.k - b.k ||
        (typeof a.key === "number" && typeof b.key === "number"
          ? a.key - b.key
          : words.compare(String(a.key), String(b.key)));
      return (down ? -by : by) || a.i - b.i;
    })
    .map((x) => x.id);
}
