// A formula in its parts, for the calculator: the cells it names, the functions it calls with what they're given, and the
// signs, numbers and words around those.

import { piecesOf, refSaid } from "../workbook/refs.js";
import type { Ref } from "../workbook/refs.js";

/** A function by its name in capitals. "" is what's in parentheses alone, and "{" an array that's written out. */
export interface Call {
  readonly name: string;
  readonly args: readonly Parts[];
  /** What's between those: a comma, or what starts another row of an array. */
  readonly signs: string;
}
export type Part = string | Ref | Call;
export type Parts = readonly Part[];
export const isCall = (p: Part | undefined): p is Call => typeof p === "object" && "args" in p;
export const isRef = (p: Part | undefined): p is Ref => typeof p === "object" && "a" in p;
export const call = (name: string, ...args: Parts[]): Call => ({ name, args, signs: ",".repeat(args.length) });

const DEEP = 200;
const CALL = /([\p{L}_][\p{L}\p{N}_.]*)\s*\(/uy;
const WORD = /[\p{L}\p{N}_.$]+|./suy;
// What a file from Excel has before the names of its newer functions.
const PREFIX = /^(?:_XLFN\.|_XLWS\.)+/;
// Where what starts at `i` ends: a text, a tab's name or something in brackets.
function past(text: string, i: number): number {
  const close = text[i] === "[" ? "]" : text[i];
  for (let to = i + 1; to < text.length; to++)
    if (text[to] === close) {
      if (close === "]" || text[to + 1] !== close) return to + 1;
      to++;
    }
  return text.length;
}
/** What comes after its "=", or null where that isn't closed, or is too deep to read. */
export function partsOf(formula: string): Parts | null {
  if (!formula.startsWith("=")) return null;
  const all: Part[] = [];
  const open: { name: string; args: Part[][]; signs: string }[] = [];
  let into = all;
  const put = (text: string) => {
    if (typeof into.at(-1) === "string") into[into.length - 1] += text;
    else into.push(text);
  };
  const start = (name: string) => {
    into = [];
    open.push({ name, args: [into], signs: "" });
  };
  for (const { piece, at } of piecesOf(formula)) {
    if (typeof piece !== "string") {
      into.push(piece);
      continue;
    }
    for (let i = at ? 0 : 1; i < piece.length;) {
      const c = piece[i];
      const last = open.at(-1);
      CALL.lastIndex = WORD.lastIndex = i;
      const m = CALL.exec(piece);
      if (m) {
        start(m[1].toUpperCase().replace(PREFIX, ""));
        i += m[0].length;
      } else if (c === "(" || c === "{") {
        start(c === "{" ? c : "");
        i++;
      } else if (c === ")" || c === "}") {
        if (!last || (last.name === "{") !== (c === "}")) return null;
        open.pop();
        into = open.at(-1)?.args.at(-1) ?? all;
        into.push(last);
        i++;
      } else if (last && (c === "," || (c === ";" && last.name === "{"))) {
        last.signs += c;
        last.args.push((into = []));
        i++;
      } else {
        const to = c === '"' || c === "'" || c === "[" ? past(piece, i) : i + WORD.exec(piece)![0].length;
        // A blank from a web page may be one that the engine doesn't know.
        put(/\s/.test(c) ? " " : piece.slice(i, to));
        i = to;
      }
      if (open.length > DEEP) return null;
    }
  }
  return open.length ? null : all;
}
/** The parts as they're written. */
export const textOf = (parts: Parts): string =>
  parts.map((p) => (typeof p === "string" ? p : isCall(p) ? callSaid(p) : refSaid(p))).join("");
const callSaid = ({ name, args, signs }: Call): string => {
  const inside = args.map((a, i) => (i ? signs[i - 1] : "") + textOf(a)).join("");
  return name === "{" ? `{${inside}}` : `${name}(${inside})`;
};

/** The one part that there is, but for blanks around it. */
export function only(parts: Parts): Part | undefined {
  const some = parts.filter((p) => typeof p !== "string" || p.trim());
  return some.length === 1 ? some[0] : undefined;
}
/** A name that's all there is, in capitals. */
export function nameIn(parts: Parts): string | undefined {
  const p = only(parts);
  return typeof p === "string" && /^\s*[\p{L}_][\p{L}\p{N}_.]*\s*$/u.test(p) ? p.trim().toUpperCase() : undefined;
}
/** What a LET or a LAMBDA gives a name to. */
export const namesIn = ({ name, args }: Call): string[] =>
  name === "LET" || name === "LAMBDA"
    ? args.slice(0, -1).flatMap((a, i) => (name === "LET" && i % 2 ? [] : (nameIn(a) ?? [])))
    : [];
/** The functions that it calls, without those that it makes itself. */
export function functionsOf(parts: Parts): Set<string> {
  const [out, own] = [new Set<string>(), new Set<string>()];
  const look = (some: Parts): void => {
    for (const p of some) {
      if (!isCall(p)) continue;
      if (p.name && p.name !== "{") out.add(p.name);
      for (const name of namesIn(p)) own.add(name);
      p.args.forEach(look);
    }
  };
  look(parts);
  for (const name of own) out.delete(name);
  return out;
}
/** Everything that it names. */
export const refsOf = (parts: Parts): Ref[] =>
  parts.flatMap((p) => (typeof p === "string" ? [] : isCall(p) ? p.args.flatMap(refsOf) : [p]));
