// The words of one line of a doc, as they're shown, with where each is in the Markdown. A change to them is written at its
// own place, and read again before it's kept: what's written is what's on the page, and the rest of the line stays as it
// was. No DOM and no React.

import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import { LOOK, options, reading } from "../../markdown-parser.js";
import { carried } from "../weave.js";

/** How words look. Two that say the same are the same object. */
export interface Mark {
  readonly t: "strong" | "em" | "s" | "code" | "link" | "u" | "mark" | "sup" | "sub" | "span";
  /** A color, by its name or as #rrggbb. */
  readonly c?: string;
  readonly href?: string;
  readonly title?: string;
  /** A link that's its own words, `<https://…>`. */
  readonly auto?: true;
}
const marks = new Map<string, Mark>();
export function markOf(mark: Mark): Mark {
  const { t, c, href, title, auto } = mark;
  const key = JSON.stringify(auto ? [t, "auto"] : [t, c, href, title]);
  if (!auto && marks.has(key)) return marks.get(key)!;
  const one = marks.get(key) ?? { t, ...(c && { c }), ...(href !== undefined && { href }), ...(title && { title }) };
  // Its address goes with its words.
  if (auto) return Object.assign(Object.create(null), { t, href, auto }) as Mark;
  marks.set(key, one);
  return one;
}
export const alike = (a: Mark, b: Mark): boolean => a === b || (!!a.auto && !!b.auto);
export const STRONG = markOf({ t: "strong" });
export const EM = markOf({ t: "em" });
export const STRUCK = markOf({ t: "s" });
export const CODE = markOf({ t: "code" });

/** Something among the words that's one sign to them: a date, a formula, a picture. `source`: as it's written. */
export interface Thing {
  readonly kind: "chip" | "math" | "image" | "note" | "check";
  readonly source: string;
  /** What it says: a chip's words, a formula's TeX, a picture's description, a footnote's name. */
  readonly says: string;
  readonly src?: string;
  readonly title?: string;
  readonly width?: string;
  readonly align?: string;
  /** What else is said of a picture beside those two, by an app of its own. */
  readonly more?: string;
  /** A picture's: as it's written without its width and side, and its description as that's written. */
  readonly bare?: string;
  readonly label?: string;
}
export const THING = "\ufffc";
// Nobody sees one of these: it isn't one of the words. It tells two formulas apart, or one and a number.
const APART = "\u200b";
export interface Words {
  /** A thing is a THING in it, and a line break a \n. */
  readonly text: string;
  /** For each letter of it, the outermost first. */
  readonly marks: readonly (readonly Mark[])[];
  readonly things: ReadonlyMap<number, Thing>;
}
interface Span {
  readonly mark: Mark;
  readonly open: readonly [from: number, to: number];
  close: readonly [from: number, to: number];
}
/** Words as they're written. */
export interface Written extends Words {
  readonly source: string;
  /** Where each letter is in it. */
  readonly from: readonly number[];
  readonly to: readonly number[];
  readonly spans: readonly Span[];
  /** Those that name a person, from a letter to another. */
  readonly people: readonly (readonly [number, number])[];
}
export const NONE: Words = { text: "", marks: [], things: new Map() };

/* ---------- read, with places ---------- */

// The same rules as the reader's, and each token says where it's from.
export const md = reading();
type At = Token & { from: number; to: number };
class Tracing extends (md.inline.State as typeof StateInline) {
  at = 0; // where what's being read starts
  fresh: At[] = []; // what was made of it
  began = 0;
  declare held: string;
  // Words that no rule took so far. Theirs is the place where the first of them was read.
  // @ts-expect-error It's a field of the class.
  get pending(): string {
    return this.held;
  }
  set pending(text: string) {
    if (text && !this.held) this.began = this.at;
    this.held = text;
  }
  override pushPending(): Token {
    const [from, token] = [this.began, super.pushPending() as At];
    return Object.assign(token, { from, to: from + token.content.length });
  }
  override push(type: string, tag: string, nesting: Parameters<StateInline["push"]>[2]): Token {
    const last = this.fresh.at(-1);
    const token = super.push(type, tag, nesting) as At;
    const before = this.tokens.at(-2) as At | undefined;
    token.from =
      nesting < 0
        ? this.pos
        : last
          ? last.from + last.content.length
          : // The spaces before a line break go with it.
            /break$/.test(type)
            ? (before?.to ?? 0)
            : this.at;
    this.fresh.push(token);
    return token;
  }
  next(): void {
    this.fresh.forEach((token, i) => (token.to = this.fresh[i + 1]?.from ?? this.pos));
    const [open, words, close] = this.fresh;
    if (open?.markup === "autolink" && close) {
      open.to = words.from = open.from + 1;
      words.to = close.from = this.pos - 1;
    }
    this.fresh = [];
    this.at = this.pos;
  }
}
md.inline.State = Tracing;
md.inline.ruler.before("text", "or_at", (state, silent) => {
  if (!silent) (state as Tracing).next();
  return false;
});
md.inline.ruler2.before("balance_pairs", "or_at", (state) => {
  (state as Tracing).next();
  return false;
});
// Those put words together that aren't written so.
md.inline.ruler2.disable("fragments_join");
md.core.ruler.disable(["text_join", "footnote_tail"]);

/** What a doc has that its lines name: where its links go, and its footnotes. */
export interface Names {
  references?: Record<string, unknown>;
  footnotes?: { refs?: Record<string, number> };
  /** A line of it ends where one does in the Markdown. Otherwise that's a space. */
  breaks?: boolean;
  /** Whether a line with nothing in it but this link is more than that, and has no words to type in (`DocWays.card`). */
  card?: (href: string, says: string) => boolean;
  /** A line of a table's cell that starts as an item does is one (`DocWays.lists`). */
  lists?: boolean;
}
/** What of it doesn't come from the doc, but from the app that shows it. */
export const given = ({ breaks, card, lists }: Names): Names => ({ ...(breaks && { breaks }), ...(card && { card }), ...(lists && { lists }) });
const env = ({ references, footnotes }: Names) => ({
  references,
  ...(footnotes?.refs && { footnotes: { refs: Object.fromEntries(Object.keys(footnotes.refs).map((k) => [k, -1])) } }),
});

const TAGS: Record<string, Mark["t"]> = { strong: "strong", em: "em", s: "s" };
// More marks in one another than this are edited as Markdown: nobody looks at that many, and each is a mark of every letter.
const DEEP = 40;
const HTML = /^<(\/?)(\w+)(?: data-c="([#\w]+)")?/;
/** Undefined where marks are across one another, which no editor could keep. */
export function wordsOf(source: string, tokens: readonly Token[], breaks = false): Written | undefined {
  let text = "";
  const [list, from, to]: [(readonly Mark[])[], number[], number[]] = [[], [], []];
  const things = new Map<number, Thing>();
  const spans: Span[] = [];
  const open: Span[] = [];
  const people: [number, number][] = [];
  const around: (readonly Mark[])[] = [];
  let now: readonly Mark[] = [];
  const add = (said: string, a: number, b: number, each = false) => {
    for (let i = 0; i < said.length; i++) {
      if (said[i] === APART) continue;
      text += said[i];
      list.push(now);
      from.push(each ? a + i : i ? b : a);
      to.push(each ? a + i + 1 : b);
    }
  };
  const begin = (mark: Mark, a: number, b: number) => {
    const span: Span = { mark, open: [a, b], close: [source.length, source.length] };
    spans.push(span);
    open.push(span);
    around.push(now);
    // One in the same one says nothing more.
    if (!now.includes(mark)) now = [...now, mark];
  };
  const end = (a: number, b: number) => {
    open.pop()!.close = [a, b];
    now = around.pop()!;
  };
  const thing = (kind: Thing["kind"], { from: a, to: b }: At, says: string, more: Partial<Thing> = {}) => {
    things.set(text.length, { kind, source: source.slice(a, b), says, ...more });
    add(THING, a, b);
  };
  const all = tokens as readonly At[];
  for (let i = 0; i < all.length; i++) {
    const token = all[i];
    const { type, content, markup, from: a, to: b } = token;
    if ((from.length && a < to.at(-1)!) || open.length > DEEP) return undefined;
    if (type === "text") add(content, a, b, true);
    else if (type === "text_special") add(content, a, b, content === markup);
    else if (type === "softbreak") add(breaks ? "\n" : " ", a, b);
    else if (type === "hardbreak") add("\n", a, b);
    else if (type === "code_inline") {
      // A space at each side of its words isn't one of them.
      const edge = markup.length + (b - a - 2 * markup.length === content.length ? 0 : 1);
      begin(CODE, a, a + edge);
      add(content, a + edge, b - edge, true);
      end(b - edge, b);
    } else if (/^(strong|em|s)_/.test(type)) {
      const two = type[1] === "t" ? 1 : 0; // the other of its signs is a token before it, or after
      if (token.nesting > 0) begin(markOf({ t: TAGS[token.tag] }), a - two, b);
      else if (open.at(-1)?.mark.t !== TAGS[token.tag]) return undefined;
      else end(a, b + two);
    } else if (type === "link_open") {
      const [href, title] = [token.attrGet("href") ?? "", token.attrGet("title") ?? undefined];
      begin(markOf({ t: "link", href, title, ...(markup === "autolink" && { auto: true }) }), a, b);
    } else if (type === "link_close") {
      if (open.at(-1)?.mark.t !== "link") return undefined;
      end(a, b);
    } else if (type === "html_inline") {
      const [, closes, tag, c] = LOOK.test(content) ? HTML.exec(content)! : [];
      if (!tag) add(content, a, b, true);
      else if (tag === "br") add("\n", a, b);
      else if (!closes) begin(markOf({ t: tag as Mark["t"], c }), a, b);
      else if (open.at(-1)?.mark.t === tag) end(a, b);
      else if (open.some(({ mark }) => mark.t === tag)) return undefined;
    } else if (type === "image") {
      const after = all[i + 1];
      const has = after?.type === "text" && after.from === b ? options(source.slice(b)) : undefined;
      if (has) token.to = b + has.all.length;
      const [src, title] = [token.attrGet("src") ?? "", token.attrGet("title") ?? undefined];
      thing("image", token, md.renderer.renderInlineAsText(token.children ?? [], md.options, {}), {
        src,
        title,
        width: has?.width,
        align: has?.align,
        more: has?.more,
        bare: source.slice(a, b),
        label: content,
      });
      if (!has) continue;
      // The words after it start past those.
      const rest = after.content.slice(has.all.length);
      add(rest, token.to, after.to, true);
      i++;
    } else if (type === "or_person") {
      people.push([text.length, text.length + content.length]);
      add(content, a, b, true);
    } else if (type === "or_chip" || type === "or_math" || type === "or_check")
      thing(type.slice(3) as Thing["kind"], token, content);
    else if (type === "footnote_ref") thing("note", token, (token.meta as { label?: string }).label ?? "");
    else return undefined;
  }
  return { source, text, marks: list, things, from, to, spans, people };
}
const says = new WeakMap<Names, string>();
function sayingOf(names: Names): string {
  if (!says.has(names)) {
    const { references = {}, footnotes, breaks } = names;
    const links = Object.entries(references).map(([name, to]) => [name, to]);
    says.set(names, JSON.stringify([links, Object.keys(footnotes?.refs ?? {}), breaks]));
  }
  return says.get(names)!;
}
const known = { names: "", words: new Map<string, Written | undefined>() };
/** The words of a line, or undefined where they can only be edited as Markdown. */
export function inlineOf(source: string, names: Names): Written | undefined {
  const as = sayingOf(names);
  if (known.names !== as || known.words.size > 9999) Object.assign(known, { names: as, words: new Map() });
  if (!known.words.has(source))
    known.words.set(source, wordsOf(source, md.parseInline(source, env(names))[0]?.children ?? [], names.breaks));
  return known.words.get(source);
}

/* ---------- parts of words ---------- */

export const plain = (text: string, how: readonly Mark[] = []): Words => ({
  text,
  marks: Array.from({ length: text.length }, () => how),
  things: new Map(),
});
export const oneThing = (thing: Thing, how: readonly Mark[] = []): Words => ({
  text: THING,
  marks: [how],
  things: new Map([[0, thing]]),
});
export function part(words: Words, from: number, to = words.text.length): Words {
  const things = new Map<number, Thing>();
  for (const [i, thing] of words.things) if (i >= from && i < to) things.set(i - from, thing);
  return { text: words.text.slice(from, to), marks: words.marks.slice(from, to), things };
}
export function joined(...all: readonly Words[]): Words {
  let text = "";
  const list: (readonly Mark[])[] = [];
  const things = new Map<number, Thing>();
  for (const words of all) {
    for (const [i, thing] of words.things) things.set(text.length + i, thing);
    text += words.text;
    for (const how of words.marks) list.push(how);
  }
  return { text, marks: list, things };
}
export const has = (how: readonly Mark[], mark: Mark): boolean => how.some((m) => alike(m, mark));
/** Each letter from one to another with what `change` makes of its marks. */
export function marked(
  words: Words,
  from: number,
  to: number,
  change: (how: readonly Mark[], i: number) => readonly Mark[],
): Words {
  return { ...words, marks: words.marks.map((how, i) => (i >= from && i < to ? change(how, i) : how)) };
}

/* ---------- the same words ---------- */

// Those that Markdown has no way to put on a space at their edge.
const hugs = ({ t }: Mark): boolean => t === "strong" || t === "em" || t === "s";
const sameMarks = (a: readonly Mark[], b: readonly Mark[]): boolean =>
  a === b || (a.length === b.length && a.every((mark) => has(b, mark)));
const looks = (how: readonly Mark[], space: boolean) => (space ? how.filter((m) => !hugs(m)) : how);
export function sameAt(a: Words, i: number, b: Words, j: number): boolean {
  if (a.text[i] !== b.text[j]) return false;
  const space = /\s/.test(a.text[i]);
  if (!sameMarks(looks(a.marks[i], space), looks(b.marks[j], space))) return false;
  return a.things.get(i)?.source === b.things.get(j)?.source;
}
// The letters that count: not the spaces at either end of a line, nor a second one after another, nor a line break with no
// words before it or after it. Any other kind of space is a letter, to Markdown and to HTML.
function counted({ text }: Words): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; ) {
    const some: number[] = [];
    for (; i < text.length && /[ \t\n\u200b]/.test(text[i]); i++) if (text[i] !== APART) some.push(i);
    if (i === text.length) break;
    const breaks = some.filter((k) => text[k] === "\n");
    if (out.length) for (const k of breaks.length ? breaks : some.slice(0, 1)) out.push(k);
    out.push(i++);
  }
  return out;
}
/** Whether two say the same, as a reader shows them. */
export function sameWords(a: Words, b: Words): boolean {
  const [x, y] = [counted(a), counted(b)];
  return x.length === y.length && x.every((i, k) => sameAt(a, i, b, y[k]) || spaced(a, i, b, y[k]));
}
const spaced = (a: Words, i: number, b: Words, j: number) =>
  /[ \t]/.test(a.text[i]) && /[ \t]/.test(b.text[j]) && sameMarks(looks(a.marks[i], true), looks(b.marks[j], true));
/** Where a place in some words is in others that say the same, or nearly. */
export function placeIn(from: Words, at: number, to: Words): number {
  let j = 0;
  for (let i = 0; i < at && j < to.text.length; i++) {
    if (from.text[i] === APART) continue;
    while (to.text[j] === APART) j++;
    if (from.text[i] === to.text[j]) j++;
    else if (/\s/.test(from.text[i])) continue;
    else if (/\s/.test(to.text[j])) {
      while (j < to.text.length && /\s/.test(to.text[j]) && to.text[j] !== from.text[i]) j++;
      j++;
    } else j++;
  }
  return Math.min(j, to.text.length);
}
/** Where a place in some words is once those are others: what's before it and after it stays so. */
export function placeAfter(was: Words, at: number, now: Words): number {
  if (was.text === now.text) return at;
  const change = between(was, now);
  if (at <= change.from) return at;
  return at > change.was ? at + change.now - change.was : carried(was.text, now.text, at);
}

/* ---------- written ---------- */

type Open = { mark: Mark; open: string; close: string };
interface How {
  em: string; // the sign for what's in italics
  safe: boolean; // every sign that could mean something is escaped
  guard?: boolean; // and what starts a line, where it could start something else than words
  br: string;
}
function* ways(br: string): Generator<How> {
  for (const safe of [false, true])
    for (const guard of [false, true]) for (const em of ["*", "_"]) yield { em, safe, guard, br };
}
const ORDER: Mark["t"][] = ["link", "span", "mark", "u", "sup", "sub", "strong", "em", "s", "code"];
export function hrefOf(href: string): string {
  if (/^<|[\s<>]/.test(href)) return `<${href.replace(/[<>\n]/g, encodeURIComponent)}>`;
  let deep = 0;
  for (const c of href) {
    if (c === "(") deep++;
    if (c === ")" && --deep < 0) break;
  }
  return deep ? href.replace(/[()]/g, (c) => `\\${c}`) : href;
}
function signs(mark: Mark, { em }: How, code: string): [string, string] {
  switch (mark.t) {
    case "strong":
      return ["**", "**"];
    case "em":
      return [em, em];
    case "s":
      return ["~~", "~~"];
    case "code": {
      const runs = [...code.matchAll(/`+/g)].map(([run]) => run.length);
      let n = 1;
      while (runs.includes(n)) n++;
      const [sign, edge] = ["`".repeat(n), /^`|`$|^ .* $/.test(code) && code.trim() ? " " : ""];
      return [sign + edge, edge + sign];
    }
    case "link":
      return mark.auto
        ? ["<", ">"]
        : ["[", `](${hrefOf(mark.href ?? "")}${mark.title ? ` "${mark.title.replace(/["\\]/g, "\\$&")}"` : ""})`];
    default:
      return [`<${mark.t}${mark.c ? ` data-c="${mark.c}"` : ""}>`, `</${mark.t}>`];
  }
}
// A heading may end with the sign that it starts with.
export const escaped = (text: string): string =>
  text.replace(/[\\`*_~[\]<&${]|[!^](?=\[|$)/g, "\\$&").replace(/(^|\s)(?=#+\s*$)/, "$1\\");
/** A picture with something else said of it. The rest stays as it's written. */
export function pictureOf(was: Omit<Thing, "source">, now: Partial<Thing> = {}): Thing {
  const { says, src = "", title, width, align, more: own } = { ...was, ...now };
  let { label } = was;
  if (label === undefined || says !== was.says) {
    label = says.replace(/[\\[\]]/g, "\\$&");
    if (inlineOf(`![${label}](x)`, {})?.things.get(0)?.says !== says) label = escaped(says);
  }
  const same = label === was.label && src === was.src && title === was.title;
  const said = title ? ` "${title.replace(/["\\]/g, "\\$&")}"` : "";
  const bare = (same && was.bare) || `![${label}](${hrefOf(src)}${said})`;
  const more = [width && `width=${width}`, align && `align=${align}`, own].filter(Boolean).join(" ");
  return { kind: "image", says, src, title, width, align, more: own, bare, label, source: bare + (more && `{${more}}`) };
}
// What would make another block of a line that starts with it.
const guarded = (line: string): string =>
  line.replace(/^([ \t]*)(?:(\d{1,9})(?=[.)](?:\s|$))|(?=[-+*_>#=|<{[`~]))/, "$1$2\\");
const clash = (a: string, b: string): boolean => (/\$$/.test(a) && /^[\d$]/.test(b)) || (/\d$/.test(a) && b[0] === "$");

// What's written for `words`, in between a place where `start` are open and one where `end` are. `first`: it starts a line.
function write(words: Words, start: readonly Open[], end: readonly Open[], how: How, first: boolean): string {
  let out = "";
  const on = [...start];
  const goTo = (want: readonly Open[]) => {
    let keep = 0;
    const wanted = ({ mark }: Open) => want.some((w) => alike(w.mark, mark));
    // Nothing starts within code.
    const more = want.some((w) => !on.some(({ mark }) => alike(mark, w.mark)));
    while (keep < on.length && wanted(on[keep]) && !(more && on[keep].mark === CODE)) keep++;
    while (on.length > keep) out += on.pop()!.close;
    for (const w of want) {
      if (on.some(({ mark }) => alike(mark, w.mark))) continue;
      out += w.open;
      on.push(w);
    }
  };
  const { text, things } = words;
  const n = text.length;
  // A space at the edge of bold words isn't bold.
  const list = words.marks.map((all) => [...all].sort((a, b) => ORDER.indexOf(a.t) - ORDER.indexOf(b.t)));
  const base = (i: number, m: Mark): boolean => (i < 0 ? start : end).some(({ mark }) => alike(mark, m));
  for (let i = 0; i < n; i++) {
    if (!/\s/.test(text[i])) continue;
    let last = i;
    while (last + 1 < n && /\s/.test(text[last + 1])) last++;
    for (let k = i; k <= last; k++)
      list[k] = list[k].filter(
        (m) =>
          !hugs(m) ||
          ((i ? has(list[i - 1], m) : base(-1, m)) && (last + 1 < n ? has(list[last + 1], m) : base(n, m))),
      );
    i = last;
  }
  for (let i = 0; i < n; ) {
    let to = i + 1;
    while (to < n && !things.has(i) && !things.has(to) && sameMarks(list[i], list[to])) to++;
    const [said, thing] = [text.slice(i, to), things.get(i)];
    const inCode = list[i].includes(CODE);
    // All of the code that's to be between the same signs.
    let code = said;
    if (inCode) for (let k = to; k < n && list[k].includes(CODE); k++) code += text[k];
    goTo(
      list[i].map((mark) => {
        const there = [...start, ...end].find((o) => alike(o.mark, mark));
        if (there) return there;
        const [open, close] = signs(mark, how, code);
        return { mark, open, close };
      }),
    );
    if (thing) out += (clash(out, thing.source) ? APART : "") + thing.source;
    else if (inCode) out += said.replace(/\n/g, " ");
    else {
      const starts = out ? /\n[ \t]*$/.test(out) : first;
      // An item in a cell may be further in than the one before it.
      const lines = (how.safe ? escaped(said) : said).split(how.br === "<br>" ? /[ \t]*\n(?:[ \t]*(?![ \t]|(?:[-*+]|\d+[.)])[ \t]))?/ : /[ \t]*\n[ \t]*/);
      if (how.safe && /[^\\]\]$/.test(out) && lines[0][0] === "(") lines[0] = "\\" + lines[0];
      if (things.has(i - 1) && clash(out, lines[0])) out += APART;
      out += lines.map((line, k) => (how.guard && (k || starts) ? guarded(line) : line)).join(how.br);
    }
    i = to;
  }
  // As it goes on from here.
  let keep = 0;
  while (keep < on.length && keep < end.length && on[keep].close === end[keep].close) keep++;
  while (on.length > keep) out += on.pop()!.close;
  for (const w of end.slice(keep)) out += w.open;
  return out;
}

/** What a line may be: words that say what these do, or undefined when it's something else. */
export interface Reads {
  (source: string): Written | undefined;
  /** As in `Names`. */
  readonly breaks?: boolean;
}
export const readsBy = (names: Names, reads: (source: string) => Written | undefined): Reads => Object.assign(reads, { breaks: names.breaks });
// How a line break is written. `one`: in a line that can't have two.
const breakIn = (reads: Reads, one: boolean): string => (one ? "<br>" : reads.breaks ? "\n" : "  \n");
// The places between two letters, or at an end, where something could go: in a mark, and past it.
function cuts(was: Written, i: number): { at: number; open: Span[] }[] {
  const [a, b] = [i ? was.to[i - 1] : 0, i < was.text.length ? was.from[i] : was.source.length];
  const places = new Set([a]);
  for (const { open, close } of was.spans)
    for (const [from, to] of [open, close]) if (from >= a && to <= b && to > from) places.add(to);
  const all = [...places].sort((x, y) => x - y);
  // Of a great many, those next to the letters.
  return (all.length > 12 ? [...all.slice(0, 6), ...all.slice(-6)] : all)
    .map((at) => ({ at, open: was.spans.filter(({ open, close }) => open[1] <= at && at <= close[0]) }));
}
const asOpen =
  ({ source }: Written) =>
  ({ mark, open, close }: Span): Open => ({ mark, open: source.slice(...open), close: source.slice(...close) });

/** What's other in `now`: from a letter to one before the end, in the one and in the other. `at`: the caret, after that. */
export function between(was: Words, now: Words, at?: number): { from: number; was: number; now: number } {
  const most = Math.min(was.text.length, now.text.length);
  let from = 0;
  while (from < most && sameAt(was, from, now, from)) from++;
  let end = 0;
  while (end < most - from && sameAt(was, was.text.length - 1 - end, now, now.text.length - 1 - end)) end++;
  // Not in the middle of a letter that takes two.
  const half = (words: Words, i: number) => /[\udc00-\udfff]/.test(words.text[i] ?? "") && i > 0;
  while (from && (half(was, from) || half(now, from))) from--;
  while (end && (half(was, was.text.length - end) || half(now, now.text.length - end))) end--;
  // Of "the the" the letters don't tell which were put in. They end where the caret is.
  const n = now.text.length - was.text.length;
  if (at !== undefined && n > 0 && from + end === was.text.length && at >= n && at - n < from) {
    let same = at - n;
    while (same < from && sameAt(was, same, now, same + n)) same++;
    if (same === from) return { from: at - n, was: at - n, now: at };
  }
  return { from, was: was.text.length - end, now: now.text.length - end };
}

// A line with nothing in it would end them. Between two breaks it's a row with nothing in it.
const tidy = (source: string, { breaks }: Reads): string =>
  source
    .replace(/^(?:[ \t]*\n)+|(?:\n[ \t]*)+$/g, "")
    .replace(/\n[ \t]*(?=\n)/g, (_, at: number, all: string) => (breaks || /(?: {2}|\\)$/.test(all.slice(Math.max(0, at - 2), at)) ? "\n\\" : ""))
    .replace(/^[ \t]+/, "")
    .replace(/(^|[^ \t])[ \t]+$/, "$1");

/** What was written with every sign escaped, without the escapes it doesn't need. A tag's stays: elsewhere it's HTML. */
function lighter(said: string, attempt: (said: string) => Written | undefined): Written | undefined {
  let best: Written | undefined;
  let i = said.indexOf("\\");
  for (let n = 0; i >= 0 && n < 60; n++) {
    const less = said.slice(0, i) + said.slice(i + 1);
    const found = /^<[a-z/!]/i.test(less.slice(i)) ? undefined : attempt(less);
    if (found) [best, said] = [found, less];
    i = said.indexOf("\\", i + (found ? 1 : 2));
  }
  return best;
}

/**
 * The line that says `now`, where `was` is what's written: the first of the ways to write it that reads as that. `one`: it's
 * a line only, as in a heading or a table.
 */
export function rewritten(was: Written, now: Words, reads: Reads, one = false): Written | undefined {
  const br = breakIn(reads, one);
  const change = between(was, now);
  const middle = part(now, change.from, change.now);
  const tried = new Set<string>();
  const attempt = (source: string): Written | undefined => {
    if (tried.has(source)) return undefined;
    tried.add(source);
    const words = reads(source);
    return words && sameWords(words, now) ? words : undefined;
  };
  // Only its own place, by the fewest signs. Where that's all the same, a mark that has no words any more goes too.
  const open = asOpen(was);
  const places: { from: number; to: number; start: Open[]; end: Open[]; cost: number }[] = [];
  for (const a of cuts(was, change.from))
    for (const b of cuts(was, change.was)) {
      if (b.at < a.at) continue;
      const [start, end] = [a.open.map(open), b.open.map(open)];
      const cost = write(middle, start, end, { em: "*", safe: false, br }, false).length;
      places.push({ from: a.at, to: b.at, start, end, cost });
    }
  places.sort((x, y) => x.cost - y.cost || y.to - y.from - (x.to - x.from));
  for (const how of ways(br))
    for (const { from, to, start, end } of places.slice(0, 8)) {
      const [before, after] = [was.source.slice(0, from), was.source.slice(to)];
      const line = before.lastIndexOf("\n") + 1;
      const put = (said: string): Written | undefined => {
        let source = before + said + after;
        // What starts its line may be a letter from before, or the one after.
        const at = (before.slice(line) + said).trim() && !before.slice(line).trim() ? -1 : source.slice(line).search(/\S/) + line;
        const letter = at < 0 ? -1 : was.from.indexOf(at < from ? at : at - said.length - from + to);
        if (how.guard && letter >= 0 && !was.things.has(letter) && source[at] === was.text[letter])
          source = source.slice(0, line) + guarded(source.slice(line));
        return attempt(tidy(source, reads));
      };
      const said = write(middle, start, end, how, !before.slice(line).trim());
      const found = put(said);
      if (found) return (how.safe && lighter(said, put)) || found;
    }
  return fresh(now, reads, one, attempt);
}
/** A line that says `now`, with nothing there before it. */
export function fresh(
  now: Words,
  reads: Reads,
  one = false,
  attempt = (source: string): Written | undefined => {
    const words = reads(source);
    return words && sameWords(words, now) ? words : undefined;
  },
): Written | undefined {
  const br = breakIn(reads, one);
  const all = (words: Words, how: How) => tidy(write(words, [], [], how, true), reads);
  for (const how of ways(br)) {
    const said = all(now, how);
    const found = attempt(said);
    if (found) return (how.safe && lighter(said, attempt)) || found;
  }
  // Bold that ends at a sign with a letter right after it isn't bold in Markdown: that sign stays out of it. And at the
  // least the words are what they are.
  const sign = /[^\p{L}\p{N}\s]/u;
  const inner = (words: Words): Words => {
    const list = [...words.marks];
    for (const mark of [STRONG, EM, STRUCK])
      for (const step of [1, -1])
        for (let i = step > 0 ? 0 : list.length - 1; i >= 0 && i < list.length; i += step)
          if (has(list[i], mark) && !has(list[i - step] ?? [], mark) && sign.test(words.text[i]))
            list[i] = list[i].filter((m) => m !== mark);
    return { ...words, marks: list };
  };
  // A box is one at the start of a line, with a space after it, and three letters anywhere else.
  const boxed = (words: Words): Words => {
    const out: Words[] = [];
    let from = 0;
    for (const [i, { kind, source }] of words.things) {
      if (kind !== "check") continue;
      const starts = /(?:^|\n)[ \t]*$/.test(words.text.slice(0, i));
      out.push(part(words, from, i), starts ? part(words, i, i + 1) : plain(source, words.marks[i]));
      if (starts && /\S/.test(words.text[i + 1] ?? "")) out.push(plain(" "));
      from = i + 1;
    }
    return joined(...out, part(words, from));
  };
  const each = (change: (m: Mark) => Mark[], words = now): Words =>
    marked(words, 0, words.text.length, (how) => how.flatMap(change));
  // An address that's its own words can't have some of them bold.
  const named = each((m) => [m.auto ? markOf({ t: "link", href: m.href }) : m]);
  const some = [boxed(now), named, inner(named), each((m) => (hugs(m) ? [] : [m])), each(() => []), each(() => [], boxed(now))];
  for (const words of some)
    for (const how of ways(br)) {
      const found = reads(all(words, how));
      if (found && sameWords(found, words)) return found;
    }
  return undefined;
}

/**
 * What was typed is Markdown when its last sign ends something: `**so**`, `[[2027-01-15]]`, `[this](https://…)`. `was` has it
 * as the signs that they are, and `at` is where the caret is among them. -> the words with that in them, and where the caret
 * is then.
 */
export function typed(was: Words, at: number, reads: Reads): { words: Words; at: number } | undefined {
  // In code a sign is a sign.
  if (!at || has(was.marks[at - 1], CODE) || /[\s\p{L}\p{N}]/u.test(was.text[at - 1])) return undefined;
  const line = was.text.lastIndexOf("\n", at - 1) + 1;
  // From the nearest that could have started it.
  const from = [...was.text.slice(line, at).matchAll(/\*\*|__|~~|[*_`$[<]|!\[/g)].reverse();
  for (const { 0: sign, index } of from) {
    const a = line + index;
    // Not where it's a part of a word: the 2 in 3*2*.
    if (/^[*_~$]/.test(sign) && /[\p{L}\p{N}]/u.test(was.text[a - 1] ?? "")) continue;
    for (let i = a; i < at; i++) if (was.things.has(i) || has(was.marks[i], CODE)) return undefined;
    const source = was.text.slice(a, at);
    const got = reads(source);
    if (!got?.text.trim() || got.text === source) continue;
    const whole =
      (got.things.size === 1 && got.text === THING) ||
      got.spans.some(({ open, close }) => !open[0] && close[1] === source.length && close[1] > close[0]);
    if (!whole) continue;
    const made = marked(got, 0, got.text.length, (own) => [...was.marks[a], ...own.filter((m) => !has(was.marks[a], m))]);
    return { words: joined(part(was, 0, a), made, part(was, at)), at: a + made.text.length };
  }
  return undefined;
}
