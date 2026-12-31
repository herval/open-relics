// What's done to a dashboard's panels, as changes to its rows. A place in the grid is a panel, or some in a stack, one above
// the other, as wide as the first of them. No React and no DOM.

import { record, type Panel } from "../../data.js";
import { groupPanels, spanOf } from "../../layout.js";
import { difference, GONE, isObj, own, same, type Row, type RowChanges, type Rows } from "../rows.js";
import { HEAD, headIn, ORDER, orderIn, panelIn, panelsIn, pathOf } from "./codec.js";

export type Width = NonNullable<Panel["width"]>;
export const WIDTHS: readonly { width: Width; span: number; label: string }[] = [
  { width: "quarter", span: 3, label: "A quarter" },
  { width: "third", span: 4, label: "A third" },
  { width: "half", span: 6, label: "Half" },
  { width: "two-thirds", span: 8, label: "Two thirds" },
  { width: "full", span: 12, label: "Full" },
];
const widthOf = (span: number): Width => WIDTHS.find((one) => one.span === span)!.width;

/** Beside another panel's place, or in it. */
export interface Spot {
  by: string;
  side: "before" | "after" | "over" | "under";
}
/** What the grid has in each place. Filters are above it. */
export const placesIn = (rows: Rows): Panel[][] => groupPanels(panelsIn(rows).filter(({ type }) => type !== "filter"));
export const placeWith = (rows: Rows, id: string): Panel[] | undefined =>
  placesIn(rows).find((place) => place.some((panel) => panel.id === id));

/* ---------- its rows, one change after another ---------- */

class Draft {
  readonly rows: Map<string, unknown>;
  readonly #was: Rows;
  constructor(rows: Rows) {
    this.#was = rows;
    this.rows = new Map(rows);
  }
  panel(id: string): Panel {
    return this.rows.get(pathOf(id)) as Panel;
  }
  /** undefined takes a field out. */
  set(id: string, fields: Partial<Record<keyof Panel, unknown>>): void {
    const now: Row = { ...this.panel(id) };
    for (const [key, value] of Object.entries(fields)) {
      if (value === undefined) delete now[key];
      else now[key] = value;
    }
    this.rows.set(pathOf(id), now);
  }
  order(change: (order: string[]) => void): void {
    const order = orderIn(this.rows);
    change(order);
    this.rows.set(ORDER, { order });
  }
  // Before another panel, or last.
  put(id: string, before: string | undefined): void {
    this.order((order) => {
      const at = order.indexOf(id);
      if (at >= 0) order.splice(at, 1);
      order.splice(before === undefined ? order.length : order.indexOf(before), 0, id);
    });
  }
  // The first of a stack says where that is.
  pass(place: readonly Panel[], id: string): void {
    if (place.length > 1 && place[0].id === id) this.put(place[1].id, id);
  }
  // One that goes somewhere else leaves its stack as it was: where it is, as wide, and no stack when there's one left.
  leave(id: string): void {
    const place = placeWith(this.rows, id);
    if (!place || place.length < 2) return void this.set(id, { stack: undefined });
    const [first, next] = place;
    this.pass(place, id);
    if (first.id === id && spanOf(next) !== spanOf(first)) this.set(next.id, { width: widthOf(spanOf(first)) });
    this.set(id, { stack: undefined });
    const left = place.filter((panel) => panel.id !== id);
    if (left.length === 1) this.set(left[0].id, { stack: undefined });
  }
  get changes(): RowChanges {
    const out: Record<string, RowChanges[string]> = {};
    for (const [path, row] of this.rows) {
      const had = this.#was.get(path);
      if (had === row) continue;
      if (!isObj(had)) out[path] = { put: row };
      else if (path === ORDER) {
        if (String((row as Row).order) !== String(had.order)) out[path] = { set: row as Row };
      } else {
        const set = difference(had, row as Row);
        if (Object.keys(set).length) out[path] = { set };
      }
    }
    for (const path of this.#was.keys()) if (!this.rows.has(path)) out[path] = null;
    return out;
  }
}
const drafted = (rows: Rows, make: (draft: Draft) => void): RowChanges => {
  const draft = new Draft(rows);
  make(draft);
  return draft.changes;
};

/* ---------- panels ---------- */

/** An id that no panel has, and no filter's value is by. */
export function freeId(rows: Rows, like: string): string {
  const { params } = headIn(rows);
  const taken = (id: string) => rows.has(pathOf(id)) || (record(params) && Object.hasOwn(params, id));
  const plain = like.replace(/[^A-Za-z0-9_]+/g, "_").slice(0, 32) || "panel";
  let id = plain;
  for (let n = 2; taken(id); n++) id = `${plain}_${n}`;
  return id;
}
/** `after`: the panel whose place it goes behind. A filter goes behind the other filters. */
export const add = (rows: Rows, panel: Panel, after?: string): RowChanges =>
  drafted(rows, (draft) => {
    draft.rows.set(pathOf(panel.id), panel);
    if (panel.type === "filter") {
      const order = orderIn(rows);
      const last = order.map((id) => panelIn(rows, id)?.type === "filter").lastIndexOf(true);
      return draft.put(panel.id, order[last + 1]);
    }
    const places = placesIn(rows);
    const at = after === undefined ? -1 : places.findIndex((place) => place.some(({ id }) => id === after));
    draft.put(panel.id, at < 0 ? undefined : places[at + 1]?.[0].id);
  });
export const remove = (rows: Rows, id: string): RowChanges =>
  drafted(rows, (draft) => {
    const panel = panelIn(rows, id);
    if (!panel) return;
    if (panel.type !== "filter") draft.leave(id);
    draft.rows.delete(pathOf(id));
    draft.order((order) => order.splice(order.indexOf(id), 1));
    // Its first value goes with a filter, unless a query asks for it.
    const head = headIn(rows);
    const { [id]: gone, ...params } = record(head.params) ? head.params : {};
    if (panel.type === "filter" && gone !== undefined && !asked(rows, id)) draft.rows.set(HEAD, { ...head, params });
  });
/** Whether a query has a rule for a filter's values. */
export function asked(rows: Rows, filter: string): boolean {
  const { datasets } = headIn(rows);
  const rules = [
    ...(record(datasets) ? Object.values(datasets).map((one) => record(one) && record(one.source) && one.source.rules) : []),
    ...panelsIn(rows).map(({ query }) => query?.rules),
  ];
  return rules.some((rule) => record(rule) && Object.hasOwn(rule, filter));
}
/** One like it, behind it, in the same place when that's a stack. `named`: what its id is like. -> that too. */
export function duplicate(rows: Rows, id: string, named = (like: string) => like): { id: string; changes: RowChanges } | undefined {
  const panel = panelIn(rows, id);
  if (!panel) return undefined;
  const made = freeId(rows, named(id.replace(/_\d+$/, "")));
  const copy = { ...panel, id: made };
  if (!panel.stack || panel.type === "filter") return { id: made, changes: add(rows, copy, id) };
  const changes = drafted(rows, (draft) => {
    draft.rows.set(pathOf(made), copy);
    const order = orderIn(rows);
    draft.put(made, order[order.indexOf(id) + 1]);
  });
  return { id: made, changes };
}
export const move = (rows: Rows, id: string, { by, side }: Spot): RowChanges =>
  drafted(rows, (draft) => {
    const [own, to] = [placeWith(rows, id), placeWith(rows, by)];
    if (!own || !to) return;
    const inside = own.some((panel) => panel.id === by);
    const wide = spanOf(to[0]);
    if (side === "before" || side === "after") {
      const other = to.find((panel) => panel.id !== id);
      if (!other) return;
      const was = spanOf(own[0]);
      draft.leave(id);
      // It's as wide as it was in its stack.
      if (spanOf(draft.panel(id)) !== was) draft.set(id, { width: widthOf(was) });
      const places = placesIn(draft.rows).filter(([first]) => first.id !== id);
      const at = places.findIndex((place) => place.some((panel) => panel.id === other.id));
      return draft.put(id, places[side === "before" ? at : at + 1]?.[0].id);
    }
    if (id === by) return;
    if (inside) draft.pass(own, id);
    else draft.leave(id);
    const stack = to[0].stack || stackName(rows);
    for (const one of [by, id]) if (draft.panel(one).stack !== stack) draft.set(one, { stack });
    const order = orderIn(draft.rows).filter((one) => one !== id);
    draft.put(id, side === "over" ? by : order[order.indexOf(by) + 1]);
    // The first says how wide they all are.
    const [first] = placeWith(draft.rows, id)!;
    if (spanOf(first) !== wide) draft.set(first.id, { width: widthOf(wide) });
  });
function stackName(rows: Rows): string {
  const taken = new Set(panelsIn(rows).map(({ stack }) => stack));
  for (let n = 1; ; n++) if (!taken.has(`stack-${n}`)) return `stack-${n}`;
}
/** One place on, or back. In a stack, one up or down. */
export function nudge(rows: Rows, id: string, by: 1 | -1): RowChanges {
  const panel = panelIn(rows, id);
  if (panel?.type === "filter") {
    const all = panelsIn(rows).filter(({ type }) => type === "filter");
    const next = all[all.indexOf(panel) + by];
    if (!next) return {};
    const order = orderIn(rows).filter((one) => one !== id);
    return drafted(rows, (draft) => draft.put(id, by < 0 ? next.id : order[order.indexOf(next.id) + 1]));
  }
  const places = placesIn(rows);
  const at = places.findIndex((place) => place.some((one) => one.id === id));
  if (at < 0) return {};
  const next = places[at][places[at].findIndex((one) => one.id === id) + by];
  if (next) return move(rows, id, { by: next.id, side: by < 0 ? "over" : "under" });
  if (places[at].length > 1) return move(rows, id, { by: id, side: by < 0 ? "before" : "after" });
  const beside = places[at + by];
  return beside ? move(rows, id, { by: beside[0].id, side: by < 0 ? "before" : "after" }) : {};
}
/** All that's in its place gets as wide. */
export const resize = (rows: Rows, id: string, width: Width): RowChanges =>
  drafted(rows, (draft) => {
    const first = placeWith(rows, id)?.[0];
    if (first && spanOf(first) !== spanOf({ ...first, width })) draft.set(first.id, { width });
  });

/* ---------- what a panel says ---------- */

/** `fields`: those of a panel that are other ones now, and undefined for one that goes. */
export function change(rows: Rows, id: string, fields: Partial<Record<keyof Panel, unknown>>): RowChanges {
  return panelIn(rows, id) ? drafted(rows, (draft) => draft.set(id, fields)) : {};
}
/**
 * A filter's choice is called this, or there's one more. What panels say for it goes along, and so does what the filter begins
 * with.
 */
export const withChoice = (rows: Rows, filter: string, k: number, name: string): RowChanges =>
  drafted(rows, (draft) => {
    const panel = panelIn(rows, filter);
    if (!panel) return;
    const all: readonly unknown[] = Array.isArray(panel.data?.values) ? panel.data.values : [];
    const was = String(all[k]);
    draft.set(filter, { data: { ...panel.data, values: k < all.length ? all.map((one, n) => (n === k ? name : one)) : [...all, name] } });
    // Unless another is called so, or was.
    if (k >= all.length || was === name || all.some((one, n) => n !== k && String(one) === was)) return;
    for (const { id, data } of panelsIn(draft.rows)) {
      const said = record(data?.per) ? own(data.per, filter) : undefined;
      if (!record(said) || !Object.hasOwn(said, was) || Object.hasOwn(said, name)) continue;
      const now = Object.fromEntries(Object.entries(said).map(([value, over]) => [value === was ? name : value, over]));
      draft.set(id, { data: { ...data, per: { ...(data!.per as Row), [filter]: now } } });
    }
    const head = headIn(rows);
    const first = record(head.params) ? own(head.params, filter) : undefined;
    const now = first === was ? name : Array.isArray(first) && first.includes(was) ? first.map((one) => (one === was ? name : one)) : first;
    if (now !== first) draft.rows.set(HEAD, { ...head, params: { ...(head.params as Row), [filter]: now } });
  });
/** Whether a filter can be on several of its values at once. One that began with several begins with all of them where it can't. */
export const several = (rows: Rows, filter: string, on: boolean): RowChanges =>
  drafted(rows, (draft) => {
    const panel = panelIn(rows, filter);
    if (!panel) return;
    const { multiple: _, ...data } = panel.data ?? {};
    draft.set(filter, { data: on ? { ...data, multiple: true } : data });
    const head = headIn(rows);
    const first = record(head.params) ? own(head.params, filter) : undefined;
    if (!on && Array.isArray(first)) draft.rows.set(HEAD, { ...head, params: { ...(head.params as Row), [filter]: first.length === 1 ? first[0] : null } });
  });
/** The values that filters begin with. */
export function begin(rows: Rows, filter: string, value: string | readonly string[] | null | undefined): RowChanges {
  const head = headIn(rows);
  const had = record(head.params) ? own(head.params, filter) : undefined;
  if (same(had, value)) return {};
  const said = value === undefined ? GONE : value;
  return { [HEAD]: { set: { params: { [filter]: said } } } };
}
