// What a sheet says of its cells beside what they hold (all of it a draft of the format): merged cells, conditional formats
// and charts. The cells of each are kept by ids, as a formula's are (refs.ts), and follow them as those do.

import type { Row as SaidRow, Tab as SaidTab } from "../../sheet-cells.js";
import { isObj, put } from "../rows.js";
import type { Row } from "../rows.js";
import { inTurn, isKeyed, isThing, keyed, rowsIn, withFields } from "./book.js";
import type { Book } from "./book.js";
import { meet, PLACE } from "./cells.js";
import type { Area, Column, SheetRow, Tab } from "./cells.js";
import { areaIn, isKept, rangeSaid } from "./refs.js";

/* ---------- merged cells ---------- */

/** What a merged cell takes up, where a file has how many columns and rows. */
export const CELLS = "#";
export interface Merged {
  row: string;
  column: string;
  area: Area;
}
const merges = new WeakMap<readonly SheetRow[], { columns: readonly Column[]; all: readonly Merged[] }>();
/** A tab's merged cells, where they are now. Of two that overlap the first counts, as for the reader. */
export function mergedOf(book: Book, tab: Tab): readonly Merged[] {
  const list = rowsIn(book, tab.id);
  const known = merges.get(list);
  if (known?.columns === tab.columns) return known.all;
  const all: Merged[] = [];
  let open: Merged[] = [];
  const at = new Map(tab.columns.map((c, x) => [c.id, x]));
  list.forEach((r, y) => {
    if (!isObj(r.merged)) return;
    open = open.filter((m) => m.area.bottom >= y);
    for (const [column, size] of Object.entries(r.merged)) {
      const x = at.get(column);
      const to = isObj(size) && isKept(size[CELLS]) ? areaIn(size[CELLS], tab.id, book) : null;
      if (x === undefined || !to || to.tab !== tab.id) continue;
      const area = {
        top: y,
        left: x,
        bottom: Math.min(to.area.bottom, list.length - 1),
        right: Math.min(to.area.right, tab.columns.length - 1),
      };
      if (area.bottom < y || area.right < x || (area.bottom === y && area.right === x)) continue;
      if (open.some((m) => meet(m.area, area))) continue;
      const m = { row: r.id, column, area };
      open.push(m);
      all.push(m);
    }
  });
  merges.set(list, { columns: tab.columns, all });
  return all;
}

/* ---------- a tab's conditional formats and charts ---------- */

/** What something names cells for: a conditional format, a chart's labels or numbers, or where a chart lies. */
export type For = "format" | "labels" | "values" | "place";
/** What there is in the place of a range now, or null when it's gone. `of`: the chart's or the format's name in its tab. */
export type Says = (range: string, what: For, of: string) => string | null;
const saidBy = (say: Says, of: string) => (v: unknown, what: For) =>
  typeof v === "string" ? (say(v, what, of) ?? undefined) : v;

/** With each of its ranges as `say` has it: the same chart when they all stay, null when it has nothing to show. */
export function chartWith(chart: Row, say: Says, name = ""): Row | null {
  const said = saidBy(say, name);
  const [x, at] = [said(chart.x, "labels"), said(chart.at, "place")];
  let { series } = chart;
  if (Array.isArray(series)) {
    const now = series.flatMap((one: unknown) => {
      if (!isObj(one)) return [one];
      const values = said(one.values, "values");
      return values === undefined && one.values !== undefined
        ? []
        : values === one.values
          ? [one]
          : [{ ...one, values }];
    });
    if (!now.length && series.length) return null;
    if (now.length !== series.length || now.some((one, i) => one !== (series as unknown[])[i])) series = now;
  }
  // Where nothing says what's along the bottom of a scatter, it has nothing to draw.
  if (
    (x === undefined && chart.x !== undefined && chart.kind === "scatter") ||
    (at === undefined && chart.at !== undefined)
  )
    return null;
  return x === chart.x && at === chart.at && series === chart.series ? chart : withFields(chart, { x, series, at });
}
export const formatWith = (rule: Row, say: Says, name = ""): Row | null => {
  const range = saidBy(say, name)(rule.range, "format");
  return range === undefined && rule.range !== undefined ? null : range === rule.range ? rule : { ...rule, range };
};
function eachWith(list: unknown, to: (one: Row, name: string) => Row | null): unknown {
  if (!isKeyed(list)) return list;
  let same = true;
  const all = Object.entries(list).flatMap(([name, one]): [string, Row][] => {
    const now = isThing(one) ? to(one, name) : null;
    same &&= now === one;
    return now ? [[name, now]] : [];
  });
  return same ? list : all.length ? keyed(all) : undefined;
}
/** A tab with each of its ranges as `say` has it. What a range that's gone was for leaves with it. */
export function tabWith(tab: Tab, say: Says): Tab {
  const conditionalFormats = eachWith(tab.conditionalFormats, (rule, name) => formatWith(rule, say, name));
  const charts = eachWith(tab.charts, (chart, name) => chartWith(chart, say, name));
  return conditionalFormats === tab.conditionalFormats && charts === tab.charts
    ? tab
    : withFields(tab, { conditionalFormats, charts });
}
/** The columns that a conditional format looks at. */
export function columnsTested(rule: Row): string[] {
  const tests = [rule.when].flat().filter(isObj);
  return tests
    .flatMap((test) => [test.column, ...Object.values(test).map((v) => (isObj(v) ? v.column : undefined))])
    .filter((id): id is string => typeof id === "string");
}

/** One that looks at other columns than it does: at those that `to` has for its own. */
export function testing(rule: Row, to: ReadonlyMap<string, string>): Row {
  const one = (v: unknown) =>
    isObj(v) && typeof v.column === "string" ? { ...v, column: to.get(v.column) ?? v.column } : v;
  const test = (v: unknown) =>
    isObj(v) ? one(Object.fromEntries(Object.entries(v).map(([key, than]) => [key, one(than)]))) : v;
  return { ...rule, when: Array.isArray(rule.when) ? rule.when.map(test) : test(rule.when) };
}

export interface Placed {
  name: string;
  chart: Row;
  area: Area;
}
/** The charts of a tab that have a place there, in order. */
export const chartsOf = (book: Book, tab: Tab): Placed[] =>
  inTurn(tab.charts).flatMap(([name, chart]) => {
    const at = isKept(chart.at) ? areaIn(chart.at, tab.id, book) : null;
    return at?.tab === tab.id && !at.open ? [{ name, chart, area: at.area }] : [];
  });

/* ---------- as the reader has a tab ---------- */

// A field of a file's that has the name of a thing's place (or of a merged cell's cells) is called something else here.
const HASHES = /^#+$/;
const named = (one: Row, to: (key: string) => string): Row => {
  if (!Object.keys(one).some((key) => HASHES.test(key))) return one;
  const out: Row = {};
  for (const [key, value] of Object.entries(one)) put(out, HASHES.test(key) ? to(key) : key, value);
  return out;
};
/** Something that a file says, as it's kept here. */
export const taken = (one: Row): Row => named(one, (key) => `${key}#`);
/** And as the file has it: without the place it has here. */
export const bare = (one: Row): Row => named(withFields(one, { [PLACE]: undefined }), (key) => key.slice(1));
const LISTS: ReadonlySet<string> = new Set(["conditionalFormats", "charts"]);
/** A tab as a file has it: lists, and addresses, as `say` has them. */
export function tabSaid(tab: Tab, say: Says): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(tabWith(tab, say))) {
    if (key === "columns")
      put(
        out,
        key,
        tab.columns.map((c) => bare(c as unknown as Row)),
      );
    else if (!LISTS.has(key) || !isKeyed(value)) put(out, key, value);
    else if (Object.keys(value).length)
      put(
        out,
        key,
        inTurn(value).map(([, one]) => bare(one)),
      );
  }
  return bare(out);
}
const saidTabs = new WeakMap<Book, Map<string, SaidTab>>();
/** What the reader's own code draws a tab's colors and charts from (../../sheet-looks.ts, sheet-chart-data.ts). */
export function readerTab(book: Book, tab: Tab): SaidTab {
  let known = saidTabs.get(book);
  if (!known) saidTabs.set(book, (known = new Map()));
  let out = known.get(tab.id);
  const say: Says = (range) => (isKept(range) ? rangeSaid(range, tab.id, book) : range);
  if (!out) known.set(tab.id, (out = tabSaid(tab, say) as unknown as SaidTab));
  return out;
}
export const readerRows = (book: Book, tab: { id: string }): readonly SaidRow[] =>
  rowsIn(book, tab.id) as unknown as readonly SaidRow[];
