// What a sheet is made of, as the format has it: tabs with their columns, rows of cells, and what a cell holds. Rows and
// columns go by ids, and what people see (B7) is where they are now.
//
// No DOM and no React in this folder: the page, the editor's frame and its calculator read a sheet alike. What a file says
// may be anything, so what's kept as it came is `unknown` here, and read through a function that knows what to make of it.

import { letters, type Area } from "../../sheet-cells.js";
import { formatMoment, plainMarkdown } from "../../sheet-values.js";
import { isObj } from "../rows.js";

export { letters, type Area };

export const TABS_MAX = 200;
export const COLUMNS_MAX = 702; // to ZZ
export const ROWS_MAX = 25_000; // over all its tabs
export const OPTIONS_MAX = 100;
export const CHARTS_MAX = 20; // in a tab
export const SERIES_MAX = 8; // in a chart
export const TEXT_MAX = 32_767;
export const FORMULA_MAX = 8192;
export const WIDTH = 120;

export const HUES = ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"] as const;
export const TYPES = ["text", "number", "checkbox", "dropdown", "date", "time", "dateTime", "person"] as const;
export type ColumnType = (typeof TYPES)[number];
export interface Option {
  label: string;
  color?: string; // a hue, or #rrggbb
}
/** Where a column is among its tab's, a tab among the sheet's: a key that sorts as text. In a file, the list says it. */
export const PLACE = "#";
export interface Column {
  readonly [PLACE]: string;
  readonly id: string;
  readonly width?: unknown;
  // What its cells under a header hold. None: whatever is typed.
  readonly type?: unknown;
  readonly options?: unknown;
  readonly several?: unknown;
  // How its numbers and dates are shown: "$#,##0.00" (values.ts).
  readonly format?: unknown;
  readonly style?: unknown;
}
export interface Tab {
  readonly [PLACE]: string;
  readonly id: string;
  readonly name: string;
  readonly columns: readonly Column[];
  readonly frozen?: unknown;
  readonly conditionalFormats?: unknown;
  readonly charts?: unknown;
}
export interface Shape {
  readonly locale?: unknown;
  readonly timeZone?: unknown;
  readonly tabs: readonly Tab[];
}
export type NewColumn = Omit<Column, typeof PLACE>;
export type NewTab = Omit<Tab, typeof PLACE | "columns"> & { readonly columns: readonly NewColumn[] };

export const widthOf = (c: Column): number =>
  typeof c.width === "number" && c.width >= 8 ? Math.min(2000, Math.round(c.width)) : WIDTH;
export const typeOf = (c: Partial<Column> | null | undefined): ColumnType | undefined =>
  TYPES.find((type) => type === c?.type);
export const formatOf = (c: Partial<Column> | null | undefined): string | undefined =>
  typeof c?.format === "string" && c.format ? c.format : undefined;
const optionsRead = new WeakMap<object, readonly Option[]>();
/** A dropdown's options: those that say something. */
export function optionsOf(c: Partial<Column> | null | undefined): readonly Option[] {
  const list = c?.options;
  if (!Array.isArray(list)) return [];
  let out = optionsRead.get(list);
  if (!out) {
    out = list.flatMap((o: unknown): Option[] =>
      isObj(o) && typeof o.label === "string" && o.label
        ? [{ label: o.label, ...(colorOf(o.color) ? { color: colorOf(o.color) } : {}) }]
        : [],
    );
    optionsRead.set(list, out);
  }
  return out;
}
export const colorOf = (v: unknown): string | undefined =>
  typeof v === "string" && ((HUES as readonly string[]).includes(v) || /^#[0-9a-f]{6}$/i.test(v)) ? v : undefined;
const held = (v: unknown, most: number): number => (typeof v === "number" && v > 0 ? Math.min(most, Math.floor(v)) : 0);
/** How many rows and columns a tab holds in place. */
export const frozenOf = (t: Tab): { rows: number; columns: number } =>
  isObj(t.frozen) ? { rows: held(t.frozen.rows, 50), columns: held(t.frozen.columns, 20) } : { rows: 0, columns: 0 };
export const localeOf = (shape: Shape): string => {
  try {
    if (typeof shape.locale === "string")
      return Intl.getCanonicalLocales(shape.locale.replaceAll("_", "-"))[0] ?? "en-US";
  } catch {}
  return "en-US";
};
export const zoneOf = (shape: Shape): string | undefined => {
  try {
    if (typeof shape.timeZone === "string" && new Intl.DateTimeFormat("en-US", { timeZone: shape.timeZone }))
      return shape.timeZone;
  } catch {}
  return undefined;
};

/* ---------- a cell ---------- */

export interface Person {
  user: string;
  name: string;
}
export type Value =
  | number
  | boolean
  | string
  | { number: number; shown: string }
  | { markdown: string }
  | { date: string }
  | { time: string }
  | { dateTime: string }
  | Person
  | Person[]
  | { error: string };
export interface Formula {
  formula: string;
  value: Value | null;
  // How its value is shown, where that isn't how its column shows one: a share among amounts.
  format?: string;
  // Its value is the one it came with: the calculator lacks something it uses.
  kept?: true;
}
/** `spill`: the cell whose formula fills this one. */
export interface Spill {
  spill: string;
  value: Value;
}
export type Cell = Value | Formula | Spill;
export type Cells = Readonly<Record<string, Cell>>;
/** `at` sorts between its neighbors' (keysBetween). The rest of what a row says is here as it came. */
export interface SheetRow {
  readonly id: string;
  readonly at: string;
  readonly cells: Cells;
  readonly head?: unknown;
  readonly style?: unknown;
  readonly styles?: unknown;
  readonly merged?: unknown;
}
export const isFormula = (c: unknown): c is Formula => isObj(c) && typeof c.formula === "string";
export const isSpill = (c: unknown): c is Spill => isObj(c) && typeof c.spill === "string";
export const isHead = (r: { head?: unknown } | null | undefined): boolean => r?.head === true;
/** What a row has in a column. */
export const cellOf = (r: { readonly cells: Cells } | null | undefined, column: string): Cell | undefined =>
  r && Object.hasOwn(r.cells, column) ? r.cells[column] : undefined;
/** What a cell comes to. */
export const valueOf = (c: Cell | null | undefined): Value | null =>
  c == null || c === "" ? null : isFormula(c) || isSpill(c) ? (c.value ?? null) : c;
/** A formula where `was` one is shown as that was. */
export const inPlaceOf = (c: Cell | null, was: Cell | null | undefined): Cell | null =>
  isFormula(c) && !c.format && isFormula(was) && was.format ? { ...c, format: was.format } : c;

const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
export const isMarkdown = (v: unknown): boolean => isObj(v) && typeof v.markdown === "string";
export const isPerson = (v: unknown): v is Person =>
  isObj(v) && typeof v.user === "string" && typeof v.name === "string";
/** What's wrong with a cell that's to be put in, or null. */
export function cellProblem(c: unknown): string | null {
  if (typeof c === "number") return Number.isFinite(c) ? null : "a number that isn't one";
  if (typeof c === "boolean") return null;
  if (typeof c === "string")
    return !c ? "no words" : c.length > TEXT_MAX ? `over ${TEXT_MAX.toLocaleString("en-US")} characters` : null;
  if (Array.isArray(c)) return c.length && c.length <= 40 && c.every(isPerson) ? null : "a list that isn't of people";
  if (!isObj(c)) return "nothing a cell can hold";
  if (isFormula(c)) {
    if (!c.formula.startsWith("=")) return "a formula that doesn't start with =";
    if (c.formula.length > FORMULA_MAX) return `a formula of over ${FORMULA_MAX.toLocaleString("en-US")} characters`;
    return c.value == null ? null : cellProblem(c.value);
  }
  if (isSpill(c)) return cellProblem(c.value);
  if ("number" in c) return Number.isFinite(c.number) && typeof c.shown === "string" ? null : "a number that isn't one";
  if ("markdown" in c)
    return typeof c.markdown === "string" && c.markdown ? cellProblem(c.markdown) : "a text that isn't one";
  if ("date" in c) return DATE.test(String(c.date)) ? null : "a date that isn't one";
  if ("time" in c) return TIME.test(String(c.time)) ? null : "a time that isn't one";
  if ("dateTime" in c) {
    const [date, time = ""] = String(c.dateTime).split("T");
    return DATE.test(date) && TIME.test(time) ? null : "a date and time that isn't one";
  }
  if ("error" in c) return typeof c.error === "string" ? null : "an error that isn't one";
  return isPerson(c) ? null : "something a cell can't hold";
}

const words = (v: unknown): string => (typeof v === "string" ? v : "");
/** A cell's words, as someone reads them where nothing says how its numbers look. */
export function shown(c: Cell | null | undefined): string {
  const v = valueOf(c);
  if (v == null) return "";
  if (typeof v === "number")
    return Number.isInteger(v) && Math.abs(v) < 1e15 ? String(v) : String(Number(v.toPrecision(12)));
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((p) => (isObj(p) ? words(p.name) : words(p))).join(", ");
  if ("shown" in v) return words(v.shown);
  if ("markdown" in v) return plainMarkdown(words(v.markdown));
  if ("date" in v || "time" in v || "dateTime" in v) return formatMoment(v, undefined);
  if ("error" in v) return words(v.error);
  return words(v.name);
}
/* ---------- ids and names ---------- */

const ID_LETTERS = "0123456789abcdefghijklmnopqrstuvwxyz";
export const newId = (prefix: string): string =>
  prefix + Array.from({ length: 8 }, () => ID_LETTERS[Math.floor(Math.random() * 36)]).join("");
/** One that's the same for everybody who makes it `of` the same. */
export const idFor = (prefix: string, of: string): string => {
  const half = (start: number): string => {
    let n = start;
    for (let i = 0; i < of.length; i++) n = Math.imul(n ^ of.charCodeAt(i), 16777619);
    return (n >>> 0).toString(36).padStart(7, "0");
  };
  return prefix + half(2166136261) + half(709607);
};
/** What's wrong with a tab's new name, or null. */
export const nameProblem = (name: string, others: readonly string[]): string | null =>
  !name || name.length > 100
    ? "A tab's name has 1 to 100 characters."
    : /[[\]*?:\\/]/.test(name)
      ? "A tab's name can't have [ ] * ? : \\ or /."
      : others.some((x) => x.toLowerCase() === name.toLowerCase())
        ? `There's a tab called "${name}" already.`
        : null;
/** A tab with nothing in it yet: columns to type in. */
export const blankTab = (id: string, name: string): NewTab => ({
  id,
  name,
  columns: Array.from({ length: 26 }, (_, i) => ({ id: letters(i).toLowerCase() })),
});

/* ---------- addresses ---------- */

export const columnAt = (s: string): number =>
  [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
export const address = (row: number, column: number): string => `${letters(column)}${row + 1}`;
export const rangeOf = (a: Area): string =>
  a.top === a.bottom && a.left === a.right
    ? address(a.top, a.left)
    : `${address(a.top, a.left)}:${address(a.bottom, a.right)}`;
export const meet = (a: Area, b: Area): boolean =>
  a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
export const within = (inner: Area, outer: Area): boolean =>
  inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
/** Which of some areas a place is in, where no two of them overlap. */
export class Areas<T extends { readonly area: Area }> {
  readonly all: readonly T[];
  #near = new Map<number, T[]>(); // by row, 64 at a time
  constructor(all: readonly T[]) {
    this.all = all;
    for (const one of all)
      for (let n = one.area.top >> 6; n <= one.area.bottom >> 6; n++) {
        const some = this.#near.get(n);
        if (some) some.push(one);
        else this.#near.set(n, [one]);
      }
  }
  at(row: number, column: number): T | undefined {
    return this.#near
      .get(row >> 6)
      ?.find(({ area: a }) => row >= a.top && row <= a.bottom && column >= a.left && column <= a.right);
  }
}

/* ---------- order ---------- */

// Keys that sort as text, any number of them between two others. One is a whole number, whose first letter says how long
// it is (a0, a1 … az, b00), then a fraction: so adding at either end makes the next number, not a longer key.
const D = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const wholeLength = (c: string): number => (c >= "a" ? c.charCodeAt(0) - 95 : 92 - c.charCodeAt(0));
const wholeOf = (k: string): string => k.slice(0, wholeLength(k[0]));
function step(whole: string, by: 1 | -1): string {
  const digits = [...whole.slice(1)];
  for (let i = digits.length - 1; i >= 0; i--) {
    const d = D.indexOf(digits[i]) + by;
    if (d >= 0 && d < 62) {
      digits[i] = D[d];
      return whole[0] + digits.join("");
    }
    digits[i] = by > 0 ? "0" : "z";
  }
  // Past the last number of its length: one longer, or on the other side of a0 (Zz), one shorter.
  const c = whole[0];
  const next = String.fromCharCode(c.charCodeAt(0) + by);
  if (by > 0) return c === "Z" ? "a0" : c < "Z" ? next + digits.slice(1).join("") : `${next}${digits.join("")}0`;
  return c === "a" ? "Zz" : c > "a" ? next + digits.slice(1).join("") : `${next}${digits.join("")}z`;
}
// A fraction between two (b "": up to the next whole number). Neither ends in 0.
function middle(a: string, b: string): string {
  if (b) {
    let n = 0;
    while ((a[n] || "0") === b[n]) n++;
    if (n) return b.slice(0, n) + middle(a.slice(n), b.slice(n));
  }
  const x = a ? D.indexOf(a[0]) : 0;
  const y = b ? D.indexOf(b[0]) : 62;
  if (y - x > 1) return D[Math.round((x + y) / 2)];
  return b.length > 1 ? b[0] : D[x] + middle(a.slice(1), "");
}
export function keyBetween(a: string | null, b: string | null): string {
  if (a == null && b == null) return "a0";
  if (a == null) {
    const w = wholeOf(b!);
    return w < b! ? w : step(w, -1);
  }
  const w = wholeOf(a);
  const f = a.slice(w.length);
  if (b == null) return step(w, 1);
  const v = wholeOf(b);
  if (w === v) return w + middle(f, b.slice(v.length));
  const next = step(w, 1);
  return next < b ? next : w + middle(f, "");
}
export function keysBetween(a: string | null, b: string | null, n: number): string[] {
  if (n <= 0) return [];
  if (a == null || b == null) {
    const out: string[] = [];
    let k = b == null ? a : b;
    for (let i = 0; i < n; i++) out.push((k = b == null ? keyBetween(k, null) : keyBetween(null, k)));
    return b == null ? out : out.reverse();
  }
  const k = keyBetween(a, b);
  const left = Math.floor((n - 1) / 2);
  return [...keysBetween(a, k, left), k, ...keysBetween(k, b, n - 1 - left)];
}
const KEY = /^[a-zA-Z][0-9A-Za-z]{1,119}$/;
/** Keys for `n` between two, or null where there's no room, or the two aren't keys of this kind. */
export function room(a: string | null, b: string | null, n: number): string[] | null {
  if ((a != null && !KEY.test(a)) || (b != null && !KEY.test(b)) || (a != null && b != null && a >= b)) return null;
  const whole = (k: string | null) => k == null || wholeOf(k).length === wholeLength(k[0]);
  if (!whole(a) || !whole(b)) return null;
  const keys = keysBetween(a, b, n);
  const all = [...(a == null ? [] : [a]), ...keys, ...(b == null ? [] : [b])];
  return keys.every((k) => KEY.test(k)) && all.every((k, i) => !i || all[i - 1] < k) ? keys : null;
}
// In order, two at one place by their ids, so every copy has them alike.
export const inOrder = (a: { at: string; id: string }, b: { at: string; id: string }): number =>
  a.at < b.at ? -1 : a.at > b.at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
/** `list` with new places for those that lack one, given where they go: spread out again where there's no room. */
export function withPlaces<T>(list: readonly T[], placeOf: (one: T) => string, to: (one: T, place: string) => T): T[] {
  const out = [...list];
  for (let i = 0; i < out.length; i++) {
    if (placeOf(out[i])) continue;
    let end = i;
    while (end < out.length && !placeOf(out[end])) end++;
    const keys = room(i ? placeOf(out[i - 1]) : null, end < out.length ? placeOf(out[end]) : null, end - i);
    if (!keys) {
      const even = keysBetween(null, null, out.length);
      return out.map((one, n) => (placeOf(one) === even[n] ? one : to(one, even[n])));
    }
    keys.forEach((key, n) => (out[i + n] = to(out[i + n], key)));
    i = end;
  }
  return out;
}
export const rowsPlaced = (list: readonly SheetRow[]): SheetRow[] =>
  withPlaces(
    list,
    (r) => r.at,
    (r, at) => ({ ...r, at }),
  );
