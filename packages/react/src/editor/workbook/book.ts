// A sheet while it's edited: its tabs in order, and each one's rows. It's made of rows by path, as every relic's are while
// they're edited (../rows.ts), so that what two people change at once goes together:
//
//   sheet/shape   { "tabs": { "t1": { "#": "a0", "id": "t1", "name": "Costs", "columns": { "a": { "#": "a0", "id": "a" } } } } }
//   t1/r5         { "at": "a4", "cells": { "a": "Rent", "b": { "formula": "=«b.r4»*2", "value": 90 } } }
//
// Its lists are there as things by name, each with its place, and all it says about cells goes by ids (refs.ts). codec.ts
// makes these rows of a file, and a file of them.

import { difference, isObj, put, same } from "../rows.js";
import type { Loose, Row, RowChange, RowChanges, Rows } from "../rows.js";
import { inOrder, localeOf, PLACE } from "./cells.js";
import type { Cells, Column, Shape, SheetRow, Tab } from "./cells.js";

export const SHAPE = "sheet/shape";

export interface Book {
  readonly shape: Shape;
  readonly rows: ReadonlyMap<string, readonly SheetRow[]>;
  readonly locale: string;
}
const NONE: readonly SheetRow[] = [];
export const rowsIn = (book: Book, tab: string): readonly SheetRow[] => book.rows.get(tab) ?? NONE;
export const tabIn = (book: Book, tab: string): Tab | undefined => book.shape.tabs.find((t) => t.id === tab);
/** A row's path, which is its tab's id and its own. */
export const pathOf = (tab: string, row: string): string => `${tab}/${row}`;
export const cutPath = (path: string): [tab: string, row: string] => {
  const at = path.lastIndexOf("/");
  return [path.slice(0, at), path.slice(at + 1)];
};

/* ---------- lists ---------- */

/** A list as things by name, each with its place. One without is what's left of a thing that somebody else took out. */
export type Keyed = Readonly<Record<string, unknown>>;
export const isThing = (v: unknown): v is Row => isObj(v) && typeof v[PLACE] === "string";
export const isKeyed = (v: unknown): v is Keyed =>
  isObj(v) && (Object.values(v).some(isThing) || !Object.keys(v).length);
/** What's in one, in order. */
export function inTurn(v: unknown): [name: string, thing: Row][] {
  if (!isKeyed(v)) return [];
  return Object.entries(v)
    .flatMap(([id, thing]) => (isThing(thing) ? [{ id, at: thing[PLACE] as string, thing }] : []))
    .sort(inOrder)
    .map(({ id, thing }) => [id, thing]);
}
export const keyed = (all: Iterable<readonly [name: string, thing: Row]>): Keyed => {
  const out: Row = {};
  for (const [name, thing] of all) put(out, name, thing);
  return out as Keyed;
};

/** Colors, a row's merged cells, and a tab's charts and conditional formats: where there are none, there's no object. */
export const isLoose: Loose = (path, keys) => {
  const [first, , list, , key] = keys;
  if (path !== SHAPE)
    return keys.length === 1 ? /^(styles?|merged)$/.test(first) : keys.length === 2 && first === "styles";
  if (keys.length === 3) return list === "charts" || list === "conditionalFormats";
  return keys.length === 5 && list === "columns" && key === "style";
};

/* ---------- from its rows, and back ---------- */

const tabs = new WeakMap<Row, Tab>();
const tabRows = new WeakMap<Tab, Row>();
function tabFrom(row: Row): Tab {
  let tab = tabs.get(row);
  if (!tab) {
    tab = { ...row, columns: inTurn(row.columns).map(([, column]) => column as unknown as Column) } as unknown as Tab;
    tabs.set(row, tab);
    tabRows.set(tab, row);
  }
  return tab;
}
function rowOfTab(tab: Tab): Row {
  let row = tabRows.get(tab);
  if (!row) {
    row = { ...tab, columns: keyed(tab.columns.map((c) => [c.id, c as unknown as Row])) };
    tabRows.set(tab, row);
    tabs.set(row, tab);
  }
  return row;
}
export const shapeFrom = (row: unknown): Shape => {
  const said = isObj(row) ? row : {};
  return { ...said, tabs: inTurn(said.tabs).map(([, tab]) => tabFrom(tab)) };
};
export const shapeRow = (shape: Shape): Row => ({
  ...shape,
  tabs: keyed(shape.tabs.map((tab) => [tab.id, rowOfTab(tab)])),
});

const sheetRows = new WeakMap<Row, SheetRow>();
const bodies = new WeakMap<SheetRow, Row>();
function rowFrom(id: string, row: unknown): SheetRow {
  const said = isObj(row) ? row : {};
  let r = sheetRows.get(said);
  if (!r || r.id !== id) {
    r = {
      ...said,
      id,
      at: typeof said.at === "string" ? said.at : "",
      cells: (isObj(said.cells) ? said.cells : {}) as Cells,
    };
    sheetRows.set(said, r);
    bodies.set(r, said);
  }
  return r;
}
/** What a row's path has. */
export function bodyOf(r: SheetRow): Row {
  let body = bodies.get(r);
  if (!body) {
    const { id: _, ...rest } = r;
    bodies.set(r, (body = rest as Row));
    sheetRows.set(body, r);
  }
  return body;
}

const books = new WeakMap<Rows, Book>();
/** `like`: rows that have been made a book of, which these are mostly the same as. What didn't change is the same still. */
export function bookOf(rows: Rows, like?: Rows): Book {
  const known = books.get(rows);
  if (known) return known;
  const was = like && books.get(like);
  const book = was && like ? again(rows, like, was) : anew(rows);
  books.set(rows, book);
  return book;
}
const kept = (tab: string, row: string, rows: Rows): SheetRow => rowFrom(row, rows.get(pathOf(tab, row)));
function anew(rows: Rows, only?: ReadonlySet<string>): Book {
  const shape = shapeFrom(rows.get(SHAPE));
  const lists = new Map<string, SheetRow[]>(shape.tabs.map((t) => [t.id, []]));
  for (const path of rows.keys()) {
    const [tab, id] = cutPath(path);
    if (path !== SHAPE && (!only || only.has(tab))) lists.get(tab)?.push(kept(tab, id, rows));
  }
  for (const list of lists.values()) list.sort(inOrder);
  return { shape, rows: lists, locale: localeOf(shape) };
}
function again(rows: Rows, like: Rows, was: Book): Book {
  const changed = new Map<string, Set<string>>();
  const say = (path: string) => {
    const [tab, id] = cutPath(path);
    changed.set(tab, (changed.get(tab) ?? new Set()).add(id));
  };
  let more = rows.size - like.size;
  for (const [path, row] of rows) {
    if (like.get(path) === row) continue;
    if (!like.has(path)) more--;
    say(path);
  }
  if (more < 0) for (const path of like.keys()) if (!rows.has(path)) say(path);
  const same = rows.get(SHAPE) === like.get(SHAPE);
  const shape = same ? was.shape : shapeFrom(rows.get(SHAPE));
  // Its rows may have come before it.
  const fresh = new Set(shape.tabs.flatMap((t) => (was.rows.has(t.id) ? [] : [t.id])));
  const made = fresh.size ? anew(rows, fresh) : undefined;
  const lists = new Map<string, readonly SheetRow[]>();
  for (const { id: tab } of shape.tabs) {
    const had = was.rows.get(tab);
    const ids = changed.get(tab);
    if (!had) lists.set(tab, made!.rows.get(tab)!);
    else if (!ids) lists.set(tab, had);
    else {
      let moved = false;
      const list = had.flatMap((r) => {
        if (!ids.has(r.id)) return [r];
        ids.delete(r.id);
        if (!rows.has(pathOf(tab, r.id))) return [];
        const now = kept(tab, r.id, rows);
        moved ||= now.at !== r.at;
        return [now];
      });
      for (const id of ids) if (rows.has(pathOf(tab, id))) moved = !!list.push(kept(tab, id, rows));
      lists.set(tab, moved ? list.sort(inOrder) : list);
    }
  }
  return { shape, rows: lists, locale: same ? was.locale : localeOf(shape) };
}

/** What makes the rows of `now` of those of `was`. */
export function patchOf(was: Book, now: Book): RowChanges {
  const out: Record<string, RowChange> = {};
  if (was.shape !== now.shape) {
    const [had, has] = [shapeRow(was.shape), shapeRow(now.shape)];
    if (!same(had, has)) out[SHAPE] = { set: difference(had, has) };
  }
  for (const [tab, list] of now.rows) {
    const had = rowsIn(was, tab);
    if (had === list) continue;
    const before = new Map(had.map((r) => [r.id, r]));
    for (const r of list) {
      const old = before.get(r.id);
      before.delete(r.id);
      if (old === r) continue;
      const path = pathOf(tab, r.id);
      if (!old) out[path] = { put: bodyOf(r) };
      else if (!same(bodyOf(old), bodyOf(r))) out[path] = { set: difference(bodyOf(old), bodyOf(r)) };
    }
    for (const id of before.keys()) out[pathOf(tab, id)] = null;
  }
  for (const [tab, list] of was.rows) if (!now.rows.has(tab)) for (const r of list) out[pathOf(tab, r.id)] = null;
  return out;
}
/** `row` with some of its fields as they are now: undefined takes one out. */
export function withFields<T extends object>(row: T, fields: { [K in keyof T]?: T[K] | undefined } | Row): T {
  const out = { ...row } as Row;
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) delete out[key];
    else put(out, key, value);
  }
  return out as T;
}
