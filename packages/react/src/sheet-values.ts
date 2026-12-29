// How a sheet's numbers, dates and times are shown, for the reader and the editor alike. A column's `format` is in
// spreadsheets' own language ("$#,##0.00", "0.0%", "yyyy-mm-dd"), and shows as the sheet's locale writes numbers and dates.

/* ---------- numbers ---------- */

const separators = new Map<string, { point: string; group: string }>();
/** What a locale puts before a fraction, and between thousands. */
export function marksOf(locale: string): { point: string; group: string } {
  let marks = separators.get(locale);
  if (!marks) {
    let parts: Intl.NumberFormatPart[] = [];
    try {
      parts = new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(-1234567.5);
    } catch {}
    const said = (type: string, otherwise: string) => parts.find((p) => p.type === type)?.value || otherwise;
    separators.set(locale, (marks = { point: said("decimal", "."), group: said("group", ",") }));
  }
  return marks;
}
// A format's sections (positive;negative;zero), each cut into pieces: its digits, and words as they are.
// `over`: a fraction's, 3 1/4, by how many digits it has under the line at most, or what's there always.
type Piece =
  { digits: string } | { words: string } | { date: string } | { digits: ""; over: number; least?: number; whole?: boolean };
const DATE_PART = /^(yyyy?|yy?|mmmmm|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s|am\/pm|a\/p)/i;
const SAME: Record<string, string> = { y: "yy", yyy: "yyyy", "a/p": "am/pm" };
function pieces(section: string): Piece[] {
  const out: Piece[] = [];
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
    else if ((m = /^general/i.exec(rest))) out.push({ digits: "General" });
    else if ((m = DATE_PART.exec(rest))) out.push({ date: SAME[m[0].toLowerCase()] || m[0].toLowerCase() });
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
// `when`: the numbers it's for, where it says ([>=1000]0.0,"K").
type Section = Piece[] & { when?: (n: number) => boolean; below?: boolean };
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
      return section;
    });
    if (cut.size > 500) cut.clear();
    cut.set(format, all);
  }
  return all;
}
const isDated = (p: Piece[]) => p.some((x) => "date" in x);
export const isDateFormat = (format: string | undefined): boolean => !!format && isDated(sectionsOf(format)[0] ?? []);

/** As many digits as the number needs, 10 after the point at most. */
export function plainNumber(n: number, locale = "en-US"): string {
  if (!Number.isFinite(n)) return String(n);
  const a = Math.abs(n);
  const far = a !== 0 && (a >= 1e15 || a < 1e-9);
  const s = far ? n.toExponential(5).replace(/\.?0+e/, "e").replace("e", "E") : String(Number(n.toFixed(10)));
  return s.replace(".", marksOf(locale).point);
}
function digitsOf(n: number, mask: string, locale: string): string {
  if (mask === "General") return plainNumber(n, locale);
  const { point, group } = marksOf(locale);
  const powers = /E\+(0+)$/i.exec(mask);
  const [whole, part = ""] = (powers ? mask.slice(0, powers.index) : mask).split(".");
  const most = Math.min(20, part.replace(/[^#0?]/g, "").length);
  const least = Math.min(20, part.replace(/[^0]/g, "").length);
  if (powers) {
    const [m, e] = n.toExponential(most).split("e");
    return `${m.replace(".", point)}E${e[0] === "-" ? "-" : "+"}${e.slice(1).padStart(powers[1].length, "0")}`;
  }
  // A comma after its last digit divides by a thousand.
  const thousands = /,+$/.exec(mask)?.[0].length ?? 0;
  let [i, f = ""] = rounded(n / 1000 ** thousands, most).split(".");
  while (f.length > least && f.endsWith("0")) f = f.slice(0, -1);
  const wide = whole.replace(/[^0]/g, "").length;
  i = wide === 0 && i === "0" ? "" : i.padStart(wide, "0");
  if (/[#0?],[#0?]/.test(whole)) i = i.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  return f ? i + point + f : i;
}
// Half goes away from zero, as a person expects of 1.005 and 2.5 (toFixed goes by the number in binary).
function rounded(n: number, places: number): string {
  const r = Number(`${Math.round(Number(`${Math.abs(n)}e${places}`))}e-${places}`);
  return (Number.isFinite(r) ? r : Math.abs(n)).toFixed(places);
}
const DAY = 86400e3;
const EPOCH = Date.UTC(1899, 11, 30);
/** The day that spreadsheets count a moment as, and back. */
export const serialOf = (ms: number): number => (ms - EPOCH) / DAY;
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
  // A number that no section is for.
  if (at < 0) return plainNumber(n, locale);
  const p = all[at];
  if (isDated(p)) {
    const exact = p.some((x) => "date" in x && x.date[0] === ".");
    // A negative length of time, -1:30.
    return n < 0 && p.some((x) => "date" in x && x.date[0] === "[")
      ? `-${formatDate(msOf(-n, exact), p, locale)}`
      : formatDate(msOf(n, exact), p, locale);
  }
  const percent = p.some((x) => "words" in x && x.words.includes("%"));
  // A negative section of its own says how a minus looks.
  const a = percent ? Number((Math.abs(n) * 100).toPrecision(15)) : Math.abs(n);
  const runs = p.flatMap((x) => ("digits" in x && x.digits && !("over" in x) ? [x.digits] : []));
  const split = runs.length > 1 && runs.every((r) => /^[#0?]+$/.test(r)) ? amongOf(a, runs) : null;
  const text = p
    .map((x) => {
      if ("over" in x) return fractionOf(a, x);
      if ("digits" in x) return split ? split.shift() : digitsOf(a, x.digits, locale);
      return "words" in x ? (x.words === "@" ? plainNumber(n, locale) : x.words) : "";
    })
    .join("");
  return n < 0 && (told ? !p.below : at === 0) && /[1-9]/.test(text) ? `-${text}` : text;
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
