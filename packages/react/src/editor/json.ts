// A JSON file with some of it changed, and the rest as it was written: an element that's moved on a whiteboard is one line in
// its rows.json, whoever wrote that and however it's laid out. What's put back is where it was, as it was written.

import { isObj, own, same } from "./rows.js";

// An object's text in pieces: { and what's before it, the space before its first member and before another, its members, and
// } with what's round it.
interface Pieces {
  open: string;
  first: string;
  next: string;
  members: Map<string, Member>;
  close: string;
}
interface Member {
  before?: string;
  name: string;
  colon: string;
  value: string | Pieces;
  written: string; // its value as it was in the file, "" for one that wasn't
  gone?: boolean;
}
// How a file is laid out: the space after a colon and a comma, inside the brackets of a one-line { }, and one step in.
interface Style {
  after: string;
  inside: string;
  step: string;
}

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
// `text` is an object's JSON.
function piecesOf(text: string, s: Style): Pieces {
  let at = text.indexOf("{") + 1;
  const open = text.slice(0, at);
  const members: Pieces["members"] = new Map();
  for (let from = at; ; from = at) {
    const name = spaceEnd(text, at);
    if (text[name] === "}") {
      const [one, two] = members.values();
      const first = one?.before ?? s.inside;
      const next = two?.before ?? (first.includes("\n") ? first : s.after);
      if (one) delete one.before;
      return { open, first, next, members, close: text.slice(from) };
    }
    const colon = stringEnd(text, name);
    const at0 = spaceEnd(text, spaceEnd(text, colon) + 1);
    const end = valueEnd(text, at0);
    const key: string = JSON.parse(text.slice(name, colon));
    const value = text.slice(at0, end);
    // Said twice, the last one counts.
    members.delete(key);
    members.set(key, {
      before: text.slice(from, name),
      name: text.slice(name, colon),
      colon: text.slice(colon, at0),
      value,
      written: value,
    });
    const comma = spaceEnd(text, end);
    at = text[comma] === "," ? comma + 1 : end;
  }
}
const textOf = (m: Member): string => (typeof m.value === "string" ? m.value : joined(m.value));
function joined(p: Pieces): string {
  const all: string[] = [];
  for (const m of p.members.values())
    if (!m.gone) all.push((all.length ? (m.before ?? p.next) : p.first) + m.name + m.colon + textOf(m));
  return all.length ? p.open + all.join(",") + p.close : p.open + p.close.trimStart();
}

const styleOf = (text: string): Style => ({
  after: /":[^\s]/.test(text) && !/": /.test(text) ? "" : " ",
  inside: /\{"/.test(text) && !/\{ "/.test(text) ? "" : " ",
  step: /\n([ \t]+)"/.exec(text)?.[1] ?? "  ",
});
function lineOf(value: unknown, s: Style): string {
  const comma = `,${s.after}`;
  if (Array.isArray(value)) return `[${value.map((v) => lineOf(v, s)).join(comma)}]`;
  if (!isObj(value)) return JSON.stringify(value) ?? "null";
  const all = Object.entries(value).filter(([, v]) => v !== undefined);
  if (!all.length) return "{}";
  return `{${s.inside}${all.map(([k, v]) => `${JSON.stringify(k)}:${s.after}${lineOf(v, s)}`).join(comma)}${s.inside}}`;
}
// On lines of its own where `like` is, which it's beside or in the place of. `before`: the space before its name, which says
// how far in it is.
function printed(value: unknown, like: string, before: string, s: Style): string {
  if (!like.includes("\n")) return lineOf(value, s);
  return JSON.stringify(value, null, s.step).replace(/\n/g, `\n${/[^\n]*$/.exec(before)![0]}`);
}
// -> whether it's another one now.
function put(p: Pieces, key: string, value: unknown, s: Style): boolean {
  const m = p.members.get(key);
  if (value === undefined) {
    if (!m || m.gone) return false;
    return (m.gone = true);
  }
  if (!m) {
    const beside = [...p.members.values()].filter((x) => !x.gone).at(-1);
    const like = beside ? textOf(beside) : "";
    const text = printed(value, like, p.next, like.includes('":') ? { ...styleOf(like), step: s.step } : s);
    p.members.set(key, { name: JSON.stringify(key), colon: beside?.colon ?? `:${s.after}`, value: text, written: "" });
    return true;
  }
  const had: unknown = JSON.parse(textOf(m));
  const back = !!m.gone;
  delete m.gone;
  if (same(had, value)) return back;
  if (m.written && same(JSON.parse(m.written), value)) m.value = m.written;
  else if (isObj(had) && isObj(value)) {
    if (typeof m.value === "string") m.value = piecesOf(m.value, s);
    for (const k of new Set([...Object.keys(had), ...Object.keys(value)])) put(m.value, k, own(value, k), s);
  } else m.value = printed(value, textOf(m), m.before ?? p.first, s);
  return true;
}

export class JsonFile {
  #text: string | null; // null once something in it changed
  #pieces: Pieces;
  #style: Style;
  constructor(text: string) {
    this.#text = text;
    this.#style = styleOf(text);
    this.#pieces = piecesOf(text, this.#style);
    // What's in an empty file gets a line each.
    if (!this.#pieces.members.size) Object.assign(this.#pieces, { first: "\n  ", next: "\n  ", close: "\n}\n" });
  }
  get keys(): string[] {
    return [...this.#pieces.members].flatMap(([key, m]) => (m.gone ? [] : [key]));
  }
  // `value` undefined takes it out.
  set(key: string, value: unknown): void {
    if (put(this.#pieces, key, value, this.#style)) this.#text = null;
  }
  toString(): string {
    return (this.#text ??= joined(this.#pieces));
  }
}
