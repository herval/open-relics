// The functions that people's sheets use and the engine (engine.ts) lacks, as Google Sheets and Excel have them, and those it
// has that a sheet wants otherwise: SORT takes what either of the two gives it, NOW and TODAY go by its time zone, and a
// random number stays until its own cell is written. Some that it lacks are only another way to write a formula
// (dialect.ts).
//
// A function gets its arguments by value: a range as rows of cells, a date as its number of days, an error as its code. One
// that takes a single text gives an answer for each cell of a range, as ARRAYFORMULA has it.

import { CELL, CELLS, NOTHING } from "./dialect.js";

type Scalar = number | string | boolean | Date | null | undefined | { type: "Error"; value: string };
type Arg = Scalar | Scalar[][] | Scalar[];
type Fn = (...args: Arg[]) => Arg;
export interface Registers {
  registerFunction(name: string, fn: (...args: any[]) => any, options?: object): void;
}

const fail = (value: string): Scalar => ({ type: "Error", value });
const NA = fail("#N/A");
const VALUE = fail("#VALUE!");
const NO_DIVIDING = fail("#DIV/0!");
const ERRORS = /^#(N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!|SPILL!|CALC!|CIRC!|ERROR!)$/;
const isError = (v: unknown): v is string => typeof v === "string" && ERRORS.test(v);
const rowsOf = (a: Arg): Scalar[][] =>
  Array.isArray(a) ? (Array.isArray(a[0]) ? (a as Scalar[][]) : [a as Scalar[]]) : [[a]];
// Cells to give back: an error is one again.
const back = (rows: Scalar[][]): Scalar[][] =>
  rows.some((r) => r.some(isError)) ? rows.map((r) => r.map((v) => (isError(v) ? fail(v) : v))) : rows;
const flat = (args: Arg[]): Scalar[] => args.flatMap((a) => rowsOf(a).flat());
const one = (a: Arg): Scalar => rowsOf(a)[0]?.[0] ?? null;
const text = (v: Scalar): string => (v == null ? "" : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v));
const num = (v: Scalar): number => (v == null || v === "" ? 0 : Number(v));
const yes = (a: Arg, otherwise: boolean): boolean => {
  const v = a === undefined ? null : one(a);
  return v == null ? otherwise : typeof v === "string" ? /^true$/i.test(v) : !!v;
};
const isBlank = (v: Scalar): boolean => v == null || v === "";
const DAY = 86_400_000;
const dateOf = (days: number): Date => new Date(Date.UTC(1899, 11, 30) + Math.round(days * DAY));

// `fn` of one value, given for each cell of its first argument when that's a range.
const each =
  (fn: (v: Scalar, ...rest: Arg[]) => Arg): Fn =>
  (first, ...rest) => {
    if (!Array.isArray(first)) return isError(first) ? fail(first) : fn(first, ...rest);
    return rowsOf(first).map((r) => r.map((v) => (isError(v) ? fail(v) : one(fn(v, ...rest)))));
  };

/* ---------- patterns ---------- */

// Somebody's pattern can take forever on a text ("(a+)+$"). So they're RE2's, as Google Sheets' are: the time one takes
// grows with the text alone, and there are no lookaheads and no backreferences.
interface Pattern {
  test(text: string): boolean;
  matcher(text: string): {
    find(): boolean;
    group(n?: number): string | null;
    groupCount(): number;
    replaceAll(by: string): string;
  };
}
export interface Patterns {
  compile(pattern: string, flags?: number): Pattern;
}
const FOLD = 1; // its flag for letters in either case
let patterns: Patterns;
const compiled = new Map<string, Pattern>();
function regex(pattern: Arg, fold?: Arg): Pattern {
  const p = text(one(pattern));
  const flags = num(one(fold ?? 0)) === 1 ? FOLD : 0;
  const key = `${flags} ${p}`;
  let re = compiled.get(key);
  if (!re) {
    if (compiled.size >= 200) compiled.clear();
    compiled.set(key, (re = patterns.compile(p, flags)));
  }
  return re;
}
const tries = (fn: () => Arg): Arg => {
  try {
    return fn();
  } catch {
    return VALUE;
  }
};

/* ---------- comparing ---------- */

const rank = (v: Scalar) =>
  isBlank(v) ? 4 : isError(v) ? 3 : typeof v === "boolean" ? 2 : typeof v === "string" ? 1 : 0;
const words = new Intl.Collator(undefined, { sensitivity: "base" });
const inWords = (a: Scalar, b: Scalar) => words.compare(text(a), text(b));
/** As a sort has two values: numbers, words, true and false, errors, and blank ones last. */
export function compare(a: Scalar, b: Scalar): number {
  return rank(a) - rank(b) || (typeof a === "string" ? inWords(a, b) : num(a) - num(b));
}
type Key = { of: (row: Scalar[], i: number) => Scalar; up: boolean };
// The rows in order: those that are alike in all of the keys as they were. Blank ones are last, up or down.
function inOrder(rows: Scalar[][], keys: Key[]): { row: Scalar[]; by: Scalar[] }[] {
  const all = rows.map((row, i) => ({ row, by: keys.map((k) => k.of(row, i)) }));
  return all.sort((a, b) => orderOf(a.by, b.by, keys));
}
function orderOf(a: Scalar[], b: Scalar[], keys: Key[]): number {
  for (let i = 0; i < keys.length; i++) {
    const d = compare(a[i], b[i]);
    if (d) return keys[i].up || isBlank(a[i]) || isBlank(b[i]) ? d : -d;
  }
  return 0;
}
// What to sort by, each with whether it goes up: a column's number, more of them in a row ({2,1}), or its cells.
const keysFrom = (by: Arg[]): Key[] =>
  Array.from({ length: Math.max(1, Math.ceil(by.length / 2)) }, (_, i) => i * 2).flatMap((i): Key[] => {
    const [cells, ways] = [flat([by[i] ?? 1]), flat([by[i + 1] ?? true])];
    const up = (n: number): boolean => {
      const way = ways[n] ?? ways[0];
      return typeof way === "number" ? way > 0 : yes(way, true);
    };
    if (rowsOf(by[i] ?? 1).length > 1) return [{ of: (_, row) => cells[row], up: up(0) }];
    return cells.flatMap((c, n) => (num(c) >= 1 ? [{ of: (row) => row[Math.floor(num(c)) - 1], up: up(n) }] : []));
  });
const turned = (rows: Scalar[][]): Scalar[][] => (rows[0] ?? []).map((_, x) => rows.map((r) => r[x]));
const wild = (words: string): RegExp => {
  const plain = words.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const pattern = plain.replace(/~?[*?]/g, (x) => (x === "*" ? "[\\s\\S]*" : x === "?" ? "." : `\\${x[1]}`));
  return new RegExp(`^${pattern}$`, "i");
};
// What a criterion lets through, as COUNTIF has it: ">5", "<>Done", "a*", or a value.
function criterion(c: Scalar): (v: Scalar) => boolean {
  const [, how = "=", said] = /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(text(c))!;
  const want = said !== "" && !Number.isNaN(Number(said)) ? Number(said) : said;
  if (how === "=" || how === "<>") {
    const like = typeof want === "string" && /[*?]/.test(want) ? wild(want) : null;
    const same = (v: Scalar): boolean => {
      if (like) return typeof v === "string" && like.test(v);
      if (want === "") return isBlank(v);
      if (typeof want === "number") return num(v) === want && !isBlank(v);
      return text(v).toLowerCase() === want.toLowerCase();
    };
    return how === "<>" ? (v) => !same(v) : same;
  }
  const passes: Record<string, (d: number) => boolean> = {
    "<": (d) => d < 0,
    ">": (d) => d > 0,
    "<=": (d) => d <= 0,
    ">=": (d) => d >= 0,
  };
  return (v) => v != null && typeof v === typeof want && passes[how](compare(v, want));
}

/* ---------- each ---------- */

const matches = (v: Scalar, pattern: Arg, fold?: Arg) => tries(() => regex(pattern, fold).test(text(v)));
const asIs = each((v) => v);
const known = (v: Scalar) => `${typeof v} ${v}`;
const unique = (all: Scalar[]) => new Set(all.filter((v) => !isBlank(v)).map(known)).size;
const FUNCTIONS: Record<string, [least: number, most: number | null, fn: Fn]> = {
  REGEXMATCH: [2, 2, each(matches)],
  REGEXTEST: [2, 3, each(matches)],
  // Google's gives what's in its brackets, side by side. Excel's takes how to: 0 the first, 1 every one, 2 its brackets.
  REGEXEXTRACT: [
    2,
    4,
    each((v, pattern, mode, fold) =>
      tries(() => {
        const how = mode === undefined ? -1 : num(one(mode));
        const m = regex(pattern, fold).matcher(text(v));
        if (!m.find()) return NA;
        if (how === 1) {
          const all = [[m.group()]];
          while (m.find()) all.push([m.group()]);
          return all;
        }
        const groups = Array.from({ length: m.groupCount() }, (_, i) => m.group(i + 1) ?? "");
        if (!groups.length || how === 0) return m.group();
        return groups.length === 1 ? groups[0] : [groups];
      }),
    ),
  ],
  REGEXREPLACE: [
    3,
    5,
    each((v, pattern, by, _nth, fold) =>
      tries(() =>
        regex(pattern, fold)
          .matcher(text(v))
          .replaceAll(text(one(by))),
      ),
    ),
  ],
  // Of a range, each cell's parts are a row.
  SPLIT: [
    2,
    4,
    (range, by, eachSign, drop) => {
      const between = text(one(by));
      if (!between) return VALUE;
      const signs = new Set(between);
      const partsOf = (v: Scalar): Scalar[] => {
        if (isError(v)) return [v];
        let parts = [""];
        if (!yes(eachSign, true)) parts = text(v).split(between);
        else for (const c of text(v)) signs.has(c) ? parts.push("") : (parts[parts.length - 1] += c);
        if (yes(drop, true)) parts = parts.filter((p) => p !== "");
        return parts.map((p) => (/^\s*-?\d+(\.\d+)?\s*$/.test(p) ? Number(p) : p));
      };
      const rows = flat([range]).map(partsOf);
      const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
      return width ? back(rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""))) : null;
    },
  ],
  JOIN: [
    2,
    null,
    (by, ...values) => {
      const all = flat(values);
      const error = all.find(isError);
      return error ? fail(error) : all.map(text).join(text(one(by)));
    },
  ],
  ISEMAIL: [1, 1, each((v) => typeof v === "string" && /^[^\s@<>()[\],;:"]+@[^\s@.]+(\.[^\s@.]+)+$/.test(v))],
  ISURL: [
    1,
    1,
    each((v) => typeof v === "string" && /^((https?|ftp|mailto):\S+|([\w-]+\.)+[a-z]{2,}(\/\S*)?)$/i.test(v)),
  ],
  ISBETWEEN: [
    3,
    5,
    each((v, low, high, withLow, withHigh) => {
      const order = (x: Scalar, y: Scalar) =>
        typeof x === "string" || typeof y === "string" ? inWords(x, y) : num(x) - num(y);
      const [l, h] = [order(v, one(low)), order(v, one(high))];
      return (yes(withLow, true) ? l >= 0 : l > 0) && (yes(withHigh, true) ? h <= 0 : h < 0);
    }),
  ],
  TO_DATE: [1, 1, each((v) => (typeof v === "number" ? dateOf(v) : v))],
  TO_PERCENT: [1, 1, asIs],
  TO_DOLLARS: [1, 1, asIs],
  TO_PURE_NUMBER: [1, 1, asIs],
  TO_TEXT: [1, 1, each((v) => text(v))],
  EPOCHTODATE: [
    1,
    2,
    each((v, unit) => {
      const by = { 1: 1000, 2: 1, 3: 0.001 }[num(one(unit ?? 1))] ?? 1000;
      return typeof v === "number" ? new Date(Math.floor(v * by)) : VALUE;
    }),
  ],
  COUNTUNIQUE: [1, null, (...values) => unique(flat(values))],
  COUNTUNIQUEIFS: [
    3,
    null,
    (range, ...rest) => {
      const values = flat([range]);
      const tests = Array.from({ length: Math.floor(rest.length / 2) }, (_, i) => ({
        cells: flat([rest[i * 2]]),
        ok: criterion(one(rest[i * 2 + 1])),
      }));
      if (tests.some((t) => t.cells.length !== values.length)) return VALUE;
      return unique(values.filter((_, i) => tests.every((t) => t.ok(t.cells[i]))));
    },
  ],
  "AVERAGE.WEIGHTED": [
    2,
    null,
    (...args) => {
      let [total, weight] = [0, 0];
      for (let i = 0; i + 1 < args.length; i += 2) {
        const [v, w] = [flat([args[i]]), flat([args[i + 1]])];
        if (v.length !== w.length) return VALUE;
        v.forEach((x, j) => {
          const by = w[j];
          if (typeof x !== "number" || typeof by !== "number") return;
          total += x * by;
          weight += by;
        });
      }
      return weight ? total / weight : NO_DIVIDING;
    },
  ],
  ENCODEURL: [1, 1, each((v) => encodeURIComponent(text(v)))],
  FLATTEN: [1, null, (...values) => back(flat(values).map((v) => [v]))],
  ARRAYFORMULA: [1, 1, (v) => v],
  ARRAY_CONSTRAIN: [
    3,
    3,
    (v, rows, cols) => {
      const [down, across] = [Math.max(1, num(one(rows))), Math.max(1, num(one(cols)))];
      return back(
        rowsOf(v)
          .slice(0, down)
          .map((r) => r.slice(0, across)),
      );
    },
  ],
  // SORTN(range, how many, what to do with ties, then a column and whether it goes up, as many as there are).
  SORTN: [
    1,
    null,
    (range, n, ties, ...by) => {
      const keys = keysFrom(by);
      const sorted = inOrder(rowsOf(range), keys);
      const alike = (a: { by: Scalar[] }, b: { by: Scalar[] }) => orderOf(a.by, b.by, keys) === 0;
      const many = n === undefined ? 1 : Math.max(0, num(one(n)));
      const how = num(one(ties ?? 0));
      const last = sorted[many - 1];
      const firsts = sorted.filter((r, i) => !i || !alike(sorted[i - 1], r)).slice(0, many);
      const some =
        how === 2
          ? firsts
          : how === 3
            ? sorted.filter((r) => firsts.some((f) => alike(f, r)))
            : sorted.filter((r, i) => i < many || (how === 1 && last && alike(last, r)));
      return back(some.map(({ row }) => row));
    },
  ],
  // A small drawing, which isn't a value.
  SPARKLINE: [1, 2, () => null],
  // Ours: a blank, what it's given with "" where a cell is blank, and that the other way round.
  [NOTHING]: [0, 0, () => null],
  [CELL]: [
    1,
    1,
    (v) => {
      const own = (x: Scalar): Scalar => (x === "" ? null : isError(x) ? fail(x) : x);
      return Array.isArray(v) ? rowsOf(v).map((r) => r.map(own)) : own(v);
    },
  ],
  [CELLS]: [
    1,
    1,
    (v) => (Array.isArray(v) ? back(rowsOf(v).map((r) => r.map((x) => x ?? ""))) : isError(v) ? fail(v) : (v ?? "")),
  ],
};

/* ---------- the clock and chance ---------- */

/** The moment it is somewhere, as a date whose clock in UTC says what the clocks there do. */
function clockIn(timeZone: string | undefined, now = new Date()): Date {
  const numeric = "numeric" as const;
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: numeric,
    month: numeric,
    day: numeric,
    hour: numeric,
    minute: numeric,
    second: numeric,
  });
  const p = Object.fromEntries(format.formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second));
}
export const CLOCKS: readonly string[] = ["NOW", "TODAY"];
export const RANDOM: readonly string[] = ["RAND", "RANDBETWEEN", "RANDARRAY"];
const between = (low: number, high: number, whole: boolean): number =>
  whole ? low + Math.floor(Math.random() * (high - low + 1)) : low + Math.random() * (high - low);

export function register(book: Registers, by: Patterns, timeZone: string | undefined): void {
  patterns = by;
  for (const [name, [minArgs, maxArgs, fn]] of Object.entries(FUNCTIONS))
    book.registerFunction(name, fn, { minArgs, maxArgs });
  const own = (name: string, minArgs: number, maxArgs: number, fn: Fn, volatile = false) =>
    book.registerFunction(name, fn, { minArgs, maxArgs, volatile, allowOverrideBuiltin: true });
  // Google's takes columns, by their numbers or their cells, each with whether it goes up. Excel's takes one, with 1 or -1,
  // and whether to put columns in order rather than rows.
  own("SORT", 1, 100, (range, ...by) => {
    const excels = by.length === 3 && typeof by[2] === "boolean";
    const across = excels && by[2] === true;
    const rows = across ? turned(rowsOf(range)) : rowsOf(range);
    const sorted = back(inOrder(rows, keysFrom(excels ? by.slice(0, 2) : by)).map(({ row }) => row));
    return across ? turned(sorted) : sorted;
  });
  own("NOW", 0, 0, () => clockIn(timeZone), true);
  own("TODAY", 0, 0, () => new Date(Math.floor(clockIn(timeZone).getTime() / DAY) * DAY), true);
  own("RAND", 0, 0, () => Math.random());
  own("RANDBETWEEN", 2, 2, (a, b) => {
    const [low, high] = [Math.ceil(num(one(a))), Math.floor(num(one(b)))];
    return high < low ? fail("#NUM!") : between(low, high, true);
  });
  own("RANDARRAY", 0, 5, (rows, cols, low, high, whole) => {
    const [n, m] = [Math.max(1, num(one(rows ?? 1))), Math.max(1, num(one(cols ?? 1)))];
    const [a, b] = [num(one(low ?? 0)), high === undefined ? 1 : num(one(high))];
    if (n * m > 100_000) return VALUE;
    return Array.from({ length: n }, () => Array.from({ length: m }, () => between(a, b, yes(whole, false))));
  });
}
