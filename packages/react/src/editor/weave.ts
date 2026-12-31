// A text that two change at once: what each did goes together, word by word, and in HTML, such as a slide's, in each element
// by itself. No DOM and no React.
import { type Part, type Read, readElements, withoutBoxes } from "./elements.js";

// `text` is there now, instead of what was from `from` to `to`.
interface Hunk {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
// A tag, a word, a number with all that's in it, the space between two, or any other sign.
const PIECES = /<[^<>]*>|\d+(?:[.,]\d+)+|[\p{L}\p{M}\p{N}_]+|\s+|[^]/gu;
// With more than this many of them changed, the fewest changes there can be take too long to find.
const MOST = 1000;
// Elements are looked for among all others as long as that's no more than so many letters to compare.
const MUCH = 20_000;
// What stands for an element while the text round it is looked at: no file has one of these.
const signOf = (n: number): string => `<\0${n}>`;
const SIGNS = /<\0(\d+)>/g;
const FIRST = /^\s*<[^<>]*>/;
/** What two lists have in common, in order: `n` from `x` in the one and from `y` in the other. */
export type Runs = [x: number, y: number, n: number][];

// The longest runs that two lists have in common, by Myers' way to the fewest changes: after each round, how far down `a`
// every diagonal has got with one more. Null: there are too many.
export function fewest<T>(a: readonly T[], b: readonly T[], same = (x: T, y: T) => x === y): Runs | null {
  const most = Math.min(MOST, a.length + b.length);
  const mid = most + 1;
  const far = new Int32Array(2 * mid + 1);
  const rounds: Int32Array[] = [];
  const isDown = (at: Int32Array, mid: number, d: number, k: number) =>
    k === -d || (k !== d && at[mid + k - 1] < at[mid + k + 1]);
  for (let d = 0; d <= most; d++) {
    rounds.push(far.slice(mid - d, mid + d + 1));
    for (let k = -d; k <= d; k += 2) {
      let x = isDown(far, mid, d, k) ? far[mid + k + 1] : far[mid + k - 1] + 1;
      while (x < a.length && x - k < b.length && same(a[x], b[x - k])) x++;
      far[mid + k] = x;
      if (x < a.length || x - k < b.length) continue;
      // There. The way back is the same rounds, last one first.
      const runs: Runs = [];
      for (let [on, to, from] = [d, x, k]; ; on--) {
        const at = rounds[on];
        const down = on > 0 && isDown(at, on, on, from);
        const was = on > 0 ? at[on + from + (down ? 1 : -1)] : 0;
        const start = on > 0 && !down ? was + 1 : was;
        if (to > start) runs.push([start, start - from, to - start]);
        if (!on) return runs.reverse();
        to = was;
        from += down ? 1 : -1;
      }
    }
  }
  return null;
}
// What each of them has only once, where the other has it once too, as far as those come in the same order.
function marks(a: readonly string[], b: readonly string[]): [x: number, y: number][] {
  const once = (list: readonly string[]) => {
    const at = new Map<string, number>();
    list.forEach((one, i) => at.set(one, at.has(one) ? -1 : i));
    return at;
  };
  const [inA, inB] = [once(a), once(b)];
  // The longest line of them: `ends` has, for each length, the one that such a line ends with soonest.
  interface Mark {
    x: number;
    y: number;
    after?: Mark;
  }
  const ends: Mark[] = [];
  for (const [one, x] of inA) {
    const y = inB.get(one) ?? -1;
    if (x < 0 || y < 0) continue;
    let [from, to] = [0, ends.length];
    while (from < to) {
      const mid = (from + to) >> 1;
      if (ends[mid].y < y) from = mid + 1;
      else to = mid;
    }
    ends[from] = { x, y, after: ends[from - 1] };
  }
  const out: [number, number][] = [];
  for (let at = ends.at(-1); at; at = at.after) out.push([at.x, at.y]);
  return out.reverse();
}
/** What two lists have in common: with few changes the most there can be, and otherwise what's around the marks they share. */
export function shared(a: readonly string[], b: readonly string[]): Runs {
  if (!a.length || !b.length) return [];
  const all = Math.abs(a.length - b.length) > MOST ? null : fewest(a, b);
  if (all) return all;
  const out: Runs = [];
  let [x, y] = [0, 0];
  const at = marks(a, b);
  if (!at.length) return out;
  for (const [toX, toY] of [...at, [a.length, b.length]]) {
    for (const [x1, y1, n] of shared(a.slice(x, toX), b.slice(y, toY))) out.push([x + x1, y + y1, n]);
    if (toX < a.length) out.push([toX, toY, 1]);
    [x, y] = [toX + 1, toY + 1];
  }
  return out;
}
// Where something is put in or taken out, that may be at one of some places: "<p>a</p>" in front of "<p>b</p>" is also
// "a</p><p>" after its first tag. How good a place is, for those from `from` to `to`: whole lines, and each tag with its end.
function fit(all: readonly string[], from: number, to: number): number {
  let [deep, least] = [0, 0];
  for (let i = from; i < to; i++) {
    if (/^<[a-z]/i.test(all[i])) deep++;
    else if (all[i].startsWith("</")) least = Math.min(least, --deep);
  }
  const lines = !from || all[from - 1].includes("\n") ? 1 : 0;
  return (least < 0 ? 0 : 2) + lines;
}
// The runs that two lists have in common, as few as they can be: a line that's taken out is one change, and not two for a
// word in it that the next one starts with too.
function joined(a: readonly string[], b: readonly string[], runs: Runs): Runs {
  const out: Runs = [];
  for (const [x, y, n] of runs) {
    const last = out.at(-1);
    if (last && last[0] + last[2] === x && last[1] + last[2] === y) last[2] += n;
    else if (n) out.push([x, y, n]);
  }
  for (let i = 0; i < out.length; i++) {
    const [[x, y, n], before, after] = [out[i], out[i - 1], out[i + 1]];
    const [x0, y0] = before ? [before[0] + before[2], before[1] + before[2]] : [0, 0];
    const [x1, y1] = after ?? [a.length, b.length];
    const taken = y === y0 && y + n === y1 && x > x0 && x + n < x1;
    const put = x === x0 && x + n === x1 && y > y0 && y + n < y1;
    if (!taken && !put) continue;
    let [start, end] = [0, 0];
    while (start < n && a[x0 + start] === b[y0 + start]) start++;
    while (end < n - start && a[x1 - 1 - end] === b[y1 - 1 - end]) end++;
    if (start + end < n) continue;
    if (after) out[i + 1] = [x1 - end, y1 - end, after[2] + end];
    else if (end) out.push([x1 - end, y1 - end, end]);
    if (before) before[2] += start;
    if (before || !start) out.splice(i--, 1);
    else out[i] = [0, 0, start];
  }
  return out;
}
// What the pieces of two texts have in common. A line that each has only once is the same one: where a line is put in before
// it and another is taken out after it, the fewest changes would be to its words.
function inLines(a: readonly string[], b: readonly string[]): Runs {
  const lines = (all: readonly string[]) => {
    const out: { at: number; n: number; text: string }[] = [];
    let at = 0;
    for (let i = 1; i <= all.length; i++) {
      if (i < all.length && !all[i - 1].includes("\n")) continue;
      out.push({ at, n: i - at, text: all.slice(at, i).join("") });
      at = i;
    }
    return out;
  };
  const [inA, inB] = [lines(a), lines(b)];
  const out: Runs = [];
  let [x, y] = [0, 0];
  const between = (toX: number, toY: number) => {
    for (const [x1, y1, n] of shared(a.slice(x, toX), b.slice(y, toY))) out.push([x + x1, y + y1, n]);
  };
  for (const [i, j] of marks(inA.map(({ text }) => text), inB.map(({ text }) => text))) {
    const [{ at, n }, there] = [inA[i], inB[j].at];
    between(at, there);
    out.push([at, there, n]);
    [x, y] = [at + n, there + n];
  }
  between(a.length, b.length);
  return out;
}
// And with what's between them moved to its best place.
function placed(a: readonly string[], b: readonly string[]): Runs {
  const out = joined(a, b, inLines(a, b));
  for (let i = 0; i <= out.length; i++) {
    const [before, after] = [out[i - 1], out[i]];
    const [x, y] = before ? [before[0] + before[2], before[1] + before[2]] : [0, 0];
    const [toX, toY] = after ?? [a.length, b.length];
    const all = toX === x ? b : toY === y ? a : null;
    if (!all) continue;
    const [from, to] = toX === x ? [y, toY] : [x, toX];
    if (from === to) continue;
    let [best, by] = [fit(all, from, to), 0];
    const look = (step: 1 | -1, most: number) => {
      for (let n = step; Math.abs(n) <= most; n += step) {
        if (step < 0 ? all[from + n] !== all[to + n] : all[from + n - 1] !== all[to + n - 1]) return;
        const is = fit(all, from + n, to + n);
        if (is > best) [best, by] = [is, n];
      }
    };
    look(-1, before?.[2] ?? 0);
    look(1, after?.[2] ?? 0);
    if (!by) continue;
    if (before) before[2] += by;
    else out.unshift([0, 0, by]);
    if (after) [after[0], after[1], after[2]] = [after[0] + by, after[1] + by, after[2] - by];
    else out.push([a.length + by, b.length + by, -by]);
    if (!before) i++;
  }
  return out.filter(([, , n]) => n);
}
function hunks(was: string, now: string): Hunk[] {
  if (was === now) return [];
  // Most changes are at one place: what's the same before it and after it is left out, whole lines and tags at a time, so
  // that no word is cut in two. As much of that as changed is looked at with it, for its best place.
  const most = Math.min(was.length, now.length);
  let from = 0;
  while (from < most && was[from] === now[from]) from++;
  let end = 0;
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  const more = Math.max(was.length, now.length) - from - end;
  [from, end] = [Math.max(0, from - more), Math.max(0, end - more)];
  if (from) from = Math.max(was.lastIndexOf(">", from - 1), was.lastIndexOf("\n", from - 1)) + 1;
  const next = ["<", "\n"].map((sign) => was.indexOf(sign, was.length - end)).filter((at) => at >= 0);
  end = was.length - Math.min(was.length, ...next);
  const cut = (text: string) => text.slice(from, text.length - end).match(PIECES) ?? [];
  const [a, b] = [cut(was), cut(now)];

  const out: Hunk[] = [];
  let [x, y, at] = [0, 0, from];
  for (const [toX, toY, n] of [...placed(a, b), [a.length, b.length, 0]]) {
    const to = at + a.slice(x, toX).join("").length;
    const text = b.slice(y, toY).join("");
    if (to > at || text) out.push({ from: at, to, text });
    at = to + a.slice(toX, toX + n).join("").length;
    [x, y] = [toX + n, toY + n];
  }
  return out;
}
/** Where a place in a text is in what it is now, such as that of a caret: at the same letters, for as long as those are there. */
export function carried(was: string, now: string, at: number): number {
  let by = 0;
  for (const { from, to, text } of hunks(was, now)) {
    if (from >= at) break;
    if (to > at) return from + by + text.length;
    by += text.length - (to - from);
  }
  return at + by;
}

/**
 * What `one` and `other` were both made from is `was`: both of their changes to it. Where they changed the same words,
 * `other`'s stay, and `lost` hears that some of `one`'s aren't in it. What both put in at one place is there after one
 * another, or once where one of them goes on from the other.
 */
export function words(was: string, one: string, other: string, lost?: () => void): string {
  if (one === other || other === was) return one;
  if (one === was) return other;
  const theirs = hunks(was, other);
  const all = [...theirs];
  const places = new Map(theirs.map(({ from, to }, i) => [`${from} ${to}`, i]));
  let next = 0; // the first of theirs that isn't all before it
  for (const mine of hunks(was, one)) {
    const i = places.get(`${mine.from} ${mine.to}`) ?? -1;
    if (i >= 0 && theirs[i].text.startsWith(mine.text)) continue;
    if (i >= 0 && mine.text.startsWith(theirs[i].text)) {
      all[i] = mine;
      continue;
    }
    while (next < theirs.length && theirs[next].to <= mine.from) next++;
    // Those that only touch it are no trouble.
    const over = theirs[next];
    if (over && over.from < mine.to && mine.from < over.to) lost?.();
    else all.push(mine);
  }
  all.sort((a, b) => a.from - b.from || a.to - b.to);
  let [out, at] = ["", 0];
  for (const { from, to, text } of all) {
    out += was.slice(at, from) + text;
    at = to;
  }
  return out + was.slice(at);
}

/* ---------- element by element ---------- */

// So that what's as much is the same number, in whatever order it was added up.
const exact = (sum: number): number => Math.round(sum * 1000) / 1000;
// How much a text says. Two may well move the same thing, or choose the same layout, at one time, but hardly type the same
// words: so its words count by their letters, a tag for less than one of these, and what stands for an element for least.
function size(text: string): number {
  let sum = 0;
  for (const [piece] of text.matchAll(PIECES))
    sum += /^<\0|^<[^<>]* data-or-box=/.test(piece) ? 0.001 : /^<[^<>]+>$|^\s/.test(piece) ? 0.1 : piece.length;
  return exact(sum);
}
type Pairs = ReadonlyMap<Part, Part>;
// Which is which in two versions of a text: those that are the same and the only ones like that, and then the most alike.
function pairs(was: readonly Part[], now: readonly Part[]): Pairs {
  const [out, taken] = [new Map<Part, Part>(), new Set<Part>()];
  const link = (p: Part, q: Part) => void (out.set(p, q), taken.add(q));
  const left = () => [was.filter((p) => !out.has(p)), now.filter((q) => !taken.has(q))];
  for (const says of [(p: Part) => p.text, (p: Part) => `${p.name}>${p.inside}`]) {
    const [a, b] = left().map((all) => {
      const by = new Map<string, Part | null>();
      for (const p of all) by.set(says(p), by.has(says(p)) ? null : p);
      return by;
    });
    for (const [text, p] of a) {
      const q = b.get(text);
      if (p && q) link(p, q);
    }
  }
  const sure = [...out];
  const [a, b] = left();
  // Where nearly all of a large slide is another one, each is looked for in its own place alone: a page can't wait for more.
  const [m, n] = [a, b].map((all) => all.reduce((sum, { inside }) => sum + inside.length, 0));
  const isLarge = a.length * b.length > 64 || a.length * n + b.length * m > MUCH;
  const all = a.flatMap((p, i) =>
    b.flatMap((q, j) => {
      if (p.name !== q.name || (isLarge && i !== j)) return [];
      const [m, n, off] = [size(p.inside), size(q.inside), apart(p.inside, q.inside)];
      // Half of the shorter one is in the other.
      if (m + n - off < Math.min(m, n)) return [];
      const past = sure.filter(([r, s]) => r.from < p.from !== s.from < q.from).length;
      return [{ p, q, off: off / (m + n || 1), past }];
    }),
  );
  all.sort((x, y) => x.off - y.off || x.past - y.past);
  for (const { p, q } of all) if (!out.has(p) && !taken.has(q)) link(p, q);
  return out;
}
// With a sign for each of these elements, wherever that one is.
function signed(text: string, all: readonly Part[], there?: Pairs): string {
  const places = all.map((p, n) => ({ n, ...(there?.get(p) ?? p) })).sort((a, b) => a.from - b.from);
  let [out, at] = ["", 0];
  for (const { n, from, to } of places) {
    out += text.slice(at, from) + signOf(n);
    at = to;
  }
  return out + text.slice(at);
}

/** How much of either isn't in the other, in letters. What only went to another place counts for next to nothing. */
export function apart(was: string, now: string): number {
  if (was === now) return 0;
  const { parts } = readElements(was);
  const there = pairs(parts, readElements(now).parts);
  const all = parts.filter((p) => there.has(p));
  const [a, b] = [signed(was, all), signed(now, all, there)];
  const round = hunks(a, b).reduce((sum, { from, to, text }) => sum + size(a.slice(from, to)) + size(text), 0);
  return exact(all.reduce((sum, p) => sum + apart(p.text, there.get(p)!.text), round));
}

/** The same for HTML. An element that one of them moved is there once, with what the other did in it. */
export function woven(was: string, one: string, other: string, lost?: () => void): string {
  if (one === other || other === was) return one;
  if (one === was) return other;
  const all = [was, one, other].map(readElements);
  const [boxes, mine, theirs] = all.map((read) => read.boxes);
  // Of two layouts at once the slide has `other`'s, and its own tag says so.
  const withTheirs = () => {
    const [tag] = was.match(FIRST) ?? [""];
    return woven(
      withoutBoxes(was, all[0]),
      withoutBoxes(one, all[1]).replace(FIRST, () => tag),
      other,
      lost,
    );
  };
  if (mine !== boxes && theirs !== boxes && mine !== theirs) return withTheirs();
  let less = false;
  const out = together(was, one, other, all, () => (less = true));
  const isOpen = () => readElements(out).loose > Math.max(all[1].loose, all[2].loose);
  if ((boxes || mine) && isOpen()) return withTheirs();
  if (less) lost?.();
  return out;
}
function together(was: string, one: string, other: string, [{ parts }, mine, theirs]: Read[], lost: () => void): string {
  const [ours, others] = [mine, theirs].map((read) => pairs(parts, read.parts));
  // Each that all three have is one sign in the text round them, and what's in it goes together by itself.
  const all = parts.filter((p) => ours.has(p) && others.has(p));
  let [a, b] = [signed(was, all), signed(one, all, ours)];
  const c = signed(other, all, others);
  for (;;) {
    let less = false;
    const out = words(a, b, c, () => (less = true));
    // Both have moved it, or what it went to is gone: it's where `other` has it.
    const off = all.map((_, n) => signOf(n)).filter((sign) => out.split(sign).length !== 2);
    if (!off.length) {
      if (less) lost();
      return out.replace(SIGNS, (_, n) => woven(all[n].text, ours.get(all[n])!.text, others.get(all[n])!.text, lost));
    }
    for (const sign of off) [a, b] = [a, b].map((text) => text.replace(new RegExp(`\\s*${sign}`), ""));
  }
}
/** How what two did to the file at `path` goes together. */
export const weaves = (path: string): typeof woven => (/\.html?$/i.test(path) ? woven : words);
