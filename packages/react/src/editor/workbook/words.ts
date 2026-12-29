// What typed words become: a number, a date, a tick, or words as they are; and a cell as the words that make it again.

import { cellText } from "../../sheet-cells.js";
import { formatNumber, isDateFormat, marksOf, plainNumber } from "../../sheet-values.js";
import { cellOf, formatOf, isFormula, optionsOf, shown, typeOf, valueOf } from "./cells.js";
import type { Cell, Column, SheetRow } from "./cells.js";

type Look = Partial<Column> | null | undefined;

/** A cell's words as they're shown in its column. */
export const shownIn = (c: Cell | null | undefined, col: Look, locale: string): string =>
  c == null ? "" : cellText(c, formatOf(col), locale);
export const shownOf = (r: SheetRow | null | undefined, col: Column, locale: string): string =>
  shownIn(cellOf(r, col.id), col, locale);

/**
 * The format that shows `n` as `s`, guessed from the two ("$1,200.00" of 1200 is $#,##0.00), or null when none does: so a
 * number that's pasted keeps its look, and one that's typed beside it gets that.
 */
export function formatFrom(n: number, s: string, locale: string): string | null {
  const says = s.trim();
  const fits = (format: string): string | null => (formatNumber(n, format, locale) === says ? format : null);
  const powers = /^-?\d(?:\D(\d+))?E[+-](\d+)$/.exec(says);
  if (powers) return fits(`0${powers[1] ? `.${"0".repeat(powers[1].length)}` : ""}E+${"0".repeat(powers[2].length)}`);
  const { point, group } = marksOf(locale);
  const plain = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`^(\\D*?)(\\d[\\d${plain(group)}]*)(?:${plain(point)}(\\d+))?(\\D*)$`).exec(says);
  if (!m) return null;
  const [, before, whole, part = "", after] = m;
  const say = (x: string) =>
    !x || /^[$€£¥%+ ()-]+$/.test(x) ? x : x.replace(/[^$€£¥%]+/g, (y) => `"${y.replace(/"/g, "")}"`);
  const lead = before.replace(/^-/, "").replace(/-$/, "");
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
  const t = s.trim().toLowerCase();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(t);
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return isDayFirst(locale) ? realDate(y, +m[2], +m[1]) : realDate(y, +m[1], +m[2]);
  }
  const month = (w: string) => MONTHS.findIndex((x) => x.startsWith(w === "sept" ? "sep" : w)) + 1;
  const year = (y: string | undefined) => (y ? +y : now.getFullYear());
  m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/.exec(t);
  if (m && month(m[1])) return realDate(year(m[3]), month(m[1]), +m[2]);
  m = /^(\d{1,2}) ([a-z]{3,9})\.?(?:,? (\d{4}))?$/.exec(t);
  return m && month(m[2]) ? realDate(year(m[3]), month(m[2]), +m[1]) : null;
}
export function timeFrom(s: string): string | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?$/i.exec(s.trim());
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
  let t = s.trim().replace(/[\u00a0\u202f]/g, " ");
  const negative = /^\(.*\)$/.test(t);
  if (negative) t = t.slice(1, -1).trim();
  const sign = /^[+-]/.exec(t)?.[0] ?? "";
  t = t.slice(sign.length).trim();
  const money = /^(R\$|US\$|\$|€|£|¥)\s?/.exec(t)?.[1] ?? "";
  if (money) t = t.slice(money.length).trim();
  const after = /\s?(%|€|£)$/.exec(t);
  if (after) t = t.slice(0, after.index);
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
  const n = Number(t) * (negative ? -1 : 1) * (sign === "-" ? -1 : 1);
  if (!Number.isFinite(n)) return null;
  const zeros = places ? `.${"0".repeat(places)}` : "";
  if (after?.[1] === "%") return { n: Number((n / 100).toPrecision(15)), format: `0${zeros}%` };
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
  const hundredth = (n: number) => `${plainNumber(Number((n * 100).toPrecision(15)), locale)}%`;
  const looks = formatOf(col);
  if (typeof v === "number")
    return /%/.test(looks ?? "") && !isDateFormat(looks) ? hundredth(v) : plainNumber(v, locale);
  if (v && typeof v === "object" && !Array.isArray(v)) {
    if ("number" in v) return /%$/.test(v.shown) ? hundredth(v.number) : plainNumber(v.number, locale);
    if ("markdown" in v) return v.markdown;
    if ("dateTime" in v) return v.dateTime.replace("T", " ");
  }
  const s = shown(v);
  if (typeof v !== "string" || typeOf(col) === "text" || typeOf(col) === "dropdown") return s;
  return typed(s, col, locale).cell === s ? s : `'${s}`;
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
