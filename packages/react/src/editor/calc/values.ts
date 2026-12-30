// What a cell holds, for the engine (engine.ts), and what the engine has, as a cell has it.

import { plainMarkdown } from "../../sheet-values.js";
import { isObj, same } from "../rows.js";
import { valueOf } from "../workbook/cells.js";
import type { Cell, Value } from "../workbook/cells.js";
import { serialOf } from "./dates.js";

const utc = (s: string) => new Date(`${s}${s.includes("T") ? "" : "T00:00:00"}Z`);
const withSeconds = (s: string) => (/(?:^|T)\d\d:\d\d$/.test(s) ? `${s}:00` : s);
const ERRORS = /^#(N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!)$/;
export const isError = (v: Value | null): v is { error: string } => isObj(v) && "error" in v;
export const isMoment = (v: Value | null): boolean => isObj(v) && ("date" in v || "dateTime" in v || "time" in v);
/** One that says how it's shown, or more than its words. */
export const isWorded = (v: Value | null): boolean =>
  Array.isArray(v) || (isObj(v) && ("number" in v || "markdown" in v || "user" in v));
// What a cell is to the engine. A time alone is on its day 0.
function given(c: Cell | null | undefined): unknown {
  const v = valueOf(c);
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((p) => p.name).join(", ");
  if ("number" in v) return v.number;
  if ("markdown" in v) return plainMarkdown(v.markdown);
  if ("date" in v) return utc(v.date);
  if ("dateTime" in v) return utc(withSeconds(v.dateTime));
  if ("time" in v) return utc(`1899-12-31T${withSeconds(v.time)}`);
  if ("error" in v) return { type: "Error", value: ERRORS.test(v.error) ? v.error : "#VALUE!" };
  return v.name;
}
/** Without a value that a file may have and a Date doesn't. */
export const toEngine = (c: Cell | null | undefined): unknown => {
  const v = given(c);
  return v instanceof Date && Number.isNaN(v.getTime()) ? null : (v ?? null);
};
const TIMES = ["1899-12-31T", "1900-01-01T"];
/** A moment, by its clock in UTC. On the engine's first days it's a time alone, which may have gone past midnight. */
export function valueAt(ms: number): Value {
  const said = Number.isNaN(ms) ? "" : new Date(Math.round(ms / 1000) * 1000).toISOString().slice(0, 19);
  if (!/^\d{4}-/.test(said)) return { error: "#NUM!" };
  const midnight = said.endsWith("T00:00:00");
  if (said.startsWith(TIMES[0]) || (said.startsWith(TIMES[1]) && !midnight)) return { time: said.slice(11) };
  return midnight ? { date: said.slice(0, 10) } : { dateTime: said };
}
/** What a value says, without how: a date is its number. */
export function plain(v: Value | null): unknown {
  if (v === null || v === "") return null;
  if (typeof v !== "object") return v;
  const to = given(v);
  return to instanceof Date ? serialOf(to.getTime()) : to;
}
/** Whether a value says what another does, in other words: 0.30000000000000004, or midnight on a day for that day. */
export function alike(a: Value | null, b: Value | null): boolean {
  if (same(a, b)) return true;
  const [x, y] = [plain(a), plain(b)];
  if (typeof x === "number" && typeof y === "number")
    return Math.abs(x - y) <= 1e-12 * Math.max(Math.abs(x), Math.abs(y));
  return !isObj(x) && x === y;
}
