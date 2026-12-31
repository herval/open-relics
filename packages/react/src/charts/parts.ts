// Parts that have parts in them, as a treemap and a sunburst draw them.
import { items, label } from "../plot.js";
import { sized } from "./marks.js";

export interface Part {
  name: string;
  /** What its own parts add up to, or its own number where it has none. */
  value: number;
  parts: Part[];
}
/** `tops`: those that each have a color. `whole`: what they're all in, where there's one such part. */
export function treeOf(said: unknown): { tops: Part[]; sum: number; whole?: string } {
  const all = items(said)
    .slice(0, 400)
    .map((p) => ({ name: label(p.name), id: label(p.id) || label(p.name), over: label(p.in), value: sized(p.value) && p.value > 0 ? p.value : 0, parts: [] as Part[] }));
  const known = new Map<string, (typeof all)[number]>();
  for (const p of all) if (!known.has(p.id)) known.set(p.id, p);
  // One that would be in itself, by way of others, is in none.
  const over = (p: (typeof all)[number]) => {
    const seen = new Set([p]);
    for (let at = known.get(p.over); at; at = known.get(at.over)) {
      if (seen.has(at)) return undefined;
      seen.add(at);
    }
    return known.get(p.over);
  };
  const roots: Part[] = [];
  for (const p of all) (over(p)?.parts ?? roots).push(p);
  const add = (p: Part): number => (p.value = p.parts.length ? p.parts.reduce((n, one) => n + add(one), 0) : p.value);
  const sum = roots.reduce((n, p) => n + add(p), 0);
  const [only] = roots;
  return roots.length === 1 && only.parts.length ? { tops: only.parts, sum, whole: only.name } : { tops: roots, sum };
}
