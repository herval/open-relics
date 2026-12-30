// A formula as it's told to the engine (engine.ts), so that it comes to what it does in Google Sheets and in Excel. The
// engine lacks some of the ways to write one, and answers some functions for the first cell of a range alone where a sheet
// wants an answer for each.

import { COLUMNS_MAX } from "../workbook/cells.js";
import { LOST } from "../workbook/refs.js";
import type { Ref } from "../workbook/refs.js";
import { call, isCall, isRef, only, textOf } from "./formula.js";
import type { Call, Part, Parts } from "./formula.js";

/** Ours, in the engine (functions.ts): a blank, */
export const NOTHING = "RELIC.NOTHING";
/** what it's given to fill cells with, where a blank one stays blank, as "": the engine has 0, */
export const CELLS = "RELIC.CELLS";
/** and what's in cells that were filled so, where that's a blank again. */
export const CELL = "RELIC.CELL";

/** Which of a function's arguments, from 0. */
type Which = (i: number) => boolean;
const at =
  (...places: number[]): Which =>
  (i) =>
    places.includes(i);
const all: Which = () => true;
const odd: Which = (i) => i % 2 === 1;
const even: Which = (i) => i % 2 === 0;
const thirdOn: Which = (i) => i > 1 && i % 2 === 0;
const table = (...lines: readonly [names: string, which: Which][]): ReadonlyMap<string, Which> =>
  new Map(lines.flatMap(([names, which]) => names.split(" ").map((name) => [name, which] as const)));

// The arguments that give an answer for each cell, where they're a range.
const ANSWERED = table(
  [
    "ABS ACOS ACOSH ASIN ASINH ATAN ATANH ATAN2 COS COSH SIN SINH TAN TANH SIGN SQRT EXP LN LOG LOG10 POWER MOD FACT " +
      "COMBIN ROUND ROUNDUP ROUNDDOWN CEILING CEILING.MATH FLOOR FLOOR.MATH INT TRUNC EVEN ODD RADIANS DEGREES BITAND " +
      "BITOR BITXOR YEAR MONTH DAY WEEKDAY ISOWEEKNUM HOUR MINUTE SECOND DATE TIME DATEVALUE TIMEVALUE DATEDIF DAYS " +
      "DAYS360 TEXT VALUE NUMBERVALUE DOLLAR FIXED ROMAN BASE UPPER LOWER PROPER TRIM CLEAN LEN LEFT RIGHT MID FIND " +
      "SEARCH SUBSTITUTE REPLACE REPT EXACT CHAR CODE UNICODE UNICHAR IF IFERROR IFNA NOT ISBLANK ISNUMBER ISTEXT " +
      "ISERROR ISERR ISNA ISLOGICAL ISNONTEXT PMT NORM.S.DIST ADDRESS TO_TEXT TO_DATE TO_PERCENT TO_DOLLARS " +
      "TO_PURE_NUMBER EPOCHTODATE ENCODEURL ISEMAIL ISURL ISBETWEEN REGEXMATCH REGEXTEST REGEXEXTRACT REGEXREPLACE",
    all,
  ],
  ["VLOOKUP HLOOKUP XLOOKUP LOOKUP MATCH XMATCH", at(0)],
  ["COUNTIF SUMIF AVERAGEIF", at(1)],
  ["COUNTIFS", odd],
  ["SUMIFS AVERAGEIFS", thirdOn],
);
// And those for which the engine has to be asked cell by cell.
const ASKED = table(
  ["EDATE EOMONTH WORKDAY WORKDAY.INTL NETWORKDAYS NETWORKDAYS.INTL", at(0, 1)],
  [
    "WEEKNUM YEARFRAC MROUND QUOTIENT ISEVEN ISODD DELTA GESTEP CONVERT T N HYPERLINK TEXTBEFORE TEXTAFTER BIN2DEC " +
      "BIN2HEX BIN2OCT DEC2BIN DEC2HEX DEC2OCT HEX2BIN HEX2DEC HEX2OCT OCT2BIN OCT2DEC OCT2HEX IFS SWITCH CHOOSE",
    all,
  ],
  ["RANK RANK.EQ RANK.AVG", at(0)],
  [
    "LARGE SMALL PERCENTILE PERCENTILE.INC PERCENTILE.EXC QUARTILE QUARTILE.INC QUARTILE.EXC PERCENTRANK " +
      "PERCENTRANK.INC PERCENTRANK.EXC",
    at(1),
  ],
  ["INDEX", at(1, 2)],
  ["MAXIFS MINIFS", thirdOn],
);
// Those that want the cells they're given as they are, for which they are or to leave out the ones that hold no number.
const PLAIN = table(
  ["ROW COLUMN ROWS COLUMNS CELL ISREF AREAS FORMULATEXT ISFORMULA SHEET COUNTBLANK SUBTOTAL AGGREGATE", all],
  [
    "SUM AVERAGE COUNT MAX MIN PRODUCT MEDIAN MODE MODE.SNGL STDEV STDEV.S STDEV.P STDEVP VAR VAR.S VAR.P VARP AND OR " +
      "XOR SUMSQ GEOMEAN HARMEAN DEVSQ AVEDEV",
    all,
  ],
  ["OFFSET INDEX COUNTIF LARGE SMALL", at(0)],
  ["SUMIF AVERAGEIF", at(0, 2)],
  ["COUNTIFS", even],
  ["SUMIFS AVERAGEIFS MAXIFS MINIFS", (i) => !i || odd(i)],
);
// Those that tell a blank cell from one with no words in it, in a range too,
const BLANKS = table(["COUNTA ISBLANK AVERAGEA MAXA MINA", all], ["BYROW BYCOL", at(0)], ["REDUCE SCAN", at(1)]);
// and those that do where they're asked for the cells that aren't blank.
const FILLED = table(
  ["COUNTIF SUMIF AVERAGEIF", at(0)],
  ["COUNTIFS", even],
  ["SUMIFS AVERAGEIFS MAXIFS MINIFS", odd],
  ["SUBTOTAL AGGREGATE", (i) => i > 0],
);
const FOR_FILLED = /^\s*(?:"(?:<>|\*)"|3|103)\s*$/;
// What these choose by: where that's one, they give what they're given.
const CHOOSES = table(["IFS", even], ["SWITCH", (i) => !i || odd(i)], ["CHOOSE", at(0)]);
/** Those whose answer is some of what they're given, in these arguments. */
export const GIVES = table(
  ["", all], // parentheses
  [`ARRAYFORMULA HSTACK VSTACK FLATTEN IFERROR IFNA ${CELLS}`, all],
  [
    "SORT SORTBY SORTN UNIQUE TRANSPOSE TOCOL TOROW TAKE DROP CHOOSEROWS CHOOSECOLS ARRAY_CONSTRAIN INDEX OFFSET",
    at(0),
  ],
  ["FILTER WRAPROWS WRAPCOLS", at(0, 2)],
  ["EXPAND", at(0, 3)],
  ["IF LOOKUP", at(1, 2)],
  ["VLOOKUP HLOOKUP", at(1)],
  ["XLOOKUP", at(2, 3)],
  ["CHOOSE", (i) => i > 0],
  ["IFS", odd],
  ["SWITCH", (i) => i > 1],
);
// Those of them that give one of two or more, as it is.
const PICKS = new Set(["", "ARRAYFORMULA", "IF", "IFERROR", "IFNA", "IFS", "SWITCH", "CHOOSE"]);
// Those that give a range whatever they're given.
const ARRAYS = new Set(
  (
    "FILTER SORT SORTBY SORTN UNIQUE TRANSPOSE HSTACK VSTACK TOCOL TOROW WRAPROWS WRAPCOLS TAKE DROP EXPAND CHOOSEROWS " +
    "CHOOSECOLS FLATTEN ARRAY_CONSTRAIN SEQUENCE RANDARRAY SPLIT TEXTSPLIT MAP BYROW BYCOL SCAN MAKEARRAY MMULT MUNIT " +
    "MINVERSE FREQUENCY LINEST LOGEST TREND GROWTH"
  ).split(" "),
);
/** Those whose range is as long as what's in the cells makes it, and not as the ranges that they're given. */
export const SIZED = new Set("FILTER UNIQUE SORTN TOCOL TOROW TAKE DROP ARRAY_CONSTRAIN QUERY".split(" "));
/** Those that give a date. The engine doesn't say that they do, but where a date and a number are added up it does. */
export const DATED = new Set("EDATE EOMONTH WORKDAY WORKDAY.INTL TODAY NOW TO_DATE EPOCHTODATE".split(" "));
const DAY_0 = "DATE(1900,1,0)+";
/** Google's functions for signs. */
const SIGNS: Readonly<Record<string, string>> = {
  ...{ ADD: "+", MINUS: "-", MULTIPLY: "*", DIVIDE: "/", POW: "^" },
  ...{ EQ: "=", NE: "<>", GT: ">", GTE: ">=", LT: "<", LTE: "<=" },
};
const BEFORE: Readonly<Record<string, string>> = { UMINUS: "-", UPLUS: "+" };
export const isSign = (name: string): boolean => Object.hasOwn(SIGNS, name) || Object.hasOwn(BEFORE, name);

/** Whether there's more than one cell to what it comes to. */
export function many(parts: Parts): boolean {
  return parts.some((p) => {
    if (typeof p === "string") return false;
    if (isRef(p)) return !!p.b && (p.a.row !== p.b.row || p.a.col !== p.b.col);
    if (ARRAYS.has(p.name) || (p.name === "{" && p.args.length > 1)) return true;
    if (p.name === "INDIRECT") return p.args[0].some((a) => typeof a === "string" && a.includes(":"));
    const isThem = !p.name || p.name === "{" || p.name === "ARRAYFORMULA" || p.name === CELLS;
    const which = isThem ? all : (ANSWERED.get(p.name) ?? ASKED.get(p.name));
    return !!which && p.args.some((a, i) => which(i) && many(a));
  });
}
// Whether some of what it comes to is cells that it names as they are, so that there may be blank ones.
function hasCells(parts: Parts): boolean {
  const p = only(parts);
  if (!isCall(p)) return isRef(p);
  if (p.name === NOTHING || p.name === "INDIRECT") return true;
  const which = GIVES.get(p.name);
  return !!which && p.args.some((a, i) => which(i) && hasCells(a));
}

/* ---------- one call ---------- */

const CONSTANT = /^\s*(?:[+-]?\s*(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?|"(?:[^"]|"")*"|true|false|#[\w/]+[!?]?)\s*$/i;
const isConstant = (parts: Parts): boolean =>
  parts.length === 1 && typeof parts[0] === "string" && CONSTANT.test(parts[0]);
// A whole number, or some that are added up: 5-1.
function wholeIn(parts: Parts | undefined): number | undefined {
  const text = parts?.every((p) => typeof p === "string") ? parts.join("").replace(/\s/g, "") : "";
  if (!/^[+-]?\d+(?:[+-]\d+)*$/.test(text)) return undefined;
  return text.match(/[+-]?\d+/g)!.reduce((sum, n) => sum + Number(n), 0);
}
const inside = (...parts: Part[]): Call => call("", parts);

// An array that's written out: the engine has one of numbers and texts alone.
function array(c: Call): Part {
  if (c.args.every(isConstant)) return c;
  const rows: Parts[][] = [[c.args[0]]];
  c.args.slice(1).forEach((a, i) => (c.signs[i] === ";" ? rows.push([a]) : rows.at(-1)!.push(a)));
  const stack = (name: string, some: Parts[]): Parts => (some.length === 1 ? some[0] : [call(name, ...some)]);
  return call(
    "",
    stack(
      "VSTACK",
      rows.map((row) => stack("HSTACK", row)),
    ),
  );
}
// The number of each row, or column, of a range, where the engine has the first alone. And how many there are. Those say
// nothing of what's in the cells, so a formula may ask it of its own.
function numbered(c: Call): Part {
  const p = only(c.args[0] ?? []);
  const down = c.name.startsWith("ROW");
  const list = (n: Parts, first: Parts) =>
    down ? call("SEQUENCE", n, ["1"], first) : call("SEQUENCE", ["1"], n, first);
  const all = c.name.endsWith("S");
  if (!all && isCall(p) && (p.name === "INDIRECT" || p.name === "OFFSET"))
    return list([call(down ? "ROWS" : "COLUMNS", [p])], [c]);
  if (!isRef(p)) return c;
  const [from, to] = [p.a, p.b ?? p.a].map((x) => (down ? x.row : x.col));
  if (from === null || to === null) return c;
  return all ? `${to - from + 1}` : from === to ? `${from + 1}` : list([`${to - from + 1}`], [`${from + 1}`]);
}
const sizeOf = (r: Ref): [rows: number, columns: number] => {
  const b = r.b ?? r.a;
  return [b.row! - r.a.row! + 1, b.col! - r.a.col! + 1];
};
// The range of `r`'s first cell and so many rows and columns.
function sized(r: Ref, rows: number, columns: number): Ref {
  const b = { ...r.a, row: r.a.row! + rows - 1, col: r.a.col! + columns - 1 };
  return { ...r, b: rows === 1 && columns === 1 ? null : b };
}
const isWhole = (p: Part | undefined): p is Ref =>
  isRef(p) && [p.a, p.b ?? p.a].every((x) => x.row != null && x.col != null);
// What's so many rows and columns from a cell, where the formula says how many: the engine takes the cell for one that it
// goes by, and that may be its own.
function offset(c: Call): Part {
  const from = only(c.args[0] ?? []);
  if (!isWhole(from) || c.args.length < 3) return c;
  const [own, given] = [sizeOf(from), c.args.slice(1).map((a) => (a.length ? wholeIn(a) : null))];
  if (given.includes(undefined)) return c;
  const [down, right] = [given[0] ?? 0, given[1] ?? 0];
  const [rows, columns] = [given[2] ?? own[0], given[3] ?? own[1]];
  const top = from.a.row! + down + (rows < 0 ? rows + 1 : 0);
  const left = from.a.col! + right + (columns < 0 ? columns + 1 : 0);
  if (top < 0 || left < 0 || !rows || !columns || left + Math.abs(columns) > COLUMNS_MAX) return LOST;
  return sized({ ...from, a: { ...from.a, row: top, col: left } }, Math.abs(rows), Math.abs(columns));
}
// The cells to add up are as many as those that are looked at, however many are named.
function added(c: Call): Part {
  const [of, sum] = [only(c.args[0] ?? []), only(c.args[2] ?? [])];
  if (!isWhole(of) || !isWhole(sum)) return c;
  return { ...c, args: [c.args[0], c.args[1], [sized(sum, ...sizeOf(of))]] };
}

/** Where a formula is, by its tab's name. */
export interface Own {
  tab: string;
  y: number;
  x: number;
}
class Fitting {
  #names = 0;
  #own: Own;
  constructor(own: Own) {
    this.#own = own;
  }
  parts(parts: Parts, top = false): Parts {
    const alone = top && !!only(parts);
    const beside = (i: number) => /:\s*$/.test(String(parts[i - 1])) || /^\s*:/.test(String(parts[i + 1]));
    const out = parts.map((p, i) => {
      if (!isCall(p)) return p;
      const to = this.#call(p, alone);
      return isRef(to) && to.b && beside(i) ? p : to;
    });
    // From one cell to another: a range.
    for (let i = out.length - 2; i > 0; i--) {
      const [a, b] = [out[i - 1], out[i + 1]];
      if (out[i] !== ":" || !isRef(a) || !isRef(b) || a.b || b.b || (b.tab !== null && b.tab !== a.tab)) continue;
      const [rows, cols] = [
        [a.a.row!, b.a.row!],
        [a.a.col!, b.a.col!],
      ];
      const corner = (which: (...n: number[]) => number) => ({ ...a.a, row: which(...rows), col: which(...cols) });
      out.splice(i - 1, 3, { ...a, a: corner(Math.min), b: corner(Math.max) });
    }
    return out;
  }
  // `top`: what it gives is what the formula comes to.
  #call(was: Call, top: boolean): Part {
    const { name } = was;
    const through: Which = top && PICKS.has(name) ? GIVES.get(name)! : () => false;
    // Google's leave a blank where it isn't said what to put there, and where there's an error if that isn't said.
    const blank: Parts = [top ? '""' : call(NOTHING)];
    const args = was.args.map((a, i) =>
      !a.length && i && PICKS.has(name) && GIVES.get(name)!(i) ? blank : this.parts(a, through(i)),
    );
    const c: Call = { ...was, args };
    const [a, b] = c.args;
    const one = c.args.length === 1;
    if (name === "{") return array(c);
    if (name === "ARRAYFORMULA" && one) return { ...c, name: "" };
    if ((name === "IFERROR" || name === "IFNA") && one) return call(name, a, blank);
    if (one && Object.hasOwn(BEFORE, name)) return inside(BEFORE[name], inside(...a));
    if (c.args.length === 2 && Object.hasOwn(SIGNS, name)) return inside(inside(...a), SIGNS[name], inside(...b));
    if (name === "CONCATENATE") return { ...c, name: "CONCAT" };
    if ((name === "ROW" || name === "COLUMN") && !a.length)
      return `${(name === "ROW" ? this.#own.y : this.#own.x) + 1}`;
    if (/^(?:ROW|COLUMN)S?$/.test(name) && one) return numbered(c);
    if (name === "INDEX") return this.#picked(c) ?? this.#each(c);
    if (name === "OFFSET") return offset(c);
    if ((name === "SUMIF" || name === "AVERAGEIF") && c.args.length === 3) return added(c);
    if (ASKED.has(name)) return this.#each(c);
    return DATED.has(name) ? inside(DAY_0, c) : c;
  }
  // INDEX(C:C,ROW()-1) in column C goes by the cell above it alone, where the engine takes it to go by its own.
  #picked(c: Call): Ref | null {
    const from = only(c.args[0]);
    const { tab, y, x } = this.#own;
    if (!isWhole(from) || (from.tab !== null && from.tab.toLowerCase() !== tab.toLowerCase())) return null;
    const [rows, columns] = sizeOf(from);
    const [top, left] = [from.a.row!, from.a.col!];
    if (y < top || y >= top + rows || x < left || x >= left + columns) return null;
    const [n, m] = [wholeIn(c.args[1]), wholeIn(c.args[2])];
    const [down, right] = c.args.length > 2 ? [n, m] : columns === 1 ? [n, 1] : rows === 1 ? [1, n] : [];
    if (!down || !right || down < 1 || right < 1 || down > rows || right > columns) return null;
    return sized({ ...from, a: { ...from.a, row: top + down - 1, col: left + right - 1 } }, 1, 1);
  }
  // One that's asked for each cell of the ranges it's given.
  #each(c: Call): Part {
    const dated = (some: Call): Part => (DATED.has(c.name) ? inside(DAY_0, some) : some);
    const some = c.args.map((a, i) => ASKED.get(c.name)!(i) && many(a));
    const by = CHOOSES.get(c.name) ?? all;
    if (!some.some((is, i) => is && by(i)) || (c.name === "INDEX" && some[1] && some[2])) return dated(c);
    // CHOOSE({1,2},…) puts ranges side by side.
    const which = only(c.args[0]);
    if (c.name === "CHOOSE" && isCall(which) && which.name === "{" && some.slice(1).includes(true)) {
      const picks = which.args.map((a) => c.args[wholeIn(a) ?? 0]);
      if (picks.every((a, i) => a && i < which.args.length && wholeIn(which.args[i])))
        return call(which.signs.startsWith(";") ? "VSTACK" : "HSTACK", ...picks);
    }
    const names: Parts[] = [];
    const args = c.args.map((a, i) => {
      if (!some[i]) return a;
      names.push([`RELIC_${++this.#names}`]);
      return names.at(-1)!;
    });
    const given = c.args.filter((_, i) => some[i]);
    return call("MAP", ...given, [call("LAMBDA", ...names, [dated(call(c.name, ...args))])]);
  }
}
/** What's `fitted`, where cells that a formula filled with a blank are blank: a number times one is 0, and not an error. */
export function blankly(parts: Parts, as: Wanted = "one"): Parts {
  const isAlone = !!only(parts);
  const beside = (i: number) => /:\s*$/.test(String(parts[i - 1])) || /^\s*:/.test(String(parts[i + 1]));
  return parts.map((p, i) => {
    if (typeof p === "string") return p;
    const how = isAlone ? as : beside(i) ? "cells" : "each";
    const out = isCall(p) ? { ...p, args: p.args.map((a, n) => blankly(a, wanted(p, n))) } : p;
    const isBlank = how !== "cells" && hasCells([p]) && (how === "each" || !many([p]));
    return isBlank ? call(CELL, [out]) : out;
  });
}
// What's wanted of the cells that something is given: what one holds, or what each of them does, or those as they are.
type Wanted = "one" | "each" | "cells";
function wanted({ name, args }: Call, i: number): Wanted {
  if (FILLED.get(name)?.(i) && args.some((a) => FOR_FILLED.test(textOf(a)))) return "each";
  if (PLAIN.get(name)?.(i)) return "cells";
  if (name === "LET" ? odd(i) : name === "MAP") return i < args.length - 1 ? "each" : "one";
  return (ANSWERED.get(name) ?? ASKED.get(name) ?? BLANKS.get(name))?.(i) ? "each" : "one";
}
/** The parts of a formula as the engine wants them. Its ranges have an end each (`addressed`). */
export function fitted(parts: Parts, own: Own): Parts {
  const out = new Fitting(own).parts(parts, true);
  return many(out) && hasCells(out) ? [call(CELLS, out)] : out;
}
