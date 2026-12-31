// A JSON file with some of it changed, and the rest as it was written: an element that's moved on a whiteboard is one line in
// its rows.json, and a cell one line in a sheet's, whoever wrote that and however it's laid out. What's put back is where it
// was, as it was written.

import { isObj, own, same } from "./rows.js";

// A value in the file: how it's written now and what that says. `written` and `was`: the same as the file had it, or "" for
// one that wasn't in it. `before`: the space before it, which the first of its object or list hasn't got here. `after`: any
// that's before the comma after it.
interface Part {
  before?: string;
  after?: string;
  text: string | Pieces | List;
  has: unknown;
  written: string;
  was: unknown;
}
interface Member extends Part {
  name: string;
  colon: string;
  gone?: boolean;
}
// An object's text in pieces: { and what's before it, the space before its first member and before another, its members, and
// } with what's round it. A list's are the same, with what it had once (`lost`) by its name.
interface Around {
  open: string;
  first: string;
  next: string;
  close: string;
}
interface Pieces extends Around {
  members: Map<string, Member>;
}
interface List extends Around {
  items: Part[];
  lost: Map<string, Part>;
}
// How a file is laid out: the space after a colon and a comma, inside the brackets of a one-line { }, and one step in.
// `lines`: it has line breaks at all; `wide`: and whole objects on a line.
interface Style {
  after: string;
  inside: string;
  step: string;
  lines: boolean;
  wide: boolean;
}
/** What a thing in a list goes by, wherever it is there. */
export type NameOf = (thing: unknown) => string | undefined;
export const byId: NameOf = (thing) => (isObj(thing) && typeof thing.id === "string" ? thing.id : undefined);

const spaceEnd = (text: string, at: number): number => {
  while (/\s/.test(text[at] || "")) at++;
  return at;
};
function stringEnd(text: string, at: number): number {
  for (let end = text.indexOf('"', at + 1); ; end = text.indexOf('"', end + 1)) {
    let slashes = 0;
    while (text[end - 1 - slashes] === "\\") slashes++;
    if (slashes % 2 === 0) return end + 1;
  }
}
function valueEnd(text: string, at: number): number {
  if (text[at] === '"') return stringEnd(text, at);
  let deep = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i];
    if (c === '"') i = stringEnd(text, i) - 1;
    else if (c === "{" || c === "[") deep++;
    // A number or a word ends before what isn't its own.
    else if (!deep && /[\s,}\]]/.test(c)) return i;
    else if ((c === "}" || c === "]") && !--deep) return i + 1;
  }
  return text.length;
}
// The space before what's first, and before another, by what's there.
function spaces(all: Iterable<Part>, otherwise: string, s: Style): Pick<Around, "first" | "next"> {
  const [one, two] = all;
  const first = one?.before ?? otherwise;
  const next = two?.before ?? (first.includes("\n") ? first : s.after);
  if (one) delete one.before;
  return { first, next };
}
const partOf = (before: string, text: string, has: unknown): Part => ({ before, text, has, written: text, was: has });
// `text` is an object's JSON, and `has` what it says.
function piecesOf(text: string, has: Record<string, unknown>, s: Style): Pieces {
  let at = text.indexOf("{") + 1;
  const open = text.slice(0, at);
  const members: Pieces["members"] = new Map();
  for (let from = at; ; from = at) {
    const name = spaceEnd(text, at);
    if (text[name] === "}") return { open, ...spaces(members.values(), s.inside, s), members, close: text.slice(from) };
    const colon = stringEnd(text, name);
    const at0 = spaceEnd(text, spaceEnd(text, colon) + 1);
    const end = valueEnd(text, at0);
    const key: string = JSON.parse(text.slice(name, colon));
    // Said twice, the last one counts.
    members.delete(key);
    members.set(key, {
      ...partOf(text.slice(from, name), text.slice(at0, end), has[key]),
      name: text.slice(name, colon),
      colon: text.slice(colon, at0),
    });
    at = commaAfter(text, end, members.get(key)!);
  }
}
function listOf(text: string, has: readonly unknown[], s: Style): List {
  let at = text.indexOf("[") + 1;
  const open = text.slice(0, at);
  const items: Part[] = [];
  for (let from = at; ; from = at) {
    const start = spaceEnd(text, at);
    if (text[start] === "]") return { open, ...spaces(items, "", s), items, lost: new Map(), close: text.slice(from) };
    const end = valueEnd(text, start);
    items.push(partOf(text.slice(from, start), text.slice(start, end), has[items.length]));
    at = commaAfter(text, end, items.at(-1)!);
  }
}
// -> where the next one starts, after the comma: where there's none, this is the last.
function commaAfter(text: string, end: number, part: Part): number {
  const comma = spaceEnd(text, end);
  if (text[comma] !== ",") return end;
  if (comma > end) part.after = text.slice(end, comma);
  return comma + 1;
}
const textOf = ({ text }: Part): string =>
  typeof text === "string" ? text : "items" in text ? listed(text) : joined(text);
function around<P extends Part>(p: Around, all: readonly P[], say: (one: P) => string): string {
  if (!all.length) return p.open + p.close.trimStart();
  const said = all.map(
    (one, i) => (i ? (one.before ?? p.next) : p.first) + say(one) + (i < all.length - 1 ? (one.after ?? "") : ""),
  );
  return p.open + said.join(",") + p.close;
}
const joined = (p: Pieces): string =>
  around(
    p,
    [...p.members.values()].filter((m) => !m.gone),
    (m) => m.name + m.colon + textOf(m),
  );
const listed = (l: List): string => around(l, l.items, textOf);

function styleOf(whole: string): Style {
  const text = whole.slice(0, 100_000);
  return {
    after: /":[^\s]/.test(text) && !/": /.test(text) ? "" : " ",
    inside: /\{"/.test(text) && !/\{ "/.test(text) ? "" : " ",
    step: /\n([ \t]+)"/.exec(text)?.[1] ?? "  ",
    lines: text.includes("\n") || text.length < 5,
    wide: /\{[^\n{}"]*"[^\n{}]*\}/.test(text),
  };
}
const membersOf = (value: Record<string, unknown>) => Object.entries(value).filter(([, v]) => v !== undefined);
function lineOf(value: unknown, s: Style): string {
  const comma = `,${s.after}`;
  if (Array.isArray(value)) return `[${value.map((v) => lineOf(v, s)).join(comma)}]`;
  if (!isObj(value)) return JSON.stringify(value) ?? "null";
  const all = membersOf(value);
  if (!all.length) return "{}";
  return `{${s.inside}${all.map(([k, v]) => `${JSON.stringify(k)}:${s.after}${lineOf(v, s)}`).join(comma)}${s.inside}}`;
}
const LINE = 110;
const onLines = (all: readonly string[], [open, close]: string, indent: string, s: Style): string =>
  all.length ? `${open}\n${indent}${s.step}${all.join(`,\n${indent}${s.step}`)}\n${indent}${close}` : open + close;
// Each thing on a line of its own, but for what the file has on one line too.
function linesOf(value: unknown, indent: string, s: Style): string {
  if (!Array.isArray(value) && !isObj(value)) return lineOf(value, s);
  const several = Array.isArray(value) && value.length > 1 && value.some(isObj);
  const line = s.wide && !several ? lineOf(value, s) : "";
  if (line && indent.length + line.length <= LINE) return line;
  const inner = indent + s.step;
  if (Array.isArray(value))
    return onLines(
      value.map((v) => linesOf(v, inner, s)),
      "[]",
      indent,
      s,
    );
  const all = membersOf(value).map(([k, v]) => `${JSON.stringify(k)}: ${linesOf(v, inner, s)}`);
  return onLines(all, "{}", indent, s);
}
// As `like` is, which it's beside or in the place of. `before`: the space before it, which says how far in it is.
function printed(value: unknown, like: string, before: string, s: Style): string {
  const indent = /[^\n]*$/.exec(before)![0];
  // A list with a line for each has one for each still.
  if (Array.isArray(value) && like[0] === "[" && like.split("\n").length > JSON.parse(like).length + 1)
    return onLines(value.map((v) => linesOf(v, indent + s.step, s)), "[]", indent, s);
  if (like.includes("\n")) return linesOf(value, indent, s);
  // With nothing to go by, each row gets a line.
  if (!like && s.lines && Array.isArray(value) && value.length && value.every(isObj))
    return onLines(
      value.map((v) => lineOf(v, s)),
      "[]",
      indent,
      s,
    );
  return lineOf(value, s);
}
// One that wasn't there, beside another.
function fresh(value: unknown, beside: Part | undefined, before: string, s: Style): Part {
  const like = beside ? textOf(beside) : "";
  const style = like.includes('":') ? { ...s, ...styleOf(like), step: s.step, lines: s.lines, wide: s.wide } : s;
  return { text: printed(value, like, before, style), has: value, written: "", was: undefined };
}

// Whether a list is written as it was but for what's changed in it, thing by thing. A long one is when most of it is as it
// was: the points of a line that's drawn are all others once that's moved.
const LONG = 500;
function kept(had: readonly unknown[], now: readonly unknown[]): boolean {
  if (!had.length || !now.length) return false;
  if (Math.max(had.length, now.length) <= LONG || (had.some(isObj) && now.some(isObj))) return true;
  const some = [...Array(50).keys()].map((i) => Math.floor((i * had.length) / 50));
  return some.filter((i) => same(had[i], now[i]) || same(had[i], now[i + now.length - had.length])).length > 25;
}
// -> whether it's another one now.
function change(part: Part, value: unknown, before: string, s: Style, nameOf: NameOf): boolean {
  const had = part.has;
  part.has = value;
  if (same(had, value)) return false;
  if (part.written && same(part.was, value)) part.text = part.written;
  else if (isObj(had) && isObj(value)) {
    const p = typeof part.text === "string" ? piecesOf(part.text, had, s) : (part.text as Pieces);
    for (const key of new Set([...Object.keys(had), ...Object.keys(value)])) put(p, key, own(value, key), s, nameOf);
    part.text = p;
  } else if (Array.isArray(had) && Array.isArray(value) && kept(had, value)) {
    const l = typeof part.text === "string" ? listOf(part.text, had, s) : (part.text as List);
    relist(l, value, s, nameOf);
    part.text = l;
  } else part.text = printed(value, textOf(part), before, s);
  return true;
}
// -> whether that changed anything.
function put(p: Pieces, key: string, value: unknown, s: Style, nameOf: NameOf): boolean {
  const m = p.members.get(key);
  if (value === undefined) {
    if (!m || m.gone) return false;
    return (m.gone = true);
  }
  if (!m) {
    const beside = [...p.members.values()].filter((x) => !x.gone).at(-1);
    const part = fresh(value, beside, p.next, s);
    p.members.set(key, { ...part, name: JSON.stringify(key), colon: beside?.colon ?? `:${s.after}` });
    return true;
  }
  const back = !!m.gone;
  delete m.gone;
  return change(m, value, m.before ?? p.first, s, nameOf) || back;
}
function relist(l: List, now: readonly unknown[], s: Style, nameOf: NameOf): void {
  const had = l.items;
  const most = Math.min(had.length, now.length);
  let start = 0;
  while (start < most && same(had[start].has, now[start])) start++;
  let end = 0;
  while (end < most - start && same(had[had.length - 1 - end].has, now[now.length - 1 - end])) end++;
  const out: (Part | undefined)[] = now.map((_, i) =>
    i < start ? had[i] : i >= now.length - end ? had[i - now.length + had.length] : undefined,
  );
  const left = new Set(had.slice(start, had.length - end));
  const open = () => out.flatMap((part, i) => (part ? [] : [i]));
  const fill = (find: (value: unknown) => Part | undefined) => {
    for (const i of open()) {
      const part = find(now[i]);
      if (part && left.delete(part)) out[i] = part;
    }
  };
  // By its name; as it is, for one that has none; and then each in the place of the next that hasn't either.
  const names = new Map([...left].map((part) => [nameOf(part.has), part]));
  names.delete(undefined);
  fill((value) => names.get(nameOf(value)));
  const plain = [...left].filter((part) => nameOf(part.has) === undefined);
  const texts = new Map(plain.map((part) => [JSON.stringify(part.has), part]));
  if (plain.length) fill((value) => (nameOf(value) === undefined ? texts.get(JSON.stringify(value)) : undefined));
  const rest = plain.filter((part) => left.has(part)).values();
  if (plain.length) fill((value) => (nameOf(value) === undefined ? rest.next().value : undefined));
  // One that was there once is written as it was.
  const lost = (thing: unknown) => nameOf(thing) ?? JSON.stringify(thing);
  for (const i of open()) out[i] = l.lost.get(lost(now[i]));
  for (const part of left) l.lost.set(lost(part.has), part);
  l.items = out.map((part, i) => {
    if (!part) return fresh(now[i], out[i - 1] ?? had[0], l.next, s);
    l.lost.delete(lost(part.has));
    change(part, now[i], part.before ?? l.first, s, nameOf);
    return part;
  });
}

export class JsonFile {
  #text: string | null; // null once something in it changed
  #pieces: Pieces;
  #style: Style;
  #nameOf: NameOf;
  /** `has`: what `text` says, where that's known. `nameOf`: what the things in its lists go by. */
  constructor(text: string, has: Record<string, unknown> = JSON.parse(text), nameOf = byId) {
    this.#text = text;
    this.#style = styleOf(text);
    this.#nameOf = nameOf;
    this.#pieces = piecesOf(text, has, this.#style);
    // What's in an empty file gets a line each.
    if (!this.#pieces.members.size) Object.assign(this.#pieces, { first: "\n  ", next: "\n  ", close: "\n}\n" });
  }
  get keys(): string[] {
    return [...this.#pieces.members].flatMap(([key, m]) => (m.gone ? [] : [key]));
  }
  // `value` undefined takes it out.
  set(key: string, value: unknown): void {
    if (put(this.#pieces, key, value, this.#style, this.#nameOf)) this.#text = null;
  }
  /** An object in it whose order says something, in this one. What isn't named stays where it is. */
  sort(key: string, names: readonly string[]): void {
    const m = this.#pieces.members.get(key);
    if (!m || m.gone || !isObj(m.has)) return;
    const p = typeof m.text === "string" ? piecesOf(m.text, m.has, this.#style) : (m.text as Pieces);
    const to = names.filter((name) => p.members.has(name) && !p.members.get(name)!.gone);
    const all = new Set(to);
    const is = [...p.members.keys()];
    if (same(is.filter((name) => all.has(name)), to)) return;
    const next = to.values();
    p.members = new Map(is.map((name) => (all.has(name) ? next.next().value! : name)).map((name) => [name, p.members.get(name)!]));
    m.text = p;
    this.#text = null;
  }
  /** All that's in it. */
  all(has: Record<string, unknown>): void {
    for (const key of new Set([...this.keys, ...Object.keys(has)])) this.set(key, own(has, key));
  }
  toString(): string {
    return (this.#text ??= joined(this.#pieces));
  }
}
