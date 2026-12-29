// What's left to put right once two people's changes are in one sheet: one took a column out while another typed in it, or
// wrote a formula that goes by it. The page does it (session.ts), and tells the editor's frame.

import { applied, GONE, isObj, put, same } from "../rows.js";
import type { Row, RowChange, Rows } from "../rows.js";
import { bookOf, cutPath, isKeyed, isThing, patchOf, rowsIn, SHAPE, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isSpill } from "./cells.js";
import type { Cell, SheetRow, Tab } from "./cells.js";
import { CELLS, tabWith } from "./looks.js";
import { hasIds, inPlace, isKept, LOST, mended } from "./refs.js";
import { tidied } from "./tidy.js";

/**
 * `had`: what each had before: whoever's change is in these rows already first, then whoever's came on top, where that's a
 * whole sheet too. `came`: what isn't right in these stays.
 */
export function mendedRows(rows: Rows, had: readonly Rows[], came: readonly Rows[]): Rows {
  if (had.some((one) => one === rows)) return rows;
  const patch: Record<string, RowChange> = {};
  const shape = restored(rows.get(SHAPE), had);
  if (shape) patch[SHAPE] = shape;
  let start = shape ? applied(rows, patch) : rows;
  const was = had.map((one) => bookOf(one));
  // The rows of a tab that somebody took out go too.
  const tabs = new Set(bookOf(start, had[0]).shape.tabs.map((t) => t.id));
  const gone = new Set(was.flatMap((book) => book.shape.tabs.map((t) => t.id)).filter((id) => !tabs.has(id)));
  if (gone.size) for (const path of start.keys()) if (path !== SHAPE && gone.has(cutPath(path)[0])) patch[path] = null;
  if (Object.keys(patch).length) start = applied(rows, patch);

  const book = bookOf(start, had[0]);
  let now = renamed(book, was);
  now = { ...now, rows: new Map([...now.rows].map(([tab, list]) => [tab, cellsMended(list, tab, was, now)])) };
  now = refsMended(now, was);
  now = tidied([...was, ...came.flatMap((one) => (had.includes(one) ? [] : [bookOf(one)]))], now);
  const more = patchOf(book, now);
  return Object.keys(more).length ? applied(start, more) : start === rows ? rows : start;
}

/* ---------- its shape ---------- */

// What's left of a tab or a column that's gone, as somebody changed something in it, goes too. The last one stays.
function restored(shape: unknown, had: readonly Rows[]): RowChange | undefined {
  if (!isObj(shape) || !isObj(shape.tabs)) return undefined;
  const before = had.map((one) => one.get(SHAPE)).filter(isObj);
  const tabs: Row = {};
  const cut = (list: unknown): Row | undefined => {
    if (!isObj(list)) return undefined;
    const left = Object.entries(list).filter(([, one]) => !isThing(one));
    return left.length && left.length < Object.keys(list).length
      ? Object.fromEntries(left.map(([name]) => [name, GONE]))
      : undefined;
  };
  if (!Object.values(shape.tabs).some(isThing)) return { set: { tabs: before[0].tabs } };
  for (const [id, tab] of Object.entries(shape.tabs)) {
    if (!isThing(tab)) {
      put(tabs, id, GONE);
      continue;
    }
    const set: Row = {};
    for (const key of ["columns", "charts", "conditionalFormats"]) {
      const less = cut(tab[key]);
      if (less) set[key] = less;
    }
    if (!isKeyed(tab.columns) || !Object.values(tab.columns).some(isThing)) {
      const all = before.map((one) => (isObj(one.tabs) ? one.tabs[id] : undefined)).find((one) => isObj(one));
      if (isObj(all)) set.columns = all.columns;
    }
    if (Object.keys(set).length) put(tabs, id, set);
  }
  return Object.keys(tabs).length ? { set: { tabs } } : undefined;
}
// Two tabs that got one name at once.
function renamed(book: Book, was: readonly Book[]): Book {
  const names = new Set<string>();
  let some = false;
  const tabs = book.shape.tabs.map((tab) => {
    const name = tab.name.toLowerCase();
    if (!names.has(name)) {
      names.add(name);
      return tab;
    }
    if (was.some((one) => one.shape.tabs.filter((t) => t.name.toLowerCase() === name).length > 1)) return tab;
    let n = 2;
    while (names.has(`${name} ${n}`) || book.shape.tabs.some((t) => t.name.toLowerCase() === `${name} ${n}`)) n++;
    names.add(`${name} ${n}`);
    some = true;
    return withFields(tab, { name: `${tab.name} ${n}` });
  });
  return some ? { ...book, shape: { ...book.shape, tabs } } : book;
}

/* ---------- its cells ---------- */

const KINDS = ["formula", "spill", "number", "markdown", "date", "time", "dateTime", "user", "error"] as const;
type Of = (typeof KINDS)[number];
const FIELDS: { readonly [K in Of]?: readonly string[] } = {
  formula: ["formula", "value", "format", "kept"],
  spill: ["spill", "value"],
  number: ["number", "shown"],
  user: ["user", "name"],
};
const kindsOf = (cell: unknown): Of[] => (isObj(cell) ? KINDS.filter((kind) => Object.hasOwn(cell, kind)) : []);
// A cell that two changed is one's or the other's. `before`: as it was before the last change. `theirs`: as whoever made
// that has it, where that's known.
function whole(
  cell: Cell | undefined,
  before: Cell | undefined,
  theirs: Cell | undefined,
  sure: boolean,
): Cell | undefined {
  if (!isObj(cell) || Array.isArray(cell)) return cell;
  const kinds = kindsOf(cell);
  // What fills a cell doesn't go over what somebody typed there.
  if (kinds[0] === "spill" && kinds.length === 1 && !sure && before != null && !isSpill(before)) return before;
  if (kinds.length === 1 || same(cell, before) || same(cell, theirs)) return cell;
  if (sure) return theirs;
  const fresh = kinds.filter((kind) => !kindsOf(before).includes(kind));
  // A value for a formula that isn't there any more.
  if (!fresh.length) return kinds.length || Object.hasOwn(cell, "value") ? before : cell;
  const fields = FIELDS[fresh[0]] ?? [fresh[0]];
  return Object.fromEntries(Object.entries(cell).filter(([key]) => fields.includes(key))) as unknown as Cell;
}
function cellsMended(list: readonly SheetRow[], id: string, was: readonly Book[], now: Book): readonly SheetRow[] {
  const [ours, theirs] = was;
  const columns = new Set(tabIn(now, id)!.columns.map((c) => c.id));
  const known = new Set(was.flatMap((book) => tabIn(book, id)?.columns.map((c) => c.id) ?? []));
  const less = [...known].some((column) => !columns.has(column));
  if (list === rowsIn(ours, id) && !less) return list;
  const had = was.map((book) => new Map(rowsIn(book, id).map((r) => [r.id, r])));
  // With a column, what it had goes.
  const out = (column: string, value: unknown, before: unknown) =>
    !columns.has(column) && (known.has(column) || !isObj(before) || !same(before[column], value));
  let some = false;
  const next = list.map((r) => {
    const [before, other] = had.map((rows) => rows.get(r.id));
    if ((r === before || r === other) && !less) return r;
    const fields: Row = {};
    let cells: Row | undefined;
    for (const [column, cell] of Object.entries(r.cells)) {
      const now = out(column, cell, before?.cells)
        ? undefined
        : whole(cell, cellOf(before, column), cellOf(other, column), !!theirs);
      if (now === cell) continue;
      cells ??= { ...r.cells };
      if (now === undefined) delete cells[column];
      else put(cells, column, now);
    }
    if (cells) fields.cells = cells;
    for (const key of ["styles", "merged"] as const) {
      const all = r[key];
      if (!isObj(all)) continue;
      const left = Object.entries(all).filter(([column, one]) => !out(column, one, before?.[key]));
      if (left.length < Object.keys(all).length) fields[key] = left.length ? Object.fromEntries(left) : undefined;
    }
    if (!Object.keys(fields).length) return r;
    some = true;
    return withFields(r, fields);
  });
  return some ? next : list;
}

/* ---------- what names cells ---------- */

function refsMended(book: Book, was: readonly Book[]): Book {
  const alike = (a: readonly { id: string }[], b: readonly { id: string }[]) =>
    a === b || (a.length === b.length && a.every(({ id }, i) => id === b[i].id));
  // As long as everything that was there is there, only what changed may name what isn't.
  const all = !was.every((one) =>
    one.shape.tabs.every((tab) => {
      const now = tabIn(book, tab.id);
      return now && alike(now.columns, tab.columns) && alike(rowsIn(book, tab.id), rowsIn(one, tab.id));
    }),
  );
  const say = (ref: string, own: string): string => {
    if (!hasIds(ref)) return ref;
    let best = ref;
    for (const one of was) {
      best = mended(ref, own, one, book);
      if (!best.includes(LOST)) break;
    }
    return best.includes("#") && !best.includes(LOST) ? inPlace(best, own, book, book) : best;
  };
  const range = (kept: string, own: string): string | null => {
    const said = say(`=${kept}`, own);
    return said.includes(LOST) ? null : said.slice(1);
  };
  const rows = new Map<string, readonly SheetRow[]>();
  for (const [tab, list] of book.rows) {
    const had = new Set(all ? [] : rowsIn(was[0], tab));
    const next = list.map((r) => (had.has(r) ? r : rowWith(r, tab, say, range)));
    rows.set(tab, next.some((r, y) => r !== list[y]) ? next : list);
  }
  const tabs = book.shape.tabs.map((tab: Tab) =>
    tabWith(tab, (kept, what) => {
      if (!isKept(kept)) return kept;
      return range(kept, tab.id) ?? (what === "place" ? placeLeft(kept, tab.id, was, book) : null);
    }),
  );
  const shape = tabs.some((tab, i) => tab !== book.shape.tabs[i]) ? { ...book.shape, tabs } : book.shape;
  return { ...book, shape, rows };
}
// Where a chart lay whose cells are all gone.
function placeLeft(kept: string, own: string, was: readonly Book[], now: Book): string | null {
  for (const one of was) {
    const at = inPlace(`=${kept}`, own, one, now);
    if (!at.includes(LOST)) return at.slice(1);
  }
  return null;
}
function rowWith(
  r: SheetRow,
  tab: string,
  say: (ref: string, own: string) => string,
  range: (kept: string, own: string) => string | null,
): SheetRow {
  let cells: Row | undefined;
  for (const [id, cell] of Object.entries(r.cells)) {
    if (isFormula(cell)) {
      const formula = say(cell.formula, tab);
      if (formula !== cell.formula) put((cells ??= { ...r.cells }), id, { ...cell, formula });
    } else if (isSpill(cell) && isKept(cell.spill) && range(cell.spill, tab) === null)
      delete (cells ??= { ...r.cells })[id];
  }
  let merged: Row | undefined;
  if (isObj(r.merged))
    for (const [id, size] of Object.entries(r.merged)) {
      if (!isObj(size) || !isKept(size[CELLS])) continue;
      const now = range(size[CELLS], tab);
      if (now === size[CELLS]) continue;
      merged ??= { ...r.merged };
      if (now === null) delete merged[id];
      else put(merged, id, { ...size, [CELLS]: now });
    }
  if (!cells && !merged) return r;
  return withFields(r, {
    ...(cells ? { cells } : {}),
    ...(merged ? { merged: Object.keys(merged).length ? merged : undefined } : {}),
  });
}
