// A sheet's files as rows while it's edited (book.ts), and those rows files again. What a file says by addresses is kept by
// ids here, and is said by addresses again, where its cells are by then. What nobody changed is written as it was.
//
// In a package the rows of a tab are a list, which gives them no names. They get some here, and keep them: a list that
// somebody else changed is laid beside those that were there before.

import type { Files, Rows as AppRows } from "../../registry.js";
import { readShape } from "../../sheet-cells.js";
import { field, text } from "../../data.js";
import { CROSSED, objectIn, ROWS, Unreadable } from "../form.js";
import type { Form, Meant, Sent, State, Writer } from "../form.js";
import { byId, JsonFile } from "../json.js";
import { changesIn, isGone, isObj, only, put, same } from "../rows.js";
import type { Row, RowChange, RowChanges, Rows } from "../rows.js";
import { aligned, AWAY, grouped, placesFor, staying } from "./align.js";
import { apart, madeOf, withBack, withOurs } from "./apart.js";
import { bodyOf, bookOf, inTurn, isLoose, keyed, pathOf, rowsIn, SHAPE } from "./book.js";
import type { Book, Keyed } from "./book.js";
import { inOrder, isFormula, isSpill, newId, PLACE } from "./cells.js";
import type { SheetRow } from "./cells.js";
import { bare, CELLS, chartBare, chartWith, formatWith, tabSaid, taken } from "./looks.js";
import { fitted, followsIn, mendedRows, workedOut } from "./mend.js";
import { addressed, areaIn, indexOf, isKept, kept, rangeAt, rangeKept, rangeSaid } from "./refs.js";
import type { Places } from "./refs.js";

const MARKER = "sheet.json";
// That a file's text may have a row called "sheet/shape" (some write \/ for a slash).
const HAS_SHAPE = /"sheet\\?\/shape"/;
const PATH = /^[A-Za-z0-9_-]{1,40}\/(?!\.\.?$)[A-Za-z0-9_.~:@+-]{1,200}$/;
/** A row of a sheet's: its shape, or one of a tab. */
export const isPath = (path: string): boolean => PATH.test(path);

// A row of a file, with its name.
interface Listed {
  id: string;
  at: string;
  raw: Row;
}
// One of the states that a file may have been made of.
interface Had {
  rows: Rows;
  out: Rows;
  book: Book;
  still: boolean; // everything is where it was then
}
const alike = (a: readonly { id: string }[], b: readonly { id: string }[]): boolean =>
  a === b || (a.length === b.length && a.every(({ id }, i) => id === b[i].id));
const stays = (was: Places, now: Places): boolean =>
  alike(was.shape.tabs, now.shape.tabs) &&
  was.shape.tabs.every(({ id, name, columns }, i) => {
    const tab = now.shape.tabs[i];
    return name === tab.name && alike(columns, tab.columns) && alike(was.rows.get(id) ?? [], now.rows.get(id) ?? []);
  });
// Whether a row says something of other cells, by where they are. `ids`: its formulas don't.
const names = ({ cells, merged }: Row, ids: boolean): boolean =>
  isObj(merged) || (!ids && isObj(cells) && Object.values(cells).some((cell) => isFormula(cell) || isSpill(cell)));

/* ---------- names ---------- */

const keys = new WeakMap<object, string>();
// A row's own cells. What a formula somewhere else fills goes with that one, and says nothing of the row.
const ownIn = (cells: unknown): [id: string, cell: unknown][] =>
  isObj(cells) ? Object.entries(cells).filter(([, cell]) => !isSpill(cell)) : [];
// What a row holds, however it's laid out: "" for a blank one. Formulas are left out: their addresses change with every row
// that's put in.
function keyOf(cells: unknown): string {
  if (!isObj(cells)) return "";
  let key = keys.get(cells);
  if (key === undefined) {
    const all = ownIn(cells).map(([id, cell]) => [id, isFormula(cell) ? 0 : cell] as const);
    all.sort(([a], [b]) => (a < b ? -1 : 1));
    keys.set(cells, (key = all.length ? JSON.stringify(all) : ""));
  }
  return key;
}
// How much of two rows is the same, from 0 to 1.
function likeness(a: unknown, b: unknown): number {
  if (!isObj(a) || !isObj(b)) return 0;
  const [left, right] = [new Map(ownIn(a)), new Map(ownIn(b))];
  const ids = new Set([...left.keys(), ...right.keys()]);
  let n = 0;
  for (const id of ids) {
    const [x, y] = [left.get(id), right.get(id)];
    if (same(x, y) || (isFormula(x) && isFormula(y))) n++;
  }
  return ids.size ? n / ids.size : 1;
}
const partsOf = (cells: unknown): string[] =>
  ownIn(cells).flatMap(([id, cell]) => (isFormula(cell) ? [] : [JSON.stringify([id, cell])]));
const ownIds = (list: readonly Row[], fits: (id: string) => boolean): (string | undefined)[] => {
  const seen = new Set<string>();
  return list.map(({ id }) => {
    if (typeof id !== "string" || !id || seen.has(id) || !fits(id)) return undefined;
    seen.add(id);
    return id;
  });
};
// The words in a column that are there once, by the row that they're in: they say which one it is.
function wordsIn(rows: readonly { readonly cells?: unknown }[], column: string): Map<number, string> {
  const at = new Map<string, number>();
  rows.forEach(({ cells }, i) => {
    const says = field(cells, column);
    if (typeof says === "string" && /\p{L}/u.test(says)) at.set(says, at.has(says) ? -1 : i);
  });
  return new Map([...at].flatMap(([says, i]) => (i < 0 ? [] : [[i, says]])));
}
// Rows by their names: their own, those that they had, or new ones. `bases`: what the app had last, and then what we have.
// `first`: the column that says what a row is.
function named(list: readonly Row[], bases: readonly (readonly SheetRow[])[], first = ""): Listed[] {
  const own = ownIds(list, (id) => isPath(`t/${id}`));
  const taken = new Set(own);
  const now = list.map((raw) => keyOf(raw.cells));
  interface Found {
    base: readonly SheetRow[];
    to: readonly number[];
    hits: number;
    said: number;
    stay?: number;
  }
  let best: Found | undefined;
  // Of two that have the same rows, it's made of the one that has them in this order. Blank ones say little of that.
  const stay = (one: Found) => (one.stay ??= staying(one.to.map((i) => one.base[i]?.at)));
  const isLikelier = (a: Found, b: Found) => a.said - b.said || a.hits - b.hits || stay(a) - stay(b);
  const known = [...new Set(bases)].map((base) => ({ base, ids: undefined as Set<string> | undefined }));
  const isIn = (one: (typeof known)[number], id: string) => (one.ids ??= new Set(one.base.map((r) => r.id))).has(id);
  const isOut = (id: string) => known.some((one) => !isIn(one, id));
  if (own.includes(undefined))
    for (const { base } of known) {
      const was = base.map((r) => keyOf(r.cells));
      let words: Map<number, string>[] | undefined;
      const isNamed = (i: number, j: number): boolean => {
        const [had, has] = (words ??= [wordsIn(base, first), wordsIn(list, first)]);
        return had.has(i) && had.get(i) === has.get(j) && !isOut(base[i].id);
      };
      const { to, hits, said } = aligned(was, now, {
        like(i, j) {
          // Nobody else can have changed one that only we have: one that's nearly the same is somebody else's.
          if (!isIn(known[0], base[i].id)) return 0;
          const much = likeness(base[i].cells, list[j].cells);
          return much < AWAY && isNamed(i, j) ? AWAY : much;
        },
        out: (i) => isOut(base[i].id),
        was: (i) => partsOf(base[i].cells),
        now: (j) => partsOf(list[j].cells),
      });
      const found: Found = { base, to, hits, said };
      if (!best || isLikelier(found, best) > 0) best = found;
      if (hits === now.length && now.length === was.length && stay(found) === hits) break;
    }
  let n = 0;
  const fresh = (): string => {
    for (;;) {
      const id = best ? newId("r") : `r${++n}`;
      if (!taken.has(id)) return id;
    }
  };
  const ids = list.map((_, j) => {
    const [mine, at] = [own[j], best?.to[j] ?? -1];
    if (mine !== undefined || at < 0) return mine;
    const { id } = best!.base[at];
    if (taken.has(id)) return undefined;
    taken.add(id);
    return id;
  });
  const places = new Map((best?.base ?? bases[0] ?? []).map((r) => [r.id, r.at]));
  // One that isn't in the likest, and is in another as it was: somebody took it out in between.
  if (best && ids.includes(undefined))
    for (const { base } of known) {
      if (base === best.base) continue;
      const left = new Map<string, SheetRow | null>();
      for (const r of base) if (!taken.has(r.id)) left.set(keyOf(r.cells), left.has(keyOf(r.cells)) ? null : r);
      now.forEach((says, j) => {
        const r = ids[j] === undefined && says ? left.get(says) : undefined;
        if (!r || taken.has(r.id)) return;
        taken.add((ids[j] = r.id));
        if (!places.has(r.id)) places.set(r.id, r.at);
      });
    }
  const names = ids.map((id) => {
    if (id !== undefined) return id;
    const name = fresh();
    taken.add(name);
    return name;
  });
  const ats = placesFor(names.map((id) => places.get(id)));
  return list.map((raw, j) => ({ id: names[j], at: ats[j], raw }));
}
// The things of a list by name: their own ids, those that they had, or new ones. `said`: how a file has one.
function thingsOf(list: readonly Row[], prefix: string, bases: readonly unknown[], said = bare): Keyed {
  const own = ownIds(list, () => true);
  const says = list.map((one) => JSON.stringify(one));
  let best: { names: string[]; places: (string | undefined)[]; stay: number } | undefined;
  for (const base of bases.length ? new Set(bases) : [undefined]) {
    const had = inTurn(base);
    const taken = new Set(own);
    const free = had.flatMap(([name, one]) => (taken.has(name) ? [] : [{ name, says: JSON.stringify(said(one)) }]));
    const take = (at: number): string => {
      const [{ name }] = free.splice(at, 1);
      taken.add(name);
      return name;
    };
    const found = own.map((id, i) => {
      const at = id === undefined ? free.findIndex((one) => one.says === says[i]) : -1;
      return at < 0 ? id : take(at);
    });
    let n = 0;
    const names = found.map((name) => {
      if (name !== undefined) return name;
      if (free.length) return take(0);
      while (taken.has(`${prefix}${++n}`));
      taken.add(`${prefix}${n}`);
      return `${prefix}${n}`;
    });
    const at = new Map(had.map(([name, one]) => [name, one[PLACE] as string]));
    const places = names.map((name) => at.get(name));
    const stay = places.filter((place) => place !== undefined).length;
    if (!best || stay > best.stay) best = { names, places, stay };
  }
  const { names, places } = best!;
  const ats = placesFor(places);
  return keyed(list.map((one, i) => [names[i], { [PLACE]: ats[i], ...taken(one) }]));
}

/* ---------- a sheet's files ---------- */

export class SheetForm implements Form {
  #app: boolean; // it has the rows itself
  #ids: boolean; // whose formulas are as they are here
  #shapeIn: string | undefined; // the file that its shape is in
  #parsed: { path: string; text: string; value: Row }[] = [];
  // What rows are called that are in a file's lists.
  #names = new WeakMap<object, string>();
  // A row as it was written, and where everything was then, for one that goes by that.
  #said = new WeakMap<object, { said: Row; where: Book | null }>();
  #where: Book[] = [];
  // What a file says in another way than it's said here, "=b2" for one, until that names other cells.
  #odd = new Map<string, { kept: string; said: string; raw: unknown }>();
  // A list's rows may say an id and a place of their own.
  #aside = new Map<string, Row>();
  // Tabs with no list of rows in the file, and what it has there, if anything.
  #bare = new Map<string, unknown>();
  // The first rows there were, and the last that others left: what isn't right in those stays as it is.
  #came: Rows[] = [];

  worked?: Form["worked"];

  constructor(files: Files, app: AppRows | undefined, { ids = false, values = false } = {}) {
    this.#app = !!app;
    this.#ids = this.#app && ids;
    if (this.#app && values) this.worked = workedOut;
    // Then a row says nothing that others could make mean something else: ours and theirs are told apart field by field.
    if (this.#ids) Object.defineProperty(this, "meant", { value: undefined });
    this.#shapeIn = this.#holder(files, app);
  }
  #holder(files: Files, app: AppRows | undefined): string | undefined {
    try {
      const rows = app ?? (HAS_SHAPE.test(files[ROWS] ?? "") ? this.#json(files, ROWS) : {});
      return Object.hasOwn(rows, SHAPE) ? (app ? undefined : ROWS) : MARKER;
    } catch {
      return this.#shapeIn ?? MARKER; // read() says so
    }
  }
  #json(files: Files, path: string): Row {
    const text = files[path];
    const known = this.#parsed.find((one) => one.path === path && one.text === text);
    if (known) return known.value;
    const value = objectIn(files, path);
    this.#parsed.unshift({ path, text, value });
    if (this.#parsed.length > 4) this.#parsed.pop();
    return value;
  }
  fits(files: Files, app: AppRows | undefined): boolean {
    return !!app === this.#app && this.#holder(files, app) === this.#shapeIn;
  }
  fileOf(path: string): string | undefined {
    return path === SHAPE ? this.#shapeIn : this.#app ? undefined : ROWS;
  }
  holds(file: string): boolean {
    return file === this.#shapeIn || (file === ROWS && !this.#app);
  }
  takes(path: string): boolean {
    return isPath(path);
  }
  lump(path: string): boolean {
    return path === SHAPE;
  }
  follows(path: string, [group, , field]: readonly string[]): boolean {
    return path !== SHAPE && group === "cells" && field === "value";
  }
  isLoose = isLoose;
  mend(rows: Rows, had: readonly Rows[], before?: readonly Rows[], crossed = false): Rows {
    if (crossed) return mendedRows(rows, had, [had[0], ...this.#came.slice(0, 1)], "crossed");
    // What the app shows is as whoever changed it left it. The editor's frame may have what's only right for now, which it
    // puts right itself.
    if (!before && had[1] && !Object.keys(changesIn(had[1], rows)).length) return rows;
    return mendedRows(rows, had, [...(before?.slice(0, 1) ?? had), ...this.#came]);
  }
  fit(patch: RowChanges, had: Rows, now: Rows, ours: Rows): RowChanges {
    return fitted(this.#own.size ? this.#under(patch) : patch, had, now, ours);
  }
  // What the app shows without the cells that somebody typed in here since it got the last: that goes on top of it.
  #under(patch: RowChanges): RowChanges {
    const out: Record<string, RowChange> = { ...patch };
    for (const [path, change] of Object.entries(patch)) {
      const row = change && ("set" in change ? change.set : change.put);
      if (!isObj(row) || !isObj(row.cells)) continue;
      const cells = Object.entries(row.cells);
      const left = cells.filter(([column]) => !this.#own.has(`${path}\n${column}`));
      if (left.length === cells.length) continue;
      const now = { ...row, cells: Object.fromEntries(left) };
      out[path] = "set" in change! ? { ...change, set: now } : { put: now };
    }
    return out;
  }
  madeOf(now: State, had: State, sent: readonly (State & { readonly of: State })[]): Rows {
    return madeOf(now, had, sent);
  }

  /* ---------- read ---------- */

  read(files: Files, app: AppRows | undefined, known: readonly State[]): { rows: Rows; out: Rows } {
    const given = app ?? (Object.hasOwn(files, ROWS) ? this.#json(files, ROWS) : {});
    const said = this.#shapeIn === MARKER ? this.#json(files, MARKER) : given[SHAPE];
    let tabs;
    try {
      ({ tabs } = readShape(said));
      // A row's path has its tab's id in it, and the shape's says "sheet".
      if (!tabs.every(({ id }) => id !== "sheet" && isPath(`${id}/r`))) throw new Error("A tab's id isn't one.");
    } catch {
      throw new Unreadable(this.#shapeIn ?? SHAPE);
    }
    const bases = known.flatMap(({ rows, out }) => (rows.size ? [{ rows, out, book: bookOf(rows) }] : []));
    const byPath = new Map<string, Listed[]>();
    for (const [path, raw] of Object.entries(given)) {
      if (path === SHAPE || !isObj(raw) || !isPath(path)) continue;
      const [tab, id] = path.split("/");
      grouped(byPath, tab).push({ id, at: text(raw.at), raw });
    }
    const lists = new Map<string, Listed[]>();
    for (const { id: tab, columns } of tabs) {
      const list = field(given, tab);
      if (!Array.isArray(list)) lists.set(tab, (byPath.get(tab) ?? []).sort(inOrder));
      else
        lists.set(
          tab,
          named(
            list.filter(isObj),
            bases.map(({ book }) => rowsIn(book, tab)),
            columns[0]?.id,
          ),
        );
    }
    this.#bare = new Map(
      tabs.flatMap(({ id }) => {
        const has = field(given, id);
        return Array.isArray(has) || byPath.has(id) ? [] : [[id, has] as const];
      }),
    );
    const places: Places = { shape: { tabs }, rows: lists };
    const had = bases.map((one) => ({ ...one, still: !!app && stays(one.book, places) }));
    const rows = new Map<string, unknown>();
    const made: [row: Row, said: Row, goes: boolean][] = [];
    rows.set(SHAPE, this.#shape(said as Row, places, had));
    for (const [tab, list] of lists) {
      const listed = Array.isArray(field(given, tab));
      for (const { id, at, raw } of list) {
        const path = pathOf(tab, id);
        const own = Object.entries(raw).filter(([key]) => key === "id" || (key === "at" && listed));
        if (own.length) this.#aside.set(path, Object.fromEntries(own));
        else this.#aside.delete(path);
        rows.set(path, this.#row(raw, at, tab, path, places, had, made));
      }
    }
    // Those of a tab that hasn't come yet.
    if (app)
      for (const [tab, list] of byPath)
        if (!lists.has(tab)) for (const { id, raw } of list) rows.set(pathOf(tab, id), raw);
    const where = this.#places(bookOf(rows, had[0]?.rows));
    for (const [row, said, goes] of made) this.#said.set(row, { said, where: goes ? where : null });
    this.#came.splice(1, Infinity, rows);
    if (!app) return { rows, out: rows };
    const out = new Map<string, unknown>(Object.entries(app).filter(([path]) => isPath(path)));
    return { rows, out: out.set(SHAPE, said) };
  }
  // By ids, and remembered as it was written where that isn't how it's said here.
  #kept(text: string, tab: string, at: string, places: Places): string {
    const ids = kept(text, tab, places);
    this.#note(at, ids, addressed(ids, tab, places), text);
    return ids;
  }
  #note(at: string, ids: string, said: string, raw: unknown): void {
    if (said !== (typeof raw === "string" ? raw : JSON.stringify(raw))) this.#odd.set(at, { kept: ids, said, raw });
    else if (this.#odd.size) this.#odd.delete(at);
  }
  #row(
    raw: Row,
    at: string,
    tab: string,
    path: string,
    places: Places,
    had: readonly Had[],
    made: [Row, Row, boolean][],
  ): Row {
    if (this.#app)
      for (const { rows, out, still } of had) {
        const row = rows.get(path);
        if (isObj(row) && !this.#guessed.has(row) && same(out.get(path), raw) && (still || !names(raw, this.#ids))) return row;
      }
    let goes = false; // by where other cells are
    const cells: Row = {};
    for (const [id, cell] of Object.entries(isObj(raw.cells) ? raw.cells : {})) {
      let now = cell;
      if (this.#ids) {
      } else if (isFormula(cell)) {
        now = { ...cell, formula: this.#kept(cell.formula, tab, `${path}\n${id}`, places) };
      } else if (isSpill(cell)) now = { ...cell, spill: rangeKept(cell.spill, tab, places) ?? cell.spill };
      goes ||= now !== cell;
      put(cells, id, now);
    }
    const { id: _, ...rest } = raw;
    const row: Row = { ...rest, at, cells };
    if (isObj(raw.merged)) {
      const merged: Row = {};
      for (const [id, size] of Object.entries(raw.merged)) put(merged, id, this.#merged(size, id, tab, path, places));
      row.merged = merged;
      goes = true;
    }
    for (const { rows } of had) {
      const was = rows.get(path);
      if (isObj(was) && same(was, row)) return this.#wrote(was, raw, goes, made);
    }
    return this.#wrote(row, raw, goes, made);
  }
  #wrote(row: Row, raw: Row, goes: boolean, made: [Row, Row, boolean][]): Row {
    made.push([row, raw, goes]);
    return row;
  }
  // { "columns": 3 } -> { "#": "«a.r1:c.r1»" }
  #merged(size: unknown, column: string, tab: string, path: string, places: Places): unknown {
    if (!isObj(size)) return size;
    const { columns = 1, rows = 1, ...rest } = size;
    const [across, down] = [places.shape.tabs.find((t) => t.id === tab)!.columns, places.rows.get(tab)!];
    const left = across.findIndex((c) => c.id === column);
    const top = down.findIndex((r) => pathOf(tab, r.id) === path);
    if (left < 0 || !isCount(columns) || !isCount(rows) || (columns === 1 && rows === 1)) return size;
    // It's of the cells that there are: somebody may have taken some of them out at the same time.
    const [wide, high] = [Math.min(columns, across.length - left), Math.min(rows, down.length - top)];
    const ids = rangeAt({ top, left, bottom: top + high - 1, right: left + wide - 1 }, tab, places);
    const at = `${path}\nmerged\n${column}`;
    if (wide === columns && high === rows) this.#note(at, ids, JSON.stringify(sizeSaid(columns, rows, rest)), size);
    // One that a file came with stays as it is there, until something else does something to it.
    else if (!this.#came.length) this.#odd.set(at, { kept: ids, said: cutTo(wide, high, places, tab), raw: size });
    else if (!same(this.#odd.get(at)?.raw, size)) this.#odd.delete(at);
    return { ...taken(rest), [CELLS]: ids };
  }
  #shape(said: Row, places: Places, had: readonly Had[]): Row {
    if (!this.#shapeIn) {
      const known = had.find(({ out, still }) => still && same(out.get(SHAPE), said))?.rows.get(SHAPE);
      if (isObj(known)) return known;
    }
    const bases = had.map(({ rows }) => field(rows.get(SHAPE), "tabs"));
    const tabs = (said.tabs as Row[]).map((tab) => this.#tab(tab, places, had));
    const row = { ...said, tabs: thingsOf(tabs, "t", bases) };
    const known = had.find(({ rows }) => same(rows.get(SHAPE), row))?.rows.get(SHAPE);
    return isObj(known) ? known : row;
  }
  #tab(said: Row, places: Places, had: readonly Had[]): Row {
    const id = said.id as string;
    const was = had.map(({ rows }) => field(field(rows.get(SHAPE), "tabs"), id)).filter(isObj);
    const now: Row = { ...said };
    now.columns = thingsOf(
      said.columns as Row[],
      "c",
      was.map((tab) => tab.columns),
    );
    const isList = (list: unknown): list is Row[] => Array.isArray(list) && list.length > 0 && list.every(isObj);
    for (const key of ["conditionalFormats", "charts"] as const) {
      const all = said[key];
      if (!isList(all)) continue;
      const as = key === "charts" ? chartWith : formatWith;
      const bases = was.map((tab) => tab[key]);
      const known = all.map((one) => as(one, (range) => this.#range(range, id, places))!);
      const things = key === "charts" ? thingsOf(known, "chart", bases, chartBare) : thingsOf(known, "format", bases);
      // A chart's lines are things too.
      const lines = ([name, chart]: [string, Row]): [string, Row] => {
        const had = bases.map((base) => field(field(base, name), "series"));
        return [name, isList(chart.series) ? { ...chart, series: thingsOf(chart.series, "s", had) } : chart];
      };
      now[key] = key === "charts" ? keyed(inTurn(things).map(lines)) : things;
    }
    return now;
  }
  #range(range: string, tab: string, places: Places): string {
    const ids = rangeKept(range, tab, places);
    if (ids === null) return range;
    this.#note(`${SHAPE}\n${tab}\n${ids}`, ids, rangeSaid(ids, tab, places) ?? "", range);
    return ids;
  }

  meant(now: State, had: State, sent: readonly Sent[], here: Rows, puts?: "the same" | "any"): Meant {
    const { n, rows, back } = apart(now, had, sent, puts === "the same");
    // Whoever changed something in it since had ours too. It may have shown more since that went, without ours to be seen.
    if (puts === "the same")
      return { seen: now, n, had: n ? withOurs(sent[n - 1], had.rows, here) : had.rows, without: now.rows };
    const loose = puts === "any";
    const seen = loose ? { ...now, rows: this.#asTyped(now, had, !n) } : now;
    if (loose) this.#since(now.out, had.out);
    const until = this.#doubts.size
      ? Math.min(...[...this.#doubts].map((at) => this.#fresh.get(at) ?? 0)) + CROSSED
      : undefined;
    if (!rows) return { seen, n, had: had.rows, without: n ? had.rows : seen.rows, until };
    // What's remembered is how the app has them.
    const [odd, aside, bare, came] = [new Map(this.#odd), new Map(this.#aside), this.#bare, [...this.#came]];
    try {
      const read = { files: now.files, ...this.read(now.files, Object.fromEntries(rows), [had]) };
      const without = withBack(loose ? this.#asTyped(read, had) : read.rows, had.rows, back);
      return { seen, n, had: had.rows, without, until };
    } finally {
      [this.#odd, this.#aside, this.#bare, this.#came] = [odd, aside, bare, came];
    }
  }
  // The formulas that are other ones since a moment, by their row's path and their column. Whoever moves something then may
  // not know of them, so one that's written as it was means what it did, until whoever knows of both says it right. Where
  // that's not up to us (`theirs`) it's a guess: nothing is written there, and after a while it's what it says.
  #fresh = new Map<string, number>();
  #doubts = new Set<string>();
  #guessed = new WeakSet<object>();
  #asTyped(now: State, had: State, theirs?: boolean): Rows {
    let out: Map<string, unknown> | undefined;
    let follows: ReturnType<typeof followsIn> | undefined;
    for (const [at, time] of this.#fresh) {
      const [path, id] = at.split("\n");
      const cellIn = (rows: Rows) => field(field(rows.get(path), "cells"), id);
      const [is, was, says, said] = [cellIn(now.rows), cellIn(had.rows), cellIn(now.out), cellIn(had.out)];
      const old = time <= Date.now() - CROSSED;
      const isGuess =
        !old &&
        isFormula(is) &&
        isFormula(was) &&
        is.formula !== was.formula &&
        field(says, "formula") === field(said, "formula");
      if (isGuess) follows ??= followsIn(bookOf(had.rows), bookOf(now.rows, had.rows));
      if (!isGuess || follows!(was.formula, is.formula, path, id)) {
        if (theirs !== undefined) this.#doubts.delete(at);
        if (old) this.#fresh.delete(at);
        continue;
      }
      if (theirs) this.#doubts.add(at);
      const row = (out ?? now.rows).get(path) as Row;
      const cells = put({ ...(row.cells as Row) }, id, { ...is, formula: was.formula });
      const guess = { ...row, cells };
      this.#guessed.add(guess);
      (out ??= new Map(now.rows)).set(path, guess);
    }
    return out ?? now.rows;
  }
  #since(now: Rows, had: Rows): void {
    for (const [path, change] of Object.entries(changesIn(had, now))) {
      const cells = field(now.get(path), "cells");
      if (!change || path === SHAPE || !isObj(cells)) continue;
      for (const [id, cell] of Object.entries(cells)) {
        const was = field(field(had.get(path), "cells"), id);
        if (isFormula(cell) && field(was, "formula") !== cell.formula) this.#fresh.set(`${path}\n${id}`, Date.now());
      }
    }
  }

  /* ---------- written ---------- */

  // The first book that had everything where it is in this one: the same one as long as nothing moves.
  #places(book: Book): Book {
    const known = this.#where.find((was) => stays(was, book));
    if (known) return known;
    this.#where.unshift(book);
    if (this.#where.length > 6) this.#where.pop();
    return book;
  }
  #back(at: string, ids: string, said: string): unknown {
    const odd = this.#odd.size ? this.#odd.get(at) : undefined;
    return odd?.kept === ids && odd.said === said ? odd.raw : undefined;
  }
  #rowSaid(r: SheetRow, tab: string, book: Book, where: Book): Row {
    const row = bodyOf(r);
    const known = this.#said.get(row);
    if (known && (!known.where || known.where === where)) return known.said;
    const path = pathOf(tab, r.id);
    let goes = false;
    const cells: Row = {};
    for (const [id, cell] of Object.entries(r.cells)) {
      let now: unknown = cell;
      if (this.#ids) {
      } else if (isFormula(cell)) {
        const formula = addressed(cell.formula, tab, book);
        now = { ...cell, formula: this.#back(`${path}\n${id}`, cell.formula, formula) ?? formula };
      } else if (isSpill(cell) && isKept(cell.spill)) {
        const spill = rangeSaid(cell.spill, tab, book);
        if (spill === null) continue;
        now = { ...cell, spill };
      }
      goes ||= now !== cell;
      put(cells, id, now);
    }
    const said: Row = { ...row, cells };
    if (isObj(row.merged)) {
      const merged: Row = {};
      for (const [id, size] of Object.entries(row.merged)) {
        const now = this.#sizeSaid(size, `${path}\nmerged\n${id}`, tab, book, startOf(book, tab, r.id, id));
        if (now !== undefined) put(merged, id, now);
      }
      if (Object.keys(merged).length || !Object.keys(row.merged).length) said.merged = merged;
      else delete said.merged;
      goes = true;
    }
    const out = known && same(known.said, said) ? known.said : said;
    this.#said.set(row, { said: out, where: goes ? where : null });
    return out;
  }
  #sizeSaid(size: unknown, at: string, tab: string, book: Book, from: readonly number[]): unknown {
    if (!isObj(size) || !isKept(size[CELLS])) return size;
    const ids = size[CELLS];
    const area = areaIn(ids, tab, book)?.area;
    if (!area || area.top !== from[0] || area.left !== from[1]) return undefined;
    const [columns, rows] = [area.right - area.left + 1, area.bottom - area.top + 1];
    if (columns < 1 || rows < 1) return undefined;
    const came = this.#back(at, ids, cutTo(columns, rows, book, tab));
    if (came !== undefined || (columns === 1 && rows === 1)) return came;
    const said = sizeSaid(columns, rows, bare(size));
    return this.#back(at, ids, JSON.stringify(said)) ?? said;
  }
  #shapeSaid(rows: Rows, book: Book, where: Book): Row {
    const row = rows.get(SHAPE) as Row;
    const known = this.#said.get(row);
    if (known?.where === where) return known.said;
    const tabs = book.shape.tabs.map((tab) =>
      tabSaid(tab, (range) => {
        if (!isKept(range)) return range;
        const said = rangeSaid(range, tab.id, book);
        return said === null ? null : ((this.#back(`${SHAPE}\n${tab.id}\n${range}`, range, said) as string) ?? said);
      }),
    );
    const said = { ...row, tabs };
    const out = known && same(known.said, said) ? known.said : said;
    this.#said.set(row, { said: out, where });
    return out;
  }
  // As the app has it, whose rows say their place and go by path. A list's say what they came with.
  #listed(said: Row, path: string, byPath: boolean): Row {
    const aside = this.#aside.get(path);
    if (byPath) return aside ? { ...said, ...aside } : said;
    const { at: _, ...rest } = said;
    return { ...rest, ...aside };
  }
  out(rows: Rows): Rows {
    // Those in files are only told apart by what they are here.
    if (!this.#app) return rows;
    const book = bookOf(rows);
    const where = this.#places(book);
    const out = new Map(rows).set(SHAPE, this.#shapeSaid(rows, book, where));
    for (const [tab, list] of book.rows)
      for (const r of list) {
        const path = pathOf(tab, r.id);
        out.set(path, this.#listed(this.#rowSaid(r, tab, book, where), path, true));
      }
    return out;
  }
  write(rows: Rows, was: Rows, _paths: readonly string[], to: Writer): void {
    const book = bookOf(rows, was);
    const where = this.#places(book);
    if (this.#shapeIn === MARKER) to.json(MARKER).all(this.#shapeSaid(rows, book, where));
    if (this.#app) return;
    const file = to.json(ROWS);
    if (this.#shapeIn === ROWS) file.set(SHAPE, this.#shapeSaid(rows, book, where));
    const paths = file.keys.filter((key) => isPath(key) && key !== SHAPE);
    const lists = new Set(file.keys.filter((key) => !key.includes("/")));
    const byPath = new Map<string, string[]>();
    for (const path of paths) grouped(byPath, path.split("/")[0]).push(path);
    for (const { id: tab } of book.shape.tabs) {
      const list = rowsIn(book, tab);
      // As the file has the others, for a tab that it doesn't have.
      if (!lists.has(tab) && (byPath.has(tab) || (!lists.size && paths.length))) {
        const now = new Set(list.map((r) => pathOf(tab, r.id)));
        for (const path of byPath.get(tab) ?? []) if (!now.has(path)) file.set(path, undefined);
        for (const r of list) {
          const path = pathOf(tab, r.id);
          file.set(path, this.#listed(this.#rowSaid(r, tab, book, where), path, true));
        }
      } else if (!list.length && this.#bare.has(tab)) file.set(tab, this.#bare.get(tab));
      else if (list.length || lists.has(tab)) file.set(tab, this.#list(list, tab, book, where));
    }
    // A tab's rows go with it. Those of one that was never there stay.
    const now = new Set(book.shape.tabs.map((t) => t.id));
    for (const { id: tab } of bookOf(was).shape.tabs) {
      if (now.has(tab)) continue;
      if (lists.has(tab)) file.set(tab, undefined);
      for (const path of byPath.get(tab) ?? []) file.set(path, undefined);
    }
  }
  #list(list: readonly SheetRow[], tab: string, book: Book, where: Book): Row[] {
    return list.map((r) => {
      const row = this.#rowSaid(r, tab, book, where);
      let said = this.#lists.get(row);
      if (!said) this.#lists.set(row, (said = this.#listed(row, pathOf(tab, r.id), false)));
      this.#names.set(said, r.id);
      return said;
    });
  }
  #lists = new WeakMap<object, Row>();
  open(path: string, text: string, rows: Rows): JsonFile {
    const has = JSON.parse(text) as Row;
    if (path === ROWS)
      for (const [tab, list] of bookOf(rows).rows) {
        const all = field(has, tab);
        const things = Array.isArray(all) ? all.filter(isObj) : [];
        if (things.length === list.length) things.forEach((one, i) => this.#names.set(one, list[i].id));
      }
    return new JsonFile(text, has, (thing) => (isObj(thing) ? this.#names.get(thing) : undefined) ?? byId(thing));
  }
  // The cells whose formula was typed here since the app was handed the last, by their row's path and their column.
  #typed = new Set<string>();
  // Those among them that hold something else now, whatever a formula comes to.
  #own = new Set<string>();
  took(change: RowChanges, said: RowChanges): void {
    if (!this.#app) return;
    for (const [path, one] of Object.entries(change)) {
      const [cells, from] = [field(one && ("set" in one ? one.set : one.put), "cells"), said[path]];
      const when = from && "set" in from ? from.when : undefined;
      const says = field(from && ("set" in from ? from.set : from.put), "cells");
      for (const [column, cell] of isObj(cells) ? Object.entries(cells) : []) {
        // Or it's what it took to put the sheet right with that in it.
        if ((when && Object.hasOwn(when, column)) || !isObj(says) || !Object.hasOwn(says, column)) continue;
        this.#typed.add(`${path}\n${column}`);
        if (!isWorked(cell)) this.#own.add(`${path}\n${column}`);
      }
    }
  }
  // Whole cells: an app that puts a value in a cell which somebody else has typed in would have one with a value of nothing.
  // The rows of a list in a file have no paths.
  handed(patch: RowChanges, now: State, had: Rows): RowChanges {
    if (!this.#app) return {};
    const typed = this.#typed;
    this.#typed = new Set();
    this.#own.clear();
    const cellIn = (rows: Rows, path: string, id: string) => field(field(rows.get(path), "cells"), id);
    const whole = ([path, change]: [string, RowChange]): [string, RowChange] => {
      if (!change || !("set" in change) || !isObj(change.set.cells)) return [path, change];
      const cells: Row = {};
      const when: Record<string, string> = {};
      for (const [id, cell] of Object.entries(change.set.cells)) {
        const is = cellIn(now.out, path, id);
        const mine = typed.has(`${path}\n${id}`);
        if (this.#doubts.has(`${path}\n${id}`) && !mine) continue;
        // One that a formula filled went with that, and somebody may have typed there since.
        if (this.worked && !mine && is === undefined && isSpill(cellIn(had, path, id))) continue;
        put(cells, id, isObj(cell) && (isFormula(is) || isSpill(is)) ? wholly(cell, is as unknown as Row) : cell);
        // Its cells are somewhere else, or come to something else: nobody typed it.
        const was = cellIn(had, path, id);
        if (isFormula(was) && isFormula(is) && !mine) put(when, id, was.formula);
      }
      const { cells: _, ...rest } = change.set;
      const set = Object.keys(cells).length ? { ...rest, cells } : rest;
      return [path, Object.keys(when).length ? { ...change, set, when } : { ...change, set }];
    };
    const all = Object.entries(only(patch, (path) => !this.fileOf(path))).map(whole);
    return Object.fromEntries(
      all.filter(([, change]) => !change || !("set" in change) || Object.keys(change.set).length),
    );
  }
}
// All of a cell, and what a change takes out of the one that was there: a value that was a date and is an error now, say.
function wholly(change: Row, is: Row): Row {
  const out = { ...change, ...is };
  for (const [key, value] of Object.entries(is))
    if (isObj(value) && isObj(change[key])) out[key] = wholly(change[key], value);
  return out;
}
const startOf = (book: Book, tab: string, row: string, column: string): readonly number[] => [
  indexOf(rowsIn(book, tab)).get(row) ?? -1,
  book.shape.tabs.find((t) => t.id === tab)?.columns.findIndex(({ id }) => id === column) ?? -1,
];
// Whether a change to a cell is only what its formula comes to, or what one fills it with.
const isWorked = (cell: unknown): boolean =>
  isObj(cell) && !isGone(cell) && Object.keys(cell).every((key) => ["value", "kept", "spill"].includes(key));
const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
// A merged cell that says more than there is: what's left of it, while its tab has as many rows and columns.
const cutTo = (columns: number, rows: number, places: Places, tab: string): string => {
  const across = places.shape.tabs.find(({ id }) => id === tab)!.columns;
  return [columns, rows, across.length, places.rows.get(tab)?.length].join();
};
const sizeSaid = (columns: number, rows: number, rest: Row): Row => ({
  ...(columns > 1 ? { columns } : {}),
  ...(rows > 1 ? { rows } : {}),
  ...rest,
});
