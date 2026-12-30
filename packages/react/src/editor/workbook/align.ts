// Which of a list's things are those that were there before, and where each goes among them.

import { keysBetween, room } from "./cells.js";

/** The list there is under a name. */
export function grouped<T>(all: Map<string, T[]>, name: string): T[] {
  let list = all.get(name);
  if (!list) all.set(name, (list = []));
  return list;
}

/**
 * Two of a list's things: how much of them is the same, from 0 to 1, and what each says, to find it by. `out`: somebody took
 * that one out, so it may not be there any more, and what's in its place says more of the same if it's that one.
 */
export interface Likeness {
  like(i: number, j: number): number;
  was(i: number): readonly string[];
  now(j: number): readonly string[];
  out(i: number): boolean;
}
const LEAST = 0.3; // of one between the same two still
export const AWAY = 0.5; // and of one that went somewhere else
const PAIRS = 40_000; // that are looked at one by one
const COMMON = 8; // what more than these say doesn't tell them apart

/**
 * Two lists of what things say, the one before and the one now. -> for each of those now, which one it was (-1: none), how
 * many say the same still, and how many of those say something. One that says nothing ("") is only told by where it is.
 */
export function aligned(
  was: readonly string[],
  now: readonly string[],
  likeness: Likeness,
): { to: number[]; hits: number; said: number } {
  const to: number[] = new Array(now.length).fill(-1);
  const taken = new Set<number>();
  const pair = (i: number, j: number) => {
    to[j] = i;
    taken.add(i);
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
  const found = () => ({ hits: taken.size, said: [...taken].filter((i) => was[i]).length });
  if (head === ends[0] || head === ends[1]) return { to, ...found() };
  // Those that are there once, wherever they went.
  const once = (list: readonly string[], end: number) => {
    const at = new Map<string, number>();
    for (let i = head; i < end; i++) if (list[i]) at.set(list[i], at.has(list[i]) ? -1 : i);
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
  for (let i = ends[0] - 1; i >= head; i--) if (was[i] && !taken.has(i)) grouped(left, was[i]).push(i);
  for (let j = head; j < ends[1]; j++) {
    const i = to[j] < 0 ? left.get(now[j])?.pop() : undefined;
    if (i !== undefined) pair(i, j);
  }
  const same = found();
  // Those that something changed in: the likest first, and of some that are as like, the one that's where it was.
  const free: number[] = [];
  for (let i = head; i < ends[0]; i++) if (!taken.has(i)) free.push(i);
  for (const [i, j] of likest(to, [head, ends[1]], was, free, likeness)) if (to[j] < 0 && !taken.has(i)) pair(i, j);
  // And those with nothing the same, where there are as many as there were between the same two: one that was blank, or
  // that says one thing. A row that says other things altogether is another row.
  const other = (i: number, j: number): boolean => {
    const [had, has] = [likeness.was(i).length, likeness.now(j).length];
    return (had > 0 && has > 0 && had + has > 2) || (had + has > 0 && likeness.out(i));
  };
  for (const { from, to: until, first, last } of gaps(to, [head, ends[1]], was.length)) {
    const between: number[] = [];
    for (let i = first; i < was.length && (last > first ? i < last : !taken.has(i)); i++)
      if (!taken.has(i)) between.push(i);
    if (between.length !== until - from) continue;
    between.forEach((i, n) => other(i, from + n) || pair(i, from + n));
  }
  // A blank one whose neighbours went somewhere else is where it was, from the start or from the end.
  for (let j = head; j < ends[1]; j++)
    for (const i of [j, j + was.length - now.length])
      if (to[j] < 0 && !now[j] && was[i] === "" && !taken.has(i)) pair(i, j);
  // Or it went somewhere else itself, as all do in a sort.
  const blank: number[] = [];
  for (let i = head; i < ends[0]; i++) if (was[i] === "" && !taken.has(i) && !likeness.out(i)) blank.push(i);
  for (let j = head; j < ends[1] && blank.length; j++) if (to[j] < 0 && !now[j]) pair(blank.shift()!, j);
  return { to, ...same };
}
// Each run of those that were nowhere before, with the two that it's between: `first` is after the one, and `last` is the
// other.
function* gaps(
  to: readonly number[],
  [head, end]: readonly number[],
  length: number,
): Generator<{ from: number; to: number; first: number; last: number }> {
  for (let j = head; j < end; j++) {
    if (to[j] >= 0) continue;
    let until = j;
    while (until < end && to[until] < 0) until++;
    yield { from: j, to: until, first: j ? to[j - 1] + 1 : 0, last: until < to.length ? to[until] : length };
    j = until;
  }
}
function likest(
  to: readonly number[],
  within: readonly number[],
  says: readonly string[],
  free: readonly number[],
  { like, was, now, out }: Likeness,
): [i: number, j: number][] {
  const open = [...gaps(to, within, says.length)];
  const count = open.reduce((sum, one) => sum + one.to - one.from, 0);
  let of = (_: number): Iterable<number> => free;
  if (count * free.length > PAIRS) {
    const saying = new Map<string, number[]>();
    for (const i of free) for (const says of was(i)) grouped(saying, says).push(i);
    of = (j) =>
      new Set(now(j).flatMap((says) => ((saying.get(says)?.length ?? 9e9) > COMMON ? [] : saying.get(says)!)));
  }
  const all: { i: number; j: number; much: number; far: number }[] = [];
  for (const { from, to: until, first, last } of open)
    for (let j = from; j < until; j++)
      for (const i of of(j)) {
        const between = i >= first && i < last && !out(i);
        const much = like(i, j);
        if (between ? much <= LEAST : much < AWAY || !says[i]) continue;
        const far = Math.min(Math.abs(i - first - (j - from)), Math.abs(last - i - (until - j)));
        all.push({ i, j, much: between ? much + 0.1 : much, far });
      }
  all.sort((a, b) => b.much - a.much || a.far - b.far || a.j - b.j || a.i - b.i);
  return all.map(({ i, j }) => [i, j]);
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
/** How many of a list's things may keep the places that they had. */
export const staying = (had: readonly (string | undefined)[]): number => rising(had).size;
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
