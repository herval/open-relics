// What typed words become: a number, a date, a tick, or words as they are; and a cell as the words that make it again.

import { cellText } from "../../sheet-cells.js";
import { formatNumber, isDateFormat, marksOf, wholeNumber } from "../../sheet-values.js";
import { cellOf, formatOf, isFormula, optionsOf, shown, typeOf, valueOf } from "./cells.js";
import type { Cell, Column, SheetRow } from "./cells.js";

type Look = Partial<Column> | null | undefined;

const MARKS = /[\u200e\u200f\u061c]/g; // that only say which way words go
// Arabic, Persian, Hindi, Bengali and wide digits, by where their 0 is, as these.
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xff10];
const inPlainDigits = (s: string): string =>
  s.replace(MARKS, "").replace(/[^\P{Nd}0-9]/gu, (c) => {
    const code = c.codePointAt(0)!;
    const zero = ZEROS.find((z) => code >= z && code < z + 10);
    return zero === undefined ? c : String(code - zero);
  });

/** A cell's words as they're shown in its column. */
export const shownIn = (c: Cell | null | undefined, col: Look, locale: string): string =>
  c == null ? "" : cellText(c, formatOf(col), locale);
export const shownOf = (r: SheetRow | null | undefined, col: Column, locale: string): string =>
  shownIn(cellOf(r, col.id), col, locale);

/** The same for another program: a number that no format says anything of has all its digits. */
export function saidOut(c: Cell | null | undefined, col: Look, locale: string): string {
  const v = valueOf(c);
  const plain = typeof v === "number" && !formatOf(col) && !(isFormula(c) && c.format);
  if (plain) return wholeNumber(v, locale);
  const s = shownIn(c, col, locale);
  return typeof v === "number" ? s.replace(MARKS, "").replace("\u2212", "-") : s;
}

/**
 * The format that shows `n` as `s`, guessed from the two ("$1,200.00" of 1200 is $#,##0.00), or null when none does: so a
 * number that's pasted keeps its look, and one that's typed beside it gets that.
 */
export function formatFrom(n: number, s: string, locale: string): string | null {
  const says = s.replace(MARKS, "").trim();
  const fits = (format: string): string | null =>
    formatNumber(n, format, locale).replace(MARKS, "") === says ? format : null;
  const powers = /^-?\d(?:\D(\d+))?E[+-](\d+)$/.exec(says);
  if (powers) return fits(`0${powers[1] ? `.${"0".repeat(powers[1].length)}` : ""}E+${"0".repeat(powers[2].length)}`);
  const { point, group } = marksOf(locale);
  const plain = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`^(\\D*?)(\\d[\\d${plain(group)}]*)(?:${plain(point)}(\\d+))?(\\D*)$`).exec(inPlainDigits(says));
  if (!m) return null;
  const [, before, whole, part = "", after] = m;
  const share = /[%٪]/.test(before + after) ? fits(`0${part ? `.${"0".repeat(part.length)}` : ""}%`) : null;
  if (share !== null) return share;
  const say = (x: string) =>
    !x || /^[$€£¥%+ ()-]+$/.test(x) ? x : x.replace(/[^$€£¥%]+/g, (y) => `"${y.replace(/"/g, "")}"`);
  const lead = before.replace(/^[\u2212-]/, "").replace(/[\u2212-]$/, "");
  const digits = (grouped: boolean) => `${grouped ? "#,##0" : "0"}${part ? `.${"0".repeat(part.length)}` : ""}`;
  const money = Math.abs(n) < 1000 && /[$€£¥]/.test(says);
  for (const grouped of whole.includes(group) ? [true] : money ? [true, false] : [false, true]) {
    const found = fits(`${say(lead)}${digits(grouped)}${say(after)}`);
    if (found !== null) return found;
    if (n < 0 && before.includes("(")) {
      const both = `${say(lead.replace("(", ""))}${digits(grouped)}${say(after.replace(")", ""))}`;
      const negative = fits(`${both};(${both})`);
      if (negative !== null) return negative;
    }
  }
  return null;
}

/* ---------- dates and times ---------- */

const pad = (n: number): string => String(n).padStart(2, "0");
const MONTHS = "january february march april may june july august september october november december".split(" ");
const months = new Map<string, Map<string, number>>();
// A language's names for the months, long and short, alone and beside a day.
function monthsOf(locale: string): Map<string, number> {
  let all = months.get(locale);
  if (!all) {
    months.set(locale, (all = new Map()));
    for (const month of ["long", "short"] as const)
      for (const day of [undefined, "numeric"] as const) {
        const format = new Intl.DateTimeFormat(locale, { month, day, timeZone: "UTC" });
        for (let m = 0; m < 12; m++) {
          const name = format.formatToParts(Date.UTC(2027, m, 1)).find((p) => p.type === "month")?.value ?? "";
          if (/\p{L}/u.test(name)) all.set(name.toLowerCase().replace(/\.$/, ""), m + 1);
        }
      }
  }
  return all;
}
const dayFirst = new Map<string, boolean>();
/** Whether 3/4 is the third of April there. */
export function isDayFirst(locale: string): boolean {
  let first = dayFirst.get(locale);
  if (first === undefined) {
    const parts = new Intl.DateTimeFormat(locale).formatToParts(0).map((p) => p.type);
    first = parts.includes("day") && parts.indexOf("day") < parts.indexOf("month");
    dayFirst.set(locale, first);
  }
  return first;
}
function realDate(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  const real = y >= 1000 && y <= 9999 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  return real ? t.toISOString().slice(0, 10) : null;
}
export function dateFrom(s: string, locale: string, now = new Date()): string | null {
  const t = inPlainDigits(s).trim().toLowerCase();
  let m =
    /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t) ??
    /^(\d{4}) ?[年년] ?(\d{1,2}) ?[月월] ?(\d{1,2}) ?[日일]$/.exec(t);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return isDayFirst(locale) ? realDate(y, +m[2], +m[1]) : realDate(y, +m[1], +m[2]);
  }
  // March 4, 4th of March 2027, 4. März 2027, 4 de marzo de 2027: a month by its name, a day, and maybe a year.
  const month = (w: string): number =>
    monthsOf(locale).get(w) ??
    (/^[a-z]{3,9}$/.test(w) ? MONTHS.findIndex((x) => x.startsWith(w === "sept" ? "sep" : w)) + 1 : 0);
  const words = t
    .replace(/[.,،]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(of|de|del)$/.test(w));
  const [first, second, year = String(now.getFullYear())] = words;
  if (words.length < 2 || words.length > 3 || !/^\d{4}$/.test(year)) return null;
  const day = (w: string) => Number(/^(\d{1,2})(?:st|nd|rd|th|er|º)?$/.exec(w)?.[1] ?? 0);
  const [of, on] = day(first) ? [month(second), day(first)] : [month(first), day(second)];
  return of && on ? realDate(+year, of, on) : null;
}
export function timeFrom(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i.exec(inPlainDigits(s).trim());
  if (!m) return null;
  let h = +m[1];
  if (m[4] && (h < 1 || h > 12)) return null;
  if (m[4]) h = (h % 12) + (/p/i.test(m[4]) ? 12 : 0);
  return h < 24 && +m[2] < 60 && +(m[3] || 0) < 60 ? `${pad(h)}:${m[2]}:${m[3] || "00"}` : null;
}

/* ---------- numbers ---------- */

/**
 * A number as people write one: 1,200.50, $1,200, (40), 12%, 1.5e6, as the sheet's locale has them. -> its value, and the
 * format its look asks for.
 */
export function numberFrom(s: string, locale: string): { n: number; format?: string } | null {
  const { point, group } = marksOf(locale);
  let t = inPlainDigits(s)
    .trim()
    .replace(/[\u00a0\u202f]/g, " ");
  // Where both are signs that few keyboards have, these do as well.
  if (!/[.,]/.test(point + group)) t = t.replace(/[.,]/g, (c) => (c === "." ? point : group));
  const negative = /^\(.*\)$/.test(t);
  if (negative) t = t.slice(1, -1).trim();
  const sign = /^[+\u2212-]/.exec(t)?.[0] ?? "";
  t = t.slice(sign.length).trim();
  const money = /^(R\$|US\$|\$|€|£|¥)\s?/.exec(t)?.[1] ?? "";
  if (money) t = t.slice(money.length).trim();
  const before = /^%\s?/.exec(t);
  if (before) t = t.slice(before[0].length);
  const after = /\s?(%|٪|€|£)$/.exec(t);
  if (after) t = t.slice(0, after.index);
  const share = !!before || /[%٪]/.test(after?.[1] ?? "");
  const between = group === "\u202f" || group === "\u00a0" ? " " : group;
  const grouped = t.includes(between);
  if (grouped && !new RegExp(`^\\d{1,3}(\\${between}\\d{2,3})*\\${between}\\d{3}(\\${point}\\d*)?$`).test(t))
    return null;
  t = t.split(between).join("");
  if (point !== ".") {
    if (t.includes(".")) return null;
    t = t.replace(point, ".");
  }
  if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
  const places = /e/i.test(t) ? 0 : (t.split(".")[1] ?? "").length;
  const n = Number(t) * (negative ? -1 : 1) * (sign && sign !== "+" ? -1 : 1);
  if (!Number.isFinite(n)) return null;
  const zeros = places ? `.${"0".repeat(places)}` : "";
  if (share) return { n: Number((n / 100).toPrecision(15)), format: `0${zeros}%` };
  const mark = money.length > 1 ? `"${money}"` : money;
  if (money || after) return { n, format: `${mark}#,##0${zeros}${after ? ` ${after[1]}` : ""}` };
  return grouped ? { n, format: `#,##0${zeros}` } : { n };
}

/* ---------- a cell ---------- */

/**
 * What somebody typed, as a cell holds it in a column: =… is a formula, 'x the words x, and the rest what it reads as.
 * Nothing clears one. `format`: the look that a number was typed with.
 */
export function typed(
  text: string,
  col: Look,
  locale: string,
  now = new Date(),
): { cell: Cell | null; format?: string } {
  if (text.startsWith("'")) return { cell: text.slice(1) || null };
  const t = text.trim();
  if (!t) return { cell: null };
  if (t.startsWith("=") && t.length > 1) return { cell: { formula: t, value: null } };
  const type = typeOf(col);
  if (type === "text") return { cell: text };
  if (type === "dropdown") return { cell: optionNamed(col, t) ?? text };
  const n = numberFrom(t, locale);
  const looks = formatOf(col);
  // 7 where percentages are is 7%.
  if (n && !n.format && /%/.test(looks ?? "")) return { cell: Number((n.n / 100).toPrecision(15)) };
  if (n && !(isDateFormat(looks) && !n.format)) return { cell: n.n, ...(n.format ? { format: n.format } : {}) };
  if (/^(true|false)$/i.test(t)) return { cell: t.toLowerCase() === "true" };
  const date = dateFrom(t, locale, now);
  if (date) return { cell: { date } };
  const time = timeFrom(t);
  if (time) return { cell: { time } };
  const both = /^(.+?)(?:,? (?:at )?|T)(\d{1,2}:\d{2}(?::\d{2})?\s*(?:[ap]m)?)$/i.exec(t);
  const [d, h] = both ? [dateFrom(both[1], locale, now), timeFrom(both[2])] : [null, null];
  return { cell: d && h ? { dateTime: `${d}T${h}` } : text };
}
/** An option by its label, capitals aside, or several where a column has them so; null when one isn't there. */
export function optionNamed(col: Look, text: string): string | null {
  const find = (x: string) => {
    const label = x.trim().toLowerCase();
    return optionsOf(col).find((o) => o.label.toLowerCase() === label)?.label ?? null;
  };
  const one = find(text);
  if (one || col?.several !== true) return one;
  const all = text
    .split(",")
    .filter((x) => x.trim())
    .map(find);
  return all.length && all.every((x) => x) ? [...new Set(all)].join(", ") : null;
}
/** A cell as somebody types it, which typed() makes the same one of. A formula has its addresses already. */
export function asTyped(c: Cell | null | undefined, col: Look, locale: string): string {
  if (c == null) return "";
  if (isFormula(c)) return c.formula;
  const v = valueOf(c);
  const hundredth = (n: number) => `${wholeNumber(Number((n * 100).toPrecision(15)), locale)}%`;
  const looks = formatOf(col);
  if (typeof v === "number")
    return /%/.test(looks ?? "") && !isDateFormat(looks) ? hundredth(v) : wholeNumber(v, locale);
  if (v && typeof v === "object" && !Array.isArray(v)) {
    if ("number" in v) return /[%٪]/.test(v.shown) ? hundredth(v.number) : wholeNumber(v.number, locale);
    if ("markdown" in v) return /^['=]/.test(v.markdown) ? `'${v.markdown}` : v.markdown;
    if ("dateTime" in v) return v.dateTime.replace("T", " ");
  }
  const s = shown(v);
  if (typeof v !== "string") return s;
  const same = typeOf(col) === "dropdown" ? !/^['=]/.test(s) : typed(s, col, locale).cell === s;
  return same ? s : `'${s}`;
}

/* ---------- words between sheets ---------- */

/** A tab's words as a CSV: a cell with the separator, a quotation mark or a line in it is in quotation marks. */
export const csvText = (rows: readonly (readonly string[])[], by = ","): string => {
  const cell = (s: string) => (s.includes(by) || /["\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return rows.map((r) => `${r.map(cell).join(by)}\r\n`).join("");
};
/** A block as spreadsheets copy one: cells between tabs, rows on lines, and a cell with either in quotation marks. */
export function blockFrom(text: string): string[][] {
  const rows: string[][] = [[]];
  const s = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  const quoted = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
  for (let i = 0; i <= s.length; i++) {
    let cell: string;
    quoted.lastIndex = i;
    const m = s[i] === '"' ? quoted.exec(s) : null;
    if (m) {
      cell = m[1].replace(/""/g, '"');
      i += m[0].length;
    } else {
      const from = i;
      while (i < s.length && s[i] !== "\t" && s[i] !== "\n") i++;
      cell = s.slice(from, i);
    }
    rows[rows.length - 1].push(cell);
    if (s[i] === "\n") rows.push([]);
  }
  return rows;
}
