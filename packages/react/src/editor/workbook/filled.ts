// What's in the cells around some others: the table that they're in, and which of them may say what the others are.

import { cellNumber } from "../../sheet-cells.js";
import { isObj } from "../rows.js";
import { rowsIn } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, valueOf } from "./cells.js";
import type { Area, Cell, SheetRow, Tab } from "./cells.js";
import { isNumber } from "./chart.js";
import { mergedOf } from "./looks.js";
import type { Merged } from "./looks.js";

/** What's in a tab's cells, column by column, with the merged ones that lie over others. */
export class Filled {
  #rows: readonly SheetRow[];
  #tab: Tab;
  #merged: readonly Merged[];
  #columns = new Map<number, Set<number>>();
  constructor(book: Book, tab: Tab) {
    this.#rows = rowsIn(book, tab.id);
    this.#tab = tab;
    this.#merged = mergedOf(book, tab).filter(
      ({ area, column }) => valueOf(cellOf(this.#rows[area.top], column)) !== null,
    );
  }
  /** The rows that hold something in a column. */
  in(x: number): ReadonlySet<number> {
    let rows = this.#columns.get(x);
    if (rows) return rows;
    this.#columns.set(x, (rows = new Set()));
    const column = this.#tab.columns[x];
    if (!column) return rows;
    for (let y = 0; y < this.#rows.length; y++) if (valueOf(cellOf(this.#rows[y], column.id)) !== null) rows.add(y);
    for (const { area } of this.#merged)
      if (x >= area.left && x <= area.right) for (let y = area.top; y <= area.bottom; y++) rows.add(y);
    return rows;
  }
  under(a: Area): boolean {
    for (let x = a.left; x <= a.right; x++) {
      const rows = this.in(x);
      if (rows.size) for (let y = a.top; y <= a.bottom; y++) if (rows.has(y)) return true;
    }
    return false;
  }
}
/** The table that some cells are in: what holds something next to them, and next to that. null: there's nothing. */
export function tableAt(book: Book, tab: Tab, at: Area): Area | null {
  const [filled, rows, columns] = [new Filled(book, tab), rowsIn(book, tab.id).length, tab.columns.length];
  const has = (top: number, bottom: number, left: number, right: number): boolean =>
    top >= 0 && left >= 0 && right < columns && bottom < rows && filled.under({ top, bottom, left, right });
  if (at.top > rows || at.left > columns) return null;
  let { top, left } = at;
  let [bottom, right] = [Math.min(at.bottom, Math.max(top, rows - 1)), Math.min(at.right, Math.max(left, columns - 1))];
  for (;;) {
    if (has(top - 1, top - 1, left, right)) top--;
    else if (has(bottom + 1, bottom + 1, left, right)) bottom++;
    else if (has(top, bottom, left - 1, left - 1)) left--;
    else if (has(top, bottom, right + 1, right + 1)) right++;
    else break;
  }
  return filled.under({ top, bottom, left, right }) ? { top, bottom, left, right } : null;
}

// Whether it says what a number beside it is of: true, false and an error don't.
export const isLabel = (c: Cell | undefined): boolean => {
  const v = valueOf(c);
  return v !== null && !isNumber(c) && typeof v !== "boolean" && !(isObj(v) && "error" in v);
};
export const isYear = (c: Cell | undefined): boolean => {
  const n = cellNumber(c);
  return n !== null && Number.isInteger(n) && n >= 1900 && n <= 2100;
};
