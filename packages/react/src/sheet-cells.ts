import { field, jsonObject, record, text, uniqueIds } from "./data.js";
import type { Rows } from "./registry.js";
import { formatMoment, formatNumber, plainMarkdown } from "./sheet-values.js";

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
export type Workbook = { locale?: string; timeZone?: string; tabs: Tab[] };
export type Row = Record<string, unknown>;

/** A sheet's shape, from sheet.json or its row. Throws where it can't be read. */
export function readShape(raw: unknown) {
  if (!record(raw) || !Array.isArray(raw.tabs) || !raw.tabs.length) throw Error("Missing tabs.");
  uniqueIds(raw.tabs);
  for (const tab of raw.tabs) {
    if (typeof tab.name !== "string" || !Array.isArray(tab.columns) || !tab.columns.length) throw Error("Invalid tab.");
    uniqueIds(tab.columns);
  }
  return raw as Workbook;
}
export const readSheet = (source: string) => readShape(jsonObject(source));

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
/** What a cell comes to: a formula's last value, or what another cell's formula put there. */
export function unwrap(cell: unknown) {
  return record(cell) && ("formula" in cell || "spill" in cell) ? cell.value : cell;
}
/** How the marks of a cell's Markdown are taken off. */
export type Unmark = (markdown: string) => string;
export function cellText(cell: unknown, pattern = "", locale = "en-US", unmark: Unmark = plainMarkdown): string {
  const value = unwrap(cell);
  const format = text(field(cell, "format")) || text(pattern);
  if (typeof value === "number") return formatNumber(value, format, locale);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (Array.isArray(value)) return value.map((v) => text(field(v, "name"), text(v))).join(", ");
  if (!record(value)) return text(value);
  return (
    text(value.shown) ||
    text(value.error) ||
    text(value.name) ||
    unmark(text(value.markdown)) ||
    formatMoment(value, format, locale)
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
