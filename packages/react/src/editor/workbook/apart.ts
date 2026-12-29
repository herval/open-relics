// An app that has a sheet's rows itself puts a change into them as they are by then: maybe into others than it was made of,
// as somebody else was first. A formula says where its cells are, so each side's has to be read among the rows that it was
// written for. This tells ours from theirs in what the app shows then.

import type { Sent } from "../form.js";
import { changesIn, isGone, isObj, mergeRow, mergeRows, own, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { SHAPE } from "./book.js";
import { isFormula, isSpill } from "./cells.js";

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
interface Both {
  readonly rows: Rows;
  readonly out: Rows;
}
const field = (row: unknown, key: string): unknown => (isObj(row) ? own(row, key) : undefined);
const cellIn = (rows: Rows, path: string, group: string, column: string): unknown =>
  field(field(rows.get(path), group), column);
const formulaOf = (cell: unknown): unknown => (isFormula(cell) ? cell.formula : undefined);

// One that puts a formula in wherever it goes, whatever is there by then.
const anywhere = (row: unknown, change: RowChange): unknown =>
  mergeRow(row, change && "set" in change ? { set: change.set } : change);

/** `now`: what the app shows. `was`: what it showed before. `sent`: ours since then, the oldest first. */
export function apart(now: Both, was: Both, sent: readonly Sent[]): Apart {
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
    if (isIn(changesIn(ours, next), ours, next, now, n ? undefined : was.rows)) [n, ours] = [i + 1, next];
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

// Whether a change of ours is in it: something is as it left that, and nothing that it changed as it was before. `ids`: what
// that was before, where that's known: a formula may only say it with other addresses.
function isIn(all: RowChanges, had: Rows, next: Rows, now: Both, ids: Rows | undefined): boolean {
  // What was changed, and what formulas come to: others work that out too, so it only counts where there's nothing else.
  const [typed, comes] = [
    { ours: 0, old: 0 },
    { ours: 0, old: 0 },
  ];
  const count = (to: typeof typed, is: unknown, before: unknown, after: unknown, still = false) => {
    if (still || same(is, before)) to.old++;
    else if (same(is, after)) to.ours++;
  };
  const leaves = (set: unknown, is: unknown, before: unknown, after: unknown): void => {
    if (!isObj(set) || isGone(set) || !isObj(after) || !Object.keys(set).length) return count(typed, is, before, after);
    for (const [key, inner] of Object.entries(set))
      leaves(inner, field(is, key), field(before, key), field(after, key));
  };
  for (const [path, change] of Object.entries(all)) {
    const [is, before, after] = [now.out.get(path), had.get(path), next.get(path)];
    if (!change || "put" in change) count(typed, is !== undefined, !change, !!change);
    else if (is === undefined) continue;
    else if (path === SHAPE) count(typed, is, before, after, !!ids && same(now.rows.get(path), ids.get(path)));
    else
      for (const [key, inner] of Object.entries(change.set)) {
        if (key !== "cells" || !isObj(inner) || !isObj(field(after, key))) {
          leaves(inner, field(is, key), field(before, key), field(after, key));
          continue;
        }
        for (const [column, set] of Object.entries(inner)) {
          const [now_, was, ours] = [is, before, after].map((row) => field(field(row, key), column));
          if (!isFormula(was) && !isFormula(ours)) {
            leaves(set, now_, was, ours);
            continue;
          }
          if (formulaOf(was) === formulaOf(ours)) {
            count(comes, field(now_, "value"), field(was, "value"), field(ours, "value"));
            continue;
          }
          const kept = formulaOf(ids && cellIn(ids, path, key, column));
          const still = kept !== undefined && kept === formulaOf(cellIn(now.rows, path, key, column));
          if (isFormula(was)) count(typed, formulaOf(now_), was.formula, formulaOf(ours), still);
          else count(typed, isFormula(now_) ? now_.formula : now_, was, formulaOf(ours));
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
