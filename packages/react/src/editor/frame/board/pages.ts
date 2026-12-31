// What a hand does to a whiteboard's pages, as patches of its rows: what `board/pages` says of each, and which page an element
// is on. No DOM here.

import { FIRST, NAME_MAX, PAGES, ends, isElement, pageOf, pagesOf, stacked } from "../../../board.js";
import type { Board, BoardPage, Data } from "../../../board.js";
import { GONE, applied, isGone, isObj, merged, own, same } from "../../rows.js";
import type { RowChange, RowChanges, Rows } from "../../rows.js";
import { added, along, changed, copied, pasted, spot } from "./change.js";
import { letters, ordered } from "./rules.js";
import type { Scene } from "./scene.js";

const said = (pages: Record<string, Data>): RowChanges => ({ [PAGES]: { set: { pages } } });
const pageIn = (b: Board, id: string): Data => {
  const page = own(b.pages, id);
  return isObj(page) ? page : {};
};
// The pages that are under one, or under none, in order.
const under = (all: readonly BoardPage[], id: string): string[] => all.filter((p) => p.under === id).map((p) => p.id);
const clean = (name: string): string => name.replace(/\s+/g, " ").trim();
// No longer than that, and with no half of a sign at its end.
const cut = (name: string, most: number): string =>
  name
    .slice(0, most)
    .replace(/[\ud800-\udbff]$/, "")
    .trimEnd();

// Where some go that come after one another in `order`, by the sort keys that pagesOf goes by: between those round them. Where
// that leaves no room for them, all of them are numbered.
function placed(b: Board, order: readonly string[], ids: readonly string[]): Record<string, Data> {
  const at = (id: string): number => {
    const { at } = pageIn(b, id);
    return typeof at === "number" ? at : id === FIRST ? -Infinity : Infinity;
  };
  const first = order.indexOf(ids[0]);
  const last = first + ids.length;
  const [low, high] = [first ? at(order[first - 1]) : -Infinity, last < order.length ? at(order[last]) : Infinity];
  const n = ids.length + 1;
  const to = ids.map((_, i) =>
    Number.isFinite(low)
      ? Number.isFinite(high)
        ? low + ((high - low) * (i + 1)) / n
        : low + i + 1
      : Number.isFinite(high)
        ? high - n + i + 1
        : i + 1,
  );
  const all = [low, ...to, high];
  if (all.every((x, i) => !i || x > all[i - 1])) return Object.fromEntries(ids.map((id, i) => [id, { at: to[i] }]));
  return Object.fromEntries(order.flatMap((id, i) => (at(id) === i + 1 ? [] : [[id, { at: i + 1 }]])));
}
// What's said of one with what `placed` says.
function withPlaces(pages: Record<string, Data>, places: Record<string, Data>): Record<string, Data> {
  const out = { ...pages };
  for (const [id, place] of Object.entries(places)) out[id] = { ...out[id], ...place };
  return out;
}

// The id a new page gets: its number, and letters of its own (p3xk3fa), as somebody else may be making one too.
function newId(b: Board): string {
  const numbers = Object.keys(b.pages).map((id) => Number(/^p(\d{1,6})/.exec(id)?.[1] || 0));
  return `p${Math.max(1, ...numbers) + 1}x${letters(4)}`;
}
export interface Made {
  id: string;
  patch: RowChanges;
}
// One more, after all the others.
export function pageAdded(b: Board): Made {
  const all = pagesOf(b);
  const names = new Set(all.map((p) => p.name));
  let n = all.length + 1;
  while (names.has(`Page ${n}`)) n++;
  const id = newId(b);
  return { id, patch: said(withPlaces({ [id]: { name: `Page ${n}` } }, placed(b, [...under(all, ""), id], [id]))) };
}
// As it's called from now on. One with no name keeps the one that it has.
export function pageNamed(b: Board, id: string, name: string): RowChanges {
  const to = cut(clean(name), NAME_MAX);
  return to && pagesOf(b).some((p) => p.id === id && p.name !== to) ? said({ [id]: { name: to } }) : {};
}
// To the `to`th place among those beside it. It takes the ones under it along.
export function pageMoved(b: Board, id: string, to: number): RowChanges {
  const all = pagesOf(b);
  const one = all.find((p) => p.id === id);
  if (!one) return {};
  const was = under(all, one.under);
  const order = was.filter((x) => x !== id);
  order.splice(Math.max(0, to), 0, id);
  return order.every((x, i) => x === was[i]) ? {} : said(placed(b, order, [id]));
}
// Which place that is now, and how many there are.
export function placeOf(b: Board, id: string): { at: number; of: number } {
  const all = pagesOf(b);
  const beside = under(all, all.find((p) => p.id === id)?.under ?? "");
  return { at: beside.indexOf(id), of: beside.length };
}
// Another like it, with all that's on it, right after it. Those under it aren't copied.
export function pageCopied(b: Board, id: string): Made {
  const all = pagesOf(b);
  const one = all.find((p) => p.id === id);
  const to = newId(b);
  if (!one) return { id: to, patch: {} };
  const names = new Set(all.map((p) => p.name));
  let name = "";
  for (let n = 1; !name || names.has(name); n++) {
    const end = n > 1 ? ` copy ${n}` : " copy";
    name = cut(one.name.replace(/ copy( \d+)?$/, "") || one.name, NAME_MAX - end.length) + end;
  }
  const order = under(all, one.under);
  order.splice(order.indexOf(id) + 1, 0, to);
  const page = { name, ...(one.under ? { parent: one.under } : {}) };
  const on = stacked(b).filter((x) => pageOf(b, x) === id);
  const made = pasted(b, copied(b, on), 0, 0, to, true);
  const patch = { ...said(withPlaces({ [to]: page }, placed(b, order, [to]))), ...added(made) };
  // Over one another as they are there.
  return { id: to, patch: made.length ? { ...patch, ...ordered(b, [...b.order, ...made.map(([x]) => x)]) } : patch };
}
// Gone from the pages, and its elements with it, which the file keeps. The pages under it come up to where it was. The first
// page is always there.
export function pageRemoved(b: Board, id: string): RowChanges {
  const all = pagesOf(b);
  const one = all.find((p) => p.id === id);
  if (!one || id === FIRST) return {};
  const its = under(all, id);
  const pages: Record<string, Data> = { [id]: { gone: true } };
  if (!its.length) return said(pages);
  for (const x of its) pages[x] = { parent: one.under || GONE };
  const order = under(all, one.under);
  order.splice(order.indexOf(id), 1, ...its);
  return said(withPlaces(pages, placed(b, order, its)));
}

// Those picked put on another page, where they are on this one, with what's in the sections among them. What a locked arrow
// joins stays. Any other arrow goes with all that it joins, or because it's picked itself: an end that it had at one that isn't
// on its page any more is where that was.
export function pagePut(s: Scene, ids: Iterable<string>, page: string): RowChanges {
  const picked = new Set(ids);
  const all = along(s, picked);
  for (const { el, data } of s.items) if (el.type === "arrow" && el.locked) for (const id of ends(data)) all.delete(id);
  const on = { page: page === FIRST ? GONE : page };
  const out: [string, Data][] = [];
  for (const { id, el, data, path } of s.items) {
    if (el.locked) continue;
    if (el.type !== "arrow") {
      if (all.has(id)) out.push([id, on]);
      continue;
    }
    const joined = ends(data);
    const goes = joined.length ? picked.has(id) || joined.every((x) => all.has(x)) : all.has(id);
    const set: Data = goes ? { ...on } : {};
    const [start, end] = [path!.points[0], path!.points.at(-1)!];
    for (const [k, at] of [["from", start] as const, ["to", end] as const])
      if (typeof el[k] === "string" && all.has(el[k]) !== goes)
        Object.assign(set, { [k]: spot(at), [`${k}Side`]: GONE, bends: GONE });
    if (Object.keys(set).length) out.push([id, set]);
  }
  return changed(out);
}

/* ---------- a step back, and somebody else ---------- */

// The page that a step did something to: one that came, or came back, or that's called something else or is somewhere else now.
export function pageDone(was: Board, now: Board, here: string): string | null {
  const [had, has] = [pagesOf(was), pagesOf(now)];
  const came = has.find((p) => !had.some((x) => x.id === p.id));
  if (came) return came.id;
  const other = has.filter((p) => !same(pageIn(was, p.id), pageIn(now, p.id))).map((p) => p.id);
  return other.includes(here) ? here : (other[0] ?? null);
}
// The page to be on when the one you're on has gone: the one before it.
export function pageNext(was: readonly BoardPage[], now: readonly BoardPage[], here: string): string {
  const before = was.slice(
    0,
    was.findIndex((p) => p.id === here),
  );
  return ([...before].reverse().find((p) => now.some((x) => x.id === p.id)) ?? now[0]).id;
}

// An edit as it goes with the row there is, which the first change to a page makes. What undoes that only takes out the pages
// that were made here (`mine`), as others may have put some in it by then, and none that something is on still.
export function settledPages(
  b: Board,
  rows: Rows,
  patch: RowChanges,
  back: boolean,
  mine: ReadonlySet<string>,
): RowChanges {
  const change = patch[PAGES];
  if (change === undefined) return patch;
  const { [PAGES]: _, ...rest } = patch;
  const as = (now: RowChange): RowChanges => ({ ...rest, [PAGES]: now });
  const row = rows.get(PAGES);
  if (!isObj(row)) {
    if (!change || ("set" in change && back)) return rest;
    return as("put" in change ? change : { put: merged({}, change.set) });
  }
  const own = Object.keys(b.pages).filter((id) => mine.has(id));
  const set = !change
    ? { pages: Object.fromEntries(own.map((id) => [id, GONE])) }
    : "put" in change
      ? (change.put as Data)
      : change.set;
  if (!back || !isObj(set.pages)) return as({ set });
  const pages = { ...set.pages };
  for (const [path, d] of applied(rows, rest))
    if (isElement(path) && isObj(d) && typeof d.page === "string" && d.page !== FIRST && isGone(pages[d.page]))
      delete pages[d.page];
  const left = change || Object.keys(row).length > 1 || Object.keys(b.pages).some((id) => !isGone(pages[id]));
  return as(left ? { set: { ...set, pages } } : null);
}
