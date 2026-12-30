// Which of the numbers that formulas come to are dates. The engine says so for a date in a cell, and where a number is
// added to one. But what a lookup or a list comes to is a number to it, and so are a date and a time together. And it takes
// a cell with one of those for a number: a date without that, the days since =MIN(B2:B9), is another date to it. So this is
// read from the formula, and what's in the cells that it names.

import type { Ref } from "../workbook/refs.js";
import { DATED, GIVES } from "./dialect.js";
import { isCall, isRef, namesIn, nameIn } from "./formula.js";
import type { Part, Parts } from "./formula.js";

const DAY = 86_400_000;
// The engine's day 0, which a time alone is on. From March 1900 on it's a day ahead: it has a February 29 that never was.
const DAY_0 = Date.UTC(1899, 11, 31);
/** The number that a moment is in the engine, by its clock in UTC. A time alone is below 1. */
export const serialOf = (ms: number): number => {
  const n = (ms - DAY_0) / DAY;
  return n < 60 ? n : n + 1;
};
/** A number of the engine's as a moment, to the second. */
export const momentOf = (n: number): number => Math.round((DAY_0 + (n < 60 ? n : n - 1) * DAY) / 1000) * 1000;

/** `date`: with a time or without. */
export type Kind = "date" | "time" | "number";
/** What's in the cells of a book. */
export interface Cells {
  /** Whether a number is in the cells that `r` names, as a date (or a time) and as just a number. */
  has(r: Ref, n: number): { date: boolean; number: boolean };
  /** What the numbers there are. Where they aren't all of one kind: numbers. */
  kind(r: Ref): Kind;
}

// The largest and the smallest of some, and the like, are cells too.
const PICKS = new Set("MIN MAX MINIFS MAXIFS MINA MAXA LARGE SMALL MODE MODE.SNGL MEDIAN".split(" "));
const TIMED = new Set(["TIME", "TIMEVALUE"]);
// Those that may give anything.
const ANY = new Set("INDIRECT DGET QUERY LAMBDA REDUCE SCAN BYROW BYCOL MAKEARRAY".split(" "));
const isDated = (name: string): boolean => DATED.has(name) || name === "DATE";
const givenBy = (name: string) => (PICKS.has(name) ? () => true : GIVES.get(name));
const SIGN = /"(?:[^"]|"")*"|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|<=|>=|<>|[-+*/^&=<>%:#@]|[^\s\-+*/^&=<>%:#@"]+/gi;
const isNumber = (sign: string): boolean => /^(?:[\d.]|true$|false$)/i.test(sign);

type Names = ReadonlyMap<string, Parts>;
interface Term {
  sign: 1 | -1;
  what: Part | undefined;
  // It's multiplied, or something else is done with it.
  worked: boolean;
}
const read = new WeakMap<Parts, Term[] | null>();
// What's added up, or null where it's compared or put in words.
function termsOf(parts: Parts): Term[] | null {
  let terms = read.get(parts);
  if (terms === undefined) read.set(parts, (terms = termsIn(parts)));
  return terms;
}
function termsIn(parts: Parts): Term[] | null {
  const out: Term[] = [];
  let term: Term = { sign: 1, what: undefined, worked: false };
  let after = false; // a sign that wants something after it
  const take = (what: Part) => {
    if (term.what !== undefined) term.worked = true;
    else term.what = what;
    after = false;
  };
  for (const p of parts) {
    if (typeof p !== "string") take(p);
    else
      for (const [sign] of p.matchAll(SIGN)) {
        if (/^(?:<=|>=|<>|[&=<>])$/.test(sign)) return null;
        if (sign === "@") continue;
        if (/^[*/^%:#]$/.test(sign)) {
          term.worked = true;
          after = sign !== "%" && sign !== "#";
        } else if (sign !== "+" && sign !== "-") take(sign);
        else if (term.what !== undefined && !after) {
          out.push(term);
          term = { sign: sign === "-" ? -1 : 1, what: undefined, worked: false };
        } else if (sign === "-") term.sign = term.sign === 1 ? -1 : 1;
      }
  }
  out.push(term);
  return out;
}
// What's added up is a date where there's one more of those than is taken away. `sure`: nothing in it may be anything.
function kindOfSum(terms: readonly Term[], cells: Cells, names: Names): { kind: Kind; sure: boolean } {
  let [dates, times, sure] = [0, 0, true];
  for (const { sign, what, worked } of terms) {
    if (worked || what === undefined) continue;
    const kind = kindOf(what, cells, names);
    if (kind === undefined) sure = false;
    if (kind === "date") dates += sign;
    if (kind === "time") times += sign;
  }
  return { kind: dates === 1 ? "date" : !dates && times === 1 ? "time" : "number", sure };
}
function kindIn(parts: Parts, cells: Cells, names: Names): Kind | undefined {
  const terms = termsOf(parts);
  if (!terms) return undefined;
  const { kind, sure } = kindOfSum(terms, cells, names);
  return kind !== "number" || sure ? kind : undefined;
}
// Of what's given in a formula that goes on with it.
function kindOf(p: Part, cells: Cells, names: Names): Kind | undefined {
  if (isRef(p)) return cells.kind(p);
  if (!isCall(p)) {
    const called = names.get(p.toUpperCase());
    return called ? kindIn(called, cells, without(names, p)) : isNumber(p) ? "number" : undefined;
  }
  if (isDated(p.name)) return "date";
  if (TIMED.has(p.name)) return "time";
  const within = bodyOf(p, names);
  if (within) return kindIn(within.body, cells, within.names);
  const which = givenBy(p.name);
  if (!which) return ANY.has(p.name) ? undefined : "number";
  const kinds = p.args.flatMap((a, i) => (which(i) && a.length ? [kindIn(a, cells, names)] : []));
  return kinds.find((k) => k === "date" || k === "time") ?? (kinds.includes(undefined) ? undefined : "number");
}
const without = (names: Names, name: string): Names => {
  const out = new Map(names);
  out.delete(name.toUpperCase());
  return out;
};
// What a LET comes to, or a MAP for each cell, with what its names stand for.
function bodyOf(p: Part, names: Names): { body: Parts; names: Names } | null {
  if (!isCall(p) || !p.args.length) return null;
  const last = p.args.at(-1)!;
  const out = new Map(names);
  if (p.name === "LET") {
    p.args.slice(0, -1).forEach((a, i) => {
      const name = i % 2 ? undefined : nameIn(a);
      if (name && p.args[i + 1]) out.set(name, p.args[i + 1]);
    });
    return { body: last, names: out };
  }
  const made = last.find(isCall);
  if (p.name !== "MAP" || made?.name !== "LAMBDA" || !made.args.length) return null;
  namesIn(made).forEach((name, i) => p.args[i] && out.set(name, p.args[i]));
  return { body: made.args.at(-1)!, names: out };
}

const [DATE, NUMBER] = [1, 2];
// What `n` may be there, of the two.
function sayOf(parts: Parts, n: number, cells: Cells, names: Names): number {
  const terms = termsOf(parts);
  if (!terms) return 0;
  if (terms.length > 1) {
    const { kind, sure } = kindOfSum(terms, cells, names);
    // A time that's gone past midnight is one still. What's less than none, or more than that, is so many hours.
    if (kind === "time") return n >= 0 && n < 2 ? DATE : NUMBER;
    return kind === "date" ? DATE : sure ? NUMBER : DATE | NUMBER;
  }
  const [{ sign, what, worked }] = terms;
  if (what === undefined) return 0;
  if (worked || sign < 0) return NUMBER;
  if (isRef(what)) {
    const { date, number } = cells.has(what, n);
    return (date ? DATE : 0) | (number ? NUMBER : 0);
  }
  if (!isCall(what)) {
    const called = names.get(what.toUpperCase());
    if (called) return sayOf(called, n, cells, without(names, what));
    return isNumber(what) && Number(what) === n ? NUMBER : 0;
  }
  if (isDated(what.name) || TIMED.has(what.name)) return DATE;
  const within = bodyOf(what, names);
  if (within) return sayOf(within.body, n, cells, within.names);
  const which = givenBy(what.name);
  if (!which) return DATE | NUMBER;
  return what.args.reduce((say, a, i) => (which(i) ? say | sayOf(a, n, cells, names) : say), 0);
}
/** Whether what a formula gives is a date (or a time), as far as it says so itself. */
export function isDate(parts: Parts, n: number, cells: Cells): boolean | undefined {
  const say = sayOf(parts, n, cells, new Map());
  return say === DATE ? true : say === NUMBER ? false : undefined;
}
/** Whether that's something to ask of a formula: what it gives may be a date, or may be taken for one. */
export const mayBeDate = (parts: Parts): boolean =>
  !!termsOf(parts)?.some(({ what, worked }) => {
    if (worked || what === undefined) return false;
    if (isRef(what)) return true;
    if (!isCall(what)) return !isNumber(what) && !what.startsWith('"');
    if (isDated(what.name) || TIMED.has(what.name)) return true;
    const which = what.name === "LET" || what.name === "MAP" ? () => true : givenBy(what.name);
    return !!which && what.args.some((a, i) => which(i) && mayBeDate(a));
  });
