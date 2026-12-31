// What people do to a doc. Each takes it as it is, with a place in it or some of its blocks, and gives it as it is then,
// with where the caret goes. No DOM and no React.

import {
  chainOf,
  depthIn,
  endedBy,
  isCallout,
  isUnsaid,
  lineOf,
  linesOf,
  newId,
  next,
  others,
  read,
  same,
  setBy,
  sourceOf,
  wordsIn,
  type Attributes,
  type Block,
  type Code,
  type Doc,
  type Item,
  type Line,
  type Quote,
  type Text,
} from "./blocks.js";
import { cellAt, cellsWithin, signsIn, sizeOf, withCell } from "./table.js";
import {
  alike,
  CODE,
  fresh,
  has,
  inlineOf,
  joined,
  marked,
  md,
  NONE,
  oneThing,
  part,
  plain,
  readsBy,
  rewritten,
  sameWords,
  THING,
  type Mark,
  type Names,
  type Reads,
  type Thing,
  type Words,
  type Written,
} from "./words.js";

/** A place among a block's words, in its code, or in one of its table's cells. */
export interface Place {
  readonly id: number;
  readonly at: number;
  readonly cell?: readonly [row: number, column: number];
}
/** The doc after something was done, and what's selected in it: a place, or all from one to another. */
export interface Edit {
  readonly doc: Doc;
  readonly from: Place;
  readonly to?: Place;
}
export type Shape =
  | "text"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "number"
  | "todo"
  | "toggle"
  | "quote"
  | "callout"
  | "code";

/* ---------- what a block is ---------- */

export { newId, sourceOf as sourceIn };
export const find = (blocks: readonly Block[], id: number): number => blocks.findIndex((block) => block.id === id);
/** A place in the doc as it is now. One in a block that's gone is at the start of what's where that was. */
export function nearest(was: Doc, now: Doc, place: Place, at: (place: Place) => number = (place) => place.at): Place {
  if (find(now.blocks, place.id) >= 0) return { ...place, at: at(place) };
  const i = Math.min(find(was.blocks, place.id), now.blocks.length - 1);
  return { id: now.blocks[Math.max(0, i)].id, at: 0 };
}
const flowOf = (block: Block): number => block.quote?.id ?? 0;
const lastWith = <T>(all: readonly T[], is: (one: T) => boolean): T | undefined => [...all].reverse().find(is);
/** One that nobody sees: where a link goes, or what a doc's choices are. */
export const isHidden = (block: Block): boolean =>
  (block.kind === "raw" && !!block.hidden) || (block.kind === "code" && /^choices\b/.test(block.lang));
/** One that's drawn from what can be changed under it: a formula, a diagram, Markdown that has no line here. */
export const isDrawnFrom = (block: Block): boolean => block.kind === "raw" || (block.kind === "code" && !/^toc\b/.test(block.lang));
export const isPicture = (block: Block, names: Names): boolean => {
  if (block.kind !== "text" || block.level || block.note || block.item) return false;
  const words = wordsIn(block, names);
  return words?.text === THING && words.things.get(0)!.kind === "image";
};
/** A line that's only a link, when that's more than one to the app: where it goes, and what it says. */
export function cardOf(block: Block, names: Names): { href: string; says: string } | undefined {
  if (!names.card || block.kind !== "text" || block.level || block.note !== undefined || block.item) return undefined;
  const words = wordsIn(block, names);
  const link = words?.marks[0]?.find(({ t }) => t === "link");
  if (!words || !link?.href || link.auto || words.things.size || !words.marks.every((how) => how.includes(link))) return undefined;
  return names.card(link.href, words.text) ? { href: link.href, says: words.text } : undefined;
}
/** Whether it's one thing, though it's written as words are. */
export const isThing = (block: Block, names: Names): boolean => isPicture(block, names) || !!cardOf(block, names);
/** Whether it has words that can be typed in. */
export const isWords = (block: Block, names: Names): block is Text =>
  block.kind === "text" && !!wordsIn(block, names) && !isThing(block, names);
/** Whether it has a line to type in, or cells that have one each. */
export function typesIn(block: Block, names: Names = {}): boolean {
  if (block.kind === "code") return !/^(?:math|mermaid|toc)\b/.test(block.lang);
  return block.kind === "table" || isWords(block, names);
}
/** How long what's in it is, for the last place in it. What has no line has two places: before it, and after it. */
export function lengthOf(block: Block, names: Names): number {
  if (block.kind === "table" || !typesIn(block, names)) return 1;
  return block.kind === "text" ? wordsIn(block, names)!.text.length : sourceOf(block).length;
}
export function shapeOf(block: Block): Shape | undefined {
  if (block.kind === "code") return "code";
  if (block.kind !== "text") return undefined;
  const { level, item, quote } = block;
  if (level) return level < 4 ? (`h${level}` as Shape) : "text";
  if (item) return item.folds ? "toggle" : item.done !== undefined ? "todo" : /^\d/.test(item.mark) ? "number" : "bullet";
  return quote ? "quote" : "text";
}
/** The one after the last that's in an item, or that this folds. */
export function endOf(blocks: readonly Block[], i: number): number {
  const block = blocks[i];
  if (!block.item) return i + 1;
  let j = i + 1;
  while (j < blocks.length && (depthIn(blocks[j], flowOf(block)) ?? -1) > block.depth) j++;
  return j;
}

/* ---------- its lines ---------- */

function signs({ note, level, under, item }: Text): [first: string, rest: string] {
  if (note !== undefined) return [`[^${note}]: `, "    "];
  if (level) return [under ? "" : `${"#".repeat(level)} `, ""];
  if (item?.folds) return ["> ", "> "];
  return [item?.done === undefined ? "" : item.done ? "[x] " : "[ ] ", ""];
}
// Its lines when they say this. One that says the same stays as it's written.
function linesFor(was: readonly Line[], texts: readonly string[], own: [string, string]): Line[] {
  const most = Math.min(was.length, texts.length);
  let start = 0;
  while (start < most && was[start].text === texts[start]) start++;
  let end = 0;
  while (end < most - Math.max(start, 1) && was.at(-1 - end)!.text === texts.at(-1 - end)) end++;
  return texts.map((text, i) => {
    const last = i === texts.length - 1;
    const old = i >= texts.length - end ? was[was.length - texts.length + i] : i < most - end || !i ? was[i] : undefined;
    if (!old) return lineOf(text, own[i ? 1 : 0]);
    // Spaces at the end of a line that isn't the last would break it.
    const tail = last ? old.tail : old.tail.replace(/^[ \t]+/, "");
    if (old.text === text) return tail === old.tail ? old : { ...old, tail };
    const { lead: _, lazy, ...line } = old;
    const kept = text && old.text && !lazy ? { lead: old.lead } : {};
    return { ...line, ...kept, own: old.text ? old.own : own[i ? 1 : 0], text, tail };
  });
}
export const saying = (block: Text, source: string): Text => ({
  ...block,
  lines: linesFor(block.lines, source.split("\n"), signs(block)),
});
const oneLine = ({ level, under }: Text): boolean => level > 0 && !under;
/** How a block of words would be read if it said something. */
export function readsAs(block: Text, names: Names): Reads {
  const { level, item } = block;
  const sign = item && !level && !item.folds && item.done === undefined ? item.mark : "";
  return readsBy(names, (source) => {
    if (/^[ \t]*\{:/m.test(source)) return undefined;
    // With the sign of its item it may be a line across the page: "- --".
    if (sign && /^([-*])[ \t]*(?:\1[ \t]*){2,}$/.test(sign + source.split("\n", 1)[0])) return undefined;
    const { under } = block;
    const said = oneLine(block) ? `${"#".repeat(level)} ${source}` : under ? `${source}\n${under.own}${under.text}` : source;
    if (oneLine(block) && source.includes("\n")) return undefined;
    if (item && !item.folds && /^\[[ xX]\](?:[ \t]|$)/.test(source)) return undefined;
    if (source || under) {
      const tokens: { type: string; content: string }[] = [];
      md.block.parse(said, md, {}, tokens as never);
      const kind = level ? "heading_open" : "paragraph_open";
      if (tokens.length !== 3 || tokens[0].type !== kind || tokens[1].content !== source) return undefined;
    }
    return inlineOf(source, names);
  });
}
/** A block with other words. `was`: those that they were made of. */
export function withWords(block: Text, now: Words, names: Names, was: Written | null = wordsIn(block, names) ?? null): Text {
  const saysIn = (one: Text): Text | undefined => {
    const [reads, line] = [readsAs(one, names), oneLine(one)];
    const got = (was && rewritten(was, now, reads, line)) ?? fresh(now, reads, line);
    return got && saying(one, got.source);
  };
  const made = saysIn(block);
  if (made || !block.under) return made ?? block;
  // Over their line these would be something else than a heading: it gets a sign before it.
  const signed = without(block, "under");
  return saysIn({ ...signed, lines: [{ ...block.lines[0], own: signs(signed)[0], text: "" }] }) ?? block;
}
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** Code that says this. Its fences are longer than any in it. */
export function coded(block: Code, text: string, lang = block.lang): Code {
  const texts = text.split("\n");
  const own = block.open ? linesFor(block.lines.length ? block.lines : [], texts, ["", ""]) : texts.map((t) => lineOf(t));
  const lines = !text && !block.lines.length ? [] : own;
  const sign = FENCE.exec(block.open?.text ?? "")?.[1] ?? "```";
  let size = sign.length;
  for (const line of texts) {
    const run = FENCE.exec(line)?.[1];
    if (run?.[0] === sign[0] && !line.trim().slice(run.length).trim()) size = Math.max(size, run.length + 1);
  }
  const fence = sign[0].repeat(size);
  const [open, close] = [fence + lang, fence];
  const same = size === sign.length;
  return {
    ...block,
    lang,
    lines,
    open: block.open && same && lang === block.lang ? block.open : { ...(block.open ?? lineOf("")), text: open },
    close: block.close && same ? block.close : { ...(block.close ?? lineOf("")), text: close },
  };
}
export const newText = (more: Partial<Text> = {}): Text => {
  const block: Text = { kind: "text", id: newId(), depth: 0, level: 0, lines: [], ...more };
  return { ...block, lines: more.lines ?? [lineOf("", signs(block)[0])] };
};
export const newCode = (lang: string, text = "", more: Partial<Code> = {}): Code =>
  coded({ kind: "code", id: newId(), depth: 0, lang, lines: [], ...more }, text);

/* ---------- what's in what ---------- */

const without = <T extends object>(block: T, ...keys: string[]): T =>
  Object.fromEntries(Object.entries(block).filter(([key, value]) => value !== undefined && !keys.includes(key))) as T;

/** Some blocks as they are in another quote, or the doc, so much deeper. `from`: the quote that they're in. */
export function rebased(blocks: readonly Block[], from: number, to: Quote | undefined, by: number): Block[] {
  const made = new Map<number, Quote>();
  const quoteOf = (quote: Quote): Quote => {
    const had = made.get(quote.id);
    if (had) return had;
    const inIt = (quote.quote?.id ?? 0) === from;
    const over = inIt ? to : quote.quote && quoteOf(quote.quote);
    const depth = inIt ? Math.max(0, quote.depth + by) : quote.depth;
    const now = without({ ...quote, depth, quote: over });
    made.set(quote.id, now);
    return now;
  };
  return blocks.map((block) => {
    const inIt = flowOf(block) === from;
    const depth = inIt ? Math.max(0, block.depth + by) : block.depth;
    const now = without({ ...block, depth, quote: inIt ? to : block.quote && quoteOf(block.quote) });
    // One that says nothing isn't written where it goes, until it does.
    if (block.kind !== "text" || sourceOf(block).trim()) return now;
    return { ...now, lines: block.lines.slice(0, 1).map((line) => without(line, "lead", "lazy")) };
  });
}
// The quotes of some blocks, each changed once.
function quoting(change: (quote: Quote) => Quote): (quote: Quote) => Quote {
  const made = new Map<number, Quote>();
  return function of(quote) {
    const had = made.get(quote.id);
    if (had) return had;
    const now = without(change(quote.quote ? { ...quote, quote: of(quote.quote) } : quote));
    made.set(quote.id, same(now, quote) ? quote : now);
    return made.get(quote.id)!;
  };
}
// How something is set, for another.
const setAs = (attrs?: Attributes): Attributes | undefined => attrs && { line: lineOf(attrs.line.text) };
// A block that's out of its quote. One that says something is on the side that it was on.
function left(block: Block, { item, depth, quote, attrs }: Quote): Block {
  const says = block.kind === "text" && !block.item && !!sourceOf(block).trim();
  return without({ ...block, depth: item ? depth + 1 : depth, quote, attrs: block.attrs ?? (says ? setAs(attrs) : undefined) });
}
// No deeper than something before it lets it be, and each quote in one piece.
function fitted(blocks: readonly Block[]): Block[] {
  const open = new Map([[0, 0]]); // how deep the next may be, in each
  const quotes = new Map<number, Quote>();
  let last: number[] = [];
  return blocks.map((block) => {
    const chain = chainOf(block);
    let over: Quote | undefined;
    let there = true; // the one before is in it too
    chain.forEach((quote, i) => {
      const flow = over?.id ?? 0;
      there &&= last[i] === quote.id;
      if (!there) {
        const again = quotes.has(quote.id);
        const depth = Math.min(quote.depth + (again && quote.item ? 1 : 0), open.get(flow) ?? 0);
        const item = again ? undefined : quote.item;
        const id = again ? newId() : quote.id;
        const kept = id === quote.id && depth === quote.depth && over === quote.quote;
        const now: Quote = kept ? quote : without({ id, depth, item, quote: over, attrs: again ? setAs(quote.attrs) : quote.attrs });
        quotes.set(quote.id, now);
        open.set(now.id, 0);
        open.set(flow, item ? depth + 1 : depth);
      }
      over = quotes.get(quote.id)!;
    });
    last = chain.map(({ id }) => id);
    const flow = over?.id ?? 0;
    const depth = Math.min(block.depth, open.get(flow) ?? 0);
    open.set(flow, block.item ? depth + 1 : depth);
    return depth === block.depth && over === block.quote ? block : without({ ...block, depth, quote: over });
  });
}
// The numbers of a list one after another, where something came or went.
function numbered(blocks: readonly Block[]): Block[] {
  type Run = { sign: string; items: { of: string; item: Item }[] };
  const marks = new Map<string, string>();
  const close = ({ sign, items }: Run) => {
    const now = items.map(({ item }) => item.mark);
    const had = items[0].item.list?.marks;
    if (!/[.)]/.test(sign) || (had && same(had, now))) return;
    const numbers = (had && /^\d/.test(had[0]) ? had : now).map((mark) => Number.parseInt(mark, 10));
    const step = numbers.length > 1 && numbers.every((n) => n === numbers[0]) ? 0 : 1;
    items.forEach(({ of, item }, k) => marks.set(of, item.mark.replace(/^\d+/, String(numbers[0] + k * step))));
  };
  const runs = new Map<number, (Run | undefined)[]>();
  const add = (flow: number, depth: number, item: Item | undefined, of: string) => {
    if (!runs.has(flow)) runs.set(flow, []);
    const own = runs.get(flow)!;
    for (const run of own.splice(item ? depth + 1 : depth)) if (run) close(run);
    if (!item) return;
    const sign = /^\d+([.)])/.exec(item.mark)?.[1] ?? item.mark[0];
    if (own[depth] && own[depth]!.sign !== sign) {
      close(own[depth]!);
      own[depth] = undefined;
    }
    (own[depth] ??= { sign, items: [] }).items.push({ of, item });
  };
  const seen = new Set<number>();
  blocks.forEach((block, i) => {
    if (isUnsaid(blocks, i)) return;
    for (const { id, depth, item, quote } of chainOf(block)) {
      if (!seen.has(id)) add(quote?.id ?? 0, depth, item, `q${id}`);
      seen.add(id);
    }
    add(flowOf(block), block.depth, block.item, `b${block.id}`);
  });
  for (const own of runs.values()) for (const run of own) if (run) close(run);
  if (!marks.size) return [...blocks];
  const quoteOf = quoting((quote) => {
    const mark = marks.get(`q${quote.id}`);
    return mark ? { ...quote, item: { ...quote.item!, mark } } : quote;
  });
  return blocks.map((block) => {
    const mark = marks.get(`b${block.id}`);
    const quote = block.quote && quoteOf(block.quote);
    if (mark === undefined && quote === block.quote) return block;
    return without({ ...block, quote, ...(mark !== undefined && { item: { ...block.item!, mark } }) });
  });
}
// An item with the sign that those beside it have.
function besides(blocks: readonly Block[], i: number): Block {
  const block = blocks[i];
  const { item, depth } = block;
  if (!item) return block;
  const flow = flowOf(block);
  const counts = /^\d/.test(item.mark);
  for (const step of [-1, 1])
    for (let k = i + step; blocks[k]; k += step) {
      const deep = depthIn(blocks[k], flow);
      if (deep === undefined || deep < depth) break;
      if (deep > depth) continue;
      const own = flowOf(blocks[k]) === flow ? blocks[k].item : chainOf(blocks[k]).find((q) => (q.quote?.id ?? 0) === flow)?.item;
      if (!own || /^\d/.test(own.mark) !== counts) break;
      return { ...block, item: without({ ...item, mark: own.mark, in: own.in, list: own.list }) };
    }
  // The first of a list, whose numbers start with it.
  const far = depth ? item.in : undefined;
  return { ...block, item: without({ ...item, mark: item.mark.replace(/^\d+/, "1"), in: far, list: undefined }) };
}
const settling = (blocks: Block[], ids: ReadonlySet<number>): Block[] =>
  blocks.map((block, i) => (ids.has(block.id) ? besides(blocks, i) : block));

// Code whose last fence isn't there goes on to the end of what it's in: it gets one before something else is there.
const ended = (blocks: readonly Block[]): Block[] =>
  blocks.map((block, i) => {
    if (block.kind !== "code" || !block.open || block.close) return block;
    const under = blocks.find((_, k) => k > i && !isUnsaid(blocks, k));
    const inside = under && (depthIn(under, flowOf(block)) ?? -1) >= block.depth;
    return inside || block.attrs ? coded(block, sourceOf(block)) : block;
  });

/** With a line to type in where nothing shows, which the Markdown doesn't say while it's empty. */
const lined = (blocks: readonly Block[]): Block[] => (blocks.every(isHidden) ? [...blocks, newText()] : [...blocks]);
export const typable = (doc: Doc): Doc => ({ ...doc, blocks: lined(doc.blocks), tail: doc.blocks.length ? doc.tail : [""] });
/** The doc with these as its blocks. Those of `ids` came to where they are. */
export function settled(doc: Doc, now: readonly Block[], ids: Iterable<number> = []): Doc {
  const some = lined(now);
  const blocks = numbered(settling(fitted(ended(some)), new Set(ids)));
  const made = next(doc, blocks);
  const odd = others(blocks, made);
  if (!odd.size) return made;
  // A blank line may be all that they need to stay what they are, and code its fences.
  const clear = blocks.map((block, i) => {
    if (!odd.has(block.id) && !odd.has(blocks[i - 1]?.id)) return block;
    return without(block.kind === "code" && !block.open ? coded(block, sourceOf(block)) : block, "gap");
  });
  const again = next(doc, clear);
  return others(clear, again).size < odd.size ? again : made;
}
/** One with nothing in it, for blocks that are in no other. */
export const EMPTY: Doc = read("");
/** Some blocks as they're written, by themselves. */
export const markdownOf = (blocks: readonly Block[]): string =>
  settled(EMPTY, blocks, blocks.filter(({ item }) => item).map(({ id }) => id)).text;
const splice = (blocks: readonly Block[], i: number, n: number, ...put: readonly Block[]): Block[] => [
  ...blocks.slice(0, i),
  ...put,
  ...blocks.slice(i + n),
];
/** The doc with something other in the place of a block. */
export function withBlock(doc: Doc, block: Block): Doc {
  return settled(doc, doc.blocks.map((b) => (b.id === block.id ? block : b)));
}

/* ---------- words ---------- */

/** What's at a place: the words there, of a block or of a cell. */
export function wordsAt(doc: Doc, { id, cell }: Pick<Place, "id" | "cell">): Written | undefined {
  const block = doc.blocks.find((b) => b.id === id);
  if (block?.kind === "table") return cell && cellAt(block, ...cell, doc.names)?.words;
  return block?.kind === "text" ? wordsIn(block, doc.names) : undefined;
}
const blockWith = (doc: Doc, block: Block, now: Words, cell?: Place["cell"]): Block => {
  if (block.kind === "table") return cell ? withCell(block, ...cell, now, doc.names) : block;
  if (block.kind === "text") return withWords(block, now, doc.names);
  if (block.kind === "code") return coded(block, now.text);
  return block.kind === "raw" ? { ...block, lines: linesFor(block.lines, now.text.split("\n"), ["", ""]) } : block;
};
/** A block, or a cell, says other words. */
export function say(doc: Doc, { id, cell }: Pick<Place, "id" | "cell">, now: Words): Doc {
  const block = doc.blocks.find((b) => b.id === id);
  return block ? withBlock(doc, blockWith(doc, block, now, cell)) : doc;
}
/** What a block says, whatever it is. */
const saidBy = (doc: Doc, block: Block, cell?: Place["cell"]): Words =>
  (block.kind === "text" || block.kind === "table" ? wordsAt(doc, { id: block.id, cell }) : plain(sourceOf(block))) ?? NONE;

const before = (doc: Doc, a: Place, b: Place): boolean => {
  const [i, j] = [find(doc.blocks, a.id), find(doc.blocks, b.id)];
  if (i !== j) return i < j;
  const [p, q] = [a.cell ?? [0, 0], b.cell ?? [0, 0]];
  return (p[0] - q[0] || p[1] - q[1] || a.at - b.at) <= 0;
};
/** Two places, the one that's first in the doc first. */
export const inOrder = (doc: Doc, a: Place, b: Place): [Place, Place] => (before(doc, a, b) ? [a, b] : [b, a]);

// What's left of a block without all that's after a place in it, or with `after` all that's before it: some of a table's cells,
// some of its words, and nothing or all of what has none.
function rest(doc: Doc, block: Block, place: Place, after: boolean): Block | undefined {
  const { names } = doc;
  const words = (cell?: Place["cell"]) => {
    const all = saidBy(doc, block, cell);
    return after ? part(all, place.at) : part(all, 0, place.at);
  };
  if (block.kind === "table" && place.cell) {
    const all = cellsWithin(block, ...((after ? [undefined, place.cell] : [place.cell, undefined]) as [Place["cell"], Place["cell"]]));
    if (all.length === cellsWithin(block, undefined, undefined).length && !words(place.cell).text) return undefined;
    return all.reduce((table, cell) => withCell(table, ...cell, same(cell, place.cell) ? words(cell) : NONE, names), block);
  }
  if (block.kind === "table" || !typesIn(block, names)) return place.at > 0 !== after ? block : undefined;
  const left = words();
  return left.text ? blockWith(doc, block, left) : undefined;
}
/** The doc without what's between two places. `unseen`: the blocks of toggles that are shut. They go with their toggle only. */
export function cut(doc: Doc, one: Place, other: Place, unseen: Unseen = NOTHING): Edit {
  const [a, b] = inOrder(doc, one, other);
  const { blocks, names } = doc;
  const [i, j] = [find(blocks, a.id), find(blocks, b.id)];
  const [first, last] = [blocks[i], blocks[j]];
  if (i === j) {
    if (first.kind === "table" && a.cell && b.cell && !same(a.cell, b.cell)) {
      const cells = cellsWithin(first, a.cell, b.cell);
      const block = cells.reduce((table, cell) => withCell(table, ...cell, NONE, names), first);
      return { doc: withBlock(doc, block), from: { ...a, at: 0 } };
    }
    if (first.kind === "table" ? !a.cell : !typesIn(first, names)) return a.at < b.at ? instead(doc, [first.id]) : { doc, from: a };
    const words = saidBy(doc, first, a.cell);
    return { doc: say(doc, a, joined(part(words, 0, a.at), part(words, b.at))), from: a };
  }
  const [head, tail] = [rest(doc, first, a, false), rest(doc, last, b, true)];
  const inner = new Set(a.at ? blocks.slice(i + 1, endOf(blocks, i)) : []);
  const between = blocks.slice(i + 1, j).filter((block) => isHidden(block) || (inner.has(block) && unseen.has(block.id)));
  let kept: Block[];
  let from: Place = a;
  // All of the doc: what's left is a line, whatever the first one was.
  const outside = [...blocks.slice(0, i), ...blocks.slice(j + 1)].filter((block) => !isHidden(block));
  if (!outside.length && !head && !tail) {
    const line = newText();
    kept = [line, ...between];
    from = { id: line.id, at: 0 };
  } else if (isWords(first, names) && isWords(last, names)) {
    const [before, after] = [part(saidBy(doc, first), 0, a.at), part(saidBy(doc, last), b.at)];
    kept = [blockWith(doc, first, joined(before, after)), ...between];
  } else {
    const line = head ?? tail ? [] : [newText({ depth: first.depth, ...(first.quote && { quote: first.quote }) })];
    kept = [...(head ? [head] : line), ...between, ...(tail ? [tail] : [])];
    // Where the words go on.
    if (tail && !(head && typesIn(head, names))) from = { ...b, at: 0 };
    else if (!head) from = { id: line[0].id, at: 0 };
  }
  return { doc: settled(doc, splice(blocks, i, j + 1 - i, ...kept)), from };
}
/** Ids of blocks that nobody sees just now. */
export type Unseen = ReadonlySet<number>;
const NOTHING: Unseen = new Set();
/** The doc without some blocks, and `put` in their place. With nothing left there, an empty line is. */
export function instead(doc: Doc, ids: readonly number[], ...put: readonly Block[]): Edit {
  const gone = new Set(ids);
  const i = doc.blocks.findIndex(({ id }) => gone.has(id));
  const was = doc.blocks[i];
  const rest = doc.blocks.filter(({ id }) => !gone.has(id));
  const all = splice(rest, i, 0, ...put);
  const next = put.at(-1) ?? rest.slice(i).find((b) => !isHidden(b));
  const near = next ?? lastWith(rest.slice(0, i), (b) => !isHidden(b));
  if (!near) {
    const line = without({ ...newText(), ...(was && { depth: was.depth }) });
    return { doc: settled(doc, [...all, line]), from: { id: line.id, at: 0 } };
  }
  const now = settled(doc, all);
  const at = put.length || !next ? lengthOf(near, doc.names) : 0;
  return { doc: now, from: { id: near.id, at } };
}
/** What a block is once its Markdown is this: it may be read as another, or as several. */
export function rewrite(doc: Doc, id: number, markdown: string): Edit {
  const { depth, quote } = doc.blocks[find(doc.blocks, id)];
  return instead(doc, [id], ...rebased(copies(read(endedBy(markdown, doc.end), doc.names).blocks), 0, quote, depth));
}
/** A block that's drawn from its Markdown with that changed, or undefined where the change makes something else of it. */
export function respelled(doc: Doc, id: number, markdown: string): Doc | undefined {
  const block = doc.blocks[find(doc.blocks, id)];
  if (block?.kind !== "raw" && block?.kind !== "text") return undefined;
  const made = block.kind === "text" ? saying(block, markdown) : { ...block, lines: linesFor(block.lines, markdown.split("\n"), ["", ""]) };
  const now = withBlock(doc, made);
  const is = now.blocks[find(now.blocks, id)];
  if (is?.kind !== block.kind || typesIn(is, now.names) || sourceOf(is) !== markdown) return undefined;
  return [...others(doc.blocks, now)].every((one) => one === id) ? now : undefined;
}
/** Words put at a place, in place of what's until another. Where there's no line for them, they have one of their own. */
export function put(doc: Doc, from: Place, to: Place, words: Words, unseen?: Unseen): Edit {
  const i = find(doc.blocks, from.id);
  const block = doc.blocks[i];
  const { depth, quote, item } = block;
  const line = (more?: Partial<Text>) => withWords(newText({ depth, ...(quote && { quote }), ...more }), words, doc.names);
  const isLine = block.kind === "table" ? !!from.cell : typesIn(block, doc.names);
  if (!same(from, to)) {
    if (from.id === to.id && !isLine) return instead(doc, [from.id], line({ ...(item && { item }) }));
    const { doc: rest, from: at } = cut(doc, from, to, unseen);
    return put(rest, at, at, words);
  }
  if (!isLine) {
    const made = line();
    const now = settled(doc, splice(doc.blocks, from.at ? i + 1 : i, 0, made));
    return { doc: now, from: { id: made.id, at: words.text.length } };
  }
  const was = saidBy(doc, block, from.cell);
  const now = joined(part(was, 0, from.at), words, part(was, from.at));
  return { doc: say(doc, from, now), from: { ...from, at: from.at + words.text.length } };
}

/** Each piece of words from one place to another. */
export interface Piece {
  readonly place: Pick<Place, "id" | "cell">;
  readonly words: Written;
  readonly from: number;
  readonly to: number;
}
export function pieces(doc: Doc, one: Place, other: Place): Piece[] {
  const [a, b] = inOrder(doc, one, other);
  const { blocks, names } = doc;
  const [i, j] = [find(blocks, a.id), find(blocks, b.id)];
  const out: Piece[] = [];
  const add = (place: Piece["place"], from = 0, to?: number) => {
    const words = wordsAt(doc, place);
    if (words) out.push({ place, words, from, to: to ?? words.text.length });
  };
  blocks.slice(i, j + 1).forEach((block, k) => {
    const [first, last] = [!k, k === j - i];
    if (block.kind === "table") {
      if (first && last && a.cell && same(a.cell, b.cell)) return add(a, a.at, b.at);
      const [from, to] = [first ? a.cell : undefined, last ? b.cell : undefined];
      for (const cell of cellsWithin(block, from, to)) add({ id: block.id, cell });
    } else if (isWords(block, names)) add({ id: block.id }, first ? a.at : 0, last ? b.at : undefined);
  });
  return out;
}
const eachPiece = (doc: Doc, all: readonly Piece[], change: (piece: Piece) => Words): Doc => {
  const now = new Map<number, Block>();
  for (const piece of all) {
    const { id, cell } = piece.place;
    const block = now.get(id) ?? doc.blocks[find(doc.blocks, id)];
    now.set(id, blockWith(doc, block, change(piece), cell));
  }
  return now.size ? settled(doc, doc.blocks.map((block) => now.get(block.id) ?? block)) : doc;
};
// A color goes in another's place, and a letter isn't both above the line and below it.
const rivals = (mark: Mark) => (m: Mark) =>
  m.t === mark.t || (mark.t === "sup" && m.t === "sub") || (mark.t === "sub" && m.t === "sup");
// The letters of a piece that no look goes on: the signs of a cell's list, which it would be none without.
function bare(doc: Doc, { place, words }: Piece): (i: number) => boolean {
  const signs = doc.names.lists && place.cell ? signsIn(words) : [];
  return (i) => signs.some(({ at: [from, to] }) => i >= from && i < to);
}
/** Whether all the words between two places look like this. */
export function looksLike(doc: Doc, from: Place, to: Place, mark: Mark): boolean {
  const all = pieces(doc, from, to).flatMap((piece) => {
    const { words, from: a, to: b } = piece;
    const isBare = bare(doc, piece);
    return words.marks.slice(a, b).filter((_, k) => /\S/.test(words.text[a + k]) && !isBare(a + k));
  });
  return all.length > 0 && all.every((how) => has(how, mark));
}
/** Words between two places look like this, or don't any more. */
export function look(doc: Doc, from: Place, to: Place, mark: Mark, on = !looksLike(doc, from, to, mark)): Doc {
  return eachPiece(doc, pieces(doc, from, to), (piece) => {
    const { words, from: a, to: b } = piece;
    const isBare = bare(doc, piece);
    return marked(words, a, b, (how, i) => {
      // Code has no pictures in it, and nothing else does either.
      if (isBare(i) || (mark === CODE && on && (words.things.has(i) || words.text[i] === "\n"))) return how;
      const rest = how.filter((m) => !alike(m, mark) && !(on && rivals(mark)(m)));
      return on ? [...rest, mark] : rest;
    });
  });
}
/** Words between two places without any look, or any that `drop` says. */
export const unlook = (doc: Doc, from: Place, to: Place, drop: (mark: Mark) => boolean = () => true): Doc =>
  eachPiece(doc, pieces(doc, from, to), ({ words, from: a, to: b }) => marked(words, a, b, (how) => how.filter((m) => !drop(m))));
/** The words that one look goes over, around a place: a link's, say. */
export function around(words: Words, at: number, is: (mark: Mark) => boolean): { mark: Mark; from: number; to: number } | undefined {
  const mark = words.marks[at - 1]?.find(is) ?? words.marks[at]?.find(is);
  if (!mark) return undefined;
  let [from, to] = [has(words.marks[at - 1] ?? [], mark) ? at - 1 : at, at];
  while (from > 0 && has(words.marks[from - 1], mark)) from--;
  while (to < words.text.length && has(words.marks[to], mark)) to++;
  return { mark, from, to };
}
/** Something among the words is another now, or isn't there any more. */
export function withThing(doc: Doc, place: Place, thing: Thing | undefined): Doc {
  const words = wordsAt(doc, place);
  if (!words?.things.has(place.at)) return doc;
  const made = thing ? oneThing(thing, words.marks[place.at]) : NONE;
  return say(doc, place, joined(part(words, 0, place.at), made, part(words, place.at + 1)));
}

/** An item of a cell's list is done now, or not any more. `place`: where its sign starts. */
export function ticked(doc: Doc, place: Place): Doc {
  const words = wordsAt(doc, place);
  const i = words ? words.text.indexOf("[", place.at) + 1 : 0;
  if (!words || !i) return doc;
  const { text } = words;
  return say(doc, place, { ...words, text: text.slice(0, i) + (text[i] === " " ? "x" : " ") + text.slice(i + 1) });
}

/* ---------- Enter and Backspace ---------- */

// One step out of what it's in, as Enter on an empty line does, or Backspace at the start of one.
function stepOut(blocks: readonly Block[], i: number, names: Names): Block[] | undefined {
  const block = blocks[i];
  const { item, depth, quote } = block;
  const end = endOf(blocks, i);
  if (item) {
    const under = rebased(blocks.slice(i + 1, end), flowOf(block), quote, -1);
    const now = depth > 0 ? { ...block, depth: depth - 1 } : reshaped(block, { item: undefined }, names);
    return splice(blocks, i, end - i, now, ...under);
  }
  if (depth > 0) {
    // What an item says more of becomes the next item.
    const over = lastWith(blocks.slice(0, i), (b) => depthIn(b, flowOf(block)) === depth - 1);
    const own = over && flowOf(over) === flowOf(block) ? over.item : undefined;
    const now = own ? newItem(own) : undefined;
    return splice(blocks, i, 1, reshaped({ ...block, depth: depth - 1 }, { item: now }, names));
  }
  return quote && splice(blocks, i, 1, left(block, quote));
}
const newItem = ({ mark, in: far, list, done, folds }: Item): Item =>
  without({ mark, in: far, list, done: done === undefined ? undefined : false, folds });
/** A block of words that's another kind of block now, with the same words. */
function reshaped(block: Block, now: Partial<Pick<Text, "level" | "item" | "note">>, names: Names, words?: Words): Block {
  if (block.kind !== "text") return without({ ...block, ...now });
  const was = wordsIn(block, names);
  const made = without({ ...block, under: undefined, ...now });
  const empty: Text = { ...made, lines: [lineOf("", signs(made)[0])] };
  if (!was) return saying(empty, sourceOf(block));
  return withWords(empty, words ?? was, names, was);
}

/** Enter. `shut`: what it folds isn't to be seen. */
export function split(doc: Doc, { id, at, cell }: Place, shut = false): Edit {
  const { blocks, names } = doc;
  const i = find(blocks, id);
  const block = blocks[i];
  if (block.kind === "code" && typesIn(block)) {
    // The next line starts as far in as this one.
    const text = sourceOf(block);
    const line = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
    return put(doc, { id, at }, { id, at }, plain(`\n${/^[ \t]*/.exec(line)![0]}`));
  }
  const words = isWords(block, names) && wordsIn(block, names);
  if (block.kind !== "text" || !words) {
    const line = newText({ depth: block.depth, ...(block.quote && { quote: block.quote }) });
    return { doc: settled(doc, splice(blocks, at || cell ? i + 1 : i, 0, line)), from: { id: line.id, at: 0 } };
  }
  const { level, item, note, depth, quote } = block;
  if (!words.text.trim() && !level && note === undefined) {
    const now = stepOut(blocks, i, names);
    // In the middle of a quote, a line with nothing in it is only that.
    const middle = quote && !item && !depth && blocks[i + 1] && flowOf(blocks[i + 1]) === quote.id;
    if (now && !middle) return { doc: settled(doc, now, [id]), from: { id, at: 0 } };
  }
  const [head, tail] = [part(words, 0, at), part(words, at)];
  const own = { depth, ...(quote && { quote }) };
  if (!head.text.trim() && tail.text.trim() && note === undefined) {
    // At its start, it goes down a line as it is.
    const line = newText({ ...own, ...(item && { item: newItem(item) }) });
    return { doc: settled(doc, splice(blocks, i, 0, line), [line.id]), from: { id, at: 0 } };
  }
  const end = !tail.text.trim();
  const { attrs } = block;
  const inIt = item?.folds && !shut;
  const line = newText({
    ...own,
    ...(inIt ? { depth: depth + 1 } : item && { item: newItem(item) }),
    ...(level && !end && { level }),
    ...(attrs && !level && { attrs: setAs(attrs) }),
  });
  const now = [withWords(block, head, names), end ? line : withWords(line, tail, names, words)];
  const to = item?.folds && shut ? endOf(blocks, i) : i + 1;
  const all = splice(splice(blocks, to, 0, now[1]), i, 1, now[0]);
  return { doc: settled(doc, all, [line.id]), from: { id: line.id, at: 0 } };
}
/** Backspace at the start of a block. */
export function back(doc: Doc, id: number, unseen?: Unseen): Edit | undefined {
  const { blocks, names } = doc;
  const i = find(blocks, id);
  const block = blocks[i];
  const from = { id, at: 0 };
  if (block.kind === "text" && block.level)
    return { doc: withBlock(doc, reshaped(block, { level: 0 }, names)), from };
  const first = block.quote && !(blocks[i - 1] && depthIn(blocks[i - 1], block.quote.id) !== undefined);
  if (block.item || (first && !block.depth)) return { doc: settled(doc, stepOut(blocks, i, names)!, [id]), from };
  if (block.kind === "text" && block.note !== undefined && sourceOf(block).trim()) return undefined;
  return join(doc, i, unseen);
}
/** Delete at the end of a block. */
export function forward(doc: Doc, id: number, unseen: Unseen = NOTHING): Edit | undefined {
  let i = find(doc.blocks, id) + 1;
  while (doc.blocks[i] && (isHidden(doc.blocks[i]) || unseen.has(doc.blocks[i].id))) i++;
  return doc.blocks[i] && join(doc, i, unseen);
}
// A block goes on in the one that's before it on the page.
function join(doc: Doc, i: number, unseen: Unseen = NOTHING): Edit | undefined {
  const { blocks, names } = doc;
  const block = blocks[i];
  let p = i - 1;
  while (p >= 0 && (isHidden(blocks[p]) || unseen.has(blocks[p].id))) p--;
  const over = blocks[p];
  if (!over) return undefined;
  const words = block.kind === "text" ? wordsIn(block, names) : undefined;
  const own = isWords(over, names) ? wordsIn(over, names)! : undefined;
  if (own && !own.text.trim() && !over.item && !(over as Text).level && (over as Text).note === undefined)
    return { doc: settled(doc, splice(blocks, p, 1)), from: { id: block.id, at: 0 } };
  if (own && words && !isThing(block, names)) {
    const now = splice(splice(blocks, i, 1), p, 1, withWords(over as Text, joined(own, words), names));
    return { doc: settled(doc, now), from: { id: over.id, at: own.text.length } };
  }
  const end = { id: over.id, at: lengthOf(over, names) };
  if (words && !words.text.trim()) return { doc: settled(doc, splice(blocks, i, 1)), from: end };
  if (over.kind === "rule" || isThing(over, names))
    return { doc: settled(doc, splice(blocks, p, 1)), from: { id: block.id, at: 0 } };
  // What's drawn from its source is picked first.
  return typesIn(over, names) ? { doc, from: end } : { doc, from: { id: over.id, at: 0 }, to: end };
}

/* ---------- blocks ---------- */

/** Some blocks with all that's in them, in the order of the doc. */
export function withInner(blocks: readonly Block[], ids: Iterable<number>): Block[] {
  const all = new Set<number>();
  const named = new Set(ids);
  blocks.forEach((block, i) => {
    if (named.has(block.id)) for (const b of blocks.slice(i, endOf(blocks, i))) all.add(b.id);
  });
  return blocks.filter(({ id }) => all.has(id));
}
/** The doc without some blocks and what's in them. */
export const remove = (doc: Doc, ids: Iterable<number>): Edit =>
  instead(doc, withInner(doc.blocks, ids).map(({ id }) => id));
// The same again, as other blocks.
function copies(blocks: readonly Block[]): Block[] {
  const quotes = new Map<number, Quote>();
  const inside = new Set(blocks.flatMap((block) => chainOf(block).map(({ id }) => id)));
  const outer = blocks[0]?.quote?.id;
  const quoteOf = (quote: Quote): Quote => {
    if (quote.id === outer || !inside.has(quote.id)) return quote;
    if (!quotes.has(quote.id))
      quotes.set(quote.id, without({ ...quote, id: newId(), quote: quote.quote && quoteOf(quote.quote) }));
    return quotes.get(quote.id)!;
  };
  return blocks.map((block) => without({ ...block, id: newId(), quote: block.quote && quoteOf(block.quote) }, "gap"));
}
export function duplicate(doc: Doc, ids: Iterable<number>): Edit {
  const some = withInner(doc.blocks, ids);
  const made = copies(some);
  const i = find(doc.blocks, some.at(-1)!.id) + 1;
  return { doc: settled(doc, splice(doc.blocks, i, 0, ...made)), from: { id: made[0].id, at: 0 } };
}
/** Tab, or Shift and Tab: a step in, under what's before it, or out. */
export function indent(doc: Doc, ids: Iterable<number>, by: 1 | -1): Doc {
  const named = new Set(ids);
  let blocks: readonly Block[] = doc.blocks;
  const moved: number[] = [];
  for (let i = 0; i < blocks.length; ) {
    const block = blocks[i];
    if (!named.has(block.id)) {
      i++;
      continue;
    }
    const end = endOf(blocks, i);
    const flow = flowOf(block);
    const over = lastWith(blocks.slice(0, i), (b) => (depthIn(b, flow) ?? -1) <= block.depth);
    const deep = over && (depthIn(over, flow) ?? -1);
    // In: there has to be an item beside it that it can go under.
    const can = by < 0 ? block.depth > 0 : deep === block.depth && flowOf(over!) === flow && !!over!.item;
    if (can) {
      const some = rebased(blocks.slice(i, end), flow, block.quote, by);
      blocks = splice(blocks, i, end - i, ...some);
      moved.push(block.id);
    }
    i = end;
  }
  return moved.length ? settled(doc, blocks, moved) : doc;
}
/** Where some blocks could go: before one, or after them all, as deep as this and in this quote. */
export interface Spot {
  readonly before?: number;
  readonly depth: number;
  readonly quote?: Quote;
}
export function move(doc: Doc, ids: Iterable<number>, { before, depth, quote }: Spot): Doc {
  const some = withInner(doc.blocks, ids);
  if (!some.length || some.some(({ id }) => id === before)) return doc;
  const gone = new Set(some.map(({ id }) => id));
  const rest = doc.blocks.filter(({ id }) => !gone.has(id));
  const at = before === undefined ? rest.length : find(rest, before);
  // Each that isn't in another of them goes as deep as this.
  const made: Block[] = [];
  const tops: number[] = [];
  for (let i = 0; i < some.length; ) {
    const end = endOf(some, i);
    made.push(...rebased(some.slice(i, end), flowOf(some[i]), quote, depth - some[i].depth));
    tops.push(some[i].id);
    i = end;
  }
  return settled(doc, splice(rest, at, 0, ...made), tops);
}
/** Up or down past the block beside them, with what's in it. */
export function nudge(doc: Doc, ids: Iterable<number>, by: 1 | -1): Doc {
  const some = withInner(doc.blocks, ids);
  if (!some.length) return doc;
  const { blocks } = doc;
  const [i, j] = [find(blocks, some[0].id), find(blocks, some.at(-1)!.id) + 1];
  const top = some[0];
  const flow = flowOf(top);
  if (by > 0) {
    const under = blocks[j];
    if (!under || (depthIn(under, flow) ?? -1) < top.depth) return doc;
    let end = flowOf(under) === flow ? endOf(blocks, j) : j + 1;
    while (blocks[end] && flowOf(under) !== flow && depthIn(blocks[end], flowOf(under)) !== undefined) end++;
    return move(doc, ids, { before: blocks[end]?.id, depth: top.depth, quote: top.quote });
  }
  let k = i - 1;
  while (k > 0 && (depthIn(blocks[k], flow) ?? -1) > top.depth) k--;
  while (k > 0 && flowOf(blocks[k]) !== flow && depthIn(blocks[k - 1], flowOf(blocks[k])) !== undefined) k--;
  if (k < 0 || (depthIn(blocks[k], flow) ?? -1) < top.depth) return doc;
  return move(doc, ids, { before: blocks[k].id, depth: top.depth, quote: top.quote });
}
const EMOJI = /^\s*\p{Extended_Pictographic}(?:\ufe0f|\u200d\p{Extended_Pictographic})*\s*/u;
const CALLS = "💡";
/** How many letters a callout's sign is, with the space after it. */
export const signOf = (text: string): number => EMOJI.exec(text)?.[0].length ?? 0;
const ITEMS: Partial<Record<Shape, Partial<Item>>> = {
  bullet: { mark: "- " },
  number: { mark: "1. " },
  todo: { mark: "- ", done: false },
  toggle: { mark: "- ", folds: true },
};
/** Some blocks as another kind. */
export function turn(doc: Doc, ids: Iterable<number>, to: Shape): Doc {
  const { names } = doc;
  const named = new Set(ids);
  let blocks: Block[] = [...doc.blocks];
  const moved: number[] = [];
  if (to === "code") {
    // All of them in one piece.
    const some = blocks.filter(({ id }) => named.has(id));
    const text = some.map((b) => (b.kind === "text" ? (wordsIn(b, names)?.text.replaceAll(THING, "") ?? sourceOf(b)) : sourceOf(b)));
    const [first] = some;
    const code = newCode("", text.join("\n"), { id: first.id, depth: first.depth, ...(first.quote && { quote: first.quote }) });
    return settled(doc, blocks.flatMap((b) => (b === first ? [code] : named.has(b.id) ? [] : [b])));
  }
  for (const id of named) {
    const i = find(blocks, id);
    const block = blocks[i];
    if (!block) continue;
    if (block.kind === "code") {
      // Each of its paragraphs is one.
      const some = sourceOf(block).split(/\n\s*\n/).map((said, k) => {
        const line = newText({ depth: block.depth, ...(k ? {} : { id }), ...(block.quote && { quote: block.quote }) });
        return withWords(line, plain(said), names);
      });
      blocks = splice(blocks, i, 1, ...some);
      if (to !== "text") for (const { id: one } of some) named.add(one);
      if (to === "text") continue;
    }
    if (blocks[i].kind !== "text") continue;
    const text = blocks[i] as Text;
    if (text.note !== undefined) continue;
    const { item } = text;
    if (to === "quote" || to === "callout") continue;
    const level = /^h\d$/.test(to) ? Number(to[1]) : 0;
    const now = ITEMS[to];
    // A callout that isn't one any more loses its sign too.
    const words = wordsIn(text, names);
    const calls = to === "text" && text.quote && !item && words && signOf(words.text);
    const made = now
      ? { level, item: { ...now, mark: item && /^\d/.test(item.mark) === /^\d/.test(now.mark!) ? item.mark : now.mark!, ...(item?.in && { in: item.in }), ...(item?.list && { list: item.list }) } }
      : { level, item: undefined };
    const end = endOf(blocks, i);
    let out = reshaped(text, made, names, calls ? part(words, calls) : undefined);
    // The items of a list have no side.
    if (now) out = without(out, "attrs");
    if (to === "text" && text.quote && !item && !text.level) out = left(out, text.quote);
    const inner = blocks.slice(i + 1, end);
    blocks = splice(blocks, i, end - i, out, ...(item && !now ? rebased(inner, flowOf(text), text.quote, -1) : inner));
    moved.push(id);
  }
  if (to === "quote" || to === "callout") blocks = quoted(blocks, named, to === "callout", names);
  return settled(doc, blocks, moved);
}
function quoted(blocks: Block[], named: ReadonlySet<number>, calls: boolean, names: Names): Block[] {
  const some = blocks.filter((block) => named.has(block.id));
  const [first] = some;
  if (!first) return blocks;
  let all = blocks;
  let top: Block = first;
  if (!some.every((block) => block.quote && block.quote.id === first.quote?.id)) {
    const flow = flowOf(first);
    const inside = some.filter((block) => depthIn(block, flow) !== undefined);
    const depth = Math.min(...inside.map((block) => depthIn(block, flow)!));
    const quote: Quote = without({ id: newId(), depth, quote: first.quote });
    let own = rebased(inside, flow, quote, -depth);
    // One alone is only that: a quote, and not an item in one.
    if (own.length === 1 && own[0].item) own = [reshaped(own[0], { item: undefined }, names)];
    const now = new Map(own.map((block) => [block.id, block]));
    all = blocks.map((block) => now.get(block.id) ?? block);
    top = own[0];
  } else top = blocks.find((block) => flowOf(block) === flowOf(first))!;
  if (top.kind !== "text") return all;
  const words = wordsIn(top, names) ?? NONE;
  if (isCallout(words.text) === calls) return all;
  const said = calls ? joined(plain(`${CALLS} `), words) : part(words, signOf(words.text));
  const made = withWords(top, said, names);
  return all.map((block) => (block.id === made.id ? made : block));
}
/** A callout's emoji is another. */
export function calledBy(doc: Doc, id: number, emoji: string): Doc {
  const block = doc.blocks[find(doc.blocks, id)];
  const words = block?.kind === "text" ? wordsIn(block, doc.names) : undefined;
  if (!words) return doc;
  const rest = part(words, signOf(words.text));
  return say(doc, { id }, joined(plain(`${emoji} `), rest));
}
export function check(doc: Doc, id: number, done: boolean): Doc {
  const block = doc.blocks[find(doc.blocks, id)];
  if (block?.kind !== "text" || block.item?.done === undefined) return doc;
  const [first, ...rest] = block.lines;
  const own = first.own.replace(/\[[ xX]\]/, done ? "[x]" : "[ ]");
  return withBlock(doc, { ...block, item: { ...block.item, done }, lines: [{ ...first, own }, ...rest] });
}
/** Which side a block is on: undefined for where it is without one. */
export function aligned(doc: Doc, ids: Iterable<number>, align: "center" | "right" | undefined): Doc {
  const on = (attrs: Attributes = { line: lineOf("") }): Attributes | undefined => {
    const rest = attrs.line.text.replace(/^\{:\s*|\s*\}$/g, "").replace(/\s*\balign=["']?\w+["']?/, "").trim();
    const said = [rest, align && `align=${align}`].filter(Boolean).join(" ");
    return said ? { ...attrs, line: { ...attrs.line, text: `{: ${said}}` } } : undefined;
  };
  const named = new Set(ids);
  // A quote that's set as a whole stays that.
  const by = new Set(
    doc.blocks.flatMap((block) => (named.has(block.id) && !block.item && block.kind !== "raw" ? [(setBy(block) ?? block).id] : [])),
  );
  const quoteOf = quoting((quote) => (by.has(quote.id) ? { ...quote, attrs: on(quote.attrs) } : quote));
  return settled(
    doc,
    doc.blocks.map((block) => {
      const quote = block.quote && quoteOf(block.quote);
      if (by.has(block.id)) return without({ ...block, quote, attrs: on(block.attrs) });
      return quote === block.quote ? block : { ...block, quote };
    }),
  );
}

/* ---------- put in ---------- */

/** The caret after a block. Nobody can type beside a picture, so what's typed next goes in the line under it. */
function past(doc: Doc, { id }: Block): Edit {
  const { blocks, names } = doc;
  const i = find(blocks, id);
  const one = blocks[i];
  if (typesIn(one, names)) return { doc, from: { id, at: lengthOf(one, names) } };
  const next = blocks.slice(i + 1).find((block) => !isHidden(block));
  const goesOn = !!next && next.depth === one.depth && flowOf(next) === flowOf(one) && isWords(next, names) && next.note === undefined;
  return goesOn ? { doc, from: { id: next.id, at: 0 } } : split(doc, { id, at: 1 });
}
/** Blocks put where the caret is: in the place of an empty line, or after the block, in two when it's in its middle. */
export function insert(doc: Doc, place: Place, some: readonly Block[]): Edit {
  const { blocks, names } = doc;
  const i = find(blocks, place.id);
  const block = blocks[i];
  const words = block && isWords(block, names) ? wordsIn(block, names) : undefined;
  const { depth, quote } = block ?? { depth: 0 };
  // Next to an item, items go in its list, and all else in it.
  const by = depth + (block?.item && !some[0]?.item && words?.text.trim() ? 1 : 0);
  const made = rebased(some, 0, quote, by);
  const ids = made.filter((b) => b.item).map(({ id }) => id);
  const having = (now: readonly Block[]): Edit => past(settled(doc, now, ids), made.at(-1)!);
  const ahead = !place.at && !place.cell && !!block && !typesIn(block, names);
  if (!words) return having(splice(blocks, ahead ? i : i + 1, 0, ...made));
  if (!words.text.trim() && (block as Text).note === undefined) return having(splice(blocks, i, 1, ...made));
  if (place.at >= words.text.length) return having(splice(blocks, i + 1, 0, ...made));
  if (!place.at) return having(splice(blocks, i, 0, ...made));
  const rest = withWords(newText({ depth: by, ...(quote && { quote }) }), part(words, place.at), names, words);
  const head = withWords(block as Text, part(words, 0, place.at), names);
  return having(splice(blocks, i, 1, head, ...made, rest));
}
/**
 * Blocks as they say the same where other names are: a link by its reference has its address in it, and a footnote the name
 * that `notes` has for its own.
 */
export function renamed(blocks: readonly Block[], was: Names, now: Names, notes: ReadonlyMap<string, string> = new Map()): Block[] {
  const own = (words: Words): Words => {
    const things = new Map(words.things);
    for (const [i, thing] of things) {
      const name = thing.kind === "note" && notes.get(thing.says);
      if (name) things.set(i, { ...thing, says: name, source: `[^${name}]` });
    }
    return { ...words, things };
  };
  const reads = (meant: Words, read?: Words) => !!read && sameWords(read, meant);
  return blocks.map((block) => {
    if (block.kind === "text") {
      const words = wordsIn(block, was);
      const meant = words && own(words);
      return !meant || reads(meant, wordsIn(block, now)) ? block : withWords(block, meant, now, null);
    }
    if (block.kind !== "table") return block;
    let table = block;
    const { rows, columns } = sizeOf(block);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < columns; c++) {
        const meant = own(cellAt(block, r, c, was)!.words);
        if (!reads(meant, cellAt(table, r, c, now)?.words)) table = withCell(table, r, c, meant, now);
      }
    return table;
  });
}
/**
 * Markdown put in between two places: words go among the words, and blocks between the blocks. `open`: whether it was taken
 * from the middle of a line at its start, and at its end. What's there before and after it goes on in those lines then.
 */
export function paste(doc: Doc, from: Place, to: Place, markdown: string, open?: readonly [boolean, boolean], unseen?: Unseen): Edit {
  const said = read(endedBy(markdown, doc.end), doc.names);
  const isNote = (block: Block): block is Text => block.kind === "text" && block.note !== undefined;
  // Its footnotes are at the end of the doc, by a name that's free, unless the doc has the same one.
  const refs: Record<string, number> = { ...doc.names.footnotes?.refs };
  const called = new Map<string, string>();
  const notes: Text[] = [];
  for (const block of said.blocks.filter(isNote)) {
    const had = doc.blocks.find((one) => isNote(one) && one.note === block.note);
    if (had && sourceOf(had).trim() === sourceOf(block).trim()) continue;
    let name = block.note!;
    for (let n = 1; `:${name}` in refs; n++) name = String(n);
    refs[`:${name}`] = -1;
    called.set(block.note!, name);
    notes.push(name === block.note ? block : (reshaped(block, { note: name }, said.names) as Text));
  }
  const names: Names = { ...doc.names, footnotes: { refs } };
  const some = copies(renamed([...said.blocks.filter((block) => !isHidden(block) && !isNote(block)), ...notes], said.names, names, called));
  const last = some.splice(some.length - notes.length);
  const [first] = some;
  const start = doc.blocks[find(doc.blocks, from.id)];
  const isLine = (block?: Block): block is Text => !!block && isWords(block, names) && (block as Text).note === undefined;
  const plainLine = (block?: Block) => isLine(block) && !block.level && !block.item && !block.quote;
  const inCode = start?.kind === "code" && typesIn(start);
  if (from.cell || inCode || !some.length) {
    const lists = !!from.cell && !!names.lists;
    const signOf = ({ item, depth }: Block) =>
      item && lists ? `${"  ".repeat(depth)}${item.mark}${item.done === undefined ? "" : `[${item.done ? "x" : " "}] `}` : "";
    const text = some.map((block) => signOf(block) + ((block.kind === "text" ? wordsIn(block, names)?.text.replaceAll(THING, "") : "") || sourceOf(block)));
    const one = some.length === 1 && plainLine(first) && from.cell ? wordsIn(first as Text, names) : undefined;
    return put(doc, from, to, one ?? plain(inCode ? endedBy(markdown) : text.join("\n")), unseen);
  }
  const all: Doc = { ...doc, names };
  const ended = ({ doc: made, from: at }: Edit): Edit =>
    last.length ? { doc: settled(made, [...made.blocks, ...rebased(last, 0, undefined, 0)]), from: at } : { doc: made, from: at };
  if (some.length === 1 && plainLine(first)) return ended(put(all, from, to, wordsIn(first as Text, names)!, unseen));
  const { doc: rest, from: at } = same(from, to) ? { doc: all, from } : put(all, from, to, NONE, unseen);
  const i = find(rest.blocks, at.id);
  const block = rest.blocks[i];
  const words = isLine(block) ? wordsIn(block, names)! : undefined;
  const [head, tail] = words ? [part(words, 0, at.at), part(words, at.at)] : [NONE, NONE];
  const middle = !open && !!head.text.trim() && !!tail.text.trim();
  const a = head.text && isLine(first) && (open ? open[0] : middle && plainLine(first)) ? first : undefined;
  const z = tail.text && some.length > 1 && isLine(some.at(-1)) && (open ? open[1] : middle) ? (some.at(-1) as Text) : undefined;
  if (!a && !z) return ended(insert(rest, at, some));
  const { depth, quote } = block;
  const inside = rebased(some, 0, quote, depth);
  const [top, bottom] = [a && wordsIn(a, names)!, z && wordsIn(z, names)!];
  const lines: Block[] = [withWords(block as Text, joined(head, top ?? NONE), names), ...inside.slice(a ? 1 : 0)];
  const end = lines.at(-1)!;
  if (z) lines.splice(-1, 1, withWords(end as Text, joined(bottom!, tail), names));
  else if (tail.text.trim()) lines.push(withWords(newText({ depth, ...(quote && { quote }) }), tail, names));
  // What was before it is still there, or it was all of the line.
  const made = head.text.trim() || top ? lines : lines.slice(1);
  const ids = made.filter((b) => b.item).map(({ id }) => id);
  const now = settled(rest, splice(rest.blocks, i, 1, ...made), ids);
  return ended(z ? { doc: now, from: { id: end.id, at: bottom!.text.length } } : past(now, end));
}
/** A footnote for a place, with where its words go. */
export function footnote(doc: Doc, place: Place): Edit {
  const refs = doc.names.footnotes?.refs ?? {};
  let n = 1;
  while (`:${n}` in refs) n++;
  const note = String(n);
  const names = { ...doc.names, footnotes: { refs: { ...refs, [`:${n}`]: -1 } } };
  const block = doc.blocks[find(doc.blocks, place.id)];
  const thing = oneThing({ kind: "note", source: `[^${note}]`, says: note });
  const words = wordsAt(doc, place) ?? NONE;
  const now = joined(part(words, 0, place.at), thing, part(words, place.at));
  const made = blockWith({ ...doc, names }, block, now, place.cell);
  const line = newText({ note });
  return {
    doc: settled(doc, [...doc.blocks.map((b) => (b === block ? made : b)), line]),
    from: { id: line.id, at: 0 },
  };
}

/** What a line is once these are typed at its start. */
const SHORT: readonly [RegExp, Shape | "rule"][] = [
  [/^###\s$/, "h3"],
  [/^##\s$/, "h2"],
  [/^#\s$/, "h1"],
  [/^[-*+]\s$/, "bullet"],
  [/^1[.)]\s$/, "number"],
  [/^\[[ x]?\]\s$/, "todo"],
  [/^>\s$/, "quote"],
  [/^>>\s$/, "toggle"],
  [/^```$/, "code"],
  [/^---$/, "rule"],
];
/** `now`: what the block says with that in it, and `at`: the caret, right after it. */
export function shortcut(doc: Doc, { id, at }: Place, now: Words): Edit | undefined {
  const i = find(doc.blocks, id);
  const block = doc.blocks[i];
  if (block?.kind !== "text" || block.level || block.note !== undefined) return undefined;
  const [, to] = SHORT.find(([typed]) => typed.test(now.text.slice(0, at))) ?? [];
  if (!to || (block.item && !(to === "todo" && block.item.done === undefined))) return undefined;
  const rest = withWords(block, part(now, at), doc.names);
  const blocks = splice(doc.blocks, i, 1, rest);
  if (to === "rule") {
    if (part(now, at).text.trim()) return undefined;
    const rule = newRule({ depth: block.depth, ...(block.quote && { quote: block.quote }) });
    return { doc: settled(doc, splice(blocks, i, 1, rule, saying(rest, ""))), from: { id, at: 0 } };
  }
  // It's one thing to do, and not first a line without what was typed.
  const made = turn({ ...doc, blocks }, [id], to);
  return { doc: made, from: { id, at: 0 } };
}
export const newRule = (more: Partial<Block> = {}): Block =>
  ({ ...more, kind: "rule", id: newId(), depth: more.depth ?? 0, lines: linesOf("---") }) as Block;
