// What's left to put right once two people's changes are in one sheet: one took a column out while another typed in it, or
// wrote a formula that goes by it. The page does it (session.ts), and tells the editor's frame.

import { applied, GONE, isGone, isObj, own, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { grouped } from "./align.js";
import { bookOf, cutPath, isKeyed, isThing, patchOf, rowsIn, SHAPE, tabIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { cellOf, isFormula, isSpill, PLACE } from "./cells.js";
import type { Cell, SheetRow, Spill, Tab, Value } from "./cells.js";
import { even } from "./even.js";
import { CELLS, tabWith } from "./looks.js";
import type { For, Says } from "./looks.js";
import {
  addressed,
  alikeButBlank,
  areBeside,
  called,
  hasIds,
  indexOf,
  inPlace,
  isKept,
  kept,
  LOST,
  mended,
  shifted,
  startOf,
} from "./refs.js";
import type { Count, Ends, Holder, Moved, Names } from "./refs.js";
import { tidied } from "./tidy.js";

/**
 * How these rows came to be. `both`: two people's changes were put together, on the page, for good. `crossed`: so were they,
 * but the second one's may be what the app made of the two, as nobody has seen it. `for now`: they were in the editor's
 * frame, until the page has done that. `back`: something is undone, or done again.
 */
export type Mending = "both" | "crossed" | "for now" | "back";
/**
 * `had`: what each had before: whoever's change is in these rows already first, then whoever's came on top, where that's a
 * whole sheet too. `before`: what isn't right in these stays. With `back` nobody's came on top: these are as `had[1]` was,
 * where that's given, but for what was changed since.
 */
export function mendedRows(rows: Rows, had: readonly Rows[], before: readonly Rows[], how: Mending = "both"): Rows {
  if (had.some((one) => one === rows)) return rows;
  const patch: Record<string, RowChange> = {};
  const shape = restored(rows.get(SHAPE), had);
  if (shape) patch[SHAPE] = shape;
  let start = shape ? applied(rows, patch) : rows;
  const was = had.map((one) => bookOf(one, had[0]));
  // The rows of a tab that somebody took out go too.
  const tabs = new Set(bookOf(start, had[0]).shape.tabs.map((t) => t.id));
  const gone = new Set(was.flatMap((book) => book.shape.tabs.map((t) => t.id)).filter((id) => !tabs.has(id)));
  if (gone.size) for (const path of start.keys()) if (path !== SHAPE && gone.has(cutPath(path)[0])) patch[path] = null;
  if (Object.keys(patch).length) start = applied(rows, patch);

  const book = bookOf(start, had[0]);
  let now = renamed(book, was);
  now = { ...now, rows: new Map([...now.rows].map(([tab, list]) => [tab, cellsMended(list, tab, was, now)])) };
  now = refsMended(now, was, how === "back");
  const stays = [...new Set(before)].map((one) => bookOf(one, had[0]));
  if (how !== "for now") now = even(stays, now, how !== "back");
  // Whoever changes something has their charts' headers right already.
  const right = how === "crossed" ? stays : was;
  now = tidied(stays, now, had.length > 1 ? right : [], how === "for now");
  const more = patchOf(book, now);
  return Object.keys(more).length ? applied(start, more) : start === rows ? rows : start;
}

/**
 * Somebody else's change, `had` to `now`, without what only comes of it for a formula that's another one in `ours`, or for a
 * cell that one filled and that has something typed in it there. The same goes for a chart's cells, and a conditional
 * format's. Nobody says which of theirs they typed: it's what would come of the old one that they didn't.
 */
export function fitted(patch: RowChanges, had: Rows, now: Rows, ours: Rows): RowChanges {
  const cellIn = (rows: Rows, path: string, column: string): Cell | undefined => {
    const row = rows.get(path);
    return isObj(row) && isObj(row.cells) ? cellOf(row as unknown as SheetRow, column) : undefined;
  };
  let goes: ReturnType<typeof followsIn> | undefined;
  const follows: ReturnType<typeof followsIn> = (...of) => (goes ??= followsIn(bookOf(had), bookOf(now, had)))(...of);
  const typed = (path: string, column: string, cell: unknown): boolean => {
    const [before, mine] = [cellIn(had, path, column), cellIn(ours, path, column)];
    const after = cellIn(now, path, column);
    if (isSpill(before) && (after == null || isSpill(after))) return mine == null || isSpill(mine);
    if (!isFormula(before) || !isObj(cell) || isGone(cell)) return true;
    if (isFormula(mine) && mine.formula === before.formula) return true;
    if (typeof cell.formula !== "string") return isGone(cell.formula); // or it only comes to something else
    return !follows(before.formula, cell.formula, path, column);
  };
  // What's left of a tab's change, or undefined for none of it.
  const picked = (set: Row, before: unknown, mine: unknown, tab: string): Row | undefined => {
    let out: Row | undefined;
    for (const [key, value] of Object.entries(set)) {
      const [was, here] = [before, mine].map((one) => (isObj(one) ? own(one, key) : undefined));
      let left: unknown = value;
      if (isObj(value) && !isGone(value) && isObj(was)) left = picked(value, was, here, tab);
      else if (
        isKept(value) &&
        isKept(was) &&
        isKept(here) &&
        here !== was &&
        follows(`=${was}`, `=${value}`, `${tab}/`)
      )
        left = undefined;
      if (left === value) continue;
      out ??= { ...set };
      if (left === undefined) delete out[key];
      else put(out, key, left);
    }
    return !out ? set : Object.keys(out).length ? out : undefined;
  };
  const out: Record<string, RowChange> = {};
  for (const [path, change] of Object.entries(patch)) {
    out[path] = change;
    if (path === SHAPE) {
      const [tabs, was, mine] = [change && "set" in change && change.set.tabs, had.get(SHAPE), ours.get(SHAPE)];
      if (!isObj(tabs) || isGone(tabs) || !isObj(was) || !isObj(mine) || was === mine) continue;
      const left = Object.entries(tabs).flatMap(([id, tab]): [string, unknown][] => {
        const [before, here] = [was.tabs, mine.tabs].map((all) => (isObj(all) ? own(all, id) : undefined));
        const now = isObj(tab) && !isGone(tab) ? picked(tab, before, here, id) : tab;
        return now === undefined ? [] : [[id, now]];
      });
      const { tabs: _, ...rest } = (change as { set: Row }).set;
      const set = left.length ? { ...rest, tabs: Object.fromEntries(left) } : rest;
      if (Object.keys(set).length) out[path] = { ...change, set };
      else delete out[path];
      continue;
    }
    // One that's put in may be one of ours, with what they changed in it.
    const row = change && ("set" in change ? change.set : ours.has(path) && change.put);
    if (!isObj(row) || !isObj(row.cells)) continue;
    const { cells, ...rest } = row;
    const all = Object.entries(cells as Row);
    const left = all.filter(([column, cell]) => typed(path, column, cell));
    if (left.length === all.length) continue;
    if ("put" in change!) out[path] = { put: { ...rest, cells: Object.fromEntries(left) } };
    else if (left.length) out[path] = { set: { ...rest, cells: Object.fromEntries(left) } };
    else if (Object.keys(rest).length) out[path] = { set: rest };
    else delete out[path];
  }
  return out;
}
/** `rows` with what formulas come to and what they fill as an app shows that, which works it out by itself. */
export function workedOut(rows: Rows, shown: Rows): Rows {
  // The formula that fills a cell of `path`'s tab, here and there.
  const by = (path: string, { spill }: Spill): readonly (string | undefined)[] => {
    if (!isKept(spill)) return [];
    const [column, row] = startOf(spill);
    return [rows, shown].map((all) => {
      const r = all.get(`${cutPath(path)[0]}/${row}`);
      const cell = isObj(r) && isObj(r.cells) ? own(r.cells, column) : undefined;
      return isFormula(cell) ? cell.formula : undefined;
    });
  };
  // One that's another one here isn't worked out yet.
  const isSo = (path: string, is: unknown, to: unknown): boolean => {
    const [here, there] = isSpill(to) ? by(path, to) : isSpill(is) ? by(path, is) : [];
    return here === undefined ? !isSpill(to) : here === there;
  };
  const out = new Map<string, unknown>();
  for (const [path, row] of shown) {
    const mine = rows.get(path);
    if (mine === row || !isObj(mine) || !isObj(row) || !isObj(mine.cells) || !isObj(row.cells)) continue;
    let cells: Row | undefined;
    for (const column of new Set([...Object.keys(mine.cells), ...Object.keys(row.cells)])) {
      const [is, to] = [own(mine.cells, column), own(row.cells, column)];
      if (same(is, to)) continue;
      if (isFormula(is) && isFormula(to) && is.formula === to.formula) {
        const { value: _, kept: __, ...rest } = is;
        put((cells ??= { ...mine.cells }), column, { ...rest, value: to.value, ...(to.kept && { kept: to.kept }) });
      } else if ((is == null || isSpill(is)) && (to == null || isSpill(to)) && isSo(path, is, to)) {
        cells ??= { ...mine.cells };
        if (to == null) delete cells[column];
        else put(cells, column, to);
      }
    }
    if (cells) out.set(path, { ...mine, cells });
  }
  return out.size ? new Map([...rows].map(([path, row]) => [path, out.get(path) ?? row])) : rows;
}
/** Whether one formula is what comes of another one as its cells went, or are somewhere else. */
export function followsIn(
  was: Book,
  now: Book,
): (before: string, formula: string, path: string, column?: string) => boolean {
  const moves = movesBetween(was, now);
  // One that a sort moves names the cells beside where it is then.
  const beside = (formula: string, tab: string, id: string): string => {
    const [from, to] = [was, now].map((book) => indexOf(rowsIn(book, tab)).get(id)!);
    return kept(shifted(addressed(formula, tab, was), to - from, 0), tab, now);
  };
  // As most of those do that are somewhere else now: one alone may have been typed.
  const sorts = moves.map(({ tab, rows, ends }) => {
    if (!rows || !ends?.rows) return undefined;
    let [yes, no] = [0, 0];
    const at = indexOf(rowsIn(now, tab));
    for (const r of rowsIn(was, tab)) {
      if (!rows.has(r.id)) continue;
      for (const [column, cell] of Object.entries(r.cells)) {
        const other = cellOf(rowsIn(now, tab)[at.get(r.id)!], column);
        if (!isFormula(cell) || !isFormula(other)) continue;
        if (beside(cell.formula, tab, r.id) === other.formula) yes++;
        else no++;
      }
    }
    return yes > no ? { tab, rows } : undefined;
  });
  return (before, formula, path, column) => {
    if (before === formula || alikeButBlank(before, formula)) return true;
    const [tab, id] = cutPath(path);
    const cell = column === undefined ? undefined : { row: id, column };
    // What it named went, or is back.
    if (formula.includes(LOST) !== before.includes(LOST))
      return formula.includes(LOST) || mended(formula, tab, now, was).includes(LOST);
    if (mended(before, tab, was, now) === formula) return true;
    if (moves.length && mended(before, tab, was, now, moves, undefined, cell) === formula) return true;
    return sorts.some((one) => one?.tab === tab && one.rows.has(id)) && beside(before, tab, id) === formula;
  };
}

// The rows and columns that are somewhere else among those that both have.
const movesBetween = (was: Book, now: Book): Moved[] =>
  now.shape.tabs.flatMap(({ id, columns }): Moved[] => {
    const tab = tabIn(was, id);
    if (!tab) return [];
    const rows = movedIn(rowsIn(was, id), rowsIn(now, id), (r) => r.at);
    const cols = movedIn(tab.columns, columns, (c) => (c as unknown as Row)[PLACE]);
    if (!rows && !cols) return [];
    return [{ tab: id, rows: rows?.ids, columns: cols?.ids, ends: { rows: rows?.ends, columns: cols?.ends } }];
  });
function movedIn<T extends { readonly id: string }>(
  was: readonly T[],
  now: readonly T[],
  placeOf: (one: T) => unknown,
): { ids: ReadonlySet<string>; ends?: Ends } | undefined {
  if (was === now) return undefined;
  const [before, after] = [indexOf(was), indexOf(now)];
  const [had, has] = [was.filter(({ id }) => after.has(id)), now.filter(({ id }) => before.has(id))];
  if (had.every(({ id }, i) => id === has[i].id)) return undefined;
  const ids = new Set(had.filter((one) => placeOf(one) !== placeOf(now[after.get(one.id)!])).map(({ id }) => id));
  const first = (list: readonly T[]) => list.findIndex(({ id }) => ids.has(id));
  const [from, to] = [first(had), first(has)];
  // Together, and one after the other as they were.
  if ([...ids].every((id, i) => had[from + i].id === id && has[to + i]?.id === id)) return { ids };
  const count = [0]; // of those that are there still, before each
  for (const { id } of was) count.push(count.at(-1)! + (after.has(id) ? 1 : 0));
  const ends: Ends = (a, b) => (count[a] < count[b + 1] ? [has[count[a]].id, has[count[b + 1] - 1].id] : null);
  return { ids, ends };
}

/* ---------- its shape ---------- */

// What's left of a tab or a column that's gone, as somebody changed something in it, goes too. The last one stays.
function restored(shape: unknown, had: readonly Rows[]): RowChange | undefined {
  if (!isObj(shape) || !isObj(shape.tabs)) return undefined;
  const before = had.map((one) => one.get(SHAPE)).filter(isObj);
  const tabs: Row = {};
  // One of the two took it out, and it isn't as the other one has it.
  const isLeft = (one: unknown, name: string, had: readonly unknown[]): boolean => {
    if (!isThing(one)) return true;
    const each = had.map((list) => (isObj(list) ? own(list, name) : undefined));
    return each.length > 1 && !each.every(isThing) && !each.some((other) => same(other, one));
  };
  const cut = (list: unknown, had: readonly unknown[]): unknown => {
    if (!isObj(list)) return undefined;
    const left = Object.entries(list).filter(([name, one]) => isLeft(one, name, had));
    if (!left.length) return undefined;
    if (left.length < Object.keys(list).length) return Object.fromEntries(left.map(([name]) => [name, GONE]));
    // It came like that, or somebody took all of it out.
    return had.some((one) => one !== undefined && !isKeyed(one)) ? undefined : GONE;
  };
  if (!Object.values(shape.tabs).some(isThing)) return { set: { tabs: before[0].tabs } };
  for (const [id, tab] of Object.entries(shape.tabs)) {
    if (
      !isObj(tab) ||
      isLeft(
        tab,
        id,
        before.map((one) => one.tabs),
      )
    ) {
      put(tabs, id, GONE);
      continue;
    }
    const set: Row = {};
    const was = before.map((one) => (isObj(one.tabs) ? one.tabs[id] : undefined)).filter(isObj);
    for (const key of ["columns", "charts", "conditionalFormats"]) {
      const less = cut(
        tab[key],
        was.map((one) => one[key]),
      );
      if (less !== undefined) set[key] = less;
    }
    // A chart keeps a line at least, though each took out another one.
    const charts: Row = {};
    for (const [name, chart] of Object.entries(isObj(tab.charts) ? tab.charts : {})) {
      if (!isThing(chart) || !isObj(chart.series)) continue;
      const lines = was.map((one) => {
        const had = isObj(one.charts) ? own(one.charts, name) : undefined;
        return isObj(had) ? had.series : undefined;
      });
      const less = cut(chart.series, lines);
      const all = lines.find((one) => isKeyed(one) && Object.keys(one).length);
      const left = Object.entries(chart.series).some(([id, one]) => !isLeft(one, id, lines));
      if (!left && all) put(charts, name, { series: all });
      else if (less !== undefined) put(charts, name, { series: less });
    }
    if (Object.keys(charts).length && set.charts !== GONE)
      set.charts = { ...charts, ...(isObj(set.charts) ? set.charts : {}) };
    if (was.length && !Object.values(isObj(tab.columns) ? tab.columns : {}).some(isThing)) set.columns = was[0].columns;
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
// A cell that two changed is one's or the other's, and so is what its formula came to. `before`: as it was before the last
// change. `theirs`: as whoever made that has it, where that's known.
function whole(
  cell: Cell | undefined,
  before: Cell | undefined,
  theirs: Cell | undefined,
  sure: boolean,
): Cell | undefined {
  const one = oneOf(cell, before, theirs, sure);
  if (!(isFormula(one) || isSpill(one)) || kindsOf(one.value).length < 2) return one;
  const [was, other] = [before, theirs].map((c) => (isFormula(c) || isSpill(c) ? (c.value ?? undefined) : undefined));
  return { ...one, value: oneOf(one.value ?? undefined, was, other, sure) as Value };
}
function oneOf(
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

function refsMended(book: Book, was: readonly Book[], back: boolean): Book {
  const alike = (a: readonly { id: string }[], b: readonly { id: string }[]) =>
    a === b || (a.length === b.length && a.every(({ id }, i) => id === b[i].id));
  // As long as everything that was there is there, only what changed may name what isn't.
  const all = !was.every((one) =>
    one.shape.tabs.every((tab) => {
      const now = tabIn(book, tab.id);
      return now && alike(now.columns, tab.columns) && alike(rowsIn(book, tab.id), rowsIn(one, tab.id));
    }),
  );
  // Each one's own don't know of what the other one moved. What both have goes by whoever's change is there already, and by
  // what it goes back to: with other rows between the same two, it names other cells. `mine`: that one has it like this.
  const [first, other] = back && was.length > 1 ? [1, 0] : [0, was.length - 1];
  // Whoever makes a change has the blank ones past a tab's last right already, but not where somebody else's crosses it, or
  // where it's from another time.
  const ends = was.map((one, n): Past =>
    back || was.length > 1
      ? pastOf(one, book, back, n === 0)
      : { names: new Map(), more: new Map(), before: new Map() },
  );
  // -> which of those has a formula like this: the numbers in it go by that one's rows and columns. Where both have, they're
  // right already if one of them has all of those that there are by now.
  const whose = (formula: string, tab: string, row: string, column: string): number => {
    if (!formula.includes("#") || ends.every(({ more }) => !more.size)) return -1;
    const all = was.flatMap((one, n) => {
      const list = rowsIn(one, tab);
      const cell = cellOf(list[indexOf(list).get(row) ?? -1], column);
      return isFormula(cell) && cell.formula === formula ? [n] : [];
    });
    return all.find((n) => !ends[n].more.size) ?? all.at(-1) ?? -1;
  };
  const moves = was.map((one) => (was.length > 1 ? movesBetween(one, book) : []));
  // The same, had all of those been sorted: a range is where it was then, whichever of its rows is somewhere else.
  const sorts = moves.map((all, n) =>
    all.flatMap(({ tab, ends }) => {
      const [rows, columns] = [rowsIn(was[n], tab), tabIn(was[n], tab)!.columns].map(
        (list) => new Set(indexOf(list).keys()),
      );
      return ends?.rows || ends?.columns
        ? [{ tab, ends, ...(ends.rows ? { rows } : {}), ...(ends.columns ? { columns } : {}) }]
        : [];
    }),
  );
  // A merged cell goes with its rows, however those went.
  const together = moves.map((all) => all.map(({ ends: _, ...one }): Moved => one));
  // `past`: it may go on past the last row, and the last column. `by`: which of them the numbers in it go by, if they do.
  const say = (ref: string, own: string, mine: boolean, how = moves, past = true, by = -1, cell?: Holder): string => {
    if (!hasIds(ref)) return ref;
    const from = (n: number, moved?: readonly Moved[]): string => {
      const { names, before } = ends[n];
      const to = past && (names.size || by >= 0) ? called(ref, own, names, ends[by]?.more) : ref;
      return mended(to, own, was[n], book, moved, before, cell);
    };
    let best = from(mine ? first : other, how[mine ? first : other]);
    for (const n of [first, other]) {
      if (!best.includes(LOST)) break;
      best = from(n);
    }
    return best.includes("#") && !best.includes(LOST) ? inPlace(best, own, book, book) : best;
  };
  const range = (kept: string, own: string, mine: boolean, how = moves, past = false): string | null => {
    const said = say(`=${kept}`, own, mine, how, past);
    return said.includes(LOST) ? null : said.slice(1);
  };
  const rows = new Map<string, readonly SheetRow[]>();
  for (const [tab, list] of book.rows) {
    const [ours, at] = [rowsIn(was[first], tab), indexOf(rowsIn(was[first], tab))];
    const next = list.map((r) => {
      const had = ours[at.get(r.id) ?? -1];
      if (had === r && !all) return r;
      const formula = (one: string, mine: boolean, column: string) =>
        say(one, tab, mine, moves, true, whose(one, tab, r.id, column), { row: r.id, column });
      return rowWith(r, had, formula, (kept, mine) => range(kept, tab, mine, together));
    });
    rows.set(tab, next.some((r, y) => r !== list[y]) ? next : list);
  }
  const tabs = book.shape.tabs.map((tab: Tab) => {
    const [ours, had] = [new Set<string>(), tabIn(was[first], tab.id)];
    if (had) tabWith(had, (kept, ...of) => (ours.add([kept, ...of].join("\n")), kept));
    const isMine = (...of: Parameters<Says>) => ours.has(of.join("\n"));
    // Whether rows were sorted, or moved a few at a time, only whoever did it knows. So of a chart's labels and numbers,
    // which are side by side, those that weren't there then go by the others.
    const lines = new Map<string, string[]>();
    const isLine = (what: For) => what === "labels" || what === "values";
    if (sorts.some((all) => all.length))
      tabWith(tab, (kept, what, of) => {
        const now = isLine(what) && isKept(kept) ? range(kept, tab.id, isMine(kept, what, of)) : null;
        if (now) grouped(lines, of).push(now);
        return kept;
      });
    return tabWith(tab, (kept, what, of) => {
      if (!isKept(kept)) return kept;
      const mine = isMine(kept, what, of);
      const now = range(kept, tab.id, mine, moves, what === "place");
      const others = isLine(what) ? (lines.get(of) ?? []) : [];
      const beside = (one: string) => others.filter((other) => areBeside(one, other, tab.id)).length;
      if (now && beside(now) < others.length) {
        const then = range(kept, tab.id, mine, sorts);
        if (then && then !== now && beside(then)) return then;
      }
      return now ?? (what === "place" ? placeLeft(kept, tab.id, was, book) : null);
    });
  });
  const shape = tabs.some((tab, i) => tab !== book.shape.tabs[i]) ? { ...book.shape, tabs } : book.shape;
  return { ...book, shape, rows };
}
// Past a tab's last row and column there are blank ones, which only have a number.
interface Past {
  readonly names: ReadonlyMap<string, Names>; // blank ones that were its last, and have only a number again
  readonly before: ReadonlyMap<string, Count>; // how many there are before those that have one,
  readonly more: ReadonlyMap<string, Count>; // and how many more that is than it was, or fewer: below 0
}
// One that's put in after the last is one of them, and so it was when that's taken `back` (`isFrom`: from there). Those that
// were made for what a formula fills go by themselves, and are blank then.
function pastOf(was: Book, now: Book, back: boolean, isFrom: boolean): Past {
  const isBlank = (cell: Cell | undefined): boolean => cell == null || isSpill(cell);
  const along = <T extends { readonly id: string }>(
    list: readonly T[],
    left: readonly { readonly id: string }[],
    isEmpty: (one: T) => boolean,
  ): [Map<string, string>, number, number] => {
    const [there, were] = [indexOf(left), indexOf(list)];
    let [n, last, first] = [left.length, list.length, list.length];
    while (n > 0 && !were.has(left[n - 1].id)) n--;
    if (back) while (last > 0 && !there.has(list[last - 1].id) && (isFrom || isEmpty(list[last - 1]))) last--;
    while (first > last && isEmpty(list[first - 1])) first--;
    const more = n - last;
    return [new Map(list.slice(first).map(({ id }, i) => [id, `#${first + i + 1 + more}`])), n, more];
  };
  const [names, before, more] = [new Map<string, Names>(), new Map<string, Count>(), new Map<string, Count>()];
  for (const { id, columns } of now.shape.tabs) {
    const [tab, list] = [tabIn(was, id), rowsIn(was, id)];
    if (!tab) continue;
    const [rows, above, down] = along(list, rowsIn(now, id), (r) => Object.values(r.cells).every(isBlank));
    const [across, left, right] = along(tab.columns, columns, (c) => list.every((r) => isBlank(cellOf(r, c.id))));
    if (rows.size || across.size) names.set(id, { rows, columns: across });
    before.set(id, { rows: above, columns: left });
    if (down || right) more.set(id, { rows: down, columns: right });
  }
  return { names, before, more };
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
  had: SheetRow | undefined,
  say: (formula: string, mine: boolean, column: string) => string,
  range: (kept: string, mine: boolean) => string | null,
): SheetRow {
  let cells: Row | undefined;
  for (const [id, cell] of Object.entries(r.cells)) {
    if (isFormula(cell)) {
      const before = cellOf(had, id);
      const formula = say(cell.formula, isFormula(before) && before.formula === cell.formula, id);
      if (formula !== cell.formula) put((cells ??= { ...r.cells }), id, { ...cell, formula });
    } else if (isSpill(cell) && isKept(cell.spill) && range(cell.spill, true) === null)
      delete (cells ??= { ...r.cells })[id];
  }
  let merged: Row | undefined;
  if (isObj(r.merged))
    for (const [id, size] of Object.entries(r.merged)) {
      if (!isObj(size) || !isKept(size[CELLS])) continue;
      const before = isObj(had?.merged) ? had.merged[id] : undefined;
      const now = range(size[CELLS], isObj(before) && before[CELLS] === size[CELLS]);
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
