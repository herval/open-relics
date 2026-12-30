// A text that two change at once, such as a slide's HTML: what each did goes together, word by word in each element. No DOM
// and no React.
import { type Part, type Read, readElements, withoutBoxes } from "./elements.js";

// `text` is there now, instead of what was from `from` to `to`.
interface Hunk {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}
// A tag, a word, the space between two, or any other sign.
const PIECES = /<[^<>]*>|[\p{L}\p{M}\p{N}_]+|\s+|[^]/gu;
// With more than this many of them changed it's another text, and one change.
const MOST = 1000;
// Elements are looked for among all others as long as that's no more than so many letters to compare.
const MUCH = 20_000;
// What stands for an element while the text round it is looked at: no file has one of these.
const signOf = (n: number): string => `<\0${n}>`;
const SIGNS = /<\0(\d+)>/g;
const FIRST = /^\s*<[^<>]*>/;

// The longest runs that two lists have in common, in order: `n` from `x` in the one and from `y` in the other. By Myers' way
// to the fewest changes: after each round, how far down `a` every diagonal has got with one more.
function shared(a: readonly string[], b: readonly string[]): [x: number, y: number, n: number][] {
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
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      far[mid + k] = x;
      if (x < a.length || x - k < b.length) continue;
      // There. The way back is the same rounds, last one first.
      const runs: [number, number, number][] = [];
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
  return [];
}
function hunks(was: string, now: string): Hunk[] {
  if (was === now) return [];
  // Most changes are at one place: what's the same before it and after it is left out, whole lines and tags at a time, so
  // that no word is cut in two.
  const most = Math.min(was.length, now.length);
  let from = 0;
  while (from < most && was[from] === now[from]) from++;
  let end = 0;
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  if (from) from = Math.max(was.lastIndexOf(">", from - 1), was.lastIndexOf("\n", from - 1)) + 1;
  const next = ["<", "\n"].map((sign) => was.indexOf(sign, was.length - end)).filter((at) => at >= 0);
  end = was.length - Math.min(was.length, ...next);
  const cut = (text: string) => text.slice(from, text.length - end).match(PIECES) ?? [];
  const [a, b] = [cut(was), cut(now)];

  const out: Hunk[] = [];
  let [x, y, at] = [0, 0, from];
  for (const [toX, toY, n] of [...shared(a, b), [a.length, b.length, 0]]) {
    const to = at + a.slice(x, toX).join("").length;
    const text = b.slice(y, toY).join("");
    if (to > at || text) out.push({ from: at, to, text });
    at = to + a.slice(toX, toX + n).join("").length;
    [x, y] = [toX + n, toY + n];
  }
  return out;
}
// Both, by words alone.
function words(was: string, one: string, other: string): string {
  if (one === other || other === was) return one;
  if (one === was) return other;
  const theirs = hunks(was, other);
  const all = [...theirs];
  for (const mine of hunks(was, one)) {
    const i = all.findIndex(({ from, to }) => from === mine.from && to === mine.to);
    if (i >= 0 && all[i].text.startsWith(mine.text)) continue;
    if (i >= 0 && mine.text.startsWith(all[i].text)) all[i] = mine;
    else if (!theirs.some(({ from, to }) => from < mine.to && mine.from < to)) all.push(mine);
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

// How much a text says. Two may well move the same thing, or choose the same layout, at one time, but hardly type the same
// words: so its words count by their letters, a tag for less than one of these, and what stands for an element for least.
function size(text: string): number {
  let sum = 0;
  for (const [piece] of text.matchAll(PIECES))
    sum += /^<\0|^<[^<>]* data-or-box=/.test(piece) ? 0.001 : /^<[^<>]+>$|^\s/.test(piece) ? 0.1 : piece.length;
  return sum;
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
  return all.reduce((sum, p) => sum + apart(p.text, there.get(p)!.text), round);
}

/**
 * What `one` and `other` were both made from is `was`: both of their changes to it. Where they changed the same words,
 * `other`'s stay. What both put in at one place is there after one another, or once where one of them goes on from the other.
 * An element that one of them moved is there once, with what the other did in it.
 */
export function woven(was: string, one: string, other: string): string {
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
    );
  };
  if (mine !== boxes && theirs !== boxes && mine !== theirs) return withTheirs();
  const out = together(was, one, other, all);
  const isOpen = () => readElements(out).loose > Math.max(all[1].loose, all[2].loose);
  return (boxes || mine) && isOpen() ? withTheirs() : out;
}
function together(was: string, one: string, other: string, [{ parts }, mine, theirs]: Read[]): string {
  const [ours, others] = [mine, theirs].map((read) => pairs(parts, read.parts));
  // Each that all three have is one sign in the text round them, and what's in it goes together by itself.
  const all = parts.filter((p) => ours.has(p) && others.has(p));
  let [a, b] = [signed(was, all), signed(one, all, ours)];
  const c = signed(other, all, others);
  for (;;) {
    const out = words(a, b, c);
    // Both have moved it, or what it went to is gone: it's where `other` has it.
    const off = all.map((_, n) => signOf(n)).filter((sign) => out.split(sign).length !== 2);
    if (!off.length)
      return out.replace(SIGNS, (_, n) => woven(all[n].text, ours.get(all[n])!.text, others.get(all[n])!.text));
    for (const sign of off) [a, b] = [a, b].map((text) => text.replace(new RegExp(`\\s*${sign}`), ""));
  }
}
