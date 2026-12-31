// An app that has a sheet's rows itself puts a change into them as they are by then: maybe into others than it was made of,
// as somebody else was first. A formula says where its cells are, so each side's has to be read among the rows that it was
// written for. This tells ours from theirs in what the app shows then.

import type { Sent } from "../form.js";
import { applied, changesIn, isGone, isObj, mergeRow, mergeRows, own, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { SHAPE } from "./book.js";
import { isFormula, isSpill, PLACE } from "./cells.js";
import { isKept, LOST } from "./refs.js";

// Where a row says something of other cells.
type Group = "cells" | "merged";
const GROUPS: readonly string[] = ["cells", "merged"];
export interface Apart {
  /** How many of ours are in it. */
  n: number;
  /** The rows without them. Undefined: there's nothing else in it. */
  rows?: Map<string, unknown>;
  /** What's as it was before in those, as ours had taken its place. */
  back: { path: string; group?: Group; column?: string }[];
}
/** The rows by ids and as they're said. */
export interface Both {
  readonly rows: Rows;
  readonly out: Rows;
}
const field = (row: unknown, key: string): unknown => (isObj(row) ? own(row, key) : undefined);
const cellIn = (rows: Rows, path: string, group: string, column: string): unknown =>
  field(field(rows.get(path), group), column);
const formulaOf = (cell: unknown): unknown => (isFormula(cell) ? cell.formula : undefined);
const spillOf = (cell: unknown): unknown => (isSpill(cell) ? cell.spill : undefined);
const said = (cells: readonly unknown[], of: (cell: unknown) => unknown): [unknown, unknown, unknown] =>
  cells.map((cell) => of(cell) ?? cell) as [unknown, unknown, unknown];
const isLost = (names: unknown): boolean => typeof names === "string" && names.includes(LOST);

// One that puts a formula in wherever it goes, whatever is there by then.
const anywhere = (row: unknown, change: RowChange): unknown =>
  mergeRow(row, change && "set" in change ? { set: change.set } : change);

/**
 * `now`: what the app shows. `was`: what it showed before. `sent`: ours since then, the oldest first. `knew`: whoever wrote
 * something in it had all that was there before.
 */
export function apart(now: Both, was: Both, sent: readonly Sent[], knew = false): Apart {
  const others = Object.keys(changesIn(was.out, now.out));
  const isAll = (rows: Rows, paths: Iterable<string>) => {
    for (const path of paths) if (!same(rows.get(path), now.out.get(path))) return false;
    return true;
  };
  // One that shows each of them as it comes shows just that.
  for (const merge of [mergeRow, anywhere]) {
    let rows = was.out;
    const paths = new Set(others);
    for (const [i, one] of sent.entries()) {
      rows = mergeRows(rows, one.rows, merge);
      for (const path of Object.keys(one.rows)) paths.add(path);
      if (isAll(rows, paths)) return { n: i + 1, back: [] };
    }
  }
  // More than one at once, or some of ours with what others changed.
  let [n, ours] = [0, was.out];
  for (const [i, one] of sent.entries()) {
    const next = mergeRows(ours, one.rows);
    const last = n ? sent[n - 1].to : undefined;
    const ids = { was: last ?? was.rows, now: now.rows, from: last ?? one.of.rows, to: one.to };
    if (isIn(changesIn(ours, next), ours, next, now.out, ids, knew)) [n, ours] = [i + 1, next];
    else if (!one.failed) break;
  }
  const back: Apart["back"] = [];
  if (!n) return { n, back };
  const rows = new Map(now.out);
  for (const [path, change] of Object.entries(changesIn(was.out, ours))) {
    const [mine, before, is] = [ours.get(path), was.out.get(path), now.out.get(path)];
    if (!change) {
      if (is !== undefined) continue;
      rows.set(path, before);
      back.push({ path });
    } else if (isObj(is) && isObj(mine)) {
      const namesOthers = (group: Group, column: string) => {
        const [its, had] = [now.rows, was.rows].map((rows) => formulaOf(cellIn(rows, path, group, column)));
        return its !== undefined && its !== had;
      };
      const row = rowApart(is, mine, isObj(before) ? before : {}, namesOthers, (group, column) =>
        back.push({ path, group, column }),
      );
      if (path === SHAPE && row.tabs !== is.tabs) back.push({ path });
      // Whoever put something in a new one of ours has seen it.
      if (before !== undefined) rows.set(path, row);
      else if (!Object.keys(row).length) rows.delete(path);
    }
  }
  return { n, rows, back };
}

/**
 * Of an app that has whole files: the rows that somebody made `now` of. That's the last of ours that's in it, or `was`.
 * `sent`: ours, each with what the app showed when it was made (`of`).
 */
export function madeOf(now: Both, was: Both, sent: readonly (Both & { readonly of: Both })[]): Rows {
  let last = was;
  for (const one of sent) {
    const ids = { was: last.rows, now: now.rows, from: one.of.rows, to: one.rows };
    // What it only has as it was then says nothing: somebody may have changed that since, and taken it back.
    const ours = inBoth(changesIn(last.out, one.out), changesIn(one.of.out, one.out));
    if (isIn(ours, last.out, one.out, now.out, ids, true)) last = one;
  }
  return last.rows;
}
// Of a patch, what another one changes too.
function inBoth(all: RowChanges, other: RowChanges): RowChanges {
  const fields = (set: Row, its: Row): Row => {
    const out: Row = {};
    for (const [key, value] of Object.entries(set)) {
      if (!Object.hasOwn(its, key)) continue;
      const [a, b] = [value, its[key]];
      put(out, key, isObj(a) && isObj(b) && !isGone(a) && !isGone(b) ? fields(a, b) : a);
    }
    return out;
  };
  const out: Record<string, RowChange> = {};
  for (const [path, change] of Object.entries(all)) {
    if (!Object.hasOwn(other, path)) continue;
    const its = other[path];
    out[path] = change && its && "set" in change && "set" in its ? { set: fields(change.set, its.set) } : change;
  }
  return out;
}

// Whether a change of ours is in it: something is as it left that, and nothing that it changed as it was before. What says
// where cells are does so in other words once those are somewhere else: `ids` has what it means, in what the app showed
// before and shows now, and in what ours was made from and to. `knew`: whoever changed a tab's charts or colors had all that
// was there before, so each of them says something. Else the last who wrote them may not have had ours.
type Ids = Readonly<Record<"was" | "now" | "from" | "to", Rows>>;
function isIn(all: RowChanges, had: Rows, next: Rows, now: Rows, ids: Ids, knew: boolean): boolean {
  // What was changed, and what formulas come to: others work that out too, so it only counts where there's nothing else.
  const [typed, comes] = [
    { ours: 0, old: 0 },
    { ours: 0, old: 0 },
  ];
  const count = (to: typeof typed, is: unknown, before: unknown, after: unknown) => {
    if (same(is, before)) to.old++;
    else if (same(is, after)) to.ours++;
  };
  // Somewhere that says where other cells are. `its`: what it names in one of `ids`.
  const means = (
    to: typeof typed,
    its: (rows: Rows) => unknown,
    is: unknown,
    before: unknown,
    after: unknown,
  ): void => {
    const [had, has, from, made] = [ids.was, ids.now, ids.from, ids.to].map(its);
    // Ours only moved what it names.
    if (made !== undefined && same(from, made)) return;
    if (has !== undefined && same(has, made)) to.ours++;
    else if (has !== undefined && same(has, had)) to.old++;
    // Nobody types one that has lost its cells: they were taken out since.
    else if (had === undefined && isLost(has) && !isLost(made)) to.ours++;
    else count(to, is, before, after);
  };
  // Whether there's a chart, say, that ours took out: whoever changed something in it since hadn't had that.
  const isBack = (before: unknown, is: unknown): boolean =>
    isObj(before) &&
    isObj(is) &&
    (Object.hasOwn(before, PLACE) || Object.keys(before).some((key) => isBack(before[key], field(is, key))));
  const leaves = (set: unknown, is: unknown, before: unknown, after: unknown): void => {
    if (isGone(set) && isBack(before, is)) return void typed.old++;
    // Where a chart's cells are goes with the rows around them.
    if (!isObj(set) || isGone(set) || !isObj(after) || !Object.keys(set).length)
      return count(isKept(before) && isKept(after) ? comes : typed, is, before, after);
    for (const [key, inner] of Object.entries(set))
      leaves(inner, field(is, key), field(before, key), field(after, key));
  };
  for (const [path, change] of Object.entries(all)) {
    const [is, before, after] = [now.get(path), had.get(path), next.get(path)];
    if (!change || "put" in change) count(typed, is !== undefined, !change, !!change);
    else if (is === undefined) continue;
    else if (path === SHAPE && !knew) means(typed, (rows) => rows.get(path), is, before, after);
    else if (path === SHAPE && Array.isArray(field(after, "tabs"))) {
      // It's said in lists where the app has the rows itself: by ids, each thing in them says something.
      const [has, from, made] = [ids.now, ids.from, ids.to].map((rows) => rows.get(path));
      const ours = changesIn(new Map([[path, from]]), new Map([[path, made]]))[path];
      if (ours && "set" in ours)
        for (const [key, set] of Object.entries(ours.set))
          leaves(set, field(has, key), field(from, key), field(made, key));
    } else
      for (const [key, inner] of Object.entries(change.set)) {
        if (!GROUPS.includes(key) || !isObj(inner) || !isObj(field(after, key))) {
          leaves(inner, field(is, key), field(before, key), field(after, key));
          continue;
        }
        for (const [column, set] of Object.entries(inner)) {
          const [now_, was, ours] = [is, before, after].map((row) => field(field(row, key), column));
          const its = (rows: Rows) => cellIn(rows, path, key, column);
          if (key === "merged") means(typed, its, now_, was, ours);
          else if (isFormula(was) && isFormula(ours) && was.formula === ours.formula)
            count(comes, field(now_, "value"), was.value, ours.value);
          else if (isFormula(was) || isFormula(ours))
            means(typed, (rows) => formulaOf(its(rows)), ...said([now_, was, ours], formulaOf));
          else if (isSpill(was) || isSpill(ours))
            means(comes, (rows) => spillOf(its(rows)), ...said([now_, was, ours], spillOf));
          else leaves(set, now_, was, ours);
        }
      }
  }
  const { ours, old } = typed.ours || typed.old ? typed : comes;
  return ours > 0 && !old;
}

type OfCell<T> = (group: Group, column: string) => T;
// A row as it was before ours: where it has what ours put there, there was something else. `namesOthers`: whether a cell's
// formula names other cells than before, though it may say so with the same addresses.
function rowApart(is: Row, ours: Row, was: Row, namesOthers: OfCell<boolean>, back: OfCell<void>): Row {
  const out = { ...is };
  const set = (key: string, value: unknown): void => {
    if (value === undefined) delete out[key];
    else put(out, key, value);
  };
  for (const key of new Set([...Object.keys(ours), ...Object.keys(was)])) {
    const [now, mine, before] = [own(is, key), own(ours, key), own(was, key)];
    if (!GROUPS.includes(key) || !isObj(now)) {
      set(key, without(now, mine, before));
      continue;
    }
    const all: Row = { ...now };
    for (const column of new Set([mine, before].flatMap((row) => (isObj(row) ? Object.keys(row) : [])))) {
      const formula = formulaOf(field(mine, column));
      // Ours only said what it comes to, and somebody else typed another one.
      if (formula !== undefined && formula === formulaOf(field(before, column)) && namesOthers(key as Group, column))
        continue;
      const value = without(own(now, column), field(mine, column), field(before, column));
      if (value === own(now, column)) continue;
      if (value === undefined) delete all[column];
      else {
        put(all, column, value);
        if (value === field(before, column)) back(key as Group, column);
      }
    }
    set(key, Object.keys(all).length || before !== undefined ? all : undefined);
  }
  return out;
}
function without(is: unknown, ours: unknown, was: unknown): unknown {
  if (same(ours, was)) return is;
  if (same(is, ours)) return was;
  // What it comes to goes with a formula.
  if (isFormula(is) || isFormula(ours)) return isFormula(is) && formulaOf(ours) === is.formula ? was : is;
  if (isSpill(is) || isSpill(ours) || !isObj(is) || !isObj(ours)) return is;
  const out = { ...is };
  for (const key of new Set([...Object.keys(ours), ...Object.keys(isObj(was) ? was : {})])) {
    const value = without(own(is, key), own(ours, key), field(was, key));
    if (value === undefined) delete out[key];
    else put(out, key, value);
  }
  return out;
}
/**
 * The rows that the app `had`, with one of ours in them. Where others changed the same since, and it has shown that, theirs
 * is what's `here`, as it is there.
 */
export function withOurs({ of, to }: Sent, had: Rows, here: Rows): Rows {
  if (of.rows === had) return to;
  const left = (all: Row, before: unknown, after: unknown): Row => {
    const out: Row = {};
    for (const [key, value] of Object.entries(all)) {
      const [was, is] = [field(before, key), field(after, key)];
      if (same(was, is) || (isFormula(was) && isFormula(is) && was.formula === is.formula)) continue;
      put(out, key, isObj(value) && !isGone(value) && isObj(was) && isObj(is) ? left(value, was, is) : value);
    }
    return out;
  };
  const ours: Record<string, RowChange> = {};
  for (const [path, change] of Object.entries(changesIn(of.rows, to))) {
    const [was, is] = [had.get(path), here.get(path)];
    if (!change ? is !== undefined : same(was, is)) continue;
    const all = change && ("set" in change ? change.set : change.put);
    ours[path] = isObj(all) && isObj(was) && isObj(is) ? { set: left(all, was, is) } : change;
  }
  return applied(had, ours);
}
/** The rows with what's `back` in them as `had` has it, whatever is where by now. */
export function withBack(rows: Rows, had: Rows, back: Apart["back"]): Rows {
  const out = new Map(rows);
  for (const { path, group, column } of back) {
    const [row, before] = [out.get(path), had.get(path)];
    if (!group) {
      if (before !== undefined) out.set(path, before);
      continue;
    }
    const value = field(field(before, group), column!);
    if (!isObj(row) || value === undefined || same(field(row[group], column!), value)) continue;
    out.set(path, { ...row, [group]: put({ ...(row[group] as Row) }, column!, value) });
  }
  return out;
}
