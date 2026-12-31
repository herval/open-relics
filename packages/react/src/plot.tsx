import type { ChartProps } from "./chart.js";
import { record, scalar, type Panel } from "./data.js";
import type { PanelData } from "./registry.js";

const numeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const label = (v: unknown) => (scalar(v) ? String(v) : "");
const items = (v: unknown) => (Array.isArray(v) ? v.filter(record) : []);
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
const inTurn = (index: number) => {
  const i = index % palette.length;
  return `var(--or-series-${i + 1},${palette[i]})`;
};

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
function scale(values: number[], count: number, least = 0) {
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

type Point = { x: number; y: number; label: string; start: number; value: number };
type Row = { name: string; color: string; value: string };
type Cursor = { x: number; y?: number; label: string; rows: Row[] };

export function plot(
  {
    data,
    panel,
    colors,
    formatLabel = String,
    formatNumber = (n) => String(Number(n.toPrecision(6))),
    formatValue = formatNumber,
    decimals,
  }: ChartProps,
  width: number,
  tall?: number,
) {
  const kind = data.kind ?? panel?.shape?.kind ?? "line";
  const stacked = kind === "stacked",
    bars = stacked || kind === "bar",
    scatter = kind === "scatter";
  const units = label(data.unit),
    xunit = label(data.x_unit);
  const captions: (string | number)[] = Array.isArray(data.x) ? data.x.map((x) => (scalar(x) ? x : "")) : [];
  const pos: number[] = [],
    neg: number[] = [];
  let count = scatter ? 0 : captions.length;
  const series = items(data.series)
    .map((s, index) => {
      const points: Point[] = [];
      const values: (number | null)[] = [];
      if (scatter) {
        for (const p of items(s.points)) {
          if (numeric(p.x) && numeric(p.y))
            points.push({
              x: p.x,
              y: p.y,
              value: p.y,
              start: 0,
              label: label(p.label),
            });
        }
      } else if (Array.isArray(s.values)) {
        count = Math.max(count, s.values.length);
        s.values.forEach((v, i) => {
          if (!numeric(v)) return;
          // Positive and negative stacks each begin at the baseline.
          const totals = v < 0 ? neg : pos;
          const start = stacked ? (totals[i] ?? 0) : 0;
          if (!Number.isFinite(start + v)) return;
          totals[i] = start + v;
          values[i] = v;
          points.push({ x: i, y: totals[i], start, value: v, label: "" });
        });
      }
      // Ignore paint strings in imported data. Only the host supplies theme colors.
      const color = colors?.[index] || inTurn(index);
      const shown = (n: number) => formatValue(n, index);
      return { name: label(s.name), before: s.before === true || s.dash === true, points, values, color, shown };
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
  const ys = all.map((p) => p.y).concat(targets.map((t) => t.value));
  if (bars) ys.push(0);
  const least = decimals === undefined ? 0 : 10 ** -decimals;
  const yscale = scale(ys, 4, least);
  const xscale = scatter
    ? scale(all.map((p) => p.x).concat(markers.map((m) => m.x)), width < 400 ? 3 : 5, least)
    : null;
  const height = tall ?? Math.min(310, Math.max(176, Math.round(width * 0.38)));
  const top = markers.length ? 36 : 22,
    bottom = height - 24;
  const yTicks = yscale.ticks.map((v) => ({ v, text: formatNumber(v) }));
  const left = Math.min(width * 0.24, 10 + Math.max(3, ...yTicks.map((t) => t.text.length)) * 7);
  const ends =
    !bars && !scatter && width >= 375 && series.length <= 8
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
  const right =
    width - (ends.length ? Math.min(width * 0.28, 15 + Math.max(...ends.map((s) => s.text.length)) * 7) : 12);
  const span = right - left;
  const x = (v: number) =>
    left + span * (xscale ? xscale.at(v) : bars ? (v + 0.5) / count : count === 1 ? 0.5 : v / (count - 1));
  const y = (v: number) => bottom - (bottom - top) * yscale.at(v);
  const labelSize = axis.reduce((max, v) => Math.max(max, v.length), 0);
  const wanted = Math.max(2, Math.floor(span / Math.max(50, Math.min(125, labelSize * 7 + 14))));
  const stride = Math.max(1, Math.ceil((count - 1) / (wanted - 1)));
  const xTicks = xscale
    ? xscale.ticks.map((v, i) => ({
        v,
        text: formatNumber(v) + (i === xscale.ticks.length - 1 ? xunit : ""),
      }))
    : axis.flatMap((text, i) =>
        i === count - 1 || (i % stride === 0 && count - 1 - i >= stride * 0.55) ? [{ v: i, text }] : [],
      );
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
            ],
          })),
        )
        .sort((a, b) => a.x - b.x)
    : labels.map((caption, i) => {
        const rows = series.map((s) => ({
          name: s.name,
          color: s.color,
          value: s.values[i] == null ? "—" : s.shown(s.values[i]!) + units,
        }));
        if (stacked && (pos[i] != null || neg[i] != null))
          rows.push({ name: "Total", color: "", value: formatNumber((pos[i] ?? 0) + (neg[i] ?? 0)) + units });
        return { x: x(i), label: caption, rows };
      });
  return {
    series,
    probes,
    times,
    ends,
    markers,
    targets,
    xTicks,
    yTicks,
    x,
    y,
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
  };
}

export type Plot = NonNullable<ReturnType<typeof plot>>;
