// Which one of a list is which in what became of it, when somebody else changed it: the lines of a doc, the rows and columns
// of a table, what's in a panel. No DOM and no React.

import { isObj, own, same } from "./rows.js";
import { shared } from "./weave.js";

type List = readonly unknown[];
const isList = (v: unknown): v is List => Array.isArray(v);

// How much of two is the same, from 0 to 1. Where nothing was there may be anything, and a number is as good as another.
const HARDLY = 0.3;
export function alike(a: unknown, b: unknown): number {
  const empty = [a, b].some((one) => one == null || one === "");
  if (empty || (typeof a === "number" && typeof b === "number" && a !== b)) return HARDLY;
  if (a === b) return 1;
  if (typeof a === "string" && typeof b === "string") {
    const most = Math.min(a.length, b.length);
    let [start, end] = [0, 0];
    while (start < most && a[start] === b[start]) start++;
    while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    const all = (start + end) / Math.max(a.length, b.length);
    // One with all of the other's letters goes on from that, however much there's more of it.
    return start + end === most && most > 5 ? Math.max(all, 0.65) : all > HARDLY ? all : 0;
  }
  // A line may be no more than its words.
  if (isObj(a) && typeof b === "string") return alike(a.text, b);
  if (isObj(b) && typeof a === "string") return alike(a, b.text);
  if (!isObj(a) || !isObj(b)) return isList(a) && isList(b) ? mean(a.map((one, i) => alike(one, b[i])), b.length) : 0;
  if (typeof a.id === "string" && a.id === b.id) return 1;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  return mean(keys.map((key) => alike(own(a, key), own(b, key))), 1);
}
// Where some of it says something else, and none says the same, they're two things: one that's gone, and one that's new.
const mean = (all: readonly number[], most: number): number => {
  if (all.includes(0) && !all.some((one) => one > HARDLY)) return 0;
  const out = all.reduce((sum, one) => sum + one, 0) / Math.max(1, all.length, most);
  return out < HARDLY / 2 ? 0 : out;
};
// What something goes by, to whoever reads it: its name or its words, a row of a table by its first cell.
function calledOf(one: unknown): string | undefined {
  if (!isObj(one)) return undefined;
  const said = [one.name, one.title, one.text, one.label, "y" in one ? undefined : one.x, one[Object.keys(one).find((key) => /^\d+$/.test(key)) ?? ""]];
  const name = said.find((is) => (typeof is === "string" && is) || typeof is === "number");
  return name === undefined ? undefined : `${typeof name} ${String(name)}`;
}
const LIKE = 60_000;
// Of some that aren't the same any more, in their order: those that are most alike.
function closest(n: number, m: number, like: (i: number, j: number) => number): [number, number][] {
  const found: [number, number][] = [];
  if (!n || !m || n * m > LIKE) return found;
  const much = range(0, n).map((i) => range(0, m).map((j) => like(i, j)));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], best[i + 1][j + 1] + much[i][j]);
  for (let [i, j] = [0, 0]; i < n && j < m; ) {
    if (best[i][j] === best[i + 1][j]) i++;
    else if (best[i][j] === best[i][j + 1]) j++;
    else found.push([i++, j++]);
  }
  return found;
}
// Between two of them, as many as there were are the same ones, each in its place.
function placed(found: readonly [number, number][], n: number, m: number): [number, number][] {
  const out: [number, number][] = [];
  let [i, j] = [0, 0];
  for (const [x, y] of [...found, [n, m]]) {
    if (x - i === y - j) while (i < x) out.push([i++, j++]);
    if (x < n) out.push([x, y]);
    [i, j] = [x + 1, y + 1];
  }
  return out;
}
/**
 * Where each of a list is in what became of it, or -1. One that says the same is that one, wherever it is now. `typed`: one
 * that says something else altogether is so too, in the same place. `like`: how much of two is the same, from 0 to 1.
 */
export function pairs(was: List, now: List, typed = false, like = (i: number, j: number) => alike(was[i], now[j])): number[] {
  const to = was.map(() => -1);
  const from = now.map(() => -1);
  const pair = (i: number, j: number) => void ([to[i], from[j]] = [j, i]);
  let start = 0;
  let end = 0;
  const most = Math.min(was.length, now.length);
  while (start < most && same(was[start], now[start])) pair(start, start++);
  while (end < most - start && same(was[was.length - 1 - end], now[now.length - 1 - end])) end++;
  for (let k = 1; k <= end; k++) pair(was.length - k, now.length - k);
  if (start + end === was.length || start + end === now.length) return to;
  const [a, b] = [was, now].map((all) => all.map((one, i) => (i < start || i >= all.length - end ? "" : (JSON.stringify(one) ?? ""))));
  for (const [x, y, n] of shared(a.slice(start, a.length - end), b.slice(start, b.length - end)))
    for (let k = 0; k < n; k++) pair(start + x + k, start + y + k);
  // Somewhere else: by its id, or by all that it says. `once`: only where no other goes by that.
  const by = (says: (all: List, i: number) => string | undefined, once?: boolean) => {
    const [olds, news] = [was, now].map((all) => {
      const left = new Map<string, number[]>();
      all.forEach((_, n) => {
        const said = (all === was ? to : from)[n] < 0 ? says(all, n) : undefined;
        if (said !== undefined) left.set(said, [...(left.get(said) ?? []), n]);
      });
      return left;
    });
    for (const [said, all] of olds) {
      const there = news.get(said) ?? [];
      if (!once || (all.length === 1 && there.length === 1)) all.slice(0, there.length).forEach((i, n) => pair(i, there[n]));
    }
  };
  by((all, i) => (isObj(all[i]) && typeof all[i].id === "string" ? all[i].id : undefined));
  by((all, i) => (all === was ? a : b)[i]);
  // With something else in it: first those that are the most like what they were.
  const [olds, news] = [to, from].map((all) => all.flatMap((at, n) => (at < 0 ? [n] : [])));
  if (olds.length * news.length <= LIKE) {
    const most = olds.flatMap((i) => news.map((j) => [like(i, j), i, j] as const)).filter(([much]) => much > 0.6);
    most.sort(([a, i, j], [b, k, l]) => b - a || Math.abs(i - j) - Math.abs(k - l));
    for (const [, i, j] of most) if (to[i] < 0 && from[j] < 0) pair(i, j);
  }
  // By what it's called, however much of the rest is something else.
  by((all, i) => calledOf(all[i]), true);
  // What's between two that are in one order in both.
  const still = rising(to);
  let [i, j] = [0, 0];
  for (const x of [...still, was.length]) {
    const y = x < was.length ? to[x] : now.length;
    const olds = range(i, x).filter((n) => to[n] < 0);
    const news = range(j, y).filter((n) => from[n] < 0);
    const found = closest(olds.length, news.length, (k, l) => like(olds[k], news[l]));
    for (const [k, l] of typed ? placed(found, olds.length, news.length) : found) pair(olds[k], news[l]);
    [i, j] = [x + 1, y + 1];
  }
  return to;
}
export const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
// Which of them are in their order still: the most that there are, without the ones that are gone.
export function rising(to: readonly number[]): number[] {
  const ends: number[] = [];
  const before = to.map(() => -1);
  to.forEach((at, i) => {
    if (at < 0) return;
    let [low, high] = [0, ends.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (to[ends[mid]] < at) low = mid + 1;
      else high = mid;
    }
    before[i] = low ? ends[low - 1] : -1;
    ends[low] = i;
  });
  const out: number[] = [];
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) out.push(i);
  return out.reverse();
}
