// A doc's Markdown as the blocks that people edit, one after another, and those as Markdown again. Each keeps its lines as
// they're written, so that one nobody touched goes back byte for byte. What's in a list says how deep it is: a list is what
// stands together, with nothing around it to keep in order. No DOM and no React.

import type Token from "markdown-it/lib/token.mjs";
import { separated } from "../../markdown-parser.js";
import { alike, pairs } from "../pairs.js";
import { given, inlineOf, md, type Names, type Written } from "./words.js";

/**
 * A line as it's written: what the lists and quotes that it's in put before it, its block's own sign, and its words.
 * Without a lead it's one that isn't written yet, and gets the one that's right where it is.
 */
export interface Line {
  readonly lead?: string;
  readonly own: string;
  readonly text: string;
  readonly tail: string;
  /** Its lead says less than what it's in: Markdown lets the later lines of a paragraph do that. */
  readonly lazy?: true;
}
/** What the items of one list share: their signs as they're written, and whether there are blank lines between them. */
export interface List {
  readonly marks: readonly string[];
  readonly loose: boolean;
}
export interface Item {
  /** Its sign and the space after: "- ", "10. ". */
  readonly mark: string;
  /** How much further in than it has to be its sign is, when it is: 2 for an item that's four in, under one with a "- ". */
  readonly in?: number;
  readonly list?: List;
  /** For a to-do, whether it's done. */
  readonly done?: boolean;
  /** Its line folds what's under it. */
  readonly folds?: boolean;
}
export interface Quote {
  readonly id: number;
  readonly depth: number;
  readonly item?: Item;
  readonly quote?: Quote;
  /** The line under it: it sets all that's in it. */
  readonly attrs?: Attributes;
}
/** A line under a block that says how it's set, `{: align=center}`, and the blank ones before it, once it's written. */
export interface Attributes {
  readonly gap?: readonly string[];
  readonly line: Line;
  /** A quote's: what that was in when it was read. */
  readonly in?: string;
}
interface Base {
  readonly id: number;
  /** In how many items of a list it is, in its quote. */
  readonly depth: number;
  /** The item that it starts. */
  readonly item?: Item;
  readonly quote?: Quote;
  readonly lines: readonly Line[];
  readonly attrs?: Attributes;
  /** The blank lines before it as they're written, for as long as it's after the same one. */
  readonly gap?: { readonly after: number; readonly as: string; readonly lines: readonly string[] };
  /** What it was in when its lines were read. */
  readonly in?: string;
}
/** Words: a paragraph (level 0), a heading, or what a footnote says. */
export interface Text extends Base {
  readonly kind: "text";
  readonly level: number;
  readonly note?: string;
  /** The line under a heading that makes it one. */
  readonly under?: Line;
}
export interface Code extends Base {
  readonly kind: "code";
  /** What it's in, or what it is: "js", "math", "toc". */
  readonly lang: string;
  /** Its first line and its last. None: it's code by how far in it is. */
  readonly open?: Line;
  readonly close?: Line;
}
export interface Table extends Base {
  readonly kind: "table";
}
export interface Rule extends Base {
  readonly kind: "rule";
}
/** Markdown that's edited as Markdown, and `hidden` when nobody sees it: where a link goes, say. */
export interface Raw extends Base {
  readonly kind: "raw";
  readonly hidden?: boolean;
}
export type Block = Text | Code | Table | Rule | Raw;
export interface Doc {
  readonly text: string;
  readonly blocks: readonly Block[];
  /** The lines after the last. */
  readonly tail: readonly string[];
  /** What ends a line, before its \n. */
  readonly end: string;
  readonly names: Names;
}

let last = 0;
export const newId = (): number => ++last;
export const lineOf = (text: string, own = ""): Line => ({ own, text, tail: "" });
export const linesOf = (text: string): Line[] => text.split("\n").map((line) => lineOf(line));
export const sourceOf = (block: Block): string => block.lines.map((line) => line.text).join("\n");
export const isCallout = (text: string): boolean => /^\s*\p{Extended_Pictographic}/u.test(text);

/* ---------- read ---------- */

type Container =
  | { readonly quote: true }
  | { readonly quote?: false; readonly line: number; readonly to: number; readonly width: number };
interface Where {
  readonly chain: readonly Container[];
  readonly quote?: Quote;
  readonly depth: number;
  item?: Item; // what's next starts it
}
const isBlank = (c: string | undefined): boolean => c === " " || c === "\t";
// Where what's in these begins in a line, and whether it has all of their signs. A tab before it may go further than they
// need: it's `over` by so much.
function enter(line: string, n: number, chain: readonly Container[]): { at: number; all: boolean; over: number } {
  let [i, column, all, over] = [0, 0, true, 0];
  const space = (most: number) => {
    let left = most - over;
    while (left > 0 && isBlank(line[i])) {
      const wide = line[i++] === "\t" ? 4 - (column % 4) : 1;
      column += wide;
      left -= wide;
    }
    if (left > 0) all = false;
    over = Math.max(0, -left);
  };
  for (const c of chain) {
    if (c.quote) {
      const at = /^ {0,3}>/.exec(line.slice(i));
      if (!at) return { at: i, all: false, over };
      i += at[0].length;
      column += at[0].length;
      over = 0;
      if (isBlank(line[i])) space(1);
    } else if (c.line === n) {
      for (; i < c.to; i++) column += line[i] === "\t" ? 4 - (column % 4) : 1;
      over = 0;
    } else space(c.width);
  }
  return { at: i, all, over };
}
const wide = (text: string, from = 0): number => {
  let column = from;
  for (const c of text) column += c === "\t" ? 4 - (column % 4) : 1;
  return column - from;
};
const SET = /^\{:\s*([^}]+)\}$/;
export const alignIn = (attrs?: Attributes): "left" | "center" | "right" | undefined =>
  /\balign=["']?(left|center|right)/.exec(attrs?.line.text ?? "")?.[1] as "left" | "center" | "right" | undefined;
/** What says which side a block is on: a line under it, or under a quote that it's in. */
export const setBy = (block: Block): Block | Quote | undefined =>
  alignIn(block.attrs) ? block : chainOf(block).reverse().find(({ attrs }) => alignIn(attrs));

/** `by`: how the app has it read, as in `Names`. */
export function read(text: string, by: Names = {}): Doc {
  const raws = text.split("\n");
  const lines = raws.map((line) => line.replace(/\r$/, ""));
  const crs = text.includes("\r");
  // What ends each of its lines. The last has none, but would once there's one after it.
  const end = raws[0].endsWith("\r") && !text.endsWith("\r") ? "\r" : "";
  const ends = (n: number) => (raws[n]?.endsWith("\r") ? "\r" : n === raws.length - 1 ? end : "");
  const { body, from } = separated(lines.join("\n"));
  const own = given(by);
  const env: Names = { ...own };
  const tokens: Token[] = [];
  md.block.parse(body.replace(/\0/g, "\ufffd"), md, env, tokens);
  // The lines of the source that some of the body's are.
  const range = ([a, b]: [number, number]): [number, number] => {
    const own = from.slice(a, b).filter((n) => n >= 0);
    return own.length ? [own[0], own.at(-1)! + 1] : [0, 0];
  };

  const blocks: Block[] = [];
  const places: [number, number][] = []; // the lines of each
  const put = (block: Block, a: number, b: number) => {
    blocks.push(block);
    places.push([a, b]);
  };
  const base = (at: Where) => {
    const { item, quote, depth } = at;
    at.item = undefined;
    return { id: newId(), depth, ...(item && { item }), ...(quote && { quote }) };
  };
  const tailOf = (n: number, line: string, to: number) => line.slice(to) + (crs ? ends(n) : "");
  // Its lines, each with the words that it's known to have.
  function said(a: number, words: readonly string[], chain: readonly Container[], own: RegExp): Line[] | undefined {
    const out: Line[] = [];
    for (const [k, want] of words.entries()) {
      const line = lines[a + k];
      if (line === undefined) return undefined;
      const { at: start, all } = enter(line, a + k, chain);
      const to = line.endsWith(want) ? line.length : line.trimEnd().length;
      const at = to - want.length;
      if (at < start || line.slice(at, to) !== want || !own.test(line.slice(start, at))) return undefined;
      const tail = tailOf(a + k, line, to);
      out.push({ lead: line.slice(0, start), own: line.slice(start, at), text: want, tail, ...(!all && { lazy: true }) });
    }
    return out;
  }
  // `exact`: how far in it is counts, so a tab that goes further than it has to is its own.
  const whole = (n: number, chain: readonly Container[], exact = false): Line => {
    const { at, all, over } = enter(lines[n], n, chain);
    const mine = exact && over > 0;
    const start = mine ? at - 1 : at;
    const tail = tailOf(n, lines[n], lines[n].length);
    return { lead: lines[n].slice(0, start), own: "", text: lines[n].slice(start), tail, ...((!all || mine) && { lazy: true }) };
  };
  const raw = (a: number, b: number, at: Where, hidden = false) => {
    const own = Array.from({ length: b - a }, (_, k) => whole(a + k, at.chain, true));
    put({ ...base(at), kind: "raw", lines: own, ...(hidden && { hidden }) }, a, b);
  };
  const closing = (i: number): number => {
    const { level } = tokens[i];
    let j = i + 1;
    while (tokens[j].level !== level || tokens[j].nesting >= 0) j++;
    return j;
  };

  function words(i: number, at: Where, more: Partial<Text> = {}): void {
    const [open, inline] = [tokens[i], tokens[i + 1]];
    const [a, b] = range(open.map!);
    const level = open.type === "heading_open" ? Number(open.tag[1]) : 0;
    const under = level > 0 && open.markup[0] !== "#";
    if (level && !under) {
      const line = lines[a];
      const { at: start } = enter(line, a, at.chain);
      const own = /^ {0,3}#{1,6}(?:[ \t]+|$)/.exec(line.slice(start))?.[0] ?? "";
      const to = start + own.length + inline.content.length;
      if (line.slice(start + own.length, to) !== inline.content) return raw(a, b, at);
      const one = { lead: line.slice(0, start), own, text: inline.content, tail: tailOf(a, line, to) };
      return put({ ...base(at), kind: "text", level, lines: [one], ...more }, a, b);
    }
    const folds = at.item?.folds;
    const chain = folds ? [...at.chain, { quote: true as const }] : at.chain;
    // What's before the words of its later lines isn't one of them.
    const each = inline.content.split("\n").map((line, k) => (k ? line.replace(/^[ \t]+/, "") : line));
    let own = said(a, each, chain, /^[ \t]*$/);
    if (!own || own.length !== b - a - (under ? 1 : 0)) return raw(a, b, at);
    // The sign of a line that folds is its own.
    if (folds)
      own = own.map((line, k) => {
        const { at: start } = enter(lines[a + k], a + k, at.chain);
        return { ...line, lead: line.lead!.slice(0, start), own: line.lead!.slice(start) + line.own };
      });
    // A line of attributes is what the block before it has.
    const set = !level && !more.note && SET.exec(inline.content.trim())?.[1];
    if (set && own.length === 1 && !at.item) {
      const before = blocks.at(-1);
      const table = before?.kind === "table" && /(?:widths|fills|spans)=/.test(set);
      const side = /\balign=["']?(left|center|right)/.test(set);
      if (table || side) {
        const from = places.at(-1)?.[1] ?? 0;
        const gap = lines.slice(from, a).map((line, k) => line + ends(from + k));
        const attrs = { gap, line: own[0] };
        const beside = before && before.depth === at.depth && before.quote === at.quote && !before.item;
        const over = side && before && chainOf(before).find((q) => q.quote === at.quote && q.depth === at.depth && !q.item);
        // Without a blank line it would be more of what a quote says, once that ends in words.
        const apart = !own[0].lead || gap.length > 0;
        if (beside && before.kind !== "raw" && !before.attrs) blocks[blocks.length - 1] = { ...before, attrs };
        else if (over && !over.attrs && apart && gap.every((line) => !/[^\s>]/.test(line))) Object.assign(over, { attrs });
        else return raw(a, b, at, true);
        places.at(-1)![1] = b;
        return;
      }
    }
    const check = at.item && !folds && !level && /^\[([ xX])\](?:[ \t]+|$)/.exec(own[0].text);
    if (check) {
      at.item = { ...at.item!, done: check[1] !== " " };
      const [first, ...rest] = own;
      own = [{ ...first, own: first.own + check[0], text: first.text.slice(check[0].length) }, ...rest];
    }
    put(
      { ...base(at), kind: "text", level, lines: own, ...(under && { under: whole(b - 1, at.chain) }), ...more },
      a,
      b,
    );
  }
  function code(i: number, at: Where): void {
    const token = tokens[i];
    const [a, b] = range(token.map!);
    const content = token.content.replace(/\n$/, "");
    if (token.type === "code_block") {
      const own = said(a, content.split("\n"), at.chain, /^[ \t]*$/);
      if (own?.length !== b - a) return raw(a, b, at);
      return put({ ...base(at), kind: "code", lang: "", lines: own }, a, b);
    }
    const open = whole(a, at.chain);
    const closed = b - a > 1 && new RegExp(`^ {0,3}${token.markup}${token.markup[0]}*[ \\t]*$`).test(whole(b - 1, at.chain).text);
    const all = b - a - 1 - (closed ? 1 : 0);
    const own = all ? said(a + 1, token.content.replace(/\n$/, "").split("\n"), at.chain, /^[ \t]*$/) : [];
    if (own?.length !== all) return raw(a, b, at);
    put(
      { ...base(at), kind: "code", lang: token.info.trim(), open, lines: own, ...(closed && { close: whole(b - 1, at.chain) }) },
      a,
      b,
    );
  }
  function list(i: number, end: number, at: Where): void {
    const items: [number, number][] = [];
    for (let j = i + 1; j < end; j = closing(j) + 1) items.push([j, closing(j)]);
    const loose = items.some(([j, to]) => tokens.slice(j, to).some((t) => t.level === tokens[j].level + 1 && t.type === "paragraph_open" && !t.hidden));
    const signs: string[] = [];
    const of: List = { marks: signs, loose: loose && items.length > 1 };
    for (const [j, to] of items) {
      const [a] = range(tokens[j].map!);
      const { at: start, over } = enter(lines[a], a, at.chain);
      const sign = /^([ \t]*)([-+*]|\d{1,9}[.)])([ \t]*)/.exec(lines[a].slice(start));
      const first = tokens[j + 1];
      // A footnote says where it is in what's in it.
      const near = to > j + 1 && (first.map ?? tokens[j + 2].map);
      const beside = near && range(near)[0] === a;
      if (!sign || at.item || near === null || (beside && /list_open$/.test(first.type))) {
        raw(a, Math.max(a + 1, lastOf(j, to)), { ...at, item: undefined });
        continue;
      }
      const [all, before, mark, after] = sign;
      const column = wide(lines[a].slice(0, start));
      const far = wide(before, column);
      const gap = wide(after, column + far + mark.length);
      // What's in it starts one after its sign where nothing's beside that, and with more than four, where it's code.
      const more = gap > 4 || start + all.length === lines[a].length ? 1 : gap;
      const own = gap > 4 ? (after[0] === " " ? 1 : 0) : after.length;
      const inner: Container = {
        line: a,
        to: start + all.length - after.length + own,
        width: over + far + mark.length + more,
      };
      const item: Item = { mark: mark + " ".repeat(more), ...(over + far && { in: over + far }), list: of };
      signs.push(item.mark);
      const inside: Where = { chain: [...at.chain, inner], quote: at.quote, depth: at.depth + 1 };
      const its: Where = { ...inside, depth: at.depth, item };
      const folds = beside && first.type === "blockquote_open" && tokens[j + 2].nesting < 0;
      if (!beside || folds) {
        // It says nothing, and there may be more in it.
        const { text, ...line } = whole(a, inside.chain);
        if (folds) its.item = { ...item, folds };
        put({ ...base(its), kind: "text", level: 0, lines: [{ ...line, own: text, text: "" }] }, a, a + 1);
        walk(folds ? j + 3 : j + 1, to, inside);
        continue;
      }
      // The first of it is the item, and the rest is in it.
      const next = first.nesting ? closing(j + 1) + 1 : j + 2;
      if (first.type === "blockquote_open") {
        const one = next - j === 6 && tokens[j + 2].type === "paragraph_open" && range(tokens[j + 2].map!)[0] === a;
        if (one) words(j + 2, { ...its, item: { ...item, folds: true } });
        else quoted(j + 1, next - 1, its);
      } else walk(j + 1, next, its);
      walk(next, to, inside);
    }
  }
  // The line after the last that's in some tokens. A list has the blank ones after it too.
  function lastOf(i: number, end: number): number {
    let to = tokens.slice(i, end + 1).reduce((most, { map }) => (map ? Math.max(most, range(map)[1]) : most), 0);
    while (to && !/[^\s>]/.test(lines[to - 1])) to--;
    return to;
  }
  function quoted(i: number, end: number, at: Where): void {
    const { item, quote, depth } = at;
    const own: Quote = { id: newId(), depth, ...(item && { item }), ...(quote && { quote }) };
    at.item = undefined;
    const inside: Where = { chain: [...at.chain, { quote: true }], quote: own, depth: 0 };
    if (end === i + 1) {
      const [a] = range(tokens[i].map!);
      return put({ ...base(inside), kind: "text", level: 0, lines: [whole(a, inside.chain)] }, a, a + 1);
    }
    walk(i + 1, end, inside);
  }
  function walk(i: number, end: number, at: Where): void {
    for (let j = i; j < end; ) {
      const token = tokens[j];
      const next = token.nesting > 0 ? closing(j) + 1 : j + 1;
      const span = token.map && range(token.map);
      if (token.type === "paragraph_open" || token.type === "heading_open") words(j, at);
      else if (token.type === "fence" || token.type === "code_block") code(j, at);
      else if (/list_open$/.test(token.type)) list(j, next - 1, at);
      else if (token.type === "blockquote_open") quoted(j, next - 1, at);
      else if (token.type === "table_open")
        put({ ...base(at), kind: "table", lines: Array.from({ length: span![1] - span![0] }, (_, k) => whole(span![0] + k, at.chain)) }, ...span!);
      else if (token.type === "hr") put({ ...base(at), kind: "rule", lines: [whole(span![0], at.chain)] }, ...span!);
      else if (token.type === "footnote_reference_open") note(j, next, at);
      else if (span) raw(...span, at);
      j = next;
    }
  }
  function note(i: number, next: number, at: Where): void {
    const { label } = tokens[i].meta as { label: string };
    const alone = () => {
      const from = places.at(-1)?.[1] ?? 0;
      return lines.findIndex((line, k) => k >= from && line.slice(enter(line, k, at.chain).at).trim() === `[^${label}]:`);
    };
    if (!tokens[i + 1].map) {
      // One that says nothing yet.
      const n = alone();
      if (n < 0) return;
      const { text, ...line } = whole(n, at.chain);
      return put({ ...base(at), kind: "text", level: 0, note: label, lines: [{ ...line, own: text, text: "" }] }, n, n + 1);
    }
    const [a] = range(tokens[i + 1].map!);
    const { at: start } = enter(lines[a], a, at.chain);
    const sign = /^[ \t]*\[\^[^\]\s]+\]:[ \t]*/.exec(lines[a].slice(start))?.[0];
    // What it says may start under its sign.
    const top = sign ? a : alone();
    if (next !== i + 5 || tokens[i + 1].type !== "paragraph_open" || !sign) return raw(top < 0 ? a : Math.min(a, top), lastOf(i, next - 1), at);
    const count = blocks.length;
    // What's in it is four in, or goes on from the line before.
    words(i + 1, { ...at, chain: [...at.chain, { line: a, to: start + sign.length, width: 4 }] }, { note: label });
    const made = blocks[count];
    if (made?.kind !== "text") return;
    const [first, ...rest] = made.lines;
    const cut = (line: Line, to: number): Line => ({ ...line, lead: line.lead!.slice(0, to), own: line.lead!.slice(to) + line.own });
    blocks[count] = {
      ...made,
      lines: [cut(first, start), ...rest.map((line, k) => cut(line, enter(lines[a + 1 + k], a + 1 + k, at.chain).at))],
    };
  }
  walk(0, tokens.length, { chain: [], depth: 0 });

  // Lines that nothing was made of are kept where they are: where a link goes, say.
  const all: Block[] = [];
  const at: [number, number][] = [];
  let to = 0;
  const left = (until: number, near: Block | undefined) => {
    for (let n = to; n < until; ) {
      if (!/[^\s>]/.test(lines[n])) {
        n++;
        continue;
      }
      let end = n + 1;
      while (end < until && /[^\s>]/.test(lines[end])) end++;
      const own = Array.from({ length: end - n }, (_, k) => whole(n + k, []));
      const quote = /^\s*>/.test(lines[n]) ? near?.quote : undefined;
      all.push({ id: newId(), depth: 0, kind: "raw", hidden: true, lines: own, ...(quote && { quote }) });
      at.push([n, end]);
      n = end;
    }
  };
  blocks.forEach((block, i) => {
    left(places[i][0], blocks[i - 1]);
    all.push(block);
    at.push(places[i]);
    to = places[i][1];
  });
  left(lines.length, undefined);
  const done = place(all).map((block, i): Block => {
    const [before, own] = [all[i - 1], raws.slice(i ? at[i - 1][1] : 0, at[i][0])];
    return { ...block, gap: { after: before?.id ?? 0, as: shapes(before, block), lines: own } };
  });
  const doc = { text, blocks: done, tail: raws.slice(at.at(-1)?.[1] ?? 0), end, names: env };
  // What this doesn't read right is one piece of Markdown, and stays as it is.
  if (written(doc).text === text) return doc;
  const one: Block = { id: newId(), depth: 0, kind: "raw", lines: raws.map((line) => ({ ...lineOf(line), lead: "" })) };
  return { text, blocks: [{ ...one, in: "\n", gap: { after: 0, as: shapes(undefined, one), lines: [] } }], tail: [], end: "", names: own };
}

/* ---------- written ---------- */

const pad = (text: string): string => " ".repeat(text.length);
// How far in what's in an item is: its sign and the space after it.
interface Flow {
  readonly pads: string[];
}
/** For each block, what's before its first line and before the others, by what it's in. */
function* leads(blocks: readonly Block[]): Generator<{ first: string; rest: string }> {
  const flows = new Map<number, Flow>([[0, { pads: [] }]]);
  const begun = new Set<number>();
  // What's before a line in a quote, for the first in it and for the others.
  const step = (id: number, depth: number, item: Item | undefined, starts: boolean): [string, string] => {
    if (!flows.has(id)) flows.set(id, { pads: [] });
    const { pads } = flows.get(id)!;
    while (pads.length < depth) pads.push("");
    pads.length = depth;
    const before = pads.join("");
    if (!item) return [before, before];
    const sign = " ".repeat(item.in ?? 0) + item.mark;
    pads.push(pad(sign));
    return [before + (starts ? sign : pad(sign)), before + pad(sign)];
  };
  for (const block of blocks) {
    let [first, rest] = ["", ""];
    let outer = 0;
    for (const q of chainOf(block)) {
      const starts = !begun.has(q.id);
      begun.add(q.id);
      const [a, b] = step(outer, q.depth, q.item, starts);
      first += a + "> ";
      rest += b + "> ";
      outer = q.id;
    }
    const [a, b] = step(outer, block.depth, block.item, true);
    yield { first: first + a, rest: rest + b };
  }
}
// What's before a line that's under the n-th quote around a block and not in it, by what's before the block's.
const under = (rest: string, n: number): string => rest.split(">").slice(0, n + 1).join(">");
// Each, with what it's in as it is now said of its lines.
function place(blocks: readonly Block[]): Block[] {
  const all = leads(blocks);
  return blocks.map((block) => {
    const { first, rest } = all.next().value!;
    chainOf(block).forEach(({ attrs }, n) => attrs && Object.assign(attrs, { in: under(rest, n) }));
    return { ...block, in: `${first}\n${rest}` };
  });
}
const shapeOf = (block: Block | undefined): string =>
  block
    ? [block.kind, block.kind === "text" && block.level > 0, !!block.item, block.depth, block.quote?.id ?? 0].join()
    : "";
const shapes = (a: Block | undefined, b: Block): string => `${shapeOf(a)} ${shapeOf(b)}`;
/** The quotes that a block is in, each in the one before. */
export function chainOf(block: Block): Quote[] {
  const out: Quote[] = [];
  for (let q = block.quote; q; q = q.quote) out.unshift(q);
  return out;
}
const quotesOf = (block: Block): number[] => chainOf(block).map(({ id }) => id);
/** Whether there's a blank line between two, where nobody has written that. `i`: the second's place. */
function apart(blocks: readonly Block[], i: number): boolean {
  const [a, b] = [blocks[i - 1], blocks[i]];
  const bare = (block: Block) =>
    block.kind === "text" && block.item && block.item.done === undefined && !block.item.folds && !sourceOf(block).trim();
  // What's in an item that says nothing itself is right under its sign, which would make a heading of words above it.
  if (bare(a) && (depthIn(b, a.quote?.id ?? 0) ?? 0) > a.depth) return false;
  if (bare(b) && a.kind === "text" && !a.level && a.depth < b.depth) return true;
  // HTML goes on until a blank line.
  if (a.quote?.id !== b.quote?.id || a.kind === "raw") return true;
  const list = (from: number, depth: number): Item | undefined => {
    for (let k = from; k >= 0 && blocks[k].quote?.id === b.quote?.id; k--) {
      if (blocks[k].depth > depth) continue;
      return blocks[k].depth === depth ? blocks[k].item : undefined;
    }
    return undefined;
  };
  if (b.item) {
    const beside = list(i - 1, b.depth);
    if (beside) return !!(beside.list ?? b.item.list)?.loose;
    // The first of a list in an item, or one after words.
    const over = b.depth && list(i - 1, b.depth - 1);
    return over ? !!over.list?.loose : true;
  }
  const over = b.depth ? list(i - 1, b.depth - 1) : undefined;
  return !(over && !over.list?.loose && b.kind === "code" && b.open);
}
/** Whether one says nothing yet, and so isn't in the Markdown: an empty line that people have just made. */
export function isUnsaid(blocks: readonly Block[], i: number): boolean {
  const block = blocks[i];
  if (block.kind !== "text" || block.level || block.note || block.lines[0].lead !== undefined) return false;
  if (sourceOf(block).trim()) return false;
  if (!block.item) return true;
  // Right under words, the sign of an item with none would make a heading of them.
  const [over, under] = [blocks[i - 1], blocks[i + 1]];
  const flow = block.quote?.id ?? 0;
  return (
    block.item.done === undefined &&
    !block.item.folds &&
    over?.kind === "text" &&
    !over.level &&
    over.quote?.id === block.quote?.id &&
    over.depth < block.depth &&
    !(under && (depthIn(under, flow) ?? 0) > block.depth)
  );
}
/** How deep a block is in a quote, or in the doc (0), when it's in there. */
export function depthIn(block: Block, flow: number): number | undefined {
  if ((block.quote?.id ?? 0) === flow) return block.depth;
  for (let q = block.quote; q; q = q.quote) if ((q.quote?.id ?? 0) === flow) return q.depth;
  return undefined;
}

/** The Markdown of these blocks, and the line where each starts: -1 for one that has none. */
export function written({ blocks, tail, end }: Pick<Doc, "blocks" | "tail" | "end">): { text: string; at: number[] } {
  const out: string[] = [];
  // A block may have more lines than one call can take.
  const add = (lines: readonly string[]) => lines.forEach((line) => out.push(line));
  const at = blocks.map(() => -1);
  const there = blocks.flatMap((_, i) => (isUnsaid(blocks, i) ? [] : [i]));
  const own = there.map((i) => blocks[i]);
  // Where some lines are so far in by tabs, one that's put beside them is too.
  const tabs = new Map<string, string>();
  for (const { in: was, lines } of own)
    lines.forEach(({ lead }, k) => {
      if (!lead?.includes("\t")) return;
      const as = was?.split("\n")[k ? 1 : 0] ?? "";
      if (wide(lead) === as.length) tabs.set(as, lead);
    });
  const all = leads(own);
  own.forEach((block, k) => {
    const lead = all.next().value!;
    const before = own[k - 1];
    const same = block.gap && block.gap.after === (before?.id ?? 0) && block.gap.as === shapes(before, block);
    if (same) add(block.gap!.lines);
    else if (before && apart(own, k)) {
      // Within a quote a blank line has its sign.
      const [a, b] = [quotesOf(before), quotesOf(block)];
      const both = b.filter((id, k) => a[k] === id).length;
      const signs: string[] = lead.rest.split(">").slice(0, both);
      out.push(signs.map((pad) => `${pad}>`).join("") + end);
    }
    at[there[k]] = out.length;
    add(linesWritten(block, lead, tabs, end));
    // What sets a quote is under the last that's in it.
    const on = own[k + 1] ? quotesOf(own[k + 1]) : [];
    for (const [n, { id, attrs }] of [...chainOf(block).entries()].reverse()) {
      if (!attrs || on.includes(id)) continue;
      const { gap, line } = attrs;
      const as = under(lead.rest, n);
      const now = tabs.get(as) ?? as;
      if (gap && attrs.in === as) add([...gap, line.lead + line.own + line.text + line.tail]);
      else add([now.trimEnd() + end, now + line.text + end]);
    }
  });
  if (!own.length) return { text: tail.join("\n"), at };
  const text = [...out, ...tail].join("\n");
  return { text: end && !tail.length ? text.replace(/\r$/, "") : text, at };
}
/** A text with other ends to its lines: a doc's own (its `end`), or none for "". */
export const endedBy = (text: string, end = ""): string => text.replace(/\r?\n|\r/g, `${end}\n`);
function linesWritten(block: Block, own: { first: string; rest: string }, tabs: ReadonlyMap<string, string>, end: string): string[] {
  const kept = block.in === `${own.first}\n${own.rest}`;
  const [first, rest] = [tabs.get(own.first) ?? own.first, tabs.get(own.rest) ?? own.rest];
  const { lines, attrs } = block;
  const out: string[] = [];
  const add = (line: Line | undefined) => {
    if (!line) return;
    const { lead, own, text, tail } = line;
    const said = text || (kept && lead !== undefined) ? own + text : own.trimEnd();
    const now = out.length ? rest : first;
    if (kept && lead !== undefined) out.push(lead + said + tail);
    else out.push((said ? now + said : now.trimEnd()) + (lead === undefined ? end : tail));
  };
  if (block.kind === "code") add(block.open);
  lines.forEach(add);
  if (block.kind === "code") add(block.close);
  if (block.kind === "text") add(block.under);
  // In a quote or a list it's a paragraph of its own, or it would be more words of the one above.
  if (attrs) out.push(...((kept && attrs.gap) || (block.quote || block.depth ? [rest.trimEnd() + end] : [])));
  add(attrs?.line);
  return out;
}

/* ---------- who's who ---------- */

/** The words of a block that has some, or undefined where they can only be edited as Markdown. */
export const wordsIn = (block: Text, names: Names): Written | undefined => inlineOf(sourceOf(block), names);
// All that's to be seen of one.
const seen = (block: Block): string => {
  const { kind, depth, item, quote, lines, attrs } = block;
  const more =
    block.kind === "text"
      ? [block.level, block.note]
      : block.kind === "code"
        ? [block.lang, !!block.open]
        : block.kind === "raw"
          ? [!!block.hidden]
          : [];
  const { mark, done, folds } = item ?? {};
  const set = [attrs, ...chainOf(block).map((q) => q.attrs)].map((by) => by?.line.text);
  return JSON.stringify([kind, depth, quote?.id, mark, done, folds, more, lines.map((l) => l.text), set]);
};
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((key) => same(x[key], y[key]));
}
/** `now`, read just now, with the names that its blocks had: `of` has the old one that each is, if it is one. */
function named(now: Doc, of: (i: number) => Block | undefined): Doc {
  const quotes = new Map<number, Quote>();
  const ids = new Map<number, number>([[0, 0]]);
  const taken = new Set<number>();
  const olds = now.blocks.map((block, i) => {
    const old = of(i);
    if (!old || taken.has(old.id)) return undefined;
    taken.add(old.id);
    ids.set(block.id, old.id);
    // A quote is the one that its first block was in.
    let [q, had] = [block.quote, old.quote];
    for (; q && had && !quotes.has(q.id) && !taken.has(-had.id); [q, had] = [q.quote, had.quote]) {
      taken.add(-had.id);
      quotes.set(q.id, { ...q, id: had.id });
    }
    return old;
  });
  const quoteOf = (quote: Quote): Quote => {
    const own = quotes.get(quote.id) ?? quote;
    const made = quote.quote ? { ...own, quote: quoteOf(quote.quote) } : own;
    quotes.set(quote.id, made);
    return made;
  };
  // A list is held against what it was once, and not for each of its items.
  const lists = new Map<List, List>();
  const listOf = (list: List, old?: List): List => {
    if (!lists.has(list)) lists.set(list, old && same(old, list) ? old : list);
    return lists.get(list)!;
  };
  const all: Block[] = [];
  now.blocks.forEach((block, i) => {
    const [old, before] = [olds[i], all[i - 1]];
    const { quote, gap, item } = block;
    const list = item?.list && listOf(item.list, old?.item?.list);
    const next: Block = {
      ...block,
      id: old?.id ?? block.id,
      ...(quote && { quote: quoteOf(quote) }),
      ...(list && { item: { ...item, list } }),
    };
    // What's before it, by the names they have now.
    const as = { after: before?.id ?? 0, as: shapes(before, next), lines: gap!.lines };
    const made: Block = { ...next, gap: as };
    all.push(old && old.item?.list === list && same(old, made) ? old : made);
  });
  return { ...now, blocks: all };
}
/** The blocks with those that aren't in the Markdown, each after the one that it was after. */
function withUnsaid(made: readonly Block[], blocks: readonly Block[], unsaid: (i: number) => boolean): Block[] {
  const out = [...made];
  blocks.forEach((block, i) => {
    if (!unsaid(i)) return;
    // Or the one before that, when it's gone.
    let at = 0;
    for (let p = i - 1; p >= 0 && !at; p--) at = out.findIndex((b) => b.id === blocks[p].id) + 1;
    out.splice(at, 0, block);
  });
  return out;
}
/** The doc once `blocks` are its blocks: it's written, and what's written is read. */
export function next(doc: Doc, blocks: readonly Block[]): Doc {
  const { text, at } = written({ ...doc, blocks });
  const now = read(text, doc.names);
  const starts = new Map(at.flatMap((line, i) => (line < 0 ? [] : [[line, blocks[i]] as const])));
  const lines = written(now).at;
  const made = named(now, (i) => starts.get(lines[i]));
  return { ...made, blocks: withUnsaid(made.blocks, blocks, (i) => at[i] < 0) };
}
/** The blocks of the one that aren't as they are in the other. */
export function others(blocks: readonly Block[], doc: Doc): Set<number> {
  const now = new Map(doc.blocks.map((block) => [block.id, seen(block)]));
  const out = new Set(blocks.flatMap((block) => (now.get(block.id) === seen(block) ? [] : [block.id])));
  if (blocks.length !== doc.blocks.length) for (const { id } of doc.blocks) if (!blocks.some((b) => b.id === id)) out.add(id);
  return out;
}
// How often each word and sign is in a text, and how many there are.
type Bag = { of: Map<string, number>; n: number };
const WORDS = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]|[\p{L}\p{M}\p{N}_]+|[^\s\p{L}\p{M}\p{N}_]/gu;
function bagOf(text: string): Bag {
  const all = text.match(WORDS) ?? [];
  const of = new Map<string, number>();
  for (const word of all) of.set(word, (of.get(word) ?? 0) + 1);
  return { of, n: all.length };
}
const common = (a: Bag, b: Bag): number => {
  let n = 0;
  for (const [word, times] of a.of) n += Math.min(times, b.of.get(word) ?? 0);
  return (2 * n) / Math.max(1, a.n + b.n);
};
/** What a text is now that somebody else changed it, or that a change was undone. */
export function changed(was: Doc, text: string): Doc {
  if (text === was.text) return was;
  const now = read(text, was.names);
  const unsaid = was.blocks.map((_, i) => isUnsaid(was.blocks, i));
  const [a, b] = [was.blocks.filter((_, i) => !unsaid[i]), now.blocks];
  // By what's seen of them, but for the names of the quotes they're in. One that says something else is the one that it has
  // the most words of.
  const says = (block: Block) =>
    seen({ ...block, quote: undefined, depth: block.depth + (block.quote ? 100 : 0) } as Block);
  const [x, y] = [a.map(says), b.map(says)];
  const bags = new Map<Block, Bag>();
  const bag = (block: Block): Bag => bags.get(block) ?? (bags.set(block, bagOf(sourceOf(block))), bags.get(block)!);
  const like = (i: number, j: number): number => {
    const much = Math.max(alike(sourceOf(a[i]), sourceOf(b[j])), common(bag(a[i]), bag(b[j])));
    return much < 0.4 ? 0 : a[i].kind === b[j].kind ? much : much / 2;
  };
  const of = new Map<number, Block>();
  pairs(x, y, true, like).forEach((j, i) => {
    if (j >= 0 && (a[i].kind === b[j].kind || like(i, j))) of.set(j, a[i]);
  });
  const made = named(now, (i) => of.get(i));
  return { ...made, blocks: withUnsaid(made.blocks, was.blocks, (i) => unsaid[i]) };
}
