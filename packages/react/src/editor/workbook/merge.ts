// Merged cells as somebody makes them, or takes them apart. What's under one is gone by then (edits.ts): it hides nothing.

import { isObj, own, put } from "../rows.js";
import type { Row } from "../rows.js";
import { rowsIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isSpill } from "./cells.js";
import type { Area, SheetRow, Tab } from "./cells.js";
import { CELLS } from "./looks.js";
import type { Merged } from "./looks.js";
import { rangeAt } from "./refs.js";
import { colorAt, LOOKS, styled } from "./style.js";

const withRows = (book: Book, tab: string, rows: readonly SheetRow[]): Book => ({
  ...book,
  rows: new Map(book.rows).set(tab, rows),
});

/** The cells of an area as one. What a formula elsewhere filled under it goes, and the colors that nobody would see. */
export function mergedInto(book: Book, tab: Tab, area: Area): Book {
  const rows = [...rowsIn(book, tab.id)];
  const columns = tab.columns.slice(area.left, area.right + 1).map(({ id }) => id);
  for (let y = area.top; y <= area.bottom; y++) {
    const under = new Set(y === area.top ? columns.slice(1) : columns);
    const { cells, styles } = rows[y];
    const less = (fields: Row, goes: (id: string) => boolean): Row | undefined =>
      Object.keys(fields).some(goes)
        ? Object.fromEntries(Object.entries(fields).filter(([id]) => !goes(id)))
        : undefined;
    const left = less(cells, (id) => under.has(id) && isSpill(cellOf(rows[y], id)));
    const looks = isObj(styles) ? less(styles, (id) => under.has(id)) : undefined;
    if (!left && !looks) continue;
    rows[y] = withFields(rows[y], {
      ...(left ? { cells: left } : {}),
      ...(looks ? { styles: Object.keys(looks).length ? looks : undefined } : {}),
    });
  }
  const first = rows[area.top];
  const all: Row = isObj(first.merged) ? { ...first.merged } : {};
  const had = own(all, columns[0]);
  put(all, columns[0], { ...(isObj(had) ? had : {}), [CELLS]: rangeAt(area, tab.id, book) });
  rows[area.top] = withFields(first, { merged: all });
  return withRows(book, tab.id, rows);
}

/** Without some merged cells, by the ids of the row and the column that each starts in. */
export function without(book: Book, tab: string, some: readonly (readonly [row: string, column: string])[]): Book {
  if (!some.length) return book;
  const gone = new Map<string, Set<string>>();
  for (const [row, column] of some) gone.set(row, (gone.get(row) ?? new Set()).add(column));
  const rows = rowsIn(book, tab).map((r) => {
    const columns = gone.get(r.id);
    if (!columns || !isObj(r.merged)) return r;
    const left = Object.entries(r.merged).filter(([column]) => !columns.has(column));
    return withFields(r, { merged: left.length ? Object.fromEntries(left) : undefined });
  });
  return withRows(book, tab, rows);
}

/** Taken apart, each of a merged cell's cells has the colors that it had. */
export function split(book: Book, tab: Tab, some: readonly Merged[]): Book {
  let out = without(
    book,
    tab.id,
    some.map(({ row, column }) => [row, column]),
  );
  for (const { area, column } of some) {
    const first = rowsIn(book, tab.id)[area.top];
    const its = tab.columns.find(({ id }) => id === column)!;
    const has = LOOKS.flatMap((key) => {
      const color = colorAt(first, its, key);
      return color ? [[key, color] as const] : [];
    });
    const from = (first: number, last: number) =>
      new Set(Array.from({ length: last - first + 1 }, (_, i) => first + i));
    const which = { rows: from(area.top, area.bottom), columns: from(area.left, area.right) };
    if (has.length) out = styled(out, tab.id, which, Object.fromEntries(has));
  }
  return out;
}
