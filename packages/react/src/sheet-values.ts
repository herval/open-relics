// How a sheet's numbers, dates and times are shown, for the reader and the editor alike. A column's `format` is in
// spreadsheets' own language ("$#,##0.00", "0.0%", "yyyy-mm-dd"), and shows as the sheet's locale writes numbers and dates.

/* ---------- numbers ---------- */

/** How a locale writes numbers. */
export interface Marks {
  /** What it has before a fraction, and between groups of digits. */
  readonly point: string;
  readonly group: string;
  /** How many digits are in the last group, and in those before it: 3 and 3, or 3 and 2 in India. */
  readonly sizes: readonly [last: number, others: number];
  /** What's before a number below zero, with any mark of direction that it takes. */
  readonly minus: string;
  /** Its digits, from 0 on, where they aren't these. */
  readonly digits: readonly string[] | null;
  /** What it has round the number of a percentage. */
  readonly percent: readonly [before: string, after: string];
}
const known = new Map<string, Marks>();
export function marksOf(locale: string): Marks {
  let marks = known.get(locale);
  if (!marks) {
    const parts = (n: number, options: Intl.NumberFormatOptions) => {
      try {
        return new Intl.NumberFormat(locale, options).formatToParts(n);
      } catch {
        return new Intl.NumberFormat("en-US", options).formatToParts(n);
      }
    };
    const number = parts(1234567890.5, { useGrouping: true });
    const said = (type: string, otherwise: string) => number.find((p) => p.type === type)?.value || otherwise;
    const sizes = number.filter((p) => p.type === "integer").map((p) => [...p.value].length);
    const digits = parts(9876543210, { useGrouping: false }).find((p) => p.type === "integer")!.value;
    const percent = parts(0.5, { style: "percent" });
    const at = percent.findIndex((p) => p.type === "integer");
    const words = (some: Intl.NumberFormatPart[]) => some.map((p) => p.value).join("");
    marks = {
      point: said("decimal", "."),
      group: said("group", ","),
      sizes: [sizes.at(-1)!, sizes.at(-2) ?? sizes.at(-1)!],
      minus: parts(-1, {}).find((p) => p.type === "minusSign")?.value ?? "-",
      digits: digits === "9876543210" ? null : [...digits].reverse(),
      percent: [words(percent.slice(0, at)), words(percent.slice(at + 1))],
    };
    known.set(locale, marks);
  }
  return marks;
}
const inDigits = (s: string, { digits }: Marks): string => (digits ? s.replace(/\d/g, (d) => digits[Number(d)]) : s);
// A format's sections (positive;negative;zero), each cut into pieces: its digits, and words as they are. One that has digits
// is for numbers, so a d or an s in it is a letter ("0 USD"); parts of a second are the only digits that a date has.
// `over`: a fraction's, 3 1/4, by how many digits it has under the line at most, or what's there always.
type Piece =
  { digits: string } | { words: string } | { date: string } | { digits: ""; over: number; least?: number; whole?: boolean };
const DATE_PART = /^(yyyy?|yy?|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm|a\/p)/i;
const SAME: Record<string, string> = { y: "yy", yyy: "yyyy", "a/p": "am/pm" };
const HAS_DIGITS = /[0#?@]|general/i;
function pieces(section: string): Piece[] {
  const out: Piece[] = [];
  const bare = section.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, " ");
  const dates = !HAS_DIGITS.test(bare.replace(/s\.0{1,3}(?!\d)/gi, "s")) || /\[(h+|m+|s+)\]/i.test(section);
  const words = (s: string) => {
    const last = out.at(-1);
    if (last && "words" in last) last.words += s;
    else out.push({ words: s });
  };
  for (let i = 0; i < section.length; ) {
    const rest = section.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^"([^"]*)"/.exec(rest)) || (m = /^\\(.)/.exec(rest))) words(m[1]);
    else if ((m = /^\[\$([^\]-]*)[^\]]*\]/.exec(rest))) words(m[1]); // [$€-407]: a currency's sign
    else if ((m = /^\[(h+|m+|s+)\]/i.exec(rest))) out.push({ date: m[0].toLowerCase() }); // [h]: past a day too
    else if ((m = /^\[[^\]]*\]/.exec(rest))) words(""); // [Red]
    else if ((m = /^_./.exec(rest))) words(" ");
    else if ((m = /^\*./.exec(rest))) words("");
    else if ((m = /^(general|@)/i.exec(rest))) out.push({ digits: "General" });
    else if (dates && (m = DATE_PART.exec(rest))) out.push({ date: SAME[m[0].toLowerCase()] || m[0].toLowerCase() });
    // Parts of a second.
    else if ((m = /^\.(0{1,3})(?!\d)/.exec(rest)) && out.some((p) => "date" in p && /^\[?s/.test(p.date)))
      out.push({ date: m[0] });
    else if ((m = /^(?:([#0?][#0?,]*) +)?[#0?]+\/(?:([1-9]\d*)|([#0?]+))/.exec(rest)))
      out.push({
        digits: "",
        over: m[2] ? Number(m[2]) : 10 ** Math.min(3, m[3].length) - 1,
        ...(m[2] ? {} : { least: 1 }),
        ...(m[1] ? {} : { whole: false }),
      });
    else if ((m = /^[#0?][#0?,]*(\.[#0?]*,*)?(E\+0+)?|^\.[#0?]+/i.exec(rest))) out.push({ digits: m[0] });
    else {
      words(rest[0]);
      i++;
      continue;
    }
    i += m[0].length;
  }
  return out;
}
// `when`: the numbers it's for, where it says ([>=1000]0.0,"K"). `odd`: letters alone that aren't in quotation marks say
// nothing of how a number looks.
type Section = Piece[] & { when?: (n: number) => boolean; below?: boolean; odd?: boolean };
const COMPARE: Record<string, (n: number, to: number) => boolean> = {
  "<": (n, to) => n < to,
  "<=": (n, to) => n <= to,
  ">": (n, to) => n > to,
  ">=": (n, to) => n >= to,
  "=": (n, to) => n === to,
  "<>": (n, to) => n !== to,
};
const cut = new Map<string, Section[]>();
function sectionsOf(format: string): Section[] {
  let all = cut.get(format);
  if (!all) {
    // A ; in quotes is a word, not where a section ends.
    all = (format.match(/(?:"[^"]*"|\\.|[^;"\\])+|(?<=;)(?=;|$)/g) || [format]).map((text) => {
      const section: Section = pieces(text);
      const [, by, said] = /\[(<=|>=|<>|<|>|=)(-?[\d.]+)\]/.exec(text) ?? [];
      const to = Number(said);
      if (by) Object.assign(section, { when: (n: number) => COMPARE[by](n, to), below: by[0] === "<" && to <= 0 });
      if (
        section.every((p: Piece) => "words" in p) &&
        /\p{L}/u.test(text.replace(/"[^"]*"|\\.|\[[^\]]*\]|_.|\*./g, ""))
      )
        Object.assign(section, { odd: true });
      return section;
    });
    if (cut.size > 500) cut.clear();
    cut.set(format, all);
  }
  return all;
}
const isDated = (p: Piece[]) => p.some((x) => "date" in x);
export const isDateFormat = (format: string | undefined): boolean => !!format && isDated(sectionsOf(format)[0] ?? []);

// As many digits as the number needs, 10 after the point at most.
function plainDigits(n: number, { point }: Marks): string {
  if (!Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  const far = a !== 0 && (a >= 1e21 || a < 1e-9);
  const s = far ? n.toExponential(5).replace(/\.?0+e/, "e").replace("e", "E") : String(Number(n.toFixed(10)));
  return s.replace(".", point);
}
const below = (s: string, { minus }: Marks): string => (s[0] === "-" ? minus + s.slice(1) : s);
/** A number that no format says anything of. */
export function plainNumber(n: number, locale = "en-US"): string {
  const marks = marksOf(locale);
  return inDigits(below(plainDigits(n, marks), marks), marks);
}
/** All of its digits, as somebody types them there, but for what adding fractions leaves at the end (0.30000000000000004). */
export function wholeNumber(n: number, locale = "en-US"): string {
  const [all, fewer] = [String(n), String(Number(n.toPrecision(15)))];
  return (all.length - fewer.length > 2 && !Number.isInteger(n) ? fewer : all).replace(".", marksOf(locale).point);
}
function digitsOf(n: number, mask: string, marks: Marks): string {
  if (mask === "General") return plainDigits(n, marks);
  const { point, group, sizes } = marks;
  const powers = /E\+(0+)$/i.exec(mask);
  const [whole, part = ""] = (powers ? mask.slice(0, powers.index) : mask).split(".");
  const most = Math.min(20, part.replace(/[^#0?]/g, "").length);
  const least = Math.min(20, part.replace(/[^0]/g, "").length);
  if (powers) {
    const [m, e] = n.toExponential().split("e");
    const up = Number(rounded(Number(m), most)) >= 10 ? 1 : 0;
    const power = Number(e) + up;
    const digits = rounded(up ? 1 : Number(m), most).replace(".", point);
    return `${digits}E${power < 0 ? "-" : "+"}${String(Math.abs(power)).padStart(powers[1].length, "0")}`;
  }
  // A comma after its last digit divides by a thousand.
  const thousands = /,+$/.exec(mask)?.[0].length ?? 0;
  let [i, f = ""] = rounded(n / 1000 ** thousands, most).split(".");
  while (f.length > least && f.endsWith("0")) f = f.slice(0, -1);
  const wide = whole.replace(/[^0]/g, "").length;
  i = wide === 0 && i === "0" ? "" : i.padStart(wide, "0");
  if (/[#0?],[#0?]/.test(whole)) i = inGroups(i, sizes, group);
  return f ? i + point + f : i;
}
function inGroups(digits: string, [last, others]: Marks["sizes"], group: string): string {
  const out = [digits.slice(-last)];
  for (let end = digits.length - last; end > 0; end -= others)
    out.unshift(digits.slice(Math.max(0, end - others), end));
  return out.join(group);
}
// Half goes away from zero, as a person expects of 1.005 and 2.5 (toFixed goes by the number in binary).
function rounded(n: number, places: number): string {
  const r = Number(`${Math.round(Number(`${Math.abs(n)}e${places}`))}e-${places}`);
  const a = Number.isFinite(r) ? r : Math.abs(n);
  if (!(a >= 1e21 && a < Infinity)) return a.toFixed(places);
  // toFixed has powers of ten from here on.
  const [digits, power] = a.toExponential().split("e+");
  return digits.replace(".", "").padEnd(Number(power) + 1, "0") + (places ? `.${"0".repeat(places)}` : "");
}
const DAY = 86400e3;
const EPOCH = Date.UTC(1899, 11, 30);
/** The day that spreadsheets count a moment as, and back. */
export const serialOf = (ms: number): number => (ms - EPOCH) / DAY;
// The first day of the year 1 and the last of 9999: a number beyond them is no day.
const DAYS = [-693593, 2958465] as const;
export const msOf = (serial: number, exact = false): number =>
  exact ? Math.round(EPOCH + serial * DAY) : Math.round((EPOCH + serial * DAY) / 1000) * 1000;

export function formatNumber(n: number, format: string | undefined, locale = "en-US"): string {
  if (!format || /^general$/i.test(format)) return plainNumber(n, locale);
  const all = sectionsOf(format);
  const told = all.some((s) => s.when);
  let at = n < 0 && all[1]?.length ? 1 : n === 0 && all[2]?.length ? 2 : 0;
  if (told) {
    at = all.findIndex((s) => s.when?.(n));
    for (let i = all.length - 1; at < 0 && i >= 0; i--) if (!all[i].when) at = i;
  }
  // A number that no section is for, or none that says how one looks.
  if (at < 0 || !all[at] || all[at].odd) return plainNumber(n, locale);
  const p = all[at];
  if (isDated(p)) {
    if (!(n >= DAYS[0] && n < DAYS[1] + 1)) return plainNumber(n, locale);
    const exact = p.some((x) => "date" in x && x.date[0] === ".");
    // A negative length of time, -1:30.
    return n < 0 && p.some((x) => "date" in x && x.date[0] === "[")
      ? marksOf(locale).minus + formatDate(msOf(-n, exact), p, locale)
      : formatDate(msOf(n, exact), p, locale);
  }
  const marks = marksOf(locale);
  const percent = p.some((x) => "words" in x && x.words.includes("%"));
  // A negative section of its own says how a minus looks.
  const a = percent ? Number((Math.abs(n) * 100).toPrecision(15)) : Math.abs(n);
  const runs = p.flatMap((x) => ("digits" in x && x.digits && !("over" in x) ? [x.digits] : []));
  const split = runs.length > 1 && runs.every((r) => /^[#0?]+$/.test(r)) ? amongOf(a, runs) : null;
  let some = false; // whether it shows a digit other than 0
  const number = (x: Extract<Piece, { digits: string }>): string => {
    const s = "over" in x ? fractionOf(a, x) : (split?.shift() ?? digitsOf(a, x.digits, marks));
    some ||= /[1-9]/.test(s);
    return inDigits(s, marks);
  };
  // A % right after the digits is where the locale has it.
  const signed = (i: number) => {
    const [x, next] = [p[i], p[i + 1]];
    return !!next && "digits" in x && "words" in next && next.words[0] === "%";
  };
  const text = p
    .map((x, i) => {
      if ("words" in x) return i && signed(i - 1) ? x.words.slice(1) : x.words;
      if ("date" in x) return "";
      return signed(i) ? marks.percent[0] + number(x) + marks.percent[1] : number(x);
    })
    .join("");
  return n < 0 && (told ? !p.below : at === 0) && some ? marks.minus + text : text;
}
// The digits of a whole number among words, (555) 123-4567 in (000) 000-0000: the first run has all that are left over.
function amongOf(n: number, runs: string[]): string[] {
  let s = rounded(n, 0);
  const out: string[] = [];
  for (let i = runs.length - 1; i >= 0; i--) {
    const mine = i ? s.slice(-runs[i].length) : s;
    s = s.slice(0, s.length - mine.length);
    out.unshift(mine.padStart(runs[i].replace(/[^0]/g, "").length, "0"));
  }
  return out;
}
// 3 1/4: the nearest, with as many digits under the line as there's room for.
function fractionOf(n: number, f: { over: number; least?: number; whole?: boolean }): string {
  const whole = f.whole === false ? 0 : Math.floor(n);
  let best = [0, 1];
  const off = (t: number, d: number) => Math.abs(t / d - (n - whole));
  for (let d = f.least ?? f.over; d <= f.over; d++) {
    const t = Math.round((n - whole) * d);
    if (off(t, d) < off(best[0], best[1]) - 1e-12 || (d === f.over && !f.least)) best = [t, d];
  }
  const [t, d] = best;
  if (f.whole !== false && (!t || t === d)) return String(whole + (t ? 1 : 0));
  return `${whole ? `${whole} ` : ""}${t}/${d}`;
}

/* ---------- dates ---------- */

const pad = (n: number, to = 2) => String(n).padStart(to, "0");
// Making a formatter takes far longer than using one, so each is made once.
const formatters = new Map<string, Intl.DateTimeFormat>();
function named(ms: number, locale: string, options: Intl.DateTimeFormatOptions): string {
  const key = `${locale} ${JSON.stringify(options)}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" });
    } catch {
      f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
    }
    if (formatters.size > 200) formatters.clear(); // a sheet's locale is whatever its file says
    formatters.set(key, f);
  }
  return f.format(ms);
}
function formatDate(ms: number, p: Piece[], locale: string): string {
  const d = new Date(ms);
  const twelve = p.some((x) => "date" in x && x.date === "am/pm");
  let hours = false; // "m" after an hour, or before a second, is minutes
  return p
    .map((x, i) => {
      if ("words" in x) return x.words;
      if ("digits" in x) return "";
      const t = x.date;
      const next = p.slice(i + 1).find((y): y is { date: string } => "date" in y);
      if (t[0] === ".") return `.${pad(d.getUTCMilliseconds(), 3).slice(0, t.length - 1)}`;
      if (t[0] === "[") {
        hours = t[1] === "h";
        return pad(Math.floor((ms - EPOCH) / (t[1] === "h" ? 3600e3 : t[1] === "m" ? 60e3 : 1e3)), t.length - 2);
      }
      if (t[0] === "h") {
        hours = true;
        const hour = twelve ? d.getUTCHours() % 12 || 12 : d.getUTCHours();
        return t.length > 1 ? pad(hour) : String(hour);
      }
      if (t === "m" || t === "mm") {
        const minutes = hours || next?.date[0] === "s";
        hours = false;
        const n = minutes ? d.getUTCMinutes() : d.getUTCMonth() + 1;
        return t === "mm" ? pad(n) : String(n);
      }
      if (t === "am/pm") return d.getUTCHours() < 12 ? "AM" : "PM";
      if (t === "yyyy") return pad(d.getUTCFullYear(), 4);
      if (t === "yy") return pad(d.getUTCFullYear() % 100);
      if (t === "mmmmm") return named(ms, locale, { month: "narrow" });
      if (t === "mmmm") return named(ms, locale, { month: "long" });
      if (t === "mmm") return named(ms, locale, { month: "short" });
      if (t === "dddd") return named(ms, locale, { weekday: "long" });
      if (t === "ddd") return named(ms, locale, { weekday: "short" });
      if (t === "ss" || t === "s") return t === "ss" ? pad(d.getUTCSeconds()) : String(d.getUTCSeconds());
      return t === "dd" ? pad(d.getUTCDate()) : String(d.getUTCDate());
    })
    .join("");
}
/** A cell's date, time or both: the one that's there. */
export interface Moment {
  readonly date?: unknown;
  readonly time?: unknown;
  readonly dateTime?: unknown;
}
const saidOf = (v: Moment): string => String(v.date ?? v.time ?? v.dateTime ?? "");
/** The moment it names, on no clock but its own; null for anything else. */
export function msFrom(v: unknown): number | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const of = v as Moment;
  const said = saidOf(of);
  if (!said) return null;
  const whole = of.date != null ? said + "T00:00:00" : (of.time != null ? "1899-12-30T" : "") + said;
  const ms = Date.parse(whole.replace(/T\d\d:\d\d$/, "$&:00") + "Z");
  return Number.isNaN(ms) ? null : ms;
}
/** Whether a format has a day, a month or a year in it. An m after an hour, or before a second, is minutes. */
export function saysDay(format: string | undefined): boolean {
  const parts = format ? (sectionsOf(format)[0] ?? []).flatMap((x) => ("date" in x ? [x.date] : [])) : [];
  return parts.some(
    (x, i) =>
      /^(y|d|mmm)/.test(x) ||
      (x[0] === "m" && !/^\[?h/.test(parts[i - 1] ?? "") && !/^\[?s/.test(parts[i + 1] ?? "")),
  );
}
/** Whether a format can say a date, a time or both: a time alone has no year. */
export function suits(v: Moment, format: string | undefined): boolean {
  return isDateFormat(format) && (v.dateTime != null || (v.time != null ? !saysDay(format) : saysDay(format)));
}
/** As its format has it, or as the file says it where none does. */
export function formatMoment(v: Moment, format: string | undefined, locale = "en-US"): string {
  const ms = msFrom(v);
  return ms != null && suits(v, format) ? formatDate(ms, sectionsOf(format!)[0], locale) : saidOf(v);
}

/* ---------- words ---------- */

/** The words of a cell's Markdown without its marks. */
export const plainMarkdown = (s: string): string =>
  s
    .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)\s]*\)/g, "$1")
    .replace(/<\/?u>/g, "")
    .replace(/(?<!\\)(\*\*|~~|`)/g, "")
    .replace(/(?<!\\)\*/g, "")
    .replace(/^- \[[ x]\] /gm, "")
    .replace(/\\([\\*[\]()~<>_#.!`-])/g, "$1");
