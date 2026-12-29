// Which of a list's things are those that were there before, and where each goes among them.

import { keysBetween, room } from "./cells.js";

/** The list there is under a name. */
export function grouped<T>(all: Map<string, T[]>, name: string): T[] {
  let list = all.get(name);
  if (!list) all.set(name, (list = []));
  return list;
}

/**
 * Two lists of what things say, the one before and the one now. -> for each of those now, which one it was (-1: none), and
 * how many say the same still. `like`: how much of two is the same, from 0 to 1, for one that something changed in.
 */
export function aligned(
  was: readonly string[],
  now: readonly string[],
  like: (i: number, j: number) => number,
): { to: number[]; hits: number } {
  const to: number[] = new Array(now.length).fill(-1);
  const taken = new Set<number>();
  let hits = 0;
  const pair = (i: number, j: number) => {
    to[j] = i;
    taken.add(i);
    hits++;
  };
  const most = Math.min(was.length, now.length);
  let head = 0;
  while (head < most && was[head] === now[head]) pair(head, head++);
  let tail = 0;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) {
    tail++;
    pair(was.length - tail, now.length - tail);
  }
  const ends = [was.length - tail, now.length - tail];
  if (head === ends[0] || head === ends[1]) return { to, hits };
  // Those that are there once, wherever they went.
  const once = (list: readonly string[], end: number) => {
    const at = new Map<string, number>();
    for (let i = head; i < end; i++) at.set(list[i], at.has(list[i]) ? -1 : i);
    return at;
  };
  const [before, after] = [once(was, ends[0]), once(now, ends[1])];
  for (const [says, j] of after) if (j >= 0 && (before.get(says) ?? -1) >= 0) pair(before.get(says)!, j);
  // Those beside them, and then the ones that say the same in their order.
  const beside = (j: number, by: 1 | -1) => {
    const i = to[j - by] === undefined || to[j - by] < 0 ? -1 : to[j - by] + by;
    if (to[j] < 0 && i >= head && i < ends[0] && !taken.has(i) && was[i] === now[j]) pair(i, j);
  };
  for (let j = head; j < ends[1]; j++) beside(j, 1);
  for (let j = ends[1] - 1; j >= head; j--) beside(j, -1);
  const left = new Map<string, number[]>();
  for (let i = ends[0] - 1; i >= head; i--) if (!taken.has(i)) grouped(left, was[i]).push(i);
  for (let j = head; j < ends[1]; j++) {
    const i = to[j] < 0 ? left.get(now[j])?.pop() : undefined;
    if (i !== undefined) pair(i, j);
  }
  const found = hits;
  // One that something changed in is between the same two still.
  for (let j = head; j < ends[1]; j++) {
    if (to[j] >= 0) continue;
    let end = j;
    while (end < ends[1] && to[end] < 0) end++;
    const from = j ? to[j - 1] + 1 : 0;
    const until = end < now.length ? to[end] : was.length;
    const free: number[] = [];
    for (let i = from; i < was.length && (until > from ? i < until : !taken.has(i)); i++)
      if (!taken.has(i)) free.push(i);
    const big = free.length * (end - j) > 40_000;
    for (let at = 0; j < end; j++) {
      const rest = end - j;
      let best = free.length - at === rest ? at : -1; // as many as there were
      if (!big && best < 0) {
        let most = 0.3;
        for (let k = at; k < free.length; k++) {
          const much = like(free[k], j);
          if (much > most) [best, most] = [k, much];
        }
      }
      if (best < 0) continue;
      pair(free[best], j);
      at = best + 1;
    }
    j--;
  }
  return { to, hits: found };
}

// Which of these go up as they are: as many as there can be.
function rising(keys: readonly (string | undefined)[]): Set<number> {
  const ends: number[] = []; // the last of the best run of each length
  const before: number[] = [];
  keys.forEach((key, i) => {
    if (key === undefined) return;
    let [low, high] = [0, ends.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (keys[ends[mid]]! < key) low = mid + 1;
      else high = mid;
    }
    before[i] = low ? ends[low - 1] : -1;
    ends[low] = i;
  });
  const out = new Set<number>();
  for (let i = ends.at(-1) ?? -1; i >= 0; i = before[i]) out.add(i);
  return out;
}
/** Places for a list's things (cells.ts, `room`): the ones that they had, but for those that moved and those that are new. */
export function placesFor(had: readonly (string | undefined)[]): string[] {
  const stay = rising(had);
  const out: string[] = [];
  for (let i = 0; i < had.length; i++) {
    if (stay.has(i)) {
      out.push(had[i]!);
      continue;
    }
    let end = i;
    while (end < had.length && !stay.has(end)) end++;
    const keys = room(out.at(-1) ?? null, had[end] ?? null, end - i);
    if (!keys) return keysBetween(null, null, had.length);
    out.push(...keys);
    i = end - 1;
  }
  return out;
}
