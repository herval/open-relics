// A dashboard's panels while they're edited, and what a change to them can't make of it.

import { Refused, type Of } from "../live.js";
import { applied, isObj, orderBack, type Row, type RowChanges, type Rows } from "../rows.js";
import { Together } from "../together.js";
import { both } from "./both.js";
import { HEAD, idIn, ORDER, orderIn, pathOf } from "./codec.js";

const LETTERS = 200 * 1024;
/** How many there may be of what a panel has, by its type. */
const MOST: Readonly<Record<string, readonly (readonly [field: string, most: number, said: string])[]>> = {
  list: [["items", 300, "A list holds up to 300 lines."]],
  tasks: [["items", 100, "A list of tasks holds up to 100."]],
  options: [["items", 12, "There may be up to 12 options."]],
  table: [["rows", 500, "A table holds up to 500 rows."]],
  chart: [["x", 400, "A chart holds up to 400 numbers in a line."], ["markers", 6, "A chart may have up to 6 marks."]],
  filter: [["values", 60, "A filter has up to 60 choices."]],
};
const long = (rows: Rows, path: string, field: string): number => {
  const row = rows.get(path);
  const all = isObj(row) && isObj(row.data) ? row.data[field] : undefined;
  return Array.isArray(all) ? all.length : 0;
};
const count = (rows: Rows): number => [...rows.keys()].filter((path) => idIn(path) !== undefined).length;
const size = (rows: Rows, path: string): number => JSON.stringify(rows.get(path))?.length ?? 0;

function check(rows: Rows, now: Rows, paths: readonly string[], panels: number): void {
  if (count(now) > panels && count(now) > count(rows)) throw new Refused(`A dashboard holds up to ${panels} panels.`);
  for (const path of paths) {
    if (idIn(path) === undefined) continue;
    if (size(now, path) > LETTERS && size(now, path) > size(rows, path)) throw new Refused("A panel holds up to 200 KB.");
    const row = now.get(path);
    const type = isObj(row) && typeof row.type === "string" && Object.hasOwn(MOST, row.type) ? row.type : undefined;
    for (const [field, most, said] of type ? MOST[type] : [])
      if (long(now, path, field) > most && long(now, path, field) > long(rows, path, field)) throw new Refused(said);
  }
}

export class Store extends Together {
  readonly #panels: number;
  /** `panels`: how many there may be. */
  constructor(of: Of, panels = 200) {
    super(of);
    this.#panels = panels;
  }
  protected override fit(rows: Rows, patch: RowChanges, back: boolean): RowChanges {
    // One that draws itself has a page's files.
    if (!rows.has(ORDER)) return patch;
    const now = applied(rows, patch);
    // What was there once may be there again, however much that is.
    if (!back) check(rows, now, Object.keys(patch), this.#panels);
    if (!back || !patch[ORDER]) return patch;
    return { ...patch, [ORDER]: orderBack(patch[ORDER], orderIn(rows), (id) => now.has(pathOf(id))) };
  }
  protected override shares(path: string): boolean {
    return path === HEAD || idIn(path) !== undefined;
  }
  protected override both(was: Row, one: Row, other: Row): Row {
    return both(was, one, other) as Row;
  }
}
