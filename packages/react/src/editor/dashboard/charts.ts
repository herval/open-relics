// The charts whose data isn't a label with its numbers: boxes, parts, flows and spans of time, an entry each. And what a
// chart's data becomes when it's another kind of chart. No React and no DOM.

import { momentOf, DAY, dayOf } from "../../charts/moments.js";
import { record } from "../../data.js";
import type { PanelData } from "../../registry.js";
import { numberIn } from "../view/number.js";
import {
  changed, chartKind, dropPoint as withoutPoint, isDots, labelsOf, lengthOf, list, longer, pointsOf, POINTS_MAX, put, seriesMax, seriesOf, swapped, typedAs, withFields, without, wordsOf,
  type ChartKind,
} from "./values.js";

type Data = PanelData;
type Entry = Record<string, unknown>;

/* ---------- what a chart's data is ---------- */

export type Entries = "boxes" | "parts" | "flows" | "spans";
export type Form = Entries | "dots" | "numbers";
const ENTRIES: Partial<Record<ChartKind, Entries>> = { box: "boxes", treemap: "parts", sunburst: "parts", sankey: "flows", gantt: "spans", states: "spans" };
/** What somebody types for it. Of one that isn't known here, that's what it has. */
export function formOf(data: Data): Form {
  const kind = chartKind(data);
  if (kind) return ENTRIES[kind] ?? (isDots(kind) ? "dots" : "numbers");
  return (Object.keys(MOST) as Entries[]).find((of) => Array.isArray(data[of])) ?? (seriesOf(data).some(({ points }) => Array.isArray(points)) ? "dots" : "numbers");
}
/** What a click on a mark says of it, which a question can have in it. */
export function clickedOf(kind: unknown): string[] {
  const own = { scatter: ["x", "y"], bubble: ["x", "y", "size"], sankey: ["from", "to"], gantt: ["start", "end"], states: ["start", "end"] }[String(kind)] ?? [];
  return ["label", "name", "value", ...own];
}
export const MOST: Readonly<Record<Entries, number>> = { boxes: 60, parts: 400, flows: 200, spans: 400 };
export const entriesOf = (data: Data, of: Entries): Entry[] => list(data[of]).filter(record);

/** `is`: what can be typed in it. Those that `must` be there can't be emptied. */
export interface Column {
  key: string;
  name: string;
  hint: string;
  is: "words" | "number" | "amount" | "percent" | "numbers" | "moment" | "part" | "names";
  must?: boolean;
}
const words = (key: string, name: string, hint = ""): Column => ({ key, name, hint, is: "words" });
const [START, END]: Column[] = [
  { key: "start", name: "From", hint: "2027-01-04", is: "moment", must: true },
  { key: "end", name: "To", hint: "", is: "moment" },
];
const FIVE = ["min", "q1", "median", "q3", "max"];
const COLUMNS: Readonly<Record<Exclude<Entries, "spans">, readonly Column[]>> = {
  boxes: [
    words("name", "Name", "Name"),
    ...["Lowest", "A quarter under", "Middle", "Three quarters under", "Highest"].map((name, i): Column => ({ key: FIVE[i], name, hint: "0", is: "number", must: true })),
    { key: "far", name: "Far off", hint: "", is: "numbers" },
  ],
  parts: [words("name", "Part", "Name"), { key: "value", name: "Value", hint: "0", is: "amount" }, { key: "in", name: "Part of", hint: "", is: "part" }],
  flows: [words("from", "From", "From"), words("to", "To", "To"), { key: "value", name: "How much", hint: "0", is: "amount", must: true }],
};
export function columnsFor(data: Data, of: Entries): readonly Column[] {
  if (of !== "spans") return COLUMNS[of];
  return chartKind(data) === "states"
    ? [words("name", "Name", "Name"), words("text", "State"), START, END]
    : [words("name", "What", "Name"), START, END, { key: "done", name: "Done, %", hint: "", is: "percent" }, { key: "after", name: "After", hint: "", is: "names" }];
}
export const isNumber = ({ is }: Column): boolean => is === "number" || is === "amount" || is === "percent";

/* ---------- a day or a time ---------- */

/** A moment as it's kept, from what's typed for it: 2027-1-4 is one too. undefined: it isn't one. */
export function momentIn(typed: string): string | undefined {
  const said = typed.trim().replace(/^(\d{4})-(\d{1,2})-(\d{1,2})(?=$|[T ])/, (_, year, ...rest: string[]) => [year, ...rest.slice(0, 2).map((n) => n.padStart(2, "0"))].join("-"));
  return momentOf(said) ? said : undefined;
}
/** The same, for a day alone. */
export const dayIn = (typed: string): string | undefined => {
  const said = momentIn(typed);
  return said !== undefined && dayOf(said) !== undefined ? said : undefined;
};
/** For what comes before what. A day's end is the end of it. */
function at(value: unknown, end = false): number {
  const moment = momentOf(value);
  return moment ? moment.at - (moment.ahead ?? 0) * 60_000 + (end && moment.day ? DAY - 1 : 0) : NaN;
}
const written = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const today = (): number => {
  const now = new Date();
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
};
// The next one goes on from the last.
function nextStart(spans: readonly Entry[]): string {
  const { start, end } = spans.at(-1) ?? {};
  const last = momentOf(end) ?? momentOf(start);
  if (!last) return written(today());
  return last.day ? written(last.at + DAY) : wordsOf(momentOf(end) ? end : start);
}

/* ---------- an entry ---------- */

/** What a part is known by to those in it. */
const partId = (part: Entry): string => wordsOf(part.id) || wordsOf(part.name);
/** The words of one of its fields. */
export function saysOf(data: Data, of: Entries, r: number, { key, is }: Column): string {
  const value = entriesOf(data, of)[r]?.[key];
  if (is === "numbers" || is === "names") return list(value).map(wordsOf).join(", ");
  if (is !== "part" || value === undefined) return wordsOf(value);
  const whole = entriesOf(data, of).find((part) => partId(part) === value);
  return whole ? wordsOf(whole.name) : wordsOf(value);
}
// Whether `next` leads from one back to it.
function leadsBack(from: string, next: (name: string) => readonly string[]): boolean {
  const been = new Set<string>();
  const all = [...next(from)];
  while (all.length) {
    const name = all.pop()!;
    if (name === from) return true;
    if (been.has(name)) continue;
    been.add(name);
    all.push(...next(name));
  }
  return false;
}
/** What's typed for a field, as it's kept: null for nothing, and undefined when it can't be that. */
export function typedEntry(data: Data, of: Entries, r: number, { key, is, must }: Column, typed: string): unknown {
  const all = entriesOf(data, of);
  const said = typed.trim();
  if (is === "words") {
    // Two of a plan with one name are the same to those that come after it.
    if (of === "spans" && key === "name" && all[r]?.after !== undefined) {
      const named = entriesOf(withEntry(data, of, r, key, typed), of);
      return leadsBack(typed, (name) => named.flatMap((one) => (wordsOf(one.name) === name ? list(one.after).map(wordsOf) : []))) ? undefined : typed;
    }
    if (of !== "flows" || !said) return typed;
    // They all go one way.
    const flows = changed(longer(all, r + 1, {}), r, { ...all[r], [key]: typed });
    const next = (name: string) => flows.flatMap((flow) => (wordsOf(flow.from) === name && wordsOf(flow.to) ? [wordsOf(flow.to)] : []));
    return leadsBack(typed, next) ? undefined : typed;
  }
  if (!said) return must ? undefined : null;
  if (is === "numbers") {
    const numbers = said.replace(/[,;]\s*$/, "").split(/[,;]\s*|\s+/).map(numberIn);
    return numbers.every((n) => typeof n === "number") ? numbers.slice(0, 100) : undefined;
  }
  if (is === "moment") {
    const moment = momentIn(typed);
    return moment && key === "end" && at(moment, true) < at((all[r] ?? blank(data, of)).start) ? undefined : moment;
  }
  if (is === "part") {
    const [whole] = all.filter((part, i) => i !== r && (wordsOf(part.name) === said || partId(part) === said));
    const id = whole && partId(whole);
    if (!id || (all[r] && id === partId(all[r]))) return undefined;
    const parts = changed(longer(all, r + 1, {}), r, { ...all[r], in: id });
    return leadsBack(partId(parts[r]), (name) => parts.flatMap((part) => (partId(part) === name && part.in !== undefined ? [wordsOf(part.in)] : []))) ? undefined : id;
  }
  if (is === "names") {
    const names = said.replace(/,\s*$/, "").split(/\s*,\s*/).slice(0, 20);
    const own = wordsOf(all[r]?.name);
    const known = new Set(all.map(({ name }) => wordsOf(name)));
    if (names.some((name) => !name || name === own || !known.has(name))) return undefined;
    const next = (name: string) => (name === own ? names : all.flatMap((one) => (wordsOf(one.name) === name ? list(one.after).map(wordsOf) : [])));
    return leadsBack(own, next) ? undefined : names;
  }
  const n = numberIn(typed);
  if (typeof n !== "number" || (is !== "number" && n < 0) || (is === "percent" && n > 100)) return undefined;
  return n;
}
const blank = (data: Data, of: Entries): Entry =>
  of === "boxes"
    ? { name: "", ...Object.fromEntries(FIVE.map((key) => [key, 0])) }
    : of === "parts"
      ? { name: "" }
      : of === "flows"
        ? { from: "", to: "", value: 0 }
        : { name: "", start: nextStart(entriesOf(data, of)) };
/** It says this from then on: null for nothing. `r` one past the last: there's one more. */
export function withEntry(data: Data, of: Entries, r: number, key: string, value: unknown): Data {
  const all = entriesOf(data, of);
  if (r > all.length || (r === all.length && r >= MOST[of])) return data;
  const was = all[r] ?? blank(data, of);
  const now: Entry = { ...was, [key]: value };
  if (value === null) delete now[key];
  let out = r === all.length ? [...all, now] : changed(all, r, now);
  // The five of a box go up: the others give way to one that's typed.
  const nth = FIVE.indexOf(key);
  if (of === "boxes" && nth >= 0)
    FIVE.forEach((other, i) => {
      const n = typeof now[other] === "number" ? now[other] : (value as number);
      now[other] = i < nth ? Math.min(n, value as number) : i > nth ? Math.max(n, value as number) : value;
    });
  // One that starts later than it ended ends as it starts.
  if (of === "spans" && key === "start" && at(now.end, true) < at(value)) now.end = value;
  // Of two with a name that parts go by, this one has another to be known by.
  if (of === "parts" && key === "name" && !wordsOf(now.id) && all.some((part) => part.in === value) && all.some((part, i) => i !== r && partId(part) === value)) now.id = freeId(all, wordsOf(value));
  if (key !== "name" || r === all.length) return { ...data, [of]: out };
  // Those that go by its name have the new one, unless another is called so already.
  const [old, name] = [wordsOf(was.name), wordsOf(value)];
  const free = !!name && !all.some((one, i) => i !== r && (of === "parts" ? partId(one) : wordsOf(one.name)) === name);
  const alone = !all.some((one, i) => i !== r && wordsOf(one.name) === old);
  if (of === "parts" && !wordsOf(was.id) && all.some((part) => part.in === old)) {
    if (free) out = out.map((part) => (part.in === old ? { ...part, in: name } : part));
    else now.id = old;
  }
  if (of === "spans" && alone && chartKind(data) !== "states")
    out = out.map((one) => (list(one.after).some((its) => wordsOf(its) === old) ? withAfter(one, list(one.after).flatMap((its) => (wordsOf(its) !== old ? [its] : free ? [name] : []))) : one));
  return { ...data, [of]: out };
}
function freeId(parts: readonly Entry[], name: string): string {
  const taken = new Set(parts.map(partId));
  for (let n = 2; ; n++) if (!taken.has(`${name.slice(0, 70)} ${n}`)) return `${name.slice(0, 70)} ${n}`;
}
const withAfter = (one: Entry, after: readonly unknown[]): Entry => withFields(one, { after: after.length ? after : undefined });
export const addEntry = (data: Data, of: Entries, r: number): Data => {
  const all = entriesOf(data, of);
  return all.length >= MOST[of] ? data : { ...data, [of]: put(all, r, blank({ ...data, [of]: all.slice(0, r) }, of)) };
};
export function dropEntry(data: Data, of: Entries, r: number): Data {
  const all = entriesOf(data, of);
  const gone = all[r];
  if (!gone) return data;
  let left = without(all, r);
  // What's in a part is in the one that that was in, and nothing comes after what isn't there.
  const id = partId(gone);
  if (of === "parts" && !left.some((part) => partId(part) === id)) left = left.map((part) => (part.in === id ? withFields(part, { in: gone.in }) : part));
  const name = wordsOf(gone.name);
  if (of === "spans" && !left.some((one) => wordsOf(one.name) === name))
    left = left.map((one) => (list(one.after).some((its) => wordsOf(its) === name) ? withAfter(one, list(one.after).filter((its) => wordsOf(its) !== name)) : one));
  return { ...data, [of]: left };
}
export const moveEntry = (data: Data, of: Entries, r: number, to: number): Data => ({ ...data, [of]: swapped(entriesOf(data, of), r, to) });
/** Rows from a spreadsheet, from one cell on. What can't be in a cell is left out, and so is a first row of names. */
export function fillEntries(data: Data, of: Entries, r: number, c: number, grid: readonly (readonly string[])[]): Data {
  const columns = columnsFor(data, of).slice(c);
  const plain = (typed: string, column: Column | undefined) => !column || column.is === "words" || !typed.trim();
  const isHead = (row: readonly string[]) => row.some((typed, k) => !plain(typed, columns[k])) && row.every((typed, k) => plain(typed, columns[k]) || typedEntry(data, of, r, columns[k], typed) === undefined);
  const rows = grid.length > 1 && isHead(grid[0]) ? grid.slice(1) : grid;
  let out = data;
  // What goes by a name that's in another row goes in once they're all there.
  for (const last of [false, true])
    rows.forEach((row, i) => {
      while (entriesOf(out, of).length <= r + i && entriesOf(out, of).length < MOST[of]) out = addEntry(out, of, entriesOf(out, of).length);
      row.forEach((typed, k) => {
        const column = columns[k];
        if (!column || (column.is === "part" || column.is === "names" || column.key === "end") !== last) return;
        const value = typedEntry(out, of, r + i, column, typed);
        if (value !== undefined) out = withEntry(out, of, r + i, column.key, value);
      });
    });
  return out;
}

/* ---------- what fits a kind ---------- */

// Each day there is one after another. What isn't a day is the one after the last.
function days(labels: readonly unknown[]): string[] {
  let last: number | undefined;
  return labels.map((label) => written((last = dayOf(dayIn(wordsOf(label))) ?? (last === undefined ? today() : last + DAY))));
}
/** A calendar has days for its labels, and bars of a histogram that are counted have an edge between each two. */
export function fitted(data: Data): Data {
  const kind = chartKind(data);
  const n = lengthOf(data);
  if (kind === "calendar" && labelsOf(data).some((label) => dayOf(label) === undefined)) return { ...data, x: days(labelsOf(data)) };
  if (kind !== "histogram" || !Array.isArray(data.edges) || data.edges.length === n + 1) return data;
  const edges = data.edges.filter((edge) => typeof edge === "number").slice(0, n + 1);
  const step = edges.length > 1 ? edges.at(-1)! - edges.at(-2)! : 1;
  while (edges.length <= n) edges.push(edges.length ? Number((edges.at(-1)! + step).toPrecision(12)) : 0);
  return { ...data, edges };
}

/** Without a row of its numbers. A bar of a histogram that's counted goes with where it begins, and the last with where it ends. */
export function dropPoint(data: Data, r: number): Data {
  const out = withoutPoint(data, r);
  if (chartKind(data) !== "histogram" || !Array.isArray(data.edges)) return out;
  return { ...out, edges: without(data.edges, r === lengthOf(data) - 1 ? r + 1 : r) };
}

/* ---------- one of another kind ---------- */

const numbersIn = (values: unknown): number[] => list(values).filter((n): n is number => typeof n === "number");
// Whatever it has, as labels with numbers. `one`: there's a place for a single number each.
function asNumbers(data: Data, from: Form, one: boolean): Data {
  if (from === "numbers") {
    const { edges, ...rest } = data;
    if (chartKind(data) !== "histogram" || !Array.isArray(edges)) return data;
    return { ...rest, x: Array.from({ length: Math.min(POINTS_MAX, edges.length - 1) }, (_, i) => `${edges[i]}–${edges[i + 1]}`) };
  }
  if (from === "dots") {
    const labels = [...new Map(pointsOf(data).map(({ point }) => [wordsOf(point.label ?? point.x), point])).entries()].sort(([, a], [, b]) => Number(a.x) - Number(b.x)).map(([label]) => label);
    const series = seriesOf(data).map(({ points, ...one }) => ({
      ...one,
      values: labels.map((label) => list(points).filter(record).find((point) => wordsOf(point.label ?? point.x) === label)?.y ?? null),
    }));
    return { ...data, x: labels.map((label) => typedAs(label, undefined)), series };
  }
  const { [from]: _, ...rest } = data;
  const all = entriesOf(data, from);
  const names = all.map(({ name }) => wordsOf(name));
  if (from === "boxes") return { ...rest, x: names, series: COLUMNS.boxes.slice(1, 6).map(({ key, name }) => ({ name, values: all.map((box) => box[key] ?? null) })) };
  if (from === "parts") {
    // The smallest there are: all else is what they add up to.
    const least = all.filter((part) => !all.some((other) => other !== part && other.in === partId(part)));
    return { ...rest, x: least.map(({ name }) => wordsOf(name)), series: [{ name: "", values: least.map(({ value }) => value ?? null) }] };
  }
  if (from === "spans") {
    const long = ({ start, end }: Entry) => Math.round((at(end, true) - at(start)) / (DAY / 100)) / 100;
    return { ...rest, x: names, series: [{ name: "Days", values: all.map((span) => (Number.isFinite(long(span)) ? long(span) : null)) }] };
  }
  const [froms, tos] = ["from", "to"].map((key) => [...new Set(all.map((flow) => wordsOf(flow[key])))]);
  const sum = (name: string, to?: string) => {
    const its = all.filter((flow) => wordsOf(flow.from) === name && (to === undefined || wordsOf(flow.to) === to));
    return its.length ? its.reduce((n, { value }) => n + (typeof value === "number" ? value : 0), 0) : null;
  };
  const series = one ? [{ name: "", values: froms.map((name) => sum(name)) }] : tos.map((to) => ({ name: to, values: froms.map((name) => sum(name, to)) }));
  return { ...rest, x: froms, series };
}
// Under how much a part of them is.
function under(sorted: readonly number[], part: number): number {
  const i = (sorted.length - 1) * part;
  const [low, high] = [sorted[Math.floor(i)], sorted[Math.ceil(i)]];
  return Number((low + (high - low) * (i % 1)).toPrecision(12));
}
function boxFrom(name: string, values: readonly number[]): Entry {
  const sorted = [...values].sort((a, b) => a - b);
  const [q1, median, q3] = [0.25, 0.5, 0.75].map((part) => under(sorted, part));
  const [low, high] = [q1 - 1.5 * (q3 - q1), q3 + 1.5 * (q3 - q1)];
  const near = sorted.filter((n) => n >= low && n <= high);
  const far = sorted.filter((n) => n < low || n > high).slice(0, 100);
  return { name, min: Math.min(near[0], q1), q1, median, q3, max: Math.max(near.at(-1)!, q3), ...(far.length && { far }) };
}
function asEntries({ x: _, series: __, ...rest }: Data, plain: Data, of: Entries, kind: ChartKind): Data {
  const lines = seriesOf(plain).map(({ name, values }, i) => ({ name: wordsOf(name) || (seriesOf(plain).length > 1 ? `Line ${i + 1}` : ""), values: list(values) }));
  const labels = Array.from({ length: lengthOf(plain) }, (_, i) => wordsOf(labelsOf(plain)[i]));
  const amount = (value: unknown) => (typeof value === "number" && value >= 0 ? value : undefined);
  const each = lines.flatMap((line) => labels.flatMap((label, i) => (typeof line.values[i] === "number" ? [{ line: line.name, label, value: line.values[i] as number }] : [])));
  const some = (all: Entry[]) => ({ ...rest, [of]: all.slice(0, MOST[of]) });
  if (of === "boxes") return some(lines.flatMap(({ name, values }) => (numbersIn(values).length ? [boxFrom(name, numbersIn(values))] : [])));
  if (of === "parts") {
    if (lines.length < 2) return some(each.map(({ label, value }) => ({ name: label, value: amount(value) ?? 0 })));
    // A part for each line, with its numbers in it. A label may have the name of a line.
    const id = (name: string) => (labels.includes(name) || lines.filter((line) => line.name === name).length > 1 ? `all of ${name}` : name);
    const wholes = [...new Set(lines.map(({ name }) => name))];
    return some([
      ...wholes.map((name) => ({ ...(id(name) !== name && { id: id(name) }), name })),
      ...each.map(({ line, label, value }) => ({ name: label, value: amount(value) ?? 0, in: id(line) })),
    ]);
  }
  if (of === "flows") {
    const tos = new Set(lines.map(({ name }) => name || "All"));
    return some(each.flatMap(({ line, label, value }) => (tos.has(label) ? [] : [{ from: label, to: line || "All", value: amount(value) ?? 0 }])));
  }
  // Numbers say nothing of when: one after another, a week each, and a day for a state.
  const first = today();
  const span = (i: number, long: number) => ({ start: written(first + i * long * DAY), end: written(first + ((i + 1) * long - 1) * DAY) });
  if (kind === "gantt") return some(labels.map((name, i) => ({ name, ...span(i, 7) })));
  return some(lines.flatMap(({ name }) => labels.map((text, i) => ({ name, ...span(i, 1), text }))));
}
/** One of another kind says the same, as far as that has a place for it. */
export function asChart(data: Data, kind: ChartKind): Data {
  if (chartKind(data) === kind) return data;
  const [from, to] = [formOf(data), formOf({ kind })];
  const most = seriesMax(kind);
  if (from === to && to !== "numbers") {
    const { series } = data;
    return { ...data, kind, ...(to === "dots" && Array.isArray(series) && { series: series.slice(0, most) }) };
  }
  const plain = asNumbers(data, from, most === 1);
  if (to !== "numbers" && to !== "dots") return { ...asEntries(plain, plain, to, kind), kind };
  const lines = seriesOf(plain).slice(0, most);
  if (to === "dots") {
    const { x: _, ...rest } = plain;
    const labels = labelsOf(plain);
    const series = lines.map(({ values, ...one }) => ({
      ...one,
      points: list(values).flatMap((y, i) => {
        if (typeof y !== "number") return [];
        const n = numberIn(wordsOf(labels[i]));
        return [{ x: n ?? i + 1, y, ...(n == null && labels[i] ? { label: labels[i] } : {}) }];
      }),
    }));
    return { ...rest, kind, series };
  }
  // The last of several is the line of bars and lines, unless one of them is said to be.
  const series = kind === "combo" && lines.length > 1 && !lines.some(({ line }) => line === true) ? changed(lines, lines.length - 1, { ...lines.at(-1), line: true }) : lines;
  return fitted({ ...plain, kind, x: longer(labelsOf(plain), lengthOf({ ...plain, series }), ""), series });
}
