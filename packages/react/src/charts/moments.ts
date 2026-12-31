// Days and times in a chart: what a file says of them, and how they're said to whoever looks.
import { numeric } from "../plot.js";

const MOMENT = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?:(Z)|([+-])(\d\d):?(\d\d))?)?$/;
export const DAY = 86_400_000;
export interface Moment {
  /** As its own clock has it, in milliseconds of a day in UTC. */
  at: number;
  /** A day, with no time. */
  day: boolean;
  /** How many minutes its clock is ahead of UTC. undefined: it doesn't say. */
  ahead?: number;
}
export function momentOf(value: unknown): Moment | undefined {
  const m = typeof value === "string" ? MOMENT.exec(value.trim()) : null;
  if (!m) return undefined;
  const [year, month, date, hour = 0, minute = 0, second = 0] = m.slice(1, 7).map((n) => (n === undefined ? undefined : Number(n))) as number[];
  const at = Date.UTC(year, month - 1, date, hour, minute, second);
  const is = new Date(at);
  if (!numeric(at) || is.getUTCMonth() !== month - 1 || is.getUTCDate() !== date || is.getUTCHours() !== hour || minute > 59) return undefined;
  const ahead = m[7] ? 0 : m[8] ? (m[8] === "-" ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10])) : undefined;
  return { at, day: m[4] === undefined, ahead };
}
/** A day alone, in milliseconds. */
export function dayOf(value: unknown): number | undefined {
  const moment = momentOf(value);
  return moment?.day ? moment.at : undefined;
}
/** The words for days and times, in the app's language or the viewer's. */
export function daysOf(locale?: string) {
  const say = (options: Intl.DateTimeFormatOptions) => {
    const format = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    return (at: number) => format.format(at);
  };
  const [month, year] = [say({ month: "short" }), say({ month: "short", year: "numeric" })];
  return {
    weekday: say({ weekday: "short" }),
    month: (at: number, withYear: boolean) => (withYear ? year : month)(at),
    year: say({ year: "numeric" }),
    date: say({ month: "short", day: "numeric" }),
    day: say({ weekday: "short", month: "short", day: "numeric", year: "numeric" }),
    time: say({ hour: "numeric", minute: "2-digit" }),
    moment: say({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }),
  };
}
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const STEPS = [MINUTE, 5 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
const MONTHS = [1, 3, 6, 12, 24, 60, 120, 1200];
/** Round moments between two, as many as there's room for. */
export function momentsIn(lo: number, hi: number, span: number, words: ReturnType<typeof daysOf>): { at: number; text: string }[] {
  const step = STEPS.find((ms) => ((hi - lo) / ms) * (ms < DAY ? 52 : 58) <= span);
  const out: { at: number; text: string }[] = [];
  if (step) {
    // Weeks begin on a Monday, as January 5, 1970 was.
    const from = step >= 7 * DAY ? 4 * DAY : 0;
    for (let at = Math.ceil((lo - from) / step) * step + from; at <= hi; at += step) out.push({ at, text: step < DAY && at % DAY ? words.time(at) : words.date(at) });
    return out;
  }
  const months = MONTHS.find((n) => ((hi - lo) / (n * 30.4 * DAY)) * 58 <= span) ?? 1200;
  const first = new Date(lo);
  let m = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / months) * months;
  for (; out.length < 100; m += months) {
    const at = Date.UTC(Math.floor(m / 12), m % 12);
    if (!numeric(at) || at > hi) break;
    if (at >= lo) out.push({ at, text: months >= 12 ? words.year(at) : words.month(at, !out.length || m % 12 === 0) });
  }
  return out;
}
