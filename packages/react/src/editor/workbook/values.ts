// What formulas come to, put in a sheet's cells: by the calculator (../calc), which hears of each change a little after it's
// made. So an answer goes only where its formula still is, and never over what somebody typed since.

import { difference, GONE, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { bookOf, pathOf, rowsIn, tabIn } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isSpill } from "./cells.js";
import type { Cell, Tab } from "./cells.js";
import { mergedOf } from "./looks.js";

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
// The places that a merged cell covers, which nothing goes in.
function covered(book: Book, tab: Tab): Set<string> {
  const [rows, out] = [rowsIn(book, tab.id), new Set<string>()];
  for (const { area } of mergedOf(book, tab))
    for (let y = area.top; y <= area.bottom; y++)
      for (let x = area.left; x <= area.right; x++)
        if (y !== area.top || x !== area.left) out.add(pathOf(rows[y].id, tab.columns[x].id));
  return out;
}
/** What puts these in `rows`. */
export function valued(rows: Rows, cells: Iterable<CellAt>): RowChanges {
  const out: Record<string, RowChange> = {};
  const book = bookOf(rows);
  const under = new Map<string, Set<string>>();
  for (const [id, row, column, cell] of cells) {
    const [path, tab] = [pathOf(id, row), tabIn(book, id)];
    const r = rows.get(path) as Row | undefined;
    if (!r || !tab?.columns.some((c) => c.id === column)) continue;
    const change = changeOf(cellOf(r as { cells: Record<string, Cell> }, column), cell);
    if (change === undefined) continue;
    if (isSpill(cell)) {
      if (!under.has(id)) under.set(id, covered(book, tab));
      if (under.get(id)!.has(pathOf(row, column))) continue;
    }
    const { set, when } = (out[path] ??= { set: { cells: {} }, when: {} }) as { set: { cells: Row }; when: Row };
    put(set.cells, column, change);
    put(when, column, isFormula(cell) ? cell.formula : "");
  }
  return out;
}
