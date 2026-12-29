// Where a page's arrows go, in the reader and in the editor: from what each joins, what's in its way, and the arrows that
// come before it.

import type { El, End } from "./board.js";
import { inWay, route } from "./board-route.js";
import type { At, Path, Rect, Side } from "./board-route.js";

// What an arrow goes round.
const SOLID = new Set(["shape", "note", "table", "image", "other"]);
/** An element and the room it takes. */
export interface Placed {
  el: El;
  box: Rect;
}
function endAt(by: ReadonlyMap<string, Placed>, end: End): At | null {
  if (typeof end !== "string") return { point: end };
  const on = by.get(end);
  if (!on || on.el.type === "arrow") return null;
  const { x, y, w, h } = on.box;
  // Beside words with no box of their own, a little off them.
  return { box: on.el.type === "text" ? { x: x - 6, y: y - 4, w: w + 12, h: h + 8 } : on.box };
}
/**
 * The way of each arrow that has both its ends there, by its id. `key` is what it was made from: `had` may give the one it
 * was before when that's the same.
 */
export function arrowsOf(
  items: readonly Placed[],
  had: (id: string, key: string) => Path | undefined = () => undefined,
): Map<string, { path: Path; key: string }> {
  const by = new Map(items.map((item) => [item.el.id, item]));
  const solid = items.filter((item) => SOLID.has(item.el.type));
  // The sides arrows leave and enter each by, as they're worked out: a later one doesn't leave where one comes in.
  const used = { out: new Map<string, Side[]>(), in: new Map<string, Side[]>() };
  const taken = (way: "out" | "in", end: End) => (typeof end === "string" && used[way].get(end)) || [];
  const use = (way: "out" | "in", end: End, side: Side | "") =>
    typeof end === "string" && side && used[way].set(end, [...taken(way, end), side]);
  const out = new Map<string, { path: Path; key: string }>();
  for (const { el } of items) {
    if (el.type !== "arrow") continue;
    const [from, to] = [endAt(by, el.from), endAt(by, el.to)];
    if (!from || !to) continue;
    const others = solid.filter((item) => item.el.id !== el.from && item.el.id !== el.to).map((item) => item.box);
    const round = el.bends || el.bow !== null ? [] : inWay(from, to, others);
    const busy: [Side[], Side[]] = [taken("in", el.from), taken("out", el.to)];
    const key = JSON.stringify([from, to, round, busy]);
    const path = had(el.id, key) ?? route(el, from, to, round, busy);
    use("out", el.from, path.sides[0]);
    use("in", el.to, path.sides[1]);
    out.set(el.id, { path, key });
  }
  return out;
}
