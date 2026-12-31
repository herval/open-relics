// A file with HTML, and one place of it changed: an editor leaves what it didn't change as it was written, byte for byte.
// The browser says what a file holds, and this finds where in the text that is. Where the two don't agree, as with a tag
// that's left open, a slide is written anew, and a page isn't changed.

import { apart, fewest, shared } from "../weave.js";
import { CALLED_AS } from "./marks.js";

/** `named`: where its name ends. */
export type Tag = { name: string; from: number; named: number; to: number; ends: boolean };
export type Range = [from: number, to: number];
/** What a file is to the browser. */
export interface Reads {
  /** What's in it, in a document where nothing loads and no script runs. */
  read(html: string): Element | null;
  /** Some of what's in it as the file has it, where it isn't read as it's written. */
  text?(html: string): string;
  /** The file for `root` where no change to its text makes the same. Without this, there's none. */
  anew?(html: string, root: Element): string;
}

/* ---------- the tags of a text ---------- */

// As the browser goes through one: https://html.spec.whatwg.org/multipage/parsing.html#tokenization
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
// What it reads as text, tags and all, and where that ends.
const RAW = new Map(
  ["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes"].map((name) => [
    name,
    new RegExp(`</${name}(?=[\\t\\n\\f\\r />])`, "gi"),
  ]),
);
const STARTS = /<(\/?)([a-z][^\t\n\f\r />]*)/iy;
const BETWEEN = /[\t\n\f\r /]*/y;
const SPACES = /[\t\n\f\r ]*/y;
const CALLED = /[^\t\n\f\r />][^\t\n\f\r />=]*[\t\n\f\r ]*/y;
const VALUE = /[^\t\n\f\r >]*/y;
const after = (pattern: RegExp, html: string, at: number): number => {
  pattern.lastIndex = at;
  return at + pattern.exec(html)![0].length;
};
/** Where a tag ends whose name goes up to `at`. A > in quotes isn't its end, where those are around a value. -1: nowhere. */
function tagEnd(html: string, at: number): number {
  for (;;) {
    at = after(BETWEEN, html, at);
    if (at >= html.length) return -1;
    if (html[at] === ">") return at + 1;
    at = after(CALLED, html, at);
    if (html[at] !== "=") continue;
    at = after(SPACES, html, at + 1);
    const quote = html[at];
    if (quote !== '"' && quote !== "'") at = after(VALUE, html, at);
    else {
      const end = html.indexOf(quote, at + 1);
      if (end < 0) return -1;
      at = end + 1;
    }
  }
}
/** "<!-->" is all of one, and "--!>" ends one too. */
function commentEnd(html: string, at: number): number {
  const end = html.indexOf("-->", at + 2);
  const odd = html.slice(at + 4, end < 0 ? html.length : end).indexOf("--!>");
  return odd >= 0 ? at + 8 + odd : end < 0 ? -1 : end + 3;
}
// "<!doctype>", "<?php ?>" and "</ >" are comments to the browser, all three.
const isOdd = (html: string, at: number): boolean => /[!?/]/.test(html[at + 1] ?? "");
/** Where a script ends: not in a comment in it that has a script of its own. */
function scriptEnd(html: string, at: number): number {
  let deep = 0;
  for (const { 0: sign, index } of html.slice(at).matchAll(/<!(?=--)|-->|<(\/?)script(?=[\t\n\f\r />])/gi)) {
    if (sign === "<!") deep ||= 1;
    else if (sign === "-->") deep = 0;
    else if (sign[1] !== "/") deep &&= 2;
    else if (deep === 2) deep = 1;
    else return at + index;
  }
  return -1;
}
const DRAWS = /^(svg|math)$/;
// HTML again, in a drawing. And what's no part of one, and ends it.
const HTML_IN = /^(foreignobject|desc|title)$/;
const NOT_IN =
  /^(b|big|blockquote|body|br|center|code|d[dlt]|div|em|embed|h[1-6]|head|hr|i|img|li|listing|menu|meta|nobr|ol|p|pre|ruby|s|small|span|strong|strike|su[bp]|table|tt|u|ul|var)$/;

export function* tagsIn(html: string): Generator<Tag> {
  let kept = 0; // templates it's in: what's in one isn't in the tree
  let drawn: string[] = []; // drawings, and the HTML in those
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at)) {
    const inDrawing = DRAWS.test(drawn.at(-1) ?? "");
    if (html.startsWith("<!--", at)) {
      if ((at = commentEnd(html, at)) < 0) return;
      continue;
    }
    if (inDrawing && html.startsWith("<![CDATA[", at)) {
      if ((at = html.indexOf("]]>", at)) < 0) return;
      continue;
    }
    STARTS.lastIndex = at;
    const open = STARTS.exec(html);
    if (!open) {
      const end = isOdd(html, at) ? html.indexOf(">", at) : at;
      if (end < 0) return;
      at = end + 1;
      continue;
    }
    const [name, ends, named] = [open[2].toLowerCase(), !!open[1], at + open[0].length];
    const to = tagEnd(html, named);
    if (to < 0) return;
    if (name === "template" && ends && kept) kept--;
    if (!kept) yield { name, from: at, named, to, ends };
    if (name === "template" && !ends) kept++;
    at = to;
    const closed = html[to - 2] === "/";
    if (ends) {
      const i = drawn.lastIndexOf(name);
      if (i >= 0) drawn = drawn.slice(0, i);
    } else if (inDrawing && NOT_IN.test(name)) drawn = [];
    else if (!closed && (inDrawing ? HTML_IN : DRAWS).test(name)) drawn.push(name);
    if (ends || inDrawing) continue;
    // What comes after it is text to the end.
    if (name === "plaintext") return;
    const raw = RAW.get(name);
    if (!raw) continue;
    raw.lastIndex = to;
    const end = name === "script" ? scriptEnd(html, to) : (raw.exec(html)?.index ?? -1);
    if (end < 0) return;
    at = end;
  }
}

/* ---------- where an element is ---------- */

/** An element by its place under another, which is the same in the file as it's drawn. */
export function pathOf(el: Element, root: Element): number[] {
  const out: number[] = [];
  for (let e = el; e !== root && e.parentElement; e = e.parentElement) out.unshift([...e.parentElement.children].indexOf(e));
  return out;
}
export const placed = (root: Element, path: readonly number[]): Element | null =>
  path.reduce<Element | null>((e, i) => e?.children[i] || null, root);

// Where it's in the text: its start tag, what's in it, and where its end tag ends. One that's left open ends before some tag
// or other: `may` has the first of those.
export interface Place {
  tag: Range;
  inner: Range;
  to: number;
  may?: number[];
}
const OPEN = 60; // tags to look at
const NTH = "data-or-nth";
interface Numbered {
  html: string;
  as: Reads;
  tags: Tag[];
  root: Element | null;
}
let last: Numbered | undefined;
/**
 * The file with a number in each start tag, as the browser reads it: nothing else says which tag an element is of. One may
 * be of none, such as a table's body that the file has no tag for, and two may be of one that the file leaves open.
 */
function numbered(html: string, as: Reads): Numbered {
  if (last?.html === html && last.as === as) return last;
  const tags = [...tagsIn(html)];
  let [out, at] = ["", 0];
  tags.forEach(({ named, ends }, i) => {
    if (ends) return;
    out += `${html.slice(at, named)} ${NTH}="${i}"`;
    at = named;
  });
  return (last = { html, as, tags, root: as.read(out + html.slice(at)) });
}
/** The first tag that's of something after an element, and not in it. */
function nextTag(el: Element, root: Element, tags: readonly Tag[]): Tag | undefined {
  for (let on: Element | null = el; on && on !== root; on = on.parentElement)
    for (let next = on.nextElementSibling; next; next = next.nextElementSibling) {
      const nth = (next.hasAttribute(NTH) ? next : next.querySelector(`[${NTH}]`))?.getAttribute(NTH);
      if (nth) return tags[Number(nth)];
    }
  return undefined;
}
export function placeOf(html: string, root: Element, el: Element, as: Reads): Place | null {
  const { tags, root: top } = numbered(html, as);
  const there = top && placed(top, pathOf(el, root));
  const nth = there?.localName === el.localName ? there.getAttribute(NTH) : null;
  if (!top || !there || !nth || (there !== top && top.querySelectorAll(`[${NTH}="${nth}"]`).length > 1)) return null;
  const tag = tags[Number(nth)];
  if (VOID.has(there.localName)) return { tag: [tag.from, tag.to], inner: [tag.to, tag.to], to: tag.to };
  const next = nextTag(there, top, tags)?.from ?? -1;
  let deep = 0;
  const may: number[] = [];
  for (let i = Number(nth) + 1; i < tags.length; i++) {
    const t = tags[i];
    if (may.length < OPEN) may.push(t.from);
    // It's over by then, whatever ended it.
    if (t.from === next) break;
    if (t.name !== tag.name) continue;
    if (!t.ends) deep++;
    else if (deep) deep--;
    else return { tag: [tag.from, tag.to], inner: [tag.to, t.from], to: t.to, may };
  }
  if (next < 0 && may.length < OPEN) may.push(html.length);
  return { tag: [tag.from, tag.to], inner: [tag.to, may[0]], to: may[0], may };
}

/* ---------- the same one, once others changed the file ---------- */

const tagOf = (el: Element): string => (el.cloneNode(false) as Element).outerHTML;
/** How many letters are other ones: what a tag says counts as its words do. */
const between = (a: Element, b: Element): number => apart(...([a, b].map(says) as [string, string]));
const says = (el: Element): string => el.outerHTML.replace(/[<>="/]+/g, " ");
const isLike = (a: Element, b: Element): boolean => a.localName === b.localName && between(a, b) * 2 <= says(a).length + says(b).length;
/** The nearest of some to one. None, where two are as near. */
function nearest(to: Element, some: readonly Element[]): Element | undefined {
  const all = some.map((el) => ({ el, far: between(to, el) })).sort((a, b) => a.far - b.far);
  return all.length > 1 && all[0].far === all[1].far ? undefined : all[0]?.el;
}
/** Which of `now` was `was[i]`. -1: none, or it can't be said. `above`: it's only around what's looked for. */
function twin(was: readonly Element[], i: number, now: readonly Element[], above: boolean): number {
  let [x, y, toX, toY] = [0, 0, was.length, now.length];
  for (const [fromX, fromY, n] of shared(was.map((el) => el.outerHTML), now.map((el) => el.outerHTML))) {
    if (i >= fromX && i < fromX + n) return fromY + i - fromX;
    if (i < fromX) {
      [toX, toY] = [fromX, fromY];
      break;
    }
    [x, y] = [fromX + n, fromY + n];
  }
  const [one, old, fresh] = [was[i], was.slice(x, toX), now.slice(y, toY)];
  const like = nearest(one, fresh.filter((el) => isLike(one, el)));
  if (like && nearest(like, old.filter((el) => el.localName === one.localName)) === one) return now.indexOf(like);
  // What it was in may have come to say much more, or less.
  const same = (el: Element) => tagOf(el) === tagOf(one);
  const only = fresh.filter(same);
  return above && only.length === 1 && old.filter(same).length === 1 ? now.indexOf(only[0]) : -1;
}
/** Where the element that `path` leads to in `was` is in `now`, that others changed something in. Null: it's gone from there. */
export function followed(was: Element, path: readonly number[], now: Element): number[] | null {
  let [from, to] = [was, now];
  const out: number[] = [];
  for (const [n, i] of path.entries()) {
    const [old, fresh] = [[...from.children], [...to.children]];
    const at = old[i] ? twin(old, i, fresh, n < path.length - 1) : -1;
    if (at < 0) {
      // Somebody may have moved it, as it is.
      const [one, is] = [placed(was, path), placed(was, path)?.outerHTML];
      const like = (root: Element) => (one ? [...root.querySelectorAll(one.localName)].filter((el) => el.outerHTML === is) : []);
      const [there] = like(now);
      return like(was).length === 1 && like(now).length === 1 ? pathOf(there, now) : null;
    }
    out.push(at);
    [from, to] = [old[i], fresh[at]];
    if (from.outerHTML === to.outerHTML) return [...out, ...path.slice(n + 1)];
  }
  return out;
}

/* ---------- a change ---------- */

// `root`, whose text was `html`, as `change` leaves it. `at` says where in the text that is, and what's there then: the first
// that makes the same.
export function written(html: string, root: Element, at: Iterable<[Range, string]>, change: () => void, as: Reads): string | null {
  change();
  root.normalize();
  return reading(html, at, as, (now) => now.isEqualNode(root)) ?? as.anew?.(html, root) ?? null;
}
function reading(html: string, at: Iterable<[Range, string]>, as: Reads, right: (now: Element) => boolean): string | null {
  for (const [[from, to], words] of at) {
    const text = html.slice(0, from) + words + html.slice(to);
    const now = as.read(text);
    if (now && right(now)) return text;
  }
  return null;
}
export const asText = (words: string) => words.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/* ---------- the words of an element ---------- */

// A tag, a comment or one letter of a text, and what the browser reads it as: a tag by its name, "&rsquo;" as the ’ it is.
interface Bit {
  text: string;
  is: string;
  from: number;
  to: number;
}
const SIGN = /&(?:#x[\da-f]+|#\d+|[a-z][\da-z]*);?|\r\n?|[^]/iuy;
const read = new Map<string, string>();
function reads(sign: string): string {
  const letter = document.createElement("textarea");
  if (!read.has(sign)) read.set(sign, ((letter.innerHTML = sign), letter.value));
  return read.get(sign)!;
}
const isTag = (b: Bit | undefined): boolean => !!b && b.is.length > 1 && b.is[0] === "<";
// "&copy2026" is a © and a year, "AT&T" has a plain &, and a few signs are two letters.
function signIn(text: string, from: number): Bit[] {
  const is = reads(text);
  let rest = 0;
  while (rest < text.length - 1 && rest < is.length - 1 && is.at(-1 - rest) === text.at(-1 - rest)) rest++;
  const to = from + text.length - rest;
  const all = text.slice(0, text.length - rest);
  const signs = [...is.slice(0, is.length - rest)].map((is, i): Bit => ({ text: i ? "" : all, is, from: i ? to : from, to }));
  return [...signs, ...[...text.slice(text.length - rest)].map((is, i): Bit => ({ text: is, is, from: to + i, to: to + i + 1 }))];
}
/** A comment, or what's one to the browser, as the browser writes it. Some are nothing at all to it. */
function asComment(text: string): string {
  if (/^<(\/>|!doctype)/i.test(text)) return "";
  return text.startsWith("<!--") ? text : `<!--${text.slice(/^<[!/]/.test(text) ? 2 : 1, -1)}-->`;
}
function bitsOf(html: string): Bit[] {
  const out: Bit[] = [];
  const add = (is: string, from: number, to: number) => out.push({ text: html.slice(from, to), is, from, to });
  for (let at = 0; at < html.length; at = out.at(-1)!.to) {
    let to = -1;
    if (html[at] === "<") {
      STARTS.lastIndex = at;
      const tag = STARTS.exec(html);
      if (tag) to = tagEnd(html, at + tag[0].length);
      if (to > 0) {
        add(tag![0].toLowerCase(), at, to);
        continue;
      }
      if (html.startsWith("<!--", at)) to = commentEnd(html, at);
      else if (!tag && isOdd(html, at)) to = html.indexOf(">", at) + 1;
      if (to > 0) {
        add(asComment(html.slice(at, to)), at, to);
        continue;
      }
    }
    SIGN.lastIndex = at;
    const [text] = SIGN.exec(html)!;
    if (/^&./.test(text)) out.push(...signIn(text, at));
    else add(text[0] === "\r" ? "\n" : text === "\0" ? "" : text, at, at + text.length);
  }
  return out;
}
// A tag as the browser writes it, whatever the order of what it says.
const sorted = (tag: string): string => (tag.match(/[^\s"=<>]+(?:="[^"]*")?/g) ?? []).sort().join(" ");
const alike = (was: Bit, now: Bit): boolean =>
  was.text === now.text ||
  // A space that the browser keeps from closing up while its line is typed in.
  (was.text === " " && now.text === "&nbsp;") ||
  (isTag(was) && was.is === now.is && sorted(was.text) === sorted(now.text));

const LINES =
  /^<\/?(address|article|aside|blockquote|br|d[dlt]|div|fig\w+|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|t[dhr]|table|tbody|tfoot|thead|ul)$/;
/** Whether a line starts or ends by it. There's one at the end of all, and what's a comment is nowhere. */
const isLine = (b: Bit | undefined): boolean => !b || LINES.test(b.is);
const isNote = (b: Bit | undefined): boolean => !!b?.is.startsWith("<!");
const isSpace = (b: Bit): boolean => /^[ \t\n]$/.test(b.text);
const isBlank = (b: Bit): boolean => isSpace(b) || b.text === "&nbsp;";
const isLetter = (b: Bit | undefined): boolean => !!b && /^[^\s<&]$/u.test(b.text);

// What an element says as somebody reads it, and where that's in its bits: a tag, a letter, and all that's between two words
// as the one space it is. A line break in the text at the start or the end of a line is nothing there: `gaps` has it, by what
// it comes before.
interface Read {
  bits: Bit[];
  units: Bit[];
  gaps: (Range | undefined)[];
}
function readOf(html: string, flows: boolean): Read {
  const bits = bitsOf(html);
  const [units, gaps]: [Bit[], Read["gaps"]] = [[], []];
  let [pre, last] = [0, undefined as Bit | undefined];
  for (let i = 0; i < bits.length; ) {
    const bit = bits[i];
    let to = i + 1;
    if (bit.is === "<pre") pre++;
    if (bit.is === "</pre") pre--;
    if (flows && !pre && isSpace(bit)) {
      while (bits[to] && isSpace(bits[to])) to++;
      let next = to;
      while (isNote(bits[next])) next++;
      if ((isLine(last) || isLine(bits[next])) && bits.slice(i, to).some(({ text }) => text === "\n")) gaps[units.length] = [i, to];
      else units.push({ text: " ", is: " ", from: i, to });
    } else units.push({ ...bit, from: i, to });
    if (!isNote(bit)) last = bit;
    i = to;
  }
  return { bits, units, gaps };
}
/** `words` are in the place of the bits from `from` to `to`. */
interface Change {
  from: number;
  to: number;
  words: string;
}
// What an element says, now that somebody typed in it, and each place of it that's other than it `was`. Both are as the
// browser writes them. It takes out a line's gaps as somebody types beside them: those stay for as long as they're at the
// start or the end of one. And the spaces that it kept from closing up are spaces, but for one between two words. `flows`:
// line breaks in its text are spaces.
function changed(was: string, now: string, flows: boolean): { inner: string; all: Change[]; bits: Bit[] } {
  const [a, b] = [readOf(was, flows), readOf(now, flows)];
  let start = 0;
  while (start < a.units.length && start < b.units.length && alike(a.units[start], b.units[start])) start++;
  let end = 0;
  const most = Math.min(a.units.length, b.units.length) - start;
  while (end < most && alike(a.units[a.units.length - 1 - end], b.units[b.units.length - 1 - end])) end++;
  const [toA, toB] = [a.units.length - end, b.units.length - end];
  const all: Change[] = [];
  let [x, y] = [start, start];
  const same = fewest(a.units.slice(start, toA), b.units.slice(start, toB), alike) ?? [];
  for (const [inA, inB, n] of [...same, [toA - start, toB - start, 0]]) {
    const [nextX, nextY] = [start + inA, start + inB];
    if (nextX > x || nextY > y) all.push(...change(a, b, [x, nextX], [y, nextY]));
    [x, y] = [nextX + n, nextY + n];
  }
  let [inner, at] = ["", 0];
  for (const { from, to, words } of all) {
    inner += was.slice(at, a.bits[from]?.from) + words;
    at = a.bits[to - 1]?.to ?? 0;
  }
  return { inner: inner + was.slice(at), all, bits: a.bits };
}
/** Some of one is in the place of some of the other. */
function change(a: Read, b: Read, [x, toX]: Range, [y, toY]: Range): Change[] {
  const [before, after, left, right] = [a.units[x - 1], a.units[toX], a.gaps[x], a.gaps[toX]];
  let [from, to] = [before?.to ?? 0, after?.from ?? a.bits.length];
  let [first, last] = [b.units[y]?.from ?? b.bits.length, b.units[toY - 1]?.to ?? 0];
  // Whether it's right after a gap that stays, or before one.
  let [starts, ends] = [false, false];
  if (x === toX) {
    if (left) [starts, ends] = isLine(before) && !isLine(after) ? [true, false] : [false, true];
  } else {
    const some = toY > y;
    starts = !!left && (isLine(before) || isLine(some ? b.units[y] : after));
    ends = !!right && (some || !starts) && (isLine(after) || isLine(some ? b.units[toY - 1] : before));
  }
  if (starts) from = left![1];
  if (ends) to = right![0];
  if (x === toX) [from, to] = starts ? [from, from] : ends ? [to, to] : [from, to];
  while (starts && first < last && isBlank(b.bits[first])) first++;
  while (ends && first < last && isBlank(b.bits[last - 1])) last--;
  let words = "";
  for (let i = first; i < last; i++) {
    const { text } = b.bits[i];
    words += text !== "&nbsp;" || (isLetter(b.bits[i - 1]) && isLetter(b.bits[i + 1])) ? text : " ";
  }
  return to > from || words ? [{ from, to, words }] : [];
}
// The browser leaves out the first line of these as it reads them, where there's nothing on it, and doesn't write it again.
const PRE = /^<(pre|textarea|listing)$/;
const withFirst = (html: string): string => html.replace(/<(?:pre|textarea|listing)(?:\s(?:"[^"]*"|[^">])*)?>\n/gi, "$&\n");
// Where each bit of what the browser writes for an element, `was`, is in the text it was read from. An end tag that the text
// leaves out is nowhere, between two others. Null when they don't go together.
function matched(html: string, was: readonly Bit[], name: string): Range[] | null {
  const text = bitsOf(html);
  const out: Range[] = [];
  let i = PRE.test(`<${name}`) && text[0]?.is === "\n" ? 1 : 0;
  for (const [n, bit] of was.entries()) {
    // One that does nothing, which the browser doesn't write.
    while (text[i] && (!text[i].is || (isTag(text[i]) && !isTag(bit)))) i++;
    const there = text[i]?.is === bit.is;
    if (!there && !isTag(bit)) return null;
    const at = text[there ? i : i - 1]?.to ?? 0;
    out.push([there ? text[i++].from : at, at]);
    if (there && PRE.test(bit.is) && text[i]?.is === "\n" && was[n + 1]?.is !== "\n") i++;
  }
  return out;
}
/** What somebody typed in an element, as its file has that: `was` with it in it. */
export const inFile = (was: string, now: string, flows: boolean): string =>
  changed(withFirst(was), withFirst(now), flows).inner.replace(/(<(?:pre|textarea|listing)(?:\s(?:"[^"]*"|[^">])*)?>\n)\n/gi, "$1");
const MAY = 8; // places to try, where it isn't sure
/** `now`: what's in it, as the browser writes it. Only what's other than before is written. */
export function withInner(html: string, root: Element, el: Element, now: string, as: Reads, flows = true): string | null {
  const place = placeOf(html, root, el, as);
  const { inner, all, bits } = changed(withFirst(el.innerHTML), withFirst(now), flows);
  if (!all.length) return html;
  const text = (html: string) => as.text?.(html) ?? html;
  const at: [Range, string][] = [];
  const ends = place ? [place.inner[1], ...(place.may ?? [])] : [];
  const start = place?.inner[0] ?? 0;
  for (const end of ends) {
    const was = html.slice(start, end);
    const where = matched(was, bits, el.localName);
    if (!where) continue;
    // What's only put in goes before a tag that isn't written there, or after it.
    let made = [{ is: "", at: 0 }];
    for (const { from, to, words } of all) {
      const [first, last] = [where[from]?.[0] ?? was.length, where[to - 1]?.[1] ?? 0];
      const spots = to > from ? [[first, last]] : [...new Set([last, first])].map((i) => [i, i]);
      const put = ([from, to]: number[]) => made.map(({ is, at }) => ({ is: is + was.slice(at, from) + text(words), at: to }));
      made = spots.flatMap(put).slice(0, MAY);
    }
    at.push(...made.map(({ is, at }): [Range, string] => [[start, end], is + was.slice(at)]));
    break;
  }
  const first = PRE.test(`<${el.localName}`) && inner[0] === "\n" ? "\n" : "";
  for (const end of ends) at.push([[start, end], first + text(inner)]);
  return written(html, root, at, () => (el.innerHTML = inner), as);
}

/* ---------- an element's tag, and all of it ---------- */

const quoted = (value: string) => `"${value.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
/** `value`: null takes the attribute out. */
export function withAttr(html: string, root: Element, el: Element, name: string, value: string | null, as: Reads): string | null {
  const place = placeOf(html, root, el, as);
  if (!place) return null;
  const tag = html.slice(...place.tag);
  const each = /[\s/]*([^\s=>/]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>]*))?/y;
  each.lastIndex = /^<[^\s/>]+/.exec(tag)![0].length;
  let [from, to, says] = [tag.replace(/\/?>$/, "").trimEnd().length, 0, value === null ? "" : ` ${name}=${quoted(value)}`];
  to = from;
  for (let m = each.exec(tag); m; m = each.exec(tag)) {
    if (m[1].toLowerCase() !== name) continue;
    [from, to] = [m.index, each.lastIndex];
    if (value !== null) says = `${m[0].slice(0, m[0].indexOf(m[1]))}${m[1]}=${quoted(value)}`;
    break;
  }
  const change = () => (value === null ? el.removeAttribute(name) : el.setAttribute(name, value));
  return written(html, root, [[place.tag, tag.slice(0, from) + says + tag.slice(to)]], change, as);
}
// What's beside a block, or in it at its start or end, starts a line or ends one.
const BLOCKS = new Set(
  "address article aside blockquote body caption center col colgroup dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 head header hgroup hr html legend li link main menu meta nav ol optgroup option p pre script search section select style summary table tbody td template tfoot th thead title tr ul".split(
    " ",
  ),
);
/** Without the spaces that nobody sees. An element that's left open has those after it in it, and one that's closed doesn't. */
function seen(root: Element): Element {
  const texts: Text[] = [];
  const all = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) texts.push(all.currentNode as Text);
  for (const n of texts) {
    const up = n.parentElement!;
    if (up.closest("pre,textarea,script,style,title")) continue;
    let says = n.data.replace(/[ \t\r\n\f]+/g, " ");
    if (BLOCKS.has((n.previousSibling ?? up).nodeName.toLowerCase())) says = says.replace(/^ /, "");
    if (BLOCKS.has((n.nextSibling ?? up).nodeName.toLowerCase())) says = says.replace(/ $/, "");
    if (says) n.data = says;
    else n.remove();
  }
  return root;
}
/** As `written`, for elements that are put somewhere else: what's to be the same is what somebody sees. */
function rebuilt(html: string, root: Element, at: Iterable<[Range, string]>, change: () => void, as: Reads): string | null {
  change();
  root.normalize();
  seen(root);
  return reading(html, at, as, (now) => seen(now).isEqualNode(root));
}
const endOf = (html: string, at: number): number => html.slice(0, at).trimEnd().length;
/** Where it may end: one that's left open, before the spaces that are between it and the next. */
const endsOf = (html: string, { inner, to, may = [] }: Place): number[] =>
  inner[1] === to && may.length ? [...new Set(may.flatMap((at) => [endOf(html, at), at]))] : [to, ...may];
/** The line's end and the spaces before what's first on its line. */
const lineOf = (html: string, at: number): string => /\r?\n[ \t]*$/.exec(html.slice(Math.max(0, at - 400), at))?.[0] ?? "";

/** Each of these changes, and then with the end tag of one that's left open and has nothing after it now that ends it. */
const ended = (at: readonly [Range, string][], by: (words: string) => string[]): [Range, string][] => [
  ...at,
  ...at.slice(0, 4).flatMap(([range, words]) => by(words).map((words): [Range, string] => [range, words])),
];

/** Without it, and without the line it was alone on. */
export function without(html: string, root: Element, el: Element, as: Reads): string | null {
  const place = placeOf(html, root, el, as);
  if (!place) return null;
  const line = lineOf(html, place.tag[0]);
  const at = endsOf(html, place).map((to): [Range, string] => {
    const alone = /^[ \t]*(?:\r?\n|$)/.test(html.slice(to, to + 400));
    return [[place.tag[0] - (alone ? line.length : 0), to], ""];
  });
  const before = el.previousElementSibling;
  return rebuilt(html, root, ended(at, () => (before ? [`</${before.localName}>`] : [])), () => el.remove(), as);
}
// Its tags without the ids: a name is one element's.
const nameless = (html: string): string => {
  let [out, at] = ["", 0];
  for (const { from, to, ends } of tagsIn(html)) {
    if (ends) continue;
    out += html.slice(at, from) + html.slice(from, to).replace(/\sid\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    at = to;
  }
  return out + html.slice(at);
};
/** With another like it after it, on a line of its own where it's on one. */
export function twice(html: string, root: Element, el: Element, as: Reads): string | null {
  const place = placeOf(html, root, el, as);
  if (!place) return null;
  const line = lineOf(html, place.tag[0]);
  const at = endsOf(html, place).map((to): [Range, string] => [[to, to], line + nameless(html.slice(place.tag[0], to))]);
  const change = () => {
    const copy = el.cloneNode(true) as Element;
    for (const x of [copy, ...copy.querySelectorAll("*")]) for (const name of ["id", `${CALLED_AS}id`]) x.removeAttribute(name);
    el.after(line, copy);
  };
  return rebuilt(html, root, at, change, as);
}
/** After the one that's next to it, and that one before it. */
export function swapped(html: string, root: Element, el: Element, as: Reads): string | null {
  const next = el.nextElementSibling;
  const [a, b] = [placeOf(html, root, el, as), next && placeOf(html, root, next, as)];
  if (!a || !b || !next) return null;
  const [from, then] = [a.tag[0], b.tag[0]];
  const to = Math.min(a.inner[1] === a.to && a.may ? Infinity : a.to, endOf(html, then));
  const at = endsOf(html, b).map((end): [Range, string] => [
    [from, end],
    html.slice(then, end) + html.slice(to, then) + html.slice(from, to),
  ]);
  const ends = (words: string) => [`${words}</${el.localName}>`];
  const change = () => {
    const mark = el.ownerDocument.createComment("");
    el.replaceWith(mark);
    next.replaceWith(el);
    mark.replaceWith(next);
  };
  return rebuilt(html, root, ended(at, ends), change, as);
}
