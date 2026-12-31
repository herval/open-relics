// How a table's column shows its numbers and dates.
import { field, record } from "./data.js";
import { momentOf } from "./charts/moments.js";

type Show = (value: unknown) => string | undefined;
const amount = (value: unknown): number | undefined => {
  const n = typeof value === "number" ? value : typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
/** undefined for a value that it isn't for, which is shown as it is. */
function showAs(format: unknown, locale?: string): Show | undefined {
  const kind = field(format, "kind");
  const decimals = field(format, "decimals");
  const exact = typeof decimals === "number" && decimals >= 0 && decimals <= 10 ? Math.floor(decimals) : undefined;
  if (kind === "date" || kind === "datetime") {
    const on = kind === "date";
    const day = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
    const both = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" });
    // As its own clock has it: whoever reads it elsewhere sees the same day.
    return (value) => {
      const moment = momentOf(value);
      return moment && (on || moment.day ? day : both).format(moment.at);
    };
  }
  const digits = exact === undefined ? {} : { minimumFractionDigits: exact, maximumFractionDigits: exact };
  const currency = field(format, "currency");
  const options: Intl.NumberFormatOptions | undefined =
    kind === "number"
      ? { maximumFractionDigits: 10, ...digits }
      : kind === "percent"
        ? { style: "percent", maximumFractionDigits: 1, ...digits }
        : kind === "currency" && typeof currency === "string" && /^[A-Z]{3}$/.test(currency)
          ? { style: "currency", currency, ...digits }
          : undefined;
  if (!options) return undefined;
  const format_ = new Intl.NumberFormat(locale, options);
  return (value) => {
    const n = amount(value);
    return n === undefined ? undefined : format_.format(n);
  };
}
/** For each column by its place, how it shows a value. undefined: as it is. */
export function columnFormats(formats: unknown, columns: readonly (string | number)[], locale?: string): (Show | undefined)[] {
  return columns.map((name) => (record(formats) ? showAs(field(formats, String(name)), locale) : undefined));
}
