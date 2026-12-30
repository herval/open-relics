// Where cells are, for the calculator (calc.ts): by their tab, and their row and column from 0.

import { rowsIn, tabIn } from "../workbook/book.js";
import type { Book } from "../workbook/book.js";
import { cellOf } from "../workbook/cells.js";
import type { Area, Cell, Shape } from "../workbook/cells.js";
import type { Ref } from "../workbook/refs.js";
import type { Extent } from "./engine.js";

/** A cell by its place, from 0. */
export interface Place {
  tab: string;
  y: number;
  x: number;
}
export const keyOf = (tab: string, y: number, x: number): string => `${tab} ${y} ${x}`;
export const cellAt = (book: Book, { tab, y, x }: Place): Cell | undefined => {
  const column = tabIn(book, tab)?.columns[x];
  return column && cellOf(rowsIn(book, tab)[y], column.id);
};
/** A cell by the ids of its tab, row and column. */
export const idOf = (book: Book, { tab, y, x }: Place): string =>
  `${tab}/${rowsIn(book, tab)[y]?.id}/${tabIn(book, tab)?.columns[x]?.id}`;

export interface Where {
  tab: string;
  area: Area;
}
export interface Size {
  rows: number;
  columns: number;
}
export const sizeOf = (book: Book, tab: string): Size => ({
  rows: rowsIn(book, tab).length,
  columns: tabIn(book, tab)?.columns.length ?? 0,
});
export const isWithin = (a: Size, b: Size): boolean => a.rows <= b.rows && a.columns <= b.columns;
export const areaOf = (e: Extent): Area => ({
  ...{ top: e.startRow - 1, bottom: e.endRow - 1, left: e.startColumn - 1, right: e.endColumn - 1 },
});
const tabsByName = new WeakMap<Shape, Map<string, string>>();
export function tabCalled(book: Book, name: string): string | undefined {
  let all = tabsByName.get(book.shape);
  if (!all) {
    all = new Map();
    for (const t of book.shape.tabs) if (!all.has(t.name.toLowerCase())) all.set(t.name.toLowerCase(), t.id);
    tabsByName.set(book.shape, all);
  }
  return all.get(name.toLowerCase());
}
/** Where something is that a formula names, which has an end each way (`addressed`). */
export function whereIs(book: Book, own: string, { tab: name, a, b }: Ref): Where | null {
  const tab = name === null ? own : tabCalled(book, name);
  const to = b ?? a;
  if (tab === undefined || a.row === null || a.col === null || to.row === null || to.col === null) return null;
  return { tab, area: { top: a.row, left: a.col, bottom: to.row, right: to.col } };
}
/** Places, to ask whether one of them is in an area. */
export class Spots {
  #rows = new Map<string, number[]>(); // by tab and column
  #sorted = true;
  constructor(places: Iterable<Place> = []) {
    for (const at of places) this.add(at);
  }
  add({ tab, y, x }: Place): void {
    const key = `${tab} ${x}`;
    const rows = this.#rows.get(key);
    if (rows) rows.push(y);
    else this.#rows.set(key, [y]);
    this.#sorted = false;
  }
  get none(): boolean {
    return !this.#rows.size;
  }
  in({ tab, area }: Where): boolean {
    if (!this.#sorted) for (const rows of this.#rows.values()) rows.sort((a, b) => a - b);
    this.#sorted = true;
    for (let x = area.left; x <= area.right; x++) {
      const rows = this.#rows.get(`${tab} ${x}`);
      if (rows && (rows[from(rows, area.top)] ?? Infinity) <= area.bottom) return true;
    }
    return false;
  }
  has({ tab, y, x }: Place): boolean {
    return this.in({ tab, area: { top: y, bottom: y, left: x, right: x } });
  }
}
/** Which of some numbers, in order, is the first that isn't below `least`. */
export function from(numbers: readonly number[], least: number): number {
  let [low, high] = [0, numbers.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (numbers[mid] < least) low = mid + 1;
    else high = mid;
  }
  return low;
}
export function* placesOf({ tab, area }: Where): Generator<Place> {
  for (let y = area.top; y <= area.bottom; y++) for (let x = area.left; x <= area.right; x++) yield { tab, y, x };
}
/** Those that there are. */
export const placesIn = (book: Book, { tab, area: a }: Where): Generator<Place> => {
  const [rows, columns] = [rowsIn(book, tab).length, tabIn(book, tab)?.columns.length ?? 0];
  return placesOf({ tab, area: { ...a, bottom: Math.min(a.bottom, rows - 1), right: Math.min(a.right, columns - 1) } });
};
