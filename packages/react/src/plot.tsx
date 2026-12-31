import type { ChartProps } from "./chart.js";
import { record, scalar, type Panel } from "./data.js";
import type { PanelData } from "./registry.js";

export const numeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const label = (v: unknown) => (scalar(v) ? String(v) : "");
export const items = (v: unknown) => (Array.isArray(v) ? v.filter(record) : []);
/** What a chart's lines have that name no color, in turn. */
export const palette = [
  "var(--or-accent,#146657)",
  "var(--or-secondary,#c48140)",
  "#4581c4",
  "#904899",
  "#b63658",
  "#91912f",
  "#455188",
  "#855f51",
];
// The color of a line that names none: the design system's, as many as it gives, or the reader's.
export const inTurn = (index: number) => {
  const i = index % palette.length;
  return `var(--or-series-${i + 1},${palette[i]})`;
};

/** What a chart is told to be, by its data or by the shape that a query's answer gets. */
export const told = (data: PanelData, panel: Panel | undefined, key: string): unknown => data[key] ?? panel?.shape?.[key];
const STATUS_COLORS = { bad: "var(--or-negative,#b32928)", warn: "var(--or-warning,#b87622)" };
/** The color of a mark: its own, unless its number is one to look at. */
export const paint = (status: "bad" | "warn" | undefined, color: string) => (status ? STATUS_COLORS[status] : color);

export function threshold(panel: Panel | undefined, data: PanelData, value: unknown) {
  if (!panel?.thresholds || !scalar(value) || !Number.isFinite(Number(value))) return;
  const up = (data.good ?? panel.shape?.good) === "up";
  for (const status of ["bad", "warn"] as const) {
    const limit = panel.thresholds[status];
    if (numeric(limit) && (up ? Number(value) <= limit : Number(value) >= limit)) return status;
  }
}

// Keep the loop bounded even for subnormal values and very small differences on large axes.
// The ticks go by `least` or a whole number of them, so a format with that few decimals rounds none.
export function scale(values: readonly number[], count: number, least = 0) {
  let lo = values[0],
    hi = values[0];
  for (const v of values) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (lo === hi) {
    const pad = Math.abs(lo) * 0.05 || 1;
    if (Number.isFinite(lo - pad)) lo -= pad;
    if (Number.isFinite(hi + pad)) hi += pad;
  }
  const distance = hi - lo;
  const unit = Math.max(least, 10 ** Math.floor(Math.log10(distance / count)));
  const steps = unit === least ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = unit * (steps.find((n) => count * unit * n >= distance) ?? 10);
  const start = Math.floor(lo / step),
    end = Math.ceil(hi / step);
  let ticks: number[] = [];
  if (end > start && end - start <= 12) {
    ticks = Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step);
  }
  if (ticks.length && ticks.every(numeric) && Number.isFinite(ticks.at(-1)! - ticks[0])) {
    lo = ticks[0];
    hi = ticks.at(-1)!;
  } else ticks = [lo, hi];
  const at = Number.isFinite(hi - lo)
    ? (v: number) => (v - lo) / (hi - lo)
    : (v: number) => (v / 2 - lo / 2) / (hi / 2 - lo / 2);
  return { ticks, at };
}

/** Which of a row of labels there's room for. */
export function thin(axis: readonly string[], span: number) {
  const count = axis.length;
  const size = axis.reduce((max, v) => Math.max(max, v.length), 0);
  const wanted = Math.max(2, Math.floor(span / Math.max(50, Math.min(125, size * 7 + 14))));
  const stride = Math.max(1, Math.ceil((count - 1) / (wanted - 1)));
  return axis.flatMap((text, i) =>
    i === count - 1 || (i % stride === 0 && count - 1 - i >= stride * 0.55) ? [{ v: i, text }] : [],
  );
}
/** A number as an axis has it, when the app says nothing else. */
export const plain = (n: number) => String(Number(n.toPrecision(6)));

type Point = { x: number; y: number; label: string; start: number; value: number; size?: number; r?: number };
type Row = { name: string; color: string; value: string };
/** What a chart says of one place in it: to a pointer, to the keyboard and to a screen reader. */
export type Cursor = {
  x: number;
  y?: number;
  label: string;
  rows: Row[];
  /** The mark that it's about, where that isn't a point or a place along x: its outline, and the box that it's in. */
  d?: string;
  box?: readonly [x: number, y: number, width: number, height: number];
  /** What a question about it goes by: its label, whose it is and its number. */
  about?: Readonly<Record<string, string | number>>;
  /** How far around a point it goes. */
  r?: number;
};
export type Key = { name: string; color: string; before?: boolean };

export function plot(
  {
    data,
    panel,
    colors,
    formatLabel = String,
    formatNumber = plain,
    formatValue = formatNumber,
    decimals,
  }: ChartProps,
  width: number,
  tall?: number,
) {
  const kind = told(data, panel, "kind") ?? "line";
  const combo = kind === "combo",
    area = kind === "area",
    stacked = kind === "stacked" || ((combo || area) && told(data, panel, "stacked") === true),
    bars = combo || kind === "stacked" || kind === "bar",
    bubble = kind === "bubble",
    scatter = bubble || kind === "scatter";
  const units = label(data.unit),
    xunit = label(data.x_unit),
    runits = label(told(data, panel, "right_unit"));
  const captions: (string | number)[] = Array.isArray(data.x) ? data.x.map((x) => (scalar(x) ? x : "")) : [];
  const pos: number[] = [],
    neg: number[] = [];
  let count = scatter ? 0 : captions.length;
  const series = items(data.series)
    .map((s, index) => {
      const points: Point[] = [];
      const values: (number | null)[] = [];
      const line = combo && s.line === true,
        right = combo && s.right === true;
      // Each scale of a combo has stacks of its own, and a line is in none.
      const piles = stacked && !line && !right;
      if (scatter) {
        for (const p of items(s.points)) {
          if (numeric(p.x) && numeric(p.y))
            points.push({
              x: p.x,
              y: p.y,
              value: p.y,
              start: 0,
              label: label(p.label),
              ...(bubble && { size: numeric(p.size) && p.size >= 0 ? p.size : undefined }),
            });
        }
      } else if (Array.isArray(s.values)) {
        count = Math.max(count, s.values.length);
        s.values.forEach((v, i) => {
          if (!numeric(v)) return;
          // Positive and negative stacks each begin at the baseline.
          const totals = v < 0 ? neg : pos;
          const start = piles ? (totals[i] ?? 0) : 0;
          if (!Number.isFinite(start + v)) return;
          if (piles) totals[i] = start + v;
          values[i] = v;
          points.push({ x: i, y: start + v, start, value: v, label: "" });
        });
      }
      // Ignore paint strings in imported data. Only the host supplies theme colors.
      const color = colors?.[index] || inTurn(index);
      const shown = (n: number) => formatValue(n, index);
      const unit = right ? runits : units;
      return { name: label(s.name), before: s.before === true || s.dash === true, points, values, color, shown, line, right, unit };
    })
    .filter((s) => s.points.length);
  if (!series.length) return null;
  const all = series.flatMap((s) => s.points);
  const labels = Array.from({ length: count }, (_, i) => formatLabel(captions[i] ?? i + 1));
  const axis = Array.isArray(data.axis) && data.axis.length === count ? data.axis.map(label) : labels;
  const timeline = data.times;
  const times =
    Array.isArray(timeline) &&
    count > 1 &&
    timeline.length === count &&
    timeline.every((v, i) => numeric(v) && (!i || v > timeline[i - 1]))
      ? (timeline as number[])
      : undefined;
  const targets = items([data.target, data.target2]).flatMap((t) => {
    if (!numeric(t.value)) return [];
    const tone = t.tone === "warn" || t.tone === "bad" ? t.tone : undefined;
    const name = label(t.label);
    const value = formatNumber(t.value) + units;
    const caption = name.replace(/\s+/g, "");
    const suffix = value.replace(/\s+/g, "");
    const labeled = caption.endsWith(suffix) && !/\d/.test(caption.at(-suffix.length - 1) ?? "");
    return [
      {
        value: t.value,
        tone,
        label: name && (tone || labeled) ? name : [name, value].filter(Boolean).join(" "),
      },
    ];
  });
  const markers = items(data.markers).flatMap((m) => {
    const v = label(m.x);
    if (!v.trim()) return [];
    const index = scatter ? Number(v) : labels.findIndex((s, i) => s === v || String(captions[i]) === v);
    if (!numeric(index) || (!scatter && index < 0)) return [];
    return [{ x: index, label: label(m.label) }];
  });
  const sided = series.some((s) => s.right);
  const heights = (right: boolean) => series.filter((s) => s.right === right).flatMap((s) => s.points.map((p) => p.y));
  const ys = heights(false).concat(targets.map((t) => t.value));
  if (bars || area || !ys.length) ys.push(0);
  const least = decimals === undefined ? 0 : 10 ** -decimals;
  const yscale = scale(ys, 4, least);
  // Lines alone need no 0 in it. Bars do.
  const rscale = sided
    ? scale(heights(true).concat(series.some((s) => s.right && !s.line) ? 0 : []), 4, least)
    : null;
  const xscale = scatter
    ? scale(all.map((p) => p.x).concat(markers.map((m) => m.x)), width < 400 ? 3 : 5, least)
    : null;
  const height = tall ?? Math.min(310, Math.max(176, Math.round(width * 0.38)));
  const top = markers.length ? 36 : 22,
    bottom = height - 24;
  const yTicks = yscale.ticks.map((v) => ({ v, text: formatNumber(v) }));
  const left = Math.min(width * 0.24, 10 + Math.max(3, ...yTicks.map((t) => t.text.length)) * 7);
  const ends =
    !bars && !scatter && !(area && stacked) && width >= 375 && series.length <= 8
      ? series
          .filter((s) => !s.before)
          .map((s) => {
            const p = s.points.at(-1)!;
            const number = s.shown(p.value);
            return {
              value: p.value,
              number,
              text: [series.length > 1 ? s.name : "", number].filter(Boolean).join(" "),
            };
          })
      : [];
  const rTicks = (rscale?.ticks ?? []).map((v, i, all) => ({ v, text: formatNumber(v) + (i === all.length - 1 ? runits : "") }));
  const right =
    width -
    (rTicks.length
      ? Math.min(width * 0.24, 16 + Math.max(3, ...rTicks.map((t) => t.text.length)) * 7)
      : ends.length
        ? Math.min(width * 0.28, 15 + Math.max(...ends.map((s) => s.text.length)) * 7)
        : 12);
  const span = right - left;
  // The largest bubble has a share of the room, and the others go by how large they are as areas.
  const largest = all.reduce((max, p) => Math.max(max, p.size ?? 0), 0);
  const most = bubble ? Math.max(9, Math.min(34, span * 0.075)) : 0;
  for (const p of all) if (p.size !== undefined) p.r = largest ? Math.max(3, most * Math.sqrt(p.size / largest)) : 4;
  // How far they'd go past each side, which is what the scales leave there.
  const past = (room: number, at: (p: Point) => number) => all.reduce((far, p) => Math.max(far, (p.r ?? 0) - room * at(p)), 0);
  const [west, east, south, north] = most && xscale
    ? [
        past(span, (p) => xscale.at(p.x)),
        past(span, (p) => 1 - xscale.at(p.x)),
        past(bottom - top, (p) => yscale.at(p.y)),
        past(bottom - top, (p) => 1 - yscale.at(p.y)),
      ].map((far) => far * 1.15)
    : [0, 0, 0, 0];
  const x = (v: number) =>
    xscale
      ? left + west + (span - west - east) * xscale.at(v)
      : left + span * (bars ? (v + 0.5) / count : count === 1 ? 0.5 : v / (count - 1));
  const y = (v: number) => bottom - south - (bottom - top - south - north) * yscale.at(v);
  const ry = (v: number) => (rscale ? bottom - (bottom - top) * rscale.at(v) : y(v));
  const xTicks = xscale
    ? xscale.ticks.map((v, i) => ({
        v,
        text: formatNumber(v) + (i === xscale.ticks.length - 1 ? xunit : ""),
      }))
    : thin(axis, span);
  const probes: Cursor[] = scatter
    ? series
        .flatMap((s) =>
          s.points.map((p) => ({
            x: x(p.x),
            y: y(p.y),
            label: p.label || s.name,
            rows: [
              { name: "x", color: s.color, value: formatNumber(p.x) + xunit },
              { name: "y", color: s.color, value: s.shown(p.value) + units },
              ...(p.size === undefined
                ? []
                : [{ name: "size", color: s.color, value: formatNumber(p.size) + label(data.size_unit) }]),
            ],
            about: { label: p.label || s.name, name: s.name, value: p.value, x: p.x, y: p.y, ...(p.size !== undefined && { size: p.size }) },
            ...(p.r !== undefined && { r: p.r }),
          })),
        )
        .sort((a, b) => a.x - b.x)
    : labels.map((caption, i) => {
        const rows = series.map((s) => ({
          name: s.name,
          color: s.color,
          value: s.values[i] == null ? "—" : s.shown(s.values[i]!) + s.unit,
        }));
        if (stacked && (pos[i] != null || neg[i] != null))
          rows.push({ name: "Total", color: "", value: formatNumber((pos[i] ?? 0) + (neg[i] ?? 0)) + units });
        // Of several there's no one number to ask about: the first that it has goes for them.
        const first = series.find((s) => s.values[i] != null);
        return {
          x: x(i),
          label: caption,
          rows,
          about: { label: caption, ...(first && { name: first.name, value: first.values[i]! }) },
        };
      });
  const legend: Key[] = series.map(({ name, color, before }) => ({ name, color, before }));
  return {
    series,
    probes,
    times,
    ends,
    markers,
    targets,
    xTicks,
    yTicks,
    rTicks,
    legend,
    x,
    y,
    ry,
    count,
    width,
    height,
    top,
    bottom,
    left,
    right,
    span,
    scatter,
    stacked,
    bars,
    area,
    bubble,
  };
}

export type Plot = NonNullable<ReturnType<typeof plot>>;
