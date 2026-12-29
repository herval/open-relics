// A text that two change at once, such as a slide's HTML: what each did goes together word by word. No DOM and no React.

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
/** How many letters of either aren't in the other. */
export const apart = (was: string, now: string): number =>
  hunks(was, now).reduce((sum, { from, to, text }) => sum + to - from + text.length, 0);

/**
 * What `one` and `other` were both made from is `was`: both of their changes to it. Where they changed the same words,
 * `other`'s stay. What both put in at one place is there after one another, or once where one of them goes on from the other.
 */
export function woven(was: string, one: string, other: string): string {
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
