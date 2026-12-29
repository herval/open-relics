import { field, record } from "./data.js";
import { text } from "./files.js";
import { unmarked } from "./markdown.js";
import type { Rows } from "./registry.js";

export type Column = {
  id: string;
  width?: number;
  type?: string;
  format?: string;
  options?: { label: string; color?: string }[];
  several?: boolean;
  style?: unknown;
};
export type Tab = {
  id: string;
  name: string;
  columns: Column[];
  frozen?: { rows?: number; columns?: number };
  conditionalFormats?: unknown;
  charts?: unknown;
};
export type Row = Record<string, unknown>;

export function tabRows(rows: Rows, id: string): Row[] {
  const list = field(rows, id);
  if (Array.isArray(list)) return list.filter(record);
  const ordered = Object.entries(rows)
    .filter(([key]) => key.startsWith(id + "/") && key.split("/").length === 2)
    .map(([, row]) => row)
    .filter(record);
  return ordered.sort((a, b) => (text(a.at) < text(b.at) ? -1 : text(a.at) > text(b.at) ? 1 : 0));
}

export function letters(index: number) {
  let result = "";
  for (let i = index + 1; i; i = Math.floor((i - 1) / 26)) result = String.fromCharCode(65 + ((i - 1) % 26)) + result;
  return result;
}

/** Corners counted from 0, both included. */
export type Area = { top: number; left: number; bottom: number; right: number };
/** B2, B2:D9, or B2:D for all from row 2 down. */
export function areaOf(range: unknown, rows: number): Area | undefined {
  const parts = /^([A-Z]{1,2})([1-9]\d{0,4})(?::([A-Z]{1,2})([1-9]\d{0,4})?)?$/.exec(text(range));
  if (!parts) return;
  const column = (name: string) => [...name].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  const [, first, top, last, bottom] = parts;
  const area = {
    top: Number(top) - 1,
    left: column(first),
    bottom: (last ? (bottom ? Number(bottom) : rows) : Number(top)) - 1,
    right: column(last ?? first),
  };
  return area.bottom < area.top || area.right < area.left ? undefined : area;
}

const numberIn = (pattern: string) => pattern.match(/([#$€£¥]*)([#,0]*0)(?:\.([0#]+))?(%?)/);
/** The most decimals a number has under a format: 2 for 0% too, as 0.25 is 25%. */
export function decimalsOf(pattern: string) {
  const spec = numberIn(pattern);
  return spec ? Math.min((spec[3] ?? "").length, 20) + (spec[4] ? 2 : 0) : undefined;
}
export function formattedNumber(n: number, pattern: string, locale: string) {
  const spec = numberIn(pattern);
  if (!spec) return String(n);
  const digits = spec[3] ?? "";
  const decimals = Math.min(digits.length, 20);
  const { format } = new Intl.NumberFormat(locale, {
    useGrouping: spec[2].includes(","),
    minimumFractionDigits: Math.min(decimals, digits.replace(/#/g, "").length),
    maximumFractionDigits: decimals,
    style: spec[4] ? "percent" : "decimal",
  });
  const symbol = spec[1].replace(/#/g, "");
  // -$310, not $-310.
  const shown = symbol && n < 0 ? "-" + symbol + format(-n) : symbol + format(n);
  return pattern.replace(spec[0], () => shown);
}

function formattedDate(cell: Row, format: string, locale: string) {
  const value = text(cell.date) || text(cell.dateTime) || text(cell.time);
  if (!value || !/[ymdhs]/i.test(format) || /[0#%]/.test(format)) return value;
  const date = new Date((cell.time ? "2000-01-01T" + value : value.includes("T") ? value : value + "T00:00") + "Z");
  if (!Number.isFinite(date.getTime())) return value;
  // The file stores local calendar values without a zone offset.
  const pad = (n: number) => String(n).padStart(2, "0");
  return format.replace(/yyyy|yy|mmmm|mmm|mm|dd|hh|ss|m|d|h/gi, (token, index) => {
    const time = !!cell.time || /h/i.test(format.slice(0, index));
    switch (token.toLowerCase()) {
      case "yyyy":
        return String(date.getUTCFullYear());
      case "yy":
        return pad(date.getUTCFullYear() % 100);
      case "mmmm":
      case "mmm":
        return date.toLocaleString(locale, { month: token.length === 3 ? "short" : "long", timeZone: "UTC" });
      case "mm":
        return pad(time ? date.getUTCMinutes() : date.getUTCMonth() + 1);
      case "m":
        return String(time ? date.getUTCMinutes() : date.getUTCMonth() + 1);
      case "dd":
        return pad(date.getUTCDate());
      case "d":
        return String(date.getUTCDate());
      case "hh":
        return pad(date.getUTCHours());
      case "h":
        return String(date.getUTCHours());
      default:
        return pad(date.getUTCSeconds());
    }
  });
}

/** What a cell comes to: a formula's last value, or what another cell's formula put there. */
export function unwrap(cell: unknown) {
  return record(cell) && ("formula" in cell || "spill" in cell) ? cell.value : cell;
}
// Conditional formats may ask for the same cell's words many times.
const unmarkedCells = new WeakMap<Row, string>();
function unmarkedCell(value: Row) {
  const words = unmarkedCells.get(value) ?? unmarked(text(value.markdown));
  unmarkedCells.set(value, words);
  return words;
}
export function cellText(cell: unknown, pattern = "", locale = "en-US"): string {
  const value = unwrap(cell);
  const format = text(field(cell, "format")) || text(pattern);
  if (typeof value === "number") return formattedNumber(value, format, locale);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (Array.isArray(value)) return value.map((v) => text(field(v, "name"), text(v))).join(", ");
  if (!record(value)) return text(value);
  return (
    text(value.shown) ||
    text(value.error) ||
    text(value.name) ||
    unmarkedCell(value) ||
    formattedDate(value, format, locale)
  );
}
/** What was typed: a formula, Markdown with its marks, or else what the cell shows. */
export const cellSource = (cell: unknown, pattern?: string, locale?: string) =>
  text(field(cell, "formula")) || text(field(unwrap(cell), "markdown")) || cellText(cell, pattern, locale);
export function cellNumber(cell: unknown) {
  const value = unwrap(cell);
  const n = record(value) ? value.number : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}
