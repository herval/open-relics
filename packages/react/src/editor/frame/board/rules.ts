// What an edit of a whiteboard comes to by the format's rules, and what a new element is called.

import { ends, idOf, isElement, pathOf, stacked } from "../../../board.js";
import type { Board, Data } from "../../../board.js";
import { isGone, merged, orderBack } from "../../rows.js";
import type { RowChange, RowChanges } from "../../rows.js";

// The id a new element gets: above every other's number, and with letters of its own (e12.k3fa), as somebody else may be
// making one too.
export function nextId(ids: Iterable<string>): string {
  let top = 0;
  for (const id of ids) top = Math.max(top, Number(/^e(\d{1,9})(?:\.|$)/.exec(id)?.[1] || 0));
  return `e${top + 1}.${letters(4)}`;
}
export const letters = (n: number): string =>
  Array.from({ length: n }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");

// Its elements, those among `ids` over everything or behind it.
export function restacked(b: Board, ids: ReadonlySet<string>, to: "front" | "back"): RowChanges {
  const all = stacked(b);
  const [some, rest] = [all.filter((id) => ids.has(id)), all.filter((id) => !ids.has(id))];
  const order = to === "front" ? [...rest, ...some] : [...some, ...rest];
  return order.every((id, i) => id === all[i]) ? {} : ordered(b, order);
}
export const ordered = (b: Board, order: string[]): RowChanges =>
  Object.fromEntries(b.says.map((path) => [path, { set: { order } }]));

// What an edit comes to on a board. A locked element stays as it is until it's unlocked, and what a locked arrow joins stays
// there. Any other arrow goes with what it joins. The order names what's new, and nothing that's gone. `back`: it undoes one,
// which takes out what that put there, also those of them that were `locked` as they came.
export function settled(b: Board, patch: RowChanges, back = false, locked?: ReadonlySet<string>): RowChanges {
  const out: Record<string, RowChange> = { ...patch };
  // An element as it is then.
  const after = (id: string): Data | undefined => {
    const [had, change] = [b.elements.get(id), out[pathOf(id)]];
    if (change === undefined || !change) return change === undefined ? had : undefined;
    return "put" in change ? (change.put as Data) : had && merged(had, change.set);
  };
  const stays = new Set<string>();
  const stay = (id: string) => {
    const d = b.elements.get(id);
    if (!d || stays.has(id)) return;
    stays.add(id);
    if (out[pathOf(id)] === null) delete out[pathOf(id)];
    if (d.type === "arrow") ends(d).forEach(stay);
  };
  for (const [id, d] of b.elements) {
    if (d.locked !== true || (back && out[pathOf(id)] === null && locked?.has(id))) continue;
    stay(id);
    const change = out[pathOf(id)];
    if (change && !("set" in change && Object.keys(change.set).every((k) => k === "locked"))) delete out[pathOf(id)];
  }
  for (let more = true; more;) {
    more = false;
    for (const [id, d] of b.elements) {
      const now = d.type === "arrow" && after(id);
      if (!now || ends(now).every((e) => after(e) || !b.elements.has(e))) continue;
      out[pathOf(id)] = null;
      more = true;
    }
  }
  // An undone arrow doesn't come back to something that has gone since.
  const paths = Object.keys(out).filter((path) => isElement(path) && out[path]);
  for (const path of paths) {
    const [had, now] = [b.elements.get(idOf(path)), after(idOf(path))];
    const lost = now?.type === "arrow" && ends(now).some((e) => !after(e) && !ends(had || {}).includes(e));
    if (!now || lost) delete out[path];
  }

  if (back) {
    for (const path of b.says) if (out[path]) out[path] = orderBack(out[path], b.order, (id) => !!after(id));
    return out;
  }
  const come = paths.map(idOf).filter((id) => !b.elements.has(id) && after(id));
  const asked = (path: string): unknown => {
    const change = out[path];
    return change && "set" in change ? change.set.order : undefined;
  };
  const given = b.says.map(asked).find((order): order is string[] => Array.isArray(order));
  if (!given && !come.length && b.order.every((id) => after(id) || !b.elements.has(id))) return out;
  // A section goes under all but the other sections, for which those that aren't named have to be.
  const section = (id: string) => after(id)!.type === "container";
  const named = given ?? (come.some(section) ? stacked(b) : b.order);
  const order = [...new Set(named)].filter((id) => after(id));
  for (const id of come) {
    if (order.includes(id)) continue;
    const under = section(id) ? order.findIndex((x) => !section(x)) : -1;
    order.splice(under < 0 ? order.length : under, 0, id);
  }
  for (const path of b.says) if (!isGone(asked(path))) Object.assign(out, { [path]: { set: { order } } });
  return out;
}
