// A panel that two change at once: what each did goes together, a table by its rows and columns, a list by its lines, and
// words as in any text. No DOM and no React.

import { pairs, range, rising } from "../pairs.js";
import { isObj, own, put, same, type Row } from "../rows.js";
import { words } from "../weave.js";

type List = readonly unknown[];
const isList = (v: unknown): v is List => Array.isArray(v);
// What's one thing, though it's made of letters.
const WHOLE = new Set(["id", "type", "width", "stack", "dataset", "kind", "status", "good", "state", "sort", "match", "ask", "reduce", "from", "to", "url", "link", "image"]);

// Whether one of two that are new is the other, with more typed in it.
function goesOn(a: unknown, b: unknown): boolean {
  if (same(a, b)) return true;
  if (typeof a === "string" && typeof b === "string") return !!a && !!b && (a.startsWith(b) || b.startsWith(a));
  if (isList(a) && isList(b)) return a.length === b.length && a.some((one, i) => !!one && same(one, b[i])) && a.every((one, i) => !one || !b[i] || goesOn(one, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return goesOn(keys.map((key) => own(a, key)), keys.map((key) => own(b, key)));
}
const says = (one: unknown): boolean => (isList(one) || isObj(one) ? Object.values(one).some(says) : one != null && one !== "");
// All that's typed in either of those.
function more(a: unknown, b: unknown): unknown {
  if (typeof a === "string" && typeof b === "string") return a.length > b.length ? a : b;
  if (isList(a) && isList(b)) return a.map((one, i) => more(one, b[i]));
  if (isObj(a) && isObj(b)) return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((key) => [key, more(own(a, key), own(b, key))]));
  return a == null || a === "" ? b : a;
}
/** One of a list as it is once both are in it: where it is in what they made it of, in the one, and in the other, or -1. */
type Of = readonly [was: number, one: number, other: number];
// In the other's order, with what one of them moved, and what's new, behind what it's behind there. What's gone in either is.
function among(was: List, one: List, other: List, typed?: boolean): Of[] {
  const [mine, theirs] = [pairs(was, one, typed), pairs(was, other, typed)];
  const [ofMine, ofTheirs] = [mine, theirs].map((to) => new Map(to.flatMap((at, i): [number, number][] => (at < 0 ? [] : [[at, i]]))));
  const [still, theirsStill] = [mine, theirs].map((to) => new Set(rising(to)));
  const out: [number, number, number][] = [];
  other.forEach((_, k) => {
    const i = ofTheirs.get(k) ?? -1;
    if (i < 0 || mine[i] >= 0) out.push([i, i < 0 ? -1 : mine[i], k]);
  });
  let last = -1;
  one.forEach((thing, j) => {
    const i = ofMine.get(j) ?? -1;
    if (i < 0) {
      // They may have it too, there or somewhere else.
      const theirs = (at: number, is: (a: unknown, b: unknown) => boolean) => out[at][0] < 0 && out[at][1] < 0 && is(thing, other[out[at][2]]);
      let at = last + 1;
      while (at < out.length && out[at][0] < 0 && !theirs(at, goesOn)) at++;
      if (at >= out.length || out[at][0] >= 0) at = says(thing) ? out.findIndex((_, n) => theirs(n, same)) : -1;
      if (at >= 0) out[at][1] = j;
      else out.splice((at = last + 1), 0, [-1, j, -1]);
      last = at;
      return;
    }
    const at = out.findIndex(([, one]) => one === j);
    if (at < 0) return;
    if (still.has(i) || !theirsStill.has(i)) return void (last = at);
    const [it] = out.splice(at, 1);
    if (at <= last) last--;
    out.splice(++last, 0, it);
  });
  return out;
}
const valueAt = ([i, j, k]: Of, was: List, one: List, other: List): unknown => {
  if (i >= 0) return both(was[i], one[j], other[k]);
  return j < 0 ? other[k] : k < 0 ? one[j] : more(one[j], other[k]);
};
function lists(was: List, one: List, other: List): unknown[] {
  return among(was, one, other).map((at) => valueAt(at, was, one, other));
}

// A table and a chart are rows in columns: `heads` are what's said of each of these, and a cell is by its column.
interface Grid {
  heads: List;
  cells: (row: number, head: number) => unknown;
  /** What a row has besides. */
  rest: (row: number) => Row;
  rows: number;
}
type Three<T> = readonly [was: T, one: T, other: T];
const three = <T, U>(all: Three<T>, make: (one: T, n: number) => U): Three<U> => [make(all[0], 0), make(all[1], 1), make(all[2], 2)];
// -> the columns, and each row's cells by their number in those, with what else it has by its name.
function grids(all: Three<Grid>): { heads: unknown[]; rows: Row[] } {
  // A column that's called something else is that column.
  const heads = among(...three(all, ({ heads }) => heads), true);
  const rowsOf = (whole: boolean) =>
    three(all, (grid, n) =>
      range(0, grid.rows).map((r) => {
        const row: Row = { ...grid.rest(r) };
        heads.forEach((head, c) => {
          const value = head[n] < 0 || (!whole && head[0] < 0) ? undefined : grid.cells(r, head[n]);
          if (value !== undefined) row[c] = value;
        });
        return row;
      }),
    );
  const [was, one, other] = rowsOf(true);
  // Which is which goes by the columns that they all have.
  const rows = among(...rowsOf(false)).map((at) => valueAt(at, was, one, other) as Row);
  const [a, b, c] = three(all, ({ heads }) => heads);
  return { heads: heads.map((at) => valueAt(at, a, b, c)), rows };
}
const REST = ".";
const restOf = (row: Row, names: readonly string[]): Row =>
  Object.fromEntries(Object.entries(row).flatMap(([key, value]) => (names.includes(key) ? [] : [[REST + key, value]])));
const cellsOf = (row: Row, n: number): unknown[] => {
  const cells = range(0, n).map((c) => row[c]);
  while (cells.length && cells.at(-1) === undefined) cells.pop();
  return cells.map((cell) => cell ?? "");
};
function tables(all: Three<Row>): Row | undefined {
  if (!all.every(({ rows, columns }) => isList(rows) && isList(columns) && columns.length)) return undefined;
  const { heads, rows } = grids(
    three(all, (data): Grid => {
      const [rows, names] = [data.rows as List, (data.columns as List).map(String)];
      return {
        heads: names,
        rows: rows.length,
        cells: (r, c) => (isList(rows[r]) ? rows[r][c] : isObj(rows[r]) ? own(rows[r], names[c]) : undefined),
        // One that's by its columns' names stays so.
        rest: (r) => (isObj(rows[r]) ? { [REST]: 1, ...restOf(rows[r], names) } : {}),
      };
    }),
  );
  const named = (row: Row): Row => {
    const out: Row = {};
    heads.forEach((name, c) => row[c] !== undefined && put(out, String(name), row[c]));
    for (const [key, value] of Object.entries(row)) if (key.length > 1 && key[0] === REST) put(out, key.slice(1), value);
    return out;
  };
  return { columns: heads, rows: rows.map((row) => (row[REST] ? named(row) : cellsOf(row, heads.length))) };
}
function charts(all: Three<Row>): Row | undefined {
  const fits = ({ x, series }: Row) => isList(x) && isList(series) && series.every((one) => isObj(one) && (one.values === undefined || isList(one.values)) && !one.points);
  if (!all.every(fits)) return undefined;
  const { heads, rows } = grids(
    three(all, (data): Grid => {
      const [x, series] = [data.x as List, data.series as readonly Row[]];
      const numbers = series.map(({ values }) => (isList(values) ? values : []));
      return {
        heads: series.map(({ values: _, ...one }) => one),
        rows: Math.max(x.length, ...numbers.map(({ length }) => length)),
        cells: (r, s) => numbers[s][r],
        rest: (r) => (r < x.length ? { x: x[r] } : {}),
      };
    }),
  );
  return { x: rows.map(({ x }) => x ?? ""), series: heads.map((one, s) => ({ ...(one as Row), values: rows.map((row) => row[s] ?? null) })) };
}

function fields(was: Row, one: Row, other: Row): Row {
  const grid = tables([was, one, other]) ?? charts([was, one, other]);
  const out: Row = {};
  for (const key of new Set([...Object.keys(other), ...Object.keys(one)])) {
    const [a, b, c] = [was, one, other].map((row) => own(row, key));
    const value = grid && Object.hasOwn(grid, key) ? grid[key] : WHOLE.has(key) ? (same(a, c) ? b : c) : both(a, b, c);
    if (value !== undefined) put(out, key, value);
  }
  return out;
}
// A number with what it's of, such as $4.50 or 12 kg.
const isFigure = (says: string) => /^[\s\p{Sc}+−–-]*\d[\d.,\s]*[%°\p{L}]{0,3}$/u.test(says);
/** What `one` and `other` both made of `was`. Where they made something else of the same, `other`'s stays. */
export function both(was: unknown, one: unknown, other: unknown): unknown {
  if (same(one, other) || same(was, other)) return one;
  if (same(was, one)) return other;
  // What wasn't there was empty.
  if (typeof one === "string" && typeof other === "string" && typeof (was ?? "") === "string") return isFigure(one) || isFigure(other) ? other : words((was as string) ?? "", one, other);
  if (isObj(one) && isObj(other) && isObj(was ?? {})) return fields((was as Row) ?? {}, one, other);
  if (isList(one) && isList(other) && isList(was ?? [])) return lists((was as List) ?? [], one, other);
  return other;
}
