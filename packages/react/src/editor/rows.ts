// An editor works on a package as rows by path: a whiteboard's elements, a deck's slides, a sheet's rows, and the files that
// say something about them. A change to them is a patch. It goes from the editor to the page its frame is in, which puts it
// in the package's files, and the other way when something changed outside the editor.
//
// No DOM and no React here.

import { weaves } from "./weave.js";

export type Row = Record<string, unknown>;
export type Rows = ReadonlyMap<string, unknown>;
/**
 * What happened to one row: some of its fields changed (`set`), it's new or another one (`put`), or it's gone (null).
 * `over` is what it was when that happened: said of a file's text, which others may be changing at another place, and by
 * what undoes a change. `when`: the cells of a sheet's that nobody typed in here, by their columns, each with its formula,
 * or "" for one that a formula elsewhere fills. A row that went took a cell from it, say, or it comes to something else:
 * that goes only where the formula is this one still, and where nobody typed in what was filled.
 */
export type RowChange =
  | { readonly set: Row; readonly over?: Row; readonly when?: Readonly<Record<string, string>> }
  | { readonly put: unknown; readonly over?: string }
  | null;
/** The rows that changed, by path. */
export type RowChanges = Readonly<Record<string, RowChange>>;

export const isObj = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
/** In a row's place in `set`, takes a field out. */
export const GONE = { __delete__: true } as const;
export const isGone = (v: unknown): boolean => isObj(v) && v.__delete__ === true && Object.keys(v).length === 1;

// A field, whatever it's called ("__proto__" and "constructor" too).
export const own = (row: Row, key: string): unknown => (Object.hasOwn(row, key) ? row[key] : undefined);
export const put = (row: Row, key: string, value: unknown): Row =>
  Object.defineProperty(row, key, { value, enumerable: true, configurable: true, writable: true });
// The spec's merge: objects go into objects, GONE takes a field out, and anything else replaces what was there.
export function merged(was: Row, set: Row): Row {
  const out = { ...was };
  for (const [key, value] of Object.entries(set)) {
    if (isGone(value)) delete out[key];
    else {
      const had = own(out, key);
      put(out, key, isObj(value) ? merged(isObj(had) ? had : {}, value) : value);
    }
  }
  return out;
}
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === (b as unknown[]).length && a.every((x, i) => same(x, (b as unknown[])[i]));
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && same((a as Row)[key], (b as Row)[key]))
  );
}
// What makes `now` of `was`: only the fields that differ. But for a formula's value: it's one thing, and whoever hears of it
// may have another there.
export function difference(was: Row, now: Row): Row {
  const out: Row = {};
  for (const key of Object.keys(was)) if (!Object.hasOwn(now, key)) put(out, key, GONE);
  for (const [key, value] of Object.entries(now)) {
    const had = own(was, key);
    if (same(had, value)) continue;
    const change = isObj(had) && isObj(value) ? difference(had, value) : value;
    put(out, key, key === "value" && isObj(value) ? { ...(change as Row), ...value } : change);
  }
  return out;
}
const changed = (was: unknown, now: unknown): RowChange => {
  if (isObj(was) && isObj(now)) return { set: difference(was, now) };
  return typeof was === "string" && typeof now === "string" ? { put: now, over: was } : { put: now };
};
// A cell's formula, "" where nobody has put anything, and nothing where somebody has.
const formulaAt = (row: unknown, column: string): unknown => {
  const cell = isObj(row) && isObj(row.cells) ? own(row.cells, column) : undefined;
  if (isObj(cell) && "formula" in cell) return cell.formula;
  return cell == null || (isObj(cell) && "spill" in cell) ? "" : undefined;
};
// Of a change to `row`, what goes there now.
function going({ set, when }: { set: Row; when?: Readonly<Record<string, string>> }, row: Row): Row {
  const off = Object.entries(when ?? {}).filter(([column, formula]) => formulaAt(row, column) !== formula);
  if (!off.length || !isObj(set.cells)) return set;
  const cells = { ...set.cells };
  for (const [column] of off) delete cells[column];
  return { ...set, cells };
}
// Whether a change has a cell that goes there whatever's there, as somebody wrote it.
const isWritten = (change: RowChange | undefined, column: string): boolean =>
  !!change &&
  "set" in change &&
  isObj(change.set.cells) &&
  Object.hasOwn(change.set.cells, column) &&
  !Object.hasOwn(change.when ?? {}, column);
/**
 * `patch`, which is made of `rows`, where its cells go by their formulas as in the one that it comes of: but for those that
 * are written in `but`.
 */
export function goingBy(from: RowChanges, rows: Rows, patch: RowChanges, but: RowChanges = {}): RowChanges {
  const out: Record<string, RowChange> = {};
  for (const [path, change] of Object.entries(from)) {
    const now = patch[path];
    if (!change || !("set" in change) || !change.when || !now || !("set" in now) || !isObj(now.set.cells)) continue;
    const when: Record<string, string> = {};
    for (const column of Object.keys(change.when)) {
      const formula = formulaAt(rows.get(path), column);
      if (typeof formula !== "string" || !Object.hasOwn(now.set.cells, column)) continue;
      if (!isWritten(but[path], column)) put(when, column, formula);
    }
    if (Object.keys(when).length) out[path] = { ...now, when: { ...now.when, ...when } };
  }
  return Object.keys(out).length ? { ...patch, ...out } : patch;
}
// One change's fields with another's over them: what's taken out goes on being taken out.
function both(first: Row, then: Row): Row {
  const out = { ...first };
  for (const [key, value] of Object.entries(then)) {
    const had = own(out, key);
    put(out, key, isObj(had) && isObj(value) && !isGone(had) && !isGone(value) ? both(had, value) : value);
  }
  return out;
}
/** `patch`, with all that `more` changes over that. */
export function withMore(patch: RowChanges, more: RowChanges): RowChanges {
  const out: Record<string, RowChange> = { ...patch };
  for (const [path, change] of Object.entries(more)) {
    const had = out[path];
    if (!had || !change || !("set" in had) || !("set" in change)) {
      out[path] = change;
      continue;
    }
    const cells = isObj(change.set.cells) ? change.set.cells : {};
    const when = Object.entries(had.when ?? {}).filter(([column]) => !Object.hasOwn(cells, column));
    const all = { ...Object.fromEntries(when), ...change.when };
    const { when: _, ...rest } = change;
    out[path] = { ...rest, set: both(had.set, change.set), ...(Object.keys(all).length ? { when: all } : {}) };
  }
  return out;
}
// Rows with a patch in them. Those that didn't change are the same objects still. `lost` hears where some words of the patch
// aren't in them, as others changed those (weave.ts).
export function applied(rows: Rows, patch: RowChanges, lost?: () => void): Map<string, unknown> {
  const out = new Map(rows);
  for (const [path, change] of Object.entries(patch)) {
    const had = out.get(path);
    if (!change) out.delete(path);
    // One that's gone stays gone: whoever changed something in it hadn't heard.
    else if ("set" in change) isObj(had) && out.set(path, merged(had, going(change, had)));
    else if (change.over == null || typeof change.put !== "string") out.set(path, change.put);
    // Where the words aren't what they were changed from any more, what's there stays.
    else if (typeof had === "string") out.set(path, weaves(path)(change.over, change.put, had, lost));
  }
  return out;
}
export function changesIn(was: Rows, now: Rows): RowChanges {
  const out: Record<string, RowChange> = {};
  if (was === now) return out;
  for (const path of was.keys()) if (!now.has(path)) out[path] = null;
  for (const [path, row] of now) if (!same(was.get(path), row)) out[path] = changed(was.get(path), row);
  return out;
}
export const only = (patch: RowChanges, which: (path: string) => boolean): RowChanges =>
  Object.fromEntries(Object.entries(patch).filter(([path]) => which(path)));
/**
 * A row that you keep, with its change in `RelicChange.rows`: undefined when it's gone. One that's gone stays gone, whoever
 * changed something in it. A new one that's there already goes into that: it comes again when nothing showed that you have
 * it, and somebody else may have changed something in it by then. A formula that only followed its cells (`when`) goes in
 * where the one that it was is there still.
 */
export const mergeRow = (row: unknown, change: RowChange): unknown =>
  change && "put" in change && isObj(row) && isObj(change.put)
    ? merged(row, change.put)
    : applied(new Map(row === undefined ? [] : [["", row]]), { "": change }).get("");
/** The rows that an app keeps, with a patch in them. */
export function mergeRows(rows: Rows, patch: RowChanges, merge = mergeRow): Map<string, unknown> {
  const out = new Map(rows);
  for (const [path, change] of Object.entries(patch)) {
    const row = merge(out.get(path), change);
    if (row === undefined) out.delete(path);
    else out.set(path, row);
  }
  return out;
}
// The patch that undoes one made in `rows`: only what that changes, so what others changed since stays.
export function undoing(rows: Rows, patch: RowChanges): RowChanges {
  const now = applied(rows, patch);
  const out: Record<string, RowChange> = {};
  for (const path of Object.keys(patch)) {
    const [had, has] = [rows.get(path), now.get(path)];
    if (same(had, has)) continue;
    const back = had === undefined ? null : changed(has, had);
    out[path] = back && "set" in back ? { ...back, over: has as Row } : back;
  }
  return goingBy(patch, now, out);
}

/** Whether there's nothing to an object but its fields, as with a style: an empty one is as good as none. */
export type Loose = (path: string, keys: readonly string[]) => boolean;
/**
 * `patch`, made where a row was what it `had` been, for the rows as they are `now`. Where it takes out all of an object that
 * `isLoose`, what somebody else has put in there since stays.
 */
export function leaving(
  patch: RowChanges,
  had: (path: string) => unknown,
  now: Rows,
  isLoose: Loose = () => false,
): RowChanges {
  const at = (row: unknown, key: string): unknown => (isObj(row) ? own(row, key) : undefined);
  // What takes out of one that `is` there all that there `was` in it.
  const less = (was: unknown, is: unknown, path: string, keys: readonly string[]): unknown => {
    if (!isObj(was) || !isObj(is) || !isLoose(path, keys)) return GONE;
    const out: Row = {};
    for (const key of Object.keys(was)) put(out, key, less(was[key], at(is, key), path, [...keys, key]));
    const stays = Object.keys(is).some((key) => !Object.hasOwn(was, key) || !isGone(out[key]));
    return stays ? out : GONE;
  };
  const within = (set: Row, was: unknown, is: unknown, path: string, keys: readonly string[]): Row => {
    let out = set;
    for (const [key, value] of Object.entries(set)) {
      const [before, here, to] = [at(was, key), at(is, key), [...keys, key]];
      if (!isObj(value) || !isObj(here)) continue;
      const fit = isGone(value) ? less(before, here, path, to) : within(value, before, here, path, to);
      if (fit === value || (isGone(fit) && isGone(value))) continue;
      if (out === set) out = { ...set };
      put(out, key, fit);
    }
    return out;
  };
  let out: Record<string, RowChange> | undefined;
  for (const [path, change] of Object.entries(patch)) {
    if (!change || !("set" in change)) continue;
    const set = within(change.set, had(path), now.get(path), path, []);
    if (set !== change.set) (out ??= { ...patch })[path] = { ...change, set };
  }
  return out ?? patch;
}

/* ---------- a list of names that says an order ---------- */

// `list` with those that `from` has and it lacks, each where it is there: after the one before it, or last.
function withNames(list: readonly string[], from: readonly string[], wants: (name: string) => boolean): string[] {
  const out = [...list];
  const has = new Set(out);
  from.forEach((name, i) => {
    if (has.has(name) || !wants(name)) return;
    const [before, after] = [from.slice(0, i).reverse(), from.slice(i + 1)];
    const last = after.some((x) => has.has(x)) ? before.find((x) => has.has(x)) : out.at(-1);
    out.splice(last === undefined ? 0 : out.indexOf(last) + 1, 0, name);
    has.add(name);
  });
  return out;
}
const names = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((name): name is string => typeof name === "string") : [];
// An undone order: as it was before the change that's undone (`change` puts that back), with what has been named since and
// without what has gone since. `now`: the order there is. `there`: what a name may be of.
export function orderBack(change: RowChange, now: readonly string[], there: (name: string) => boolean): RowChange {
  if (!change || !("set" in change) || !Array.isArray(change.set.order)) return change;
  const left = new Set(names(change.over?.order));
  const then = names(change.set.order).filter((name) => there(name) || !left.has(name));
  return { set: { ...change.set, order: withNames(then, now, (name) => there(name) && !left.has(name)) } };
}
// An order that somebody else made without hearing of ours: it names what was added here (`mine` is true), where `had` did,
// and not what was taken out (false). Null: it's right as it is.
export function orderMended(
  now: readonly string[],
  had: readonly string[],
  mine: ReadonlyMap<string, boolean>,
  there: (name: string) => boolean,
): string[] | null {
  const kept = now.filter((name) => mine.get(name) !== false || there(name));
  const out = withNames(kept, had, (name) => mine.get(name) === true && there(name));
  return same(out, now) ? null : out;
}
/** The order that the row at `at` says. */
export const orderIn = (rows: Rows, at: string): string[] => {
  const row = rows.get(at);
  return isObj(row) ? names(row.order) : [];
};
/**
 * The order at `at` names each thing there is, and no other: one that somebody else added goes where they put it. `had`: the
 * rows before, each one's. `things`: those there are.
 */
export function ordered(rows: Rows, had: readonly Rows[], at: string, things: readonly string[]): Rows {
  const all = new Set(things);
  const there = (name: string) => all.has(name);
  const was = orderIn(rows, at);
  let order = was;
  for (const from of [...had.map((rows) => orderIn(rows, at)), [...order, ...things]])
    order = orderMended(order, from, new Map([...order, ...from].map((name) => [name, there(name)])), there) ?? order;
  return order === was ? rows : new Map(rows).set(at, { order });
}
