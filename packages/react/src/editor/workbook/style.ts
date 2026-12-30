// The colors that somebody picks for cells, for whole rows, or for whole columns. A cell takes its column's, then its row's,
// then its own (../../sheet-looks.ts), so what's picked for a whole column is that column's: the rows that come have it too.
// What single cells say of it goes, or they'd be another color still.
//
// Nothing says "no color" over one that a row or a column gives. So where some of its cells are to have none, the others get
// it for themselves, and the row or the column has none any more.

import { isObj, own, put } from "../rows.js";
import type { Row } from "../rows.js";
import { rowsIn, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { colorOf, isHead } from "./cells.js";
import type { Column, SheetRow } from "./cells.js";

/** What's behind the cells, and their words: null for none, and one that isn't there stays as it is. */
export interface Look {
  readonly fill?: string | null;
  readonly color?: string | null;
}
export const LOOKS = ["fill", "color"] as const;
type Key = (typeof LOOKS)[number];
/** Which rows and columns, by where they are: null for all, those that aren't there yet too. */
export interface Which {
  readonly rows: ReadonlySet<number> | null;
  readonly columns: ReadonlySet<number> | null;
  /** Cells that nobody sees, under a merged one: they need none of their own. */
  readonly isUnder?: (row: number, column: number) => boolean;
}

/** What a style has that's a color. */
export const colorIn = (style: unknown, key: Key): string | undefined =>
  isObj(style) ? colorOf(own(style, key)) : undefined;
const some = (fields: Row): Row | undefined => (Object.keys(fields).length ? fields : undefined);
// What else it says stays, and so does what's no color.
const dyed = (style: unknown, key: Key, color: string | undefined): unknown =>
  colorIn(style, key) === color ? style : some(withFields(isObj(style) ? style : {}, { [key]: color }));
const styleIn = (r: SheetRow, column: string): unknown => (isObj(r.styles) ? own(r.styles, column) : undefined);
/** What a cell has of its row and its column, before its own. */
export const givenTo = (r: SheetRow, column: Column, key: Key): string | undefined =>
  colorIn(r.style, key) ?? (isHead(r) ? undefined : colorIn(column.style, key));
/** The color that a cell has, but for conditional formats. */
export const colorAt = (r: SheetRow, column: Column, key: Key): string | undefined =>
  colorIn(styleIn(r, column.id), key) ?? givenTo(r, column, key);

const withStyle = <T extends SheetRow | Column>(one: T, style: unknown): T =>
  one.style === style ? one : withFields(one, { style });
function withStyles(r: SheetRow, styles: ReadonlyMap<string, unknown>): SheetRow {
  if (!styles.size) return r;
  const all: Row = isObj(r.styles) ? { ...r.styles } : {};
  for (const [column, style] of styles) {
    if (style === undefined) delete all[column];
    else put(all, column, style);
  }
  return withFields(r, { styles: some(all) });
}

/** `book` with some of a tab's cells in other colors. What's the same as it was is the same thing. */
export function styled(book: Book, id: string, which: Which, look: Look): Book {
  let out = book;
  for (const key of LOOKS) if (look[key] !== undefined) out = dyedIn(out, id, which, key, look[key] ?? undefined);
  return out;
}
function dyedIn(book: Book, id: string, which: Which, key: Key, color?: string): Book {
  const { rows: down, columns: across, isUnder } = which;
  const tab = tabIn(book, id)!;
  const [rows, columns] = [[...rowsIn(book, id)], [...tab.columns]];
  const isIn = (all: ReadonlySet<number> | null, i: number) => !all || all.has(i);
  // Cells of a row have for themselves what `to` says, by what each has.
  const give = (y: number, to: (column: Column, x: number, has: string | undefined) => string | undefined): void => {
    const r = rows[y];
    const styles = new Map<string, unknown>();
    columns.forEach((column, x) => {
      const style = styleIn(r, column.id);
      const has = colorIn(style, key);
      const now = to(column, x, has);
      if (now !== has) styles.set(column.id, dyed(style, key, now));
    });
    rows[y] = withStyles(r, styles);
  };

  // Of whole columns, it's theirs, and of whole rows. A column's isn't its headers'.
  if (!down) columns.forEach((c, x) => isIn(across, x) && (columns[x] = withStyle(c, dyed(c.style, key, color))));
  if (!across)
    rows.forEach((r, y) => {
      if (isIn(down, y)) rows[y] = withStyle(r, dyed(r.style, key, down || isHead(r) ? color : undefined));
    });
  // What gives cells a color that are to have none gives it to none, and the others it gave it to have it themselves.
  const isSeen = (y: number, x: number): boolean => !isUnder?.(y, x);
  if (color === undefined) {
    if (across)
      rows.forEach((r, y) => {
        const given = isIn(down, y) ? colorIn(r.style, key) : undefined;
        if (!given || ![...across].some((x) => isSeen(y, x))) return;
        give(y, (_, x, has) => has ?? (across.has(x) || !isSeen(y, x) ? undefined : given));
        rows[y] = withStyle(rows[y], dyed(r.style, key, undefined));
      });
    if (down) {
      const given = new Map<string, string>();
      columns.forEach((c, x) => {
        const its = isIn(across, x) ? colorIn(c.style, key) : undefined;
        if (!its || !rows.some((r, y) => down.has(y) && !isHead(r) && isSeen(y, x))) return;
        given.set(c.id, its);
        columns[x] = withStyle(c, dyed(c.style, key, undefined));
      });
      if (given.size)
        rows.forEach((r, y) => {
          if (down.has(y) || isHead(r) || colorIn(r.style, key)) return;
          give(y, (c, x, has) => has ?? (isSeen(y, x) ? given.get(c.id) : undefined));
        });
    }
  }
  // And each of them has its own where it would be another color.
  rows.forEach((r, y) => {
    if (!isIn(down, y)) return;
    // It's the row's now, or its columns', and no cell has another.
    if (r.styles === undefined && (!across || (!down && !isHead(r) && colorIn(r.style, key) === undefined))) return;
    give(y, (c, x, has) => {
      if (!isIn(across, x)) return has;
      return givenTo(rows[y], c, key) === color || !isSeen(y, x) ? undefined : color;
    });
  });

  const was = rowsIn(book, id);
  const next = columns.some((c, x) => c !== tab.columns[x]) ? withFields(tab, { columns }) : tab;
  return {
    ...book,
    shape: next === tab ? book.shape : { ...book.shape, tabs: book.shape.tabs.map((t) => (t === tab ? next : t)) },
    rows: rows.some((r, y) => r !== was[y]) ? new Map(book.rows).set(id, rows) : book.rows,
  };
}
