// What formulas come to, put in a sheet's cells: by the calculator (../calc), which hears of each change a little after it's
// made. So an answer goes only where its formula still is, and never over what somebody typed since.

import { difference, GONE, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { bookOf, pathOf, rowsIn, tabIn } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isSpill } from "./cells.js";
import type { Cell, Tab } from "./cells.js";
import { mergedOf } from "./looks.js";
import { areaIn } from "./refs.js";

export type CellAt = readonly [tab: string, row: string, column: string, cell: Cell | null];

// What makes `cell` of the one that's there now, or undefined when it's not for that one, or the same.
function changeOf(now: Cell | undefined, cell: Cell | null): unknown {
  if (isFormula(cell)) {
    if (!isFormula(now) || now.formula !== cell.formula) return undefined;
    const { kept: _, ...rest } = now;
    const to = { ...rest, value: cell.value, ...(cell.kept ? { kept: true } : {}) };
    return same(now, to) ? undefined : difference(now as unknown as Row, to);
  }
  if (now != null && !isSpill(now)) return undefined;
  if (cell === null) return now === undefined ? undefined : GONE;
  if (now == null) return cell;
  return same(now, cell) ? undefined : difference(now as unknown as Row, cell as unknown as Row);
}
/** The cells that a merged one covers, which nothing goes in: each row's id and column's id, by both. */
export function covered(book: Book, tab: Tab): Map<string, readonly [row: string, column: string]> {
  const [rows, out] = [rowsIn(book, tab.id), new Map<string, readonly [string, string]>()];
  for (const { area } of mergedOf(book, tab))
    for (let y = area.top; y <= area.bottom; y++)
      for (let x = area.left; x <= area.right; x++) {
        const at = [rows[y].id, tab.columns[x].id] as const;
        if (y !== area.top || x !== area.left) out.set(pathOf(...at), at);
      }
  return out;
}
/** A formula, by its cell's ids. */
export interface FormulaAt {
  readonly tab: string;
  readonly row: string;
  readonly column: string;
  readonly formula: string;
}
/** The one that fills a cell, as that says it, while it's there. */
export function fillerOf(book: Book, tab: Tab, spill: string): FormulaAt | undefined {
  const { top = -1, left = -1 } = areaIn(spill, tab.id, book)?.area ?? {};
  const [row, column] = [rowsIn(book, tab.id)[top], tab.columns[left]];
  const cell = row && column && cellOf(row, column.id);
  return isFormula(cell) ? { tab: tab.id, row: row.id, column: column.id, formula: cell.formula } : undefined;
}
/** What puts these in `rows`. Nothing's filled under a merged cell, or by a formula that isn't there any more. */
export function valued(rows: Rows, cells: Iterable<CellAt>): RowChanges {
  const out: Record<string, RowChange> = {};
  const book = bookOf(rows);
  const under = new Map<string, ReadonlyMap<string, unknown>>();
  const there = new Map<string, boolean>();
  const isFilled = (tab: Tab, spill: string, row: string, column: string): boolean => {
    if (!under.has(tab.id)) under.set(tab.id, covered(book, tab));
    if (under.get(tab.id)!.has(pathOf(row, column))) return false;
    const key = `${tab.id} ${spill}`;
    if (!there.has(key)) there.set(key, !!fillerOf(book, tab, spill));
    return there.get(key)!;
  };
  for (const [id, row, column, said] of cells) {
    const [path, tab] = [pathOf(id, row), tabIn(book, id)];
    const r = rows.get(path) as Row | undefined;
    if (!r || !tab?.columns.some((c) => c.id === column)) continue;
    const cell = isSpill(said) && !isFilled(tab, said.spill, row, column) ? null : said;
    const change = changeOf(cellOf(r as { cells: Record<string, Cell> }, column), cell);
    if (change === undefined) continue;
    const { set, when } = (out[path] ??= { set: { cells: {} }, when: {} }) as { set: { cells: Row }; when: Row };
    put(set.cells, column, change);
    put(when, column, isFormula(cell) ? cell.formula : "");
  }
  return out;
}
