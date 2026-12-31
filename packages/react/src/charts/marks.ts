// What the charts are made of that have no x and y of their own to go by (drawing.tsx draws them): shapes and words, each
// where it is. And the room that each of them is laid out in. Nothing here is React's.
import type { Panel } from "../data.js";
import type { ChartProps } from "../chart.js";
import type { PanelData } from "../registry.js";
import { inTurn, items, label, numeric, plain, scale, thin, told, type Cursor, type Key } from "../plot.js";

export type Mark = {
  is: "path" | "rect" | "circle" | "text";
  text?: string;
  d?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rx?: number;
  cx?: number;
  cy?: number;
  r?: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeDasharray?: string;
  opacity?: number;
  textAnchor?: "start" | "middle" | "end";
  className?: string;
  "data-status"?: string;
};
type Looks = Omit<Mark, "is" | "text">;
export interface Picture {
  width: number;
  height: number;
  marks: readonly Mark[];
  probes: readonly Cursor[];
  /** What its colors are, where it doesn't say so itself. */
  legend: readonly Key[];
  /** What it leaves out, and why. */
  note?: string;
}

/** What a chart is laid out with. */
export interface Room {
  data: PanelData;
  panel?: Panel;
  width: number;
  /** As tall as the app wants it. */
  tall?: number;
  color: (index: number) => string;
  /** A number as an axis has it. */
  axis: (n: number) => string;
  /** A number of one of its series, with its unit. */
  shown: (n: number, series?: number) => string;
  unit: string;
  /** The smallest step that an axis can say. */
  least: number;
  locale?: string;
}
export function roomOf(
  { data, panel, colors, formatNumber = plain, formatValue = formatNumber, decimals, locale }: ChartProps,
  width: number,
  tall?: number,
): Room {
  const unit = label(data.unit);
  return {
    data,
    panel,
    width,
    tall,
    color: (i) => colors?.[i] || inTurn(i),
    axis: formatNumber,
    shown: (n, series = 0) => formatValue(n, series) + unit,
    unit,
    least: decimals === undefined ? 0 : 10 ** -decimals,
    locale,
  };
}

/* ---------- what's in the data ---------- */

export interface Line {
  name: string;
  values: (number | null)[];
  color: string;
  before: boolean;
}
/** Its series as they're given, up to `most`. What isn't a number is a gap. */
export function linesOf({ data, color }: Room, most: number): Line[] {
  return items(data.series)
    .slice(0, most)
    .map((s, i) => ({
      name: label(s.name),
      values: Array.isArray(s.values) ? s.values.map((v) => (sized(v) ? v : null)) : [],
      color: color(i),
      before: s.before === true,
    }))
    .filter((s) => s.values.some((v) => v !== null));
}
/** A name for each value: the label at its place, or its number where there's none. */
export function namesOf({ data }: Room, lines: readonly Line[]): string[] {
  const x = Array.isArray(data.x) ? data.x : [];
  const count = Math.max(x.length, ...lines.map((s) => s.values.length));
  return Array.from({ length: count }, (_, i) => label(x[i]) || (x.length > i ? "" : String(i + 1)));
}
/** What all of its series say at one place. */
export const rowsAt = ({ shown }: Room, lines: readonly Line[], i: number): Cursor["rows"] =>
  lines.map((s, k) => ({ name: s.name, color: s.color, value: s.values[i] == null ? "—" : shown(s.values[i]!, k) }));
export const share = (part: number, whole: number): string => {
  const n = whole ? (100 * part) / whole : 0;
  return `${n && Math.abs(n) < 10 ? Number(n.toFixed(1)) : Math.round(n)}%`;
};
export const isOn = ({ data, panel }: Room, key: string): boolean => told(data, panel, key) === true;

/* ---------- shapes and words ---------- */

/** About how wide words are, in the 12px that a chart has them in. */
export const wide = (text: string): number => text.length * 6.6;
export const cut = (text: string, width: number): string => {
  const limit = Math.max(2, Math.floor(width / 6.2));
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
};
/** A number that can be drawn: so large that a few of them can't be added up, or so small that nothing can be divided by it, is as good as none. */
export const sized = (v: unknown): v is number => numeric(v) && (v === 0 || (Math.abs(v) > 1e-290 && Math.abs(v) < 1e290));
export const near = (n: number): number => Math.round(n * 100) / 100;
export const path = (d: string, looks: Looks = {}): Mark => ({ is: "path", d, ...looks });
export const rect = (x: number, y: number, width: number, height: number, looks: Looks = {}): Mark => ({
  is: "rect",
  x: near(x),
  y: near(y),
  width: near(Math.max(0, width)),
  height: near(Math.max(0, height)),
  ...looks,
});
export const dot = (cx: number, cy: number, r: number, looks: Looks = {}): Mark => ({ is: "circle", cx: near(cx), cy: near(cy), r: near(r), ...looks });
export const say = (x: number, y: number, text: string, looks: Looks = {}): Mark => ({ is: "text", x: near(x), y: near(y), text, ...looks });
export type Box = readonly [x: number, y: number, width: number, height: number];
/** The outline of a box, for what a pointer is on. */
export const around = ([x, y, w, h]: Box): string => `M${near(x)} ${near(y)}h${near(w)}v${near(h)}h${near(-w)}Z`;
/** One place of a chart, as large as `box`. `d`: its outline, when that isn't the box. */
export const probe = (box: Box, name: string, rows: Cursor["rows"], about?: Cursor["about"], d = around(box)): Cursor => ({
  x: near(box[0] + box[2] / 2),
  y: near(box[1] + box[3] / 2),
  label: name,
  rows,
  box,
  d,
  about: { label: name, ...about },
});
/** The room that a column of names has at the left. */
export const columnFor = (names: readonly string[], width: number, most = 0.34): number =>
  Math.min(width * most, 16 + Math.max(0, ...names.map(wide)));
/** As tall as it would be by its width, or as the app wants it. */
export const tallOf = ({ width, tall }: Room, part = 0.38, least = 176, most = 310): number =>
  tall ?? Math.min(most, Math.max(least, Math.round(width * part)));

/* ---------- axes ---------- */

export interface Upright {
  marks: Mark[];
  y: (v: number) => number;
  left: number;
}
/** Lines across at round numbers, which are said at the left. */
export function upright(room: Room, values: readonly number[], { top, bottom, right, least = room.least }: { top: number; bottom: number; right: number; least?: number }): Upright {
  const { ticks, at } = scale(values, bottom - top < 120 ? 3 : 4, least);
  const says = ticks.map(room.axis);
  const left = Math.min(room.width * 0.24, 10 + Math.max(3, ...says.map((s) => s.length)) * 7);
  const y = (v: number) => bottom - (bottom - top) * at(v);
  return {
    left,
    y,
    marks: ticks.flatMap((v, i) => [
      path(`M${near(left)} ${near(y(v))}H${near(right)}`, { className: "or-chart-grid" }),
      say(left - 8, y(v) + 4, cut(says[i], left - 7), { textAnchor: "end" }),
    ]),
  };
}
/** Words under a chart, as many as there's room for: of those that say the same, the first. */
export function under(ticks: readonly { x: number; text: string }[], y: number, { left, right, width }: { left: number; right: number; width: number }): Mark[] {
  const room = (right - left) / Math.max(1, ticks.length - 1) - 4;
  return ticks.flatMap(({ x, text }, i) =>
    i && ticks[i - 1].text === text ? [] : [say(x, y, cut(text, ticks.length > 1 ? room : width / 2), { textAnchor: x < 35 ? "start" : x > width - 36 ? "end" : "middle" })],
  );
}
/** The names of what's in columns: each under its own while there's room for some of it, or as many as there's room for. */
export function columnNames(names: readonly string[], y: number, at: { left: number; right: number; width: number }): Mark[] {
  const each = (at.right - at.left) / names.length;
  const x = (i: number) => at.left + each * (i + 0.5);
  if (each >= 42) return names.map((name, i) => say(x(i), y, cut(name, each - 2), { textAnchor: "middle" }));
  return under(thin(names, at.right - at.left).map(({ v, text }) => ({ x: x(v), text })), y, at);
}
/** The goal of a chart, across it or down through it, and what it's called. */
export function goal({ data, shown }: Room, line: (value: number) => { d: string; x: number; y: number }): Mark[] {
  const [target] = items([data.target]);
  if (!target || !sized(target.value)) return [];
  const { d, x, y } = line(target.value);
  return [
    path(d, { className: "or-chart-goal" }),
    say(x, y, [label(target.label), shown(target.value)].filter(Boolean).join(" "), { className: "or-chart-over" }),
  ];
}
export const goalOf = ({ data }: Room): number[] => items([data.target]).flatMap((t) => (sized(t.value) ? [t.value] : []));
