// The cells a formula names. People and agents write addresses, =SUM(B2:B9). While a sheet is edited its formulas have the
// ids of the columns and rows those were, =SUM(«b.r2:b.r9»), so putting a row in, or moving one, rewrites no formula: the
// addresses are worked out again from where everything is. So it is with the cells of a chart, a conditional format and a
// merged cell (looks.ts).
//
//   «b.r2»   one cell          «$b.$r2»   with its $s          «t2!b.r2»   on another tab
//   «b.r2:b.r9»   a range      «b:b»   whole columns           «.r2:.r9»   whole rows     «b.r2:b»   from r2 down
//   «b.#40»   row 40, a blank one past the last (columns the same): there's no id to keep yet
//   ««   the sign itself, in a text
//
// An id with a sign in it that isn't a letter, a digit, _ or - has that by its number, between two ~.

import { COLUMNS_MAX, columnAt, letters } from "./cells.js";
import type { Area } from "./cells.js";

/** A workbook, as far as places go. */
export interface Places {
  readonly shape: { readonly tabs: readonly PlacesTab[] };
  readonly rows: ReadonlyMap<string, readonly Named[]>;
}
interface Named {
  readonly id: string;
}
interface PlacesTab extends Named {
  readonly name: string;
  readonly columns: readonly Named[];
}
/** One corner of what's named: its column and row from 0, null for a whole row or column, and whether each has its $. */
export interface End {
  col: number | null;
  row: number | null;
  colHeld: boolean;
  rowHeld: boolean;
}
/** What a formula names: a tab by its name (null: its own), a cell, or a range to `b`. */
export interface Ref {
  tab: string | null;
  a: End;
  b: End | null;
}

/* ---------- addresses ---------- */

// A tab's name without quotation marks: anything that isn't a sign in a formula.
const NAME = String.raw`[^\s'"«»()\[\]{},;:!+\-*\/^&=<>%@#]+`;
const CELL = String.raw`(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})`;
// Whole columns, or from the top of one to a cell, B:B3.
const COLUMNS = String.raw`(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?:(\$?)([1-9]\d{0,6}))?`;
const ROWS = String.raw`(\$?)([1-9]\d{0,6}):(\$?)([1-9]\d{0,6})`;
const PLACE = String.raw`(?:${CELL}(?::(\$?)([A-Za-z]{1,3})(?:(\$?)([1-9]\d{0,6}))?)?|${COLUMNS}|${ROWS})(?![\p{L}\p{N}_(.!$])`;
const REF = new RegExp(`('(?:[^']|'')+'!|${NAME}!)?${PLACE}`, "uy");
// The same place on several tabs, Jan:Mar!B2, which only Excel has: that stays as it's written.
const TABS = new RegExp(`${NAME}:${NAME}!${PLACE}`, "uy");
const WORD = /[\p{L}\p{N}_.$]+/uy;
const end = (colHeld: string, col: string | undefined, rowHeld: string, row: string | undefined): End => ({
  col: col ? columnAt(col) : null,
  row: row ? Number(row) - 1 : null,
  colHeld: colHeld === "$",
  rowHeld: rowHeld === "$",
});
const nameIn = (said: string): string =>
  said.startsWith("'") ? said.slice(1, -2).replace(/''/g, "'") : said.slice(0, -1);
function refIn(m: RegExpExecArray): Ref {
  const tab = m[1] ? nameIn(m[1]) : null;
  if (m[3]) return { tab, a: end(m[2], m[3], m[4], m[5]), b: m[7] ? end(m[6], m[7], m[8] || "", m[9]) : null };
  if (m[11]) return { tab, a: end(m[10], m[11], "", undefined), b: end(m[12], m[13], m[14] || "", m[15]) };
  return { tab, a: end("", undefined, m[16], m[17]), b: end("", undefined, m[18], m[19]) };
}

export interface Piece {
  piece: string | Ref;
  at: number;
  to: number;
}
/** A formula in its pieces: its text, and what it names. Words in quotation marks stay text. `at`: where each starts. */
export function piecesOf(formula: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  let i = 0;
  const text = (to: number) => void (to > from && out.push({ piece: formula.slice(from, to), at: from, to }));
  const past = (close: string) => {
    for (i++; i < formula.length; i++)
      if (formula[i] === close) {
        if (formula[i + 1] !== close || close === "]") break;
        i++;
      }
    i++;
  };
  while (i < formula.length) {
    const c = formula[i];
    if (c === '"' || c === "[") {
      past(c === "[" ? "]" : c);
      continue;
    }
    TABS.lastIndex = i;
    const several = TABS.exec(formula);
    if (several) {
      i += several[0].length;
      continue;
    }
    REF.lastIndex = i;
    const m = REF.exec(formula);
    const ref = m && refIn(m);
    if (ref && [ref.a.col, ref.b?.col].every((x) => x == null || x < COLUMNS_MAX)) {
      text(i);
      from = i = i + m[0].length;
      out.push({ piece: ref, at: m.index, to: i });
      continue;
    }
    if (c === "'") {
      past("'");
      continue;
    }
    WORD.lastIndex = i;
    i += WORD.exec(formula)?.[0].length || 1;
  }
  text(formula.length);
  return out;
}
const PLAIN = /^[\p{L}_][\p{L}\p{N}_]*$/u;
/** A tab's name as a formula has it. */
export const quoted = (name: string): string =>
  PLAIN.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/^(true|false|r|c|r\d*c\d*)$/i.test(name)
    ? name
    : `'${name.replace(/'/g, "''")}'`;
const endSaid = (e: End): string =>
  (e.col == null ? "" : (e.colHeld ? "$" : "") + letters(e.col)) +
  (e.row == null ? "" : (e.rowHeld ? "$" : "") + (e.row + 1));
/** One as it's written. */
export const refSaid = (r: Ref): string =>
  `${r.tab == null ? "" : `${quoted(r.tab)}!`}${endSaid(r.a)}${r.b ? `:${endSaid(r.b)}` : ""}`;
/** What a formula has where it named what's gone. */
export const LOST = "#REF!";

/* ---------- ids ---------- */

const indexes = new WeakMap<readonly Named[], Map<string, number>>();
/** Where each of a list is, by its id. */
export function indexOf(list: readonly Named[]): ReadonlyMap<string, number> {
  let m = indexes.get(list);
  if (!m) indexes.set(list, (m = new Map(list.map((x, i) => [x.id, i]))));
  return m;
}
const NONE: readonly Named[] = [];
const rowsOf = (book: Places, tab: string): readonly Named[] => book.rows.get(tab) ?? NONE;
const tabOf = (book: Places, id: string): PlacesTab | undefined => book.shape.tabs.find((t) => t.id === id);
const tabCalled = (book: Places, name: string): PlacesTab | undefined =>
  book.shape.tabs.find((t) => t.name.toLowerCase() === name.toLowerCase());

const said = (id: string): string =>
  /^[\w-]+$/.test(id) ? id : id.replace(/[^\w-]/gu, (c) => `~${c.codePointAt(0)!.toString(36)}~`);
const meant = (id: string): string =>
  id.includes("~") ? id.replace(/~([0-9a-z]+)~/g, (_, n: string) => String.fromCodePoint(parseInt(n, 36))) : id;

/** A formula as it's typed on a tab (`own`, by its id), with ids. */
export function kept(formula: string, own: string, book: Places): string {
  if (!formula.startsWith("=")) return formula;
  return piecesOf(formula)
    .map(({ piece: p, at, to }) => {
      if (typeof p === "string") return p.replaceAll("«", "««");
      const tab = p.tab == null ? tabOf(book, own) : tabCalled(book, p.tab);
      // A tab there isn't: as it's written, which comes to #REF!.
      if (!tab) return formula.slice(at, to).replaceAll("«", "««");
      const rows = rowsOf(book, tab.id);
      const name = (list: readonly Named[], i: number) => (list[i] ? said(list[i].id) : `#${i + 1}`);
      const corner = (x: End) =>
        (x.col == null ? "" : (x.colHeld ? "$" : "") + name(tab.columns, x.col)) +
        (x.row == null ? "" : `.${x.rowHeld ? "$" : ""}${name(rows, x.row)}`);
      // Its corners the right way round, so what's between them is.
      let { a, b } = p;
      if (b && a.row != null && b.row != null && a.row > b.row)
        [a, b] = [
          { ...a, row: b.row, rowHeld: b.rowHeld },
          { ...b, row: a.row, rowHeld: a.rowHeld },
        ];
      if (b && a.col != null && b.col != null && a.col > b.col)
        [a, b] = [
          { ...a, col: b.col, colHeld: b.colHeld },
          { ...b, col: a.col, colHeld: a.colHeld },
        ];
      return `«${p.tab == null ? "" : `${said(tab.id)}!`}${corner(a)}${b ? `:${corner(b)}` : ""}»`;
    })
    .join("");
}

// What a kept formula names, by its ids: "" for a whole row or column, #40 for a blank one.
interface Corner {
  col: string;
  colHeld: boolean;
  row: string;
  rowHeld: boolean;
}
interface Kept {
  tab: string | null;
  a: Corner;
  b: Corner | null;
}
// Made of strings, as what they find is: a page that says no charset reads « as other letters, in a pattern as in a string,
// but a bundler may have escaped it in the strings alone.
const CORNER = String.raw`(\$?)([\w#~-]*)(?:\.(\$?)([\w#~-]+))?`;
const IDS = new RegExp(`««|«(?:([\\w~-]+)!)?${CORNER}(?::${CORNER})?»`, "g");
const ONE = new RegExp("^«[^«»]*»$");
const keptIn = (m: ArrayLike<string | undefined>): Kept => ({
  tab: m[1] == null ? null : meant(m[1]),
  a: { col: meant(m[3] ?? ""), colHeld: !!m[2], row: meant(m[5] ?? ""), rowHeld: !!m[4] },
  b: m[0]!.includes(":") ? { col: meant(m[7] ?? ""), colHeld: !!m[6], row: meant(m[9] ?? ""), rowHeld: !!m[8] } : null,
});
// The number of a blank row or column, from 1, or 0 for one that has an id. No id that's said has a # in it.
const blankAt = (id: string): number => (/^#\d+$/.test(id) ? Number(id.slice(1)) : 0);
const idSaid = (id: string): string => (blankAt(id) ? id : said(id));
const keptSaid = (k: Kept): string => {
  const corner = (x: Corner) =>
    `${x.colHeld ? "$" : ""}${idSaid(x.col)}${x.row ? `.${x.rowHeld ? "$" : ""}${idSaid(x.row)}` : ""}`;
  return `«${k.tab == null ? "" : `${said(k.tab)}!`}${corner(k.a)}${k.b ? `:${corner(k.b)}` : ""}»`;
};
export const hasIds = (formula: string): boolean => formula.startsWith("=") && formula.includes("«");
const BY_PLACE = new RegExp("«[^«»]*(?::|#\\d)[^«»]*»");
/** Whether something in it names cells by where others are: those between two, or a blank one past the last. */
export const goesByPlace = (value: unknown): boolean =>
  typeof value === "string"
    ? BY_PLACE.test(value)
    : !!value && typeof value === "object" && Object.values(value).some(goesByPlace);
// Each thing that a formula names, as `say` has it now.
const eachOf = (formula: string, say: (k: Kept, as: string) => string): string =>
  formula.replace(IDS, (...m) => (m[0] === "««" ? "««" : say(keptIn(m as string[]), m[0] as string)));

const placeIn = (list: readonly Named[], id: string): number | null =>
  !id ? null : blankAt(id) ? blankAt(id) - 1 : (indexOf(list).get(id) ?? -1);
function endsOf(k: Kept, own: string, book: Places): { tab: PlacesTab; a: End; b: End | null } | null {
  const tab = tabOf(book, k.tab ?? own);
  if (!tab) return null;
  const rows = rowsOf(book, tab.id);
  let lost = false;
  const corner = (x: Corner): End => {
    const [col, row] = [placeIn(tab.columns, x.col), placeIn(rows, x.row)];
    lost ||= col === -1 || row === -1;
    return { col, row, colHeld: x.colHeld, rowHeld: x.rowHeld };
  };
  const [a, b] = [corner(k.a), k.b && corner(k.b)];
  return lost ? null : { tab, a, b };
}
/**
 * A kept formula with addresses, as things are in `book`: what's shown, and typed over. `ended`: for the engine, which has
 * no last row and no last column. Where a range has no end (B2:B, 3:4), it ends where its tab does.
 */
export function addressed(formula: string, own: string, book: Places, ended = false): string {
  if (!hasIds(formula)) return formula;
  return eachOf(formula, (k) => {
    const at = endsOf(k, own, book);
    if (!at) return LOST;
    const { tab, a, b } = at;
    if (ended && b) {
      a.row ??= 0;
      a.col ??= 0;
      b.row ??= Math.max(a.row, rowsOf(book, tab.id).length - 1);
      b.col ??= Math.max(a.col, tab.columns.length - 1);
    }
    return refSaid({ tab: k.tab == null ? null : tab.name, a, b });
  }).replaceAll("««", "«");
}

/** The ends that a range has now, by where its first and its last one were, or null when nothing's left of it. */
export type Ends = (first: number, last: number) => readonly [string, string] | null;
/** The cell that a formula is in, by its row's id and its column's. */
export interface Holder {
  readonly row: string;
  readonly column: string;
}
/** Rows and columns of one tab that were moved, by their ids. */
export interface Moved {
  tab: string;
  rows?: ReadonlySet<string>;
  columns?: ReadonlySet<string>;
  /** Those weren't moved together but sorted, say: a range is where it was then. */
  ends?: { readonly rows?: Ends; readonly columns?: Ends };
}
const besides = new WeakMap<ReadonlySet<string>, { was: readonly Named[]; now: readonly Named[]; of: Ends }>();
/**
 * The ends of a range that some of `ids` were moved in, or right beside what's left of it, as somebody puts a table's rows in
 * another order: all of its cells are side by side still, but for new ones. null: they aren't, or either none or all of them
 * were moved.
 */
function besideIn(was: readonly Named[], now: readonly Named[], ids: ReadonlySet<string>): Ends {
  const known = besides.get(ids);
  if (known?.was === was && known.now === now) return known.of;
  const before = indexOf(was);
  const both = now.filter(({ id }) => before.has(id));
  const at = indexOf(both);
  const moved = [...ids].filter((id) => at.has(id)).map((id) => before.get(id)!);
  const count = [0]; // of those that are there still, before each
  for (const { id } of was) count.push(count.at(-1)! + (at.has(id) ? 1 : 0));
  const of: Ends = (a, b) => {
    const its = moved.filter((i) => i >= a && i <= b);
    if (!its.length) return null;
    // The others are in the order that they were in.
    const stays = (i: number): boolean => at.has(was[i].id) && !ids.has(was[i].id);
    let [first, last] = [a, b];
    while (first <= b && !stays(first)) first++;
    if (first > b) return null;
    while (!stays(last)) last--;
    its.push(first, last);
    let [top, bottom] = [Infinity, -1];
    for (const i of its) {
      const place = at.get(was[i].id)!;
      [top, bottom] = [Math.min(top, place), Math.max(bottom, place)];
    }
    return bottom - top === count[b + 1] - count[a] - 1 ? [both[top].id, both[bottom].id] : null;
  };
  besides.set(ids, { was, now, of });
  return of;
}
/**
 * A formula whose rows, columns or tabs aren't all where they were: a range whose end was deleted, or was moved away, ends
 * at what's left of it, and one with nothing left is #REF!. Blank ones past the last keep the numbers that they have here:
 * those that they had (`placed` comes next), or by `counts` those with that many rows and columns of a tab before them.
 * `cell`: the one that the formula is in.
 */
export function mended(
  formula: string,
  own: string,
  was: Places,
  now: Places,
  moves: readonly Moved[] = [],
  counts?: ReadonlyMap<string, Count>,
  cell?: Holder,
): string {
  if (!hasIds(formula)) return formula;
  return eachOf(formula, (k, as) => {
    const id = k.tab ?? own;
    const [tab, before] = [tabOf(now, id), tabOf(was, id)];
    if (!tab) return LOST;
    const from = { rows: rowsOf(before ? was : now, id), columns: (before ?? tab).columns };
    const lists = { rows: rowsOf(now, id), columns: tab.columns };
    const to = { rows: indexOf(lists.rows), columns: indexOf(lists.columns) };
    const moved = moves.find((one) => one.tab === id);
    // The first and the last that there were in it, along one of the two.
    const span = (what: "rows" | "columns", first: string, last: string): [number, number] => {
      const place = (x: string, otherwise: number) =>
        !x || blankAt(x) ? otherwise : (indexOf(from[what]).get(x) ?? -1);
      return [place(first, 0), place(last, from[what].length - 1)];
    };
    const isIn = (what: "rows" | "columns", x: string, first: string, last: string): boolean => {
      const [i, [a, b]] = [indexOf(from[what]).get(x) ?? -1, span(what, first, last)];
      return a >= 0 && i >= a && i <= b;
    };
    // A formula that came among the cells that it names is out of them again once it's moved right beside them.
    const isOwn = (): boolean =>
      !!cell &&
      id === own &&
      isIn("rows", cell.row, k.a.row, (k.b ?? k.a).row) &&
      isIn("columns", cell.column, k.a.col, (k.b ?? k.a).col);
    // Along one of the two: where a range starts and ends now, or null when nothing's left of it.
    const along = (what: "rows" | "columns", first: string, last: string): [string, string] | null => {
      const list = from[what];
      const has = (x: string) => !x || !!blankAt(x) || to[what].has(x);
      const away = (x: string) => !!moved?.[what]?.has(x);
      if (first === last && has(first)) return [first, last];
      const [a, b] = span(what, first, last);
      // One that was sorted is in its place: those rows may be side by side again somewhere else.
      const isSorted = !!moved?.ends?.[what] && (away(first) || away(last));
      const ids = a < 0 || b < 0 || isSorted ? undefined : moved?.[what];
      const beside = ids && !isOwn() ? besideIn(list, lists[what], ids)(a, b) : null;
      if (!beside && has(first) && has(last) && !away(first) && !away(last)) return [first, last];
      const ends = beside ?? (a < 0 || b < 0 ? null : moved?.ends?.[what]?.(a, b));
      if (ends) return [first && !blankAt(first) ? ends[0] : first, last && !blankAt(last) ? ends[1] : last];
      const left = a < 0 || b < 0 ? [] : list.slice(a, b + 1).filter((x) => to[what].has(x.id) && !away(x.id));
      if (left.length)
        return [
          !has(first) || away(first) ? left[0].id : first,
          !has(last) || away(last) ? left[left.length - 1].id : last,
        ];
      // Moved whole: still the same ones, and no others where it went on to the last one, or from the first.
      if (has(first) && has(last))
        return [first && !blankAt(first) ? first : list[a].id, last && !blankAt(last) ? last : list[b].id];
      // Only blank ones past the last are left, or those to come.
      const end = counts?.get(id)?.[what] ?? list.length;
      return a >= 0 && (!last || blankAt(last) > end) ? [`#${end + 1}`, last] : null;
    };
    if (!k.b) return along("rows", k.a.row, k.a.row) && along("columns", k.a.col, k.a.col) ? as : LOST;
    const rows = along("rows", k.a.row, k.b.row);
    const columns = along("columns", k.a.col, k.b.col);
    if (!rows || !columns) return LOST;
    return keptSaid({
      tab: k.tab,
      a: { ...k.a, row: rows[0], col: columns[0] },
      b: { ...k.b, row: rows[1], col: columns[1] },
    });
  });
}

/**
 * A formula that names blank rows or columns past the last one, once `rows` and `columns` more are before them on `tab`
 * (fewer: below 0): they're where they were among the blank ones, and have an id where there's a row now.
 */
export function placed(formula: string, own: string, now: Places, tab: string, rows: number, columns: number): string {
  if (!formula.includes("#") || !hasIds(formula)) return formula;
  const to = tabOf(now, tab);
  if (!to) return formula;
  const name = (list: readonly Named[], id: string, more: number): string => {
    const at = blankAt(id) && Math.max(1, blankAt(id) + more);
    return at ? (list[at - 1]?.id ?? `#${at}`) : id;
  };
  return eachOf(formula, (k, as) => {
    if ((k.tab ?? own) !== tab) return as;
    const corner = (x: Corner): Corner => ({
      ...x,
      col: name(to.columns, x.col, columns),
      row: name(rowsOf(now, tab), x.row, rows),
    });
    return keptSaid({ tab: k.tab, a: corner(k.a), b: k.b && corner(k.b) });
  });
}
/** Other names for some rows and columns of a tab. */
export interface Names {
  readonly rows: ReadonlyMap<string, string>;
  readonly columns: ReadonlyMap<string, string>;
}
/** So many rows and columns of a tab. */
export interface Count {
  readonly rows: number;
  readonly columns: number;
}
/** A formula that has other names for what it names, and blank ones past the last with so many `more` before them: by tab. */
export const called = (
  formula: string,
  own: string,
  names: ReadonlyMap<string, Names>,
  more?: ReadonlyMap<string, Count>,
): string =>
  eachOf(formula, (k, as) => {
    const [now, by] = [names.get(k.tab ?? own), more?.get(k.tab ?? own)];
    if (!now && !by) return as;
    const name = (id: string, others?: ReadonlyMap<string, string>, n = 0): string =>
      blankAt(id) ? `#${Math.max(1, blankAt(id) + n)}` : (others?.get(id) ?? id);
    const corner = (x: Corner): Corner => ({
      ...x,
      col: name(x.col, now?.columns, by?.columns),
      row: name(x.row, now?.rows, by?.rows),
    });
    return keptSaid({ tab: k.tab, a: corner(k.a), b: k.b && corner(k.b) });
  });
/** Whether two are one formula, but for the blank rows or columns past the last one that it names, which are only numbered. */
export const alikeButBlank = (a: string, b: string): boolean => {
  const less = (formula: string) =>
    eachOf(formula, (k, as) => ([k.a, k.b].some((x) => x && (blankAt(x.col) || blankAt(x.row))) ? LOST : as));
  return a.includes("#") && less(a) !== a && eachOf(a, () => LOST) === eachOf(b, () => LOST);
};
/** A formula without the cells that it names. */
export const withoutPlaces = (formula: string): string => eachOf(formula, () => "«»");
/** Whether two formulas are the same but for which cells they name. */
export const alikeButPlaces = (a: string, b: string): boolean => a === b || withoutPlaces(a) === withoutPlaces(b);
/** Some of a tab's cells on their way to another place: where each of their rows and columns goes, by their ids. */
export interface Block {
  readonly from: string; // the tab they're on
  readonly to: string;
  readonly rows: ReadonlyMap<string, string>;
  readonly columns: ReadonlyMap<string, string>;
}
/** What becomes of a formula when a block goes somewhere else. */
export interface Carrier {
  /** Whether everything that it names is in the block. */
  has(formula: string, own: string): boolean;
  /**
   * With the cells that it names where they are then: a range goes along when it's all in the block. `on`: the tab that the
   * formula is on then, where it goes along itself.
   */
  to(formula: string, own: string, on?: string): string;
}
export function carrier(book: Places, block: Block): Carrier {
  // How many of the first so many are in it.
  const countIn = (list: readonly Named[], some: ReadonlyMap<string, string>): number[] => {
    const out = [0];
    for (const { id } of list) out.push(out.at(-1)! + (some.has(id) ? 1 : 0));
    return out;
  };
  const listsOf = (tab: string) => ({ rows: rowsOf(book, tab), columns: tabOf(book, tab)?.columns ?? NONE });
  const [lists, theirs] = [listsOf(block.from), listsOf(block.to)];
  const counts = { rows: countIn(lists.rows, block.rows), columns: countIn(lists.columns, block.columns) };
  // The ends that a range has there, or null when it isn't all in the block. One that has no end goes on to the last row
  // there too, if that's what the last one is then.
  const along = (what: "rows" | "columns", first: string, last: string): [string, string] | null => {
    const [list, others, count, to] = [lists[what], theirs[what], counts[what], block[what]];
    const place = (id: string, otherwise: number) => (id ? (indexOf(list).get(id) ?? -1) : otherwise);
    const [a, b] = [place(first, 0), place(last, list.length - 1)];
    if (a < 0 || b < a || count[b + 1] - count[a] !== b + 1 - a) return null;
    const [from, until] = [to.get(list[a].id)!, to.get(list[b].id)!];
    return [first || from !== others[0].id ? from : "", last || until !== others.at(-1)!.id ? until : ""];
  };
  const there = (k: Kept, own: string): { rows: [string, string]; columns: [string, string] } | null => {
    if ((k.tab ?? own) !== block.from) return null;
    const rows = along("rows", k.a.row, (k.b ?? k.a).row);
    const columns = rows && along("columns", k.a.col, (k.b ?? k.a).col);
    return rows && columns && { rows, columns };
  };
  return {
    has: (formula, own) =>
      [...formula.matchAll(IDS)].every((m) => m[0] === "««" || !!there(keptIn(m), own)) && hasIds(formula),
    to: (formula, own, on = own) => {
      if (!hasIds(formula)) return formula;
      return eachOf(formula, (k, as) => {
        const at = there(k, own);
        if (!at) return k.tab === null && on !== own ? keptSaid({ ...k, tab: own }) : as;
        return keptSaid({
          tab: k.tab === null && on === block.to ? null : block.to,
          a: { ...k.a, row: at.rows[0], col: at.columns[0] },
          b: k.b && { ...k.b, row: at.rows[1], col: at.columns[1] },
        });
      });
    },
  };
}
/** A formula that names the same places in another workbook, whatever's there now. */
export const inPlace = (formula: string, own: string, was: Places, now: Places): string =>
  hasIds(formula) ? kept(addressed(formula, own, was), own, now) : formula;

/* ---------- one range ---------- */

/** Cells that something other than a formula names, a chart say: with ids, or null where `range` isn't a range. */
export function rangeKept(range: unknown, own: string, book: Places): string | null {
  if (typeof range !== "string") return null;
  const [one, two, ...more] = piecesOf(`=${range}`);
  if (one?.piece !== "=" || !two || typeof two.piece === "string" || more.length) return null;
  const { tab, a } = two.piece;
  if (a.col == null || a.row == null || (tab != null && !tabCalled(book, tab))) return null;
  return kept(`=${range}`, own, book).slice(1);
}
export const isKept = (range: unknown): range is string => typeof range === "string" && ONE.test(range);
/** The ids of the column and the row that it starts at. */
export function startOf(range: string): readonly [column: string, row: string] {
  const [m] = range.matchAll(IDS);
  const { a } = keptIn(m);
  return [a.col, a.row];
}
/** The range as a file has it, or null when what it names is gone. */
export function rangeSaid(range: string, own: string, book: Places): string | null {
  const out = addressed(`=${range}`, own, book).slice(1);
  return out.includes(LOST) ? null : out;
}
/** Where a range is, and whether it goes down to the last row, wherever that is. */
export function areaIn(range: string, own: string, book: Places): { tab: string; area: Area; open: boolean } | null {
  const [m] = range.matchAll(IDS);
  const at = m && m[0] !== "««" ? endsOf(keptIn(m), own, book) : null;
  if (!at) return null;
  const { tab, a, b } = at;
  const open = !!b && b.row == null;
  const area = {
    top: a.row ?? 0,
    left: a.col ?? 0,
    bottom: open ? Math.max(a.row ?? 0, rowsOf(book, tab.id).length) - 1 : (b ?? a).row!,
    right: (b ?? a).col ?? tab.columns.length - 1,
  };
  return { tab: tab.id, area, open };
}
/** Whether two ranges have the same rows, or for one that goes across, the same columns. */
export function areBeside(one: string, other: string, own: string): boolean {
  const [a, b] = [one, other].map((range) => keptIn([...range.matchAll(IDS)][0]));
  const what = (a.b ?? a.a).row === a.a.row ? "col" : "row";
  const [here, there] = [a, b].map((k) => [k.tab ?? own, k.a[what], (k.b ?? k.a)[what]].join("\n"));
  return here === there;
}
/** A range that starts at another row, or column, than it did. */
export const startingAt = (range: string, along: "rows" | "columns", id: string): string =>
  eachOf(range, (k) => keptSaid({ ...k, a: { ...k.a, [along === "rows" ? "row" : "col"]: id }, b: k.b ?? k.a }));
/** The range that's there, with ids. `named`: it's another tab's. `open`: it goes on down to the last row. */
export function rangeAt(a: Area, on: string, book: Places, named = false, open = false): string {
  const at = tabOf(book, on)!;
  const rows = rowsOf(book, on);
  const corner = (row: number | null, col: number): Corner => ({
    col: at.columns[col]?.id ?? `#${col + 1}`,
    row: row === null ? "" : (rows[row]?.id ?? `#${row + 1}`),
    colHeld: false,
    rowHeld: false,
  });
  return keptSaid({ tab: named ? on : null, a: corner(a.top, a.left), b: corner(open ? null : a.bottom, a.right) });
}

/* ---------- a formula somewhere else ---------- */

/** A formula with addresses, copied `down` rows and `right` columns: what has no $ moves with it. */
export function shifted(formula: string, down: number, right: number): string {
  if (!formula.startsWith("=") || (!down && !right)) return formula;
  return piecesOf(formula)
    .map(({ piece: p }) => {
      if (typeof p === "string") return p;
      let lost = false;
      const corner = (x: End): End => {
        const col = x.col == null || x.colHeld ? x.col : x.col + right;
        const row = x.row == null || x.rowHeld ? x.row : x.row + down;
        lost ||= (col ?? 0) < 0 || (row ?? 0) < 0 || (col ?? 0) >= COLUMNS_MAX;
        return { ...x, col, row };
      };
      const ref: Ref = { tab: p.tab, a: corner(p.a), b: p.b && corner(p.b) };
      return lost ? LOST : refSaid(ref);
    })
    .join("");
}
/** What a formula with addresses names, each with the part of its text that says so, to outline it. */
export function refsIn(formula: string): { tab: string | null; area: Area; at: number; to: number }[] {
  if (!formula.startsWith("=")) return [];
  return piecesOf(formula).flatMap(({ piece: p, at, to }) => {
    if (typeof p === "string") return [];
    const b = p.b ?? p.a;
    const rows = [p.a.row ?? 0, b.row ?? Number.MAX_SAFE_INTEGER];
    const cols = [p.a.col ?? 0, b.col ?? Number.MAX_SAFE_INTEGER];
    const area = {
      top: Math.min(...rows),
      bottom: Math.max(...rows),
      left: Math.min(...cols),
      right: Math.max(...cols),
    };
    return [{ tab: p.tab, area, at, to }];
  });
}
