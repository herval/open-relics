import { record, scalar, type Panel } from "./data.js";
import { text } from "./files.js";
import type { PanelData } from "./registry.js";

export function threshold(panel: Panel, data: PanelData, value: unknown) {
  if (!panel.thresholds || !scalar(value) || !Number.isFinite(Number(value))) return;
  const up = (data.good ?? panel.shape?.good) === "up";
  for (const status of ["bad", "warn"] as const) {
    const limit = panel.thresholds[status];
    if (limit !== undefined && (up ? Number(value) <= limit : Number(value) >= limit)) return status;
  }
}
const palette = [
  "var(--or-accent,#146657)",
  "#c48140",
  "#4581c4",
  "#904899",
  "#b63658",
  "#91912f",
  "#455188",
  "#855f51",
];
type Point = { x: number; y: number; label: string; start: number; value: number };
const numeric = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function Plot({ data, panel }: { data: PanelData; panel: Panel }) {
  const kind = data.kind ?? panel.shape?.kind ?? "line";
  const stacked = kind === "stacked",
    scatter = kind === "scatter";
  const labels = Array.isArray(data.x) ? data.x.map((x) => (scalar(x) ? String(x) : "")) : [];
  const unit = scalar(data.unit) ? String(data.unit) : "";
  const pos: number[] = [],
    neg: number[] = [];
  const series = (Array.isArray(data.series) ? data.series : []).filter(record).map((s, index) => {
    const points: Point[] = [];
    if (scatter && Array.isArray(s.points)) {
      for (const p of s.points)
        if (record(p) && numeric(p.x) && numeric(p.y))
          points.push({
            x: p.x,
            y: p.y,
            start: 0,
            value: p.y,
            label: text(p.label) || String(p.x) + text(data.x_unit),
          });
    } else if (Array.isArray(s.values)) {
      s.values.forEach((value, i) => {
        if (!numeric(value)) return;
        const totals = value < 0 ? neg : pos;
        const start = stacked ? (totals[i] ?? 0) : 0;
        totals[i] = start + value;
        points.push({ x: i, value, start, y: totals[i], label: labels[i] ?? String(i + 1) });
      });
    }
    return { name: text(s.name), before: s.before === true, points, stroke: palette[index % palette.length] };
  });
  const all = series.flatMap((s) => s.points);
  if (!all.length) return <p>No chart data.</p>;
  const target = record(data.target) && numeric(data.target.value) ? data.target.value : undefined;
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y);
  if (target !== undefined) ys.push(target);
  const xmin = scatter ? Math.min(...xs) : stacked ? -0.5 : 0,
    xmax = scatter ? Math.max(...xs) : Math.max(...xs, labels.length - 1) + (stacked ? 0.5 : 0);
  const min = Math.min(0, ...ys),
    max = Math.max(0, ...ys) || (min ? 0 : 1);
  const x = (n: number) => (xmin === xmax ? 260 : 48 + ((n - xmin) / (xmax - xmin)) * 440);
  const y = (n: number) => 202 - ((n - min) / (max - min)) * 180;
  const caption = (n: number) => String(Number(n.toPrecision(4)));
  const ticks = scatter
    ? [...new Set([xmin, xmax])].map((n) => [x(n), caption(n)] as const)
    : labels.map((v, i) => [x(i), v] as const).filter((_, i) => i % Math.max(1, Math.ceil(labels.length / 6)) === 0);
  const width = Math.max(1, 330 / (xmax - xmin || 1));
  const markers = Array.isArray(data.markers) ? data.markers.filter(record) : [];
  return (
    <div className="or-chart">
      <div className="or-legend">
        {series.map((s, i) => (
          <span key={i}>
            <i data-series={i} />
            {s.name}
          </span>
        ))}
      </div>
      <svg className="or-plot-svg" viewBox="0 0 520 234" role="img" aria-label={panel.title ?? "Chart"}>
        {[...new Set([min, 0, max])].map((n) => (
          <g key={n}>
            <path d={"M48 " + y(n) + "H488"} stroke="var(--rule)" />
            <text x={40} y={y(n) + 4} textAnchor="end">
              {caption(n)}
            </text>
          </g>
        ))}
        {ticks.map(([at, label], i) => (
          <text key={i} x={at} y={224} textAnchor="middle">
            {label}
          </text>
        ))}
        {series.map((s, i) => {
          const path = s.points
            .map((p, j) => (j && s.points[j - 1].x === p.x - 1 ? "L" : "M") + x(p.x) + " " + y(p.y))
            .join(" ");
          return (
            <g key={i}>
              {!stacked && !scatter && (
                <path
                  d={path}
                  fill="none"
                  stroke={s.stroke}
                  strokeWidth="2.5"
                  strokeDasharray={s.before ? "5 4" : undefined}
                />
              )}
              {s.points.map((p, j) => {
                const label = [p.label, s.name, p.value + unit].join(" ");
                const status = threshold(panel, data, p.value);
                const fill = status === "bad" ? "#b32928" : status === "warn" ? "#ce801b" : s.stroke;
                return stacked ? (
                  <rect
                    key={j}
                    x={x(p.x) - width / 2}
                    width={width}
                    y={Math.min(y(p.y), y(p.start))}
                    height={Math.abs(y(p.start) - y(p.y))}
                    fill={fill}
                  >
                    <title>{label}</title>
                  </rect>
                ) : (
                  <circle key={j} cx={x(p.x)} cy={y(p.y)} r={scatter ? 5 : 3.5} fill={fill}>
                    <title>{label}</title>
                  </circle>
                );
              })}
            </g>
          );
        })}
        {target !== undefined && (
          <g>
            <path d={"M48 " + y(target) + "H488"} stroke="currentColor" strokeDasharray="4 4" />
            <text x="484" y={y(target) - 6} textAnchor="end">
              {record(data.target) && text(data.target.label)} {target}
              {unit}
            </text>
          </g>
        )}
        {markers.map((m, i) => {
          const at = scatter ? Number(m.x) : labels.indexOf(String(m.x));
          if (!Number.isFinite(at) || at < xmin || at > xmax) return null;
          return (
            <g key={i}>
              <path d={"M" + x(at) + " 20 V202"} stroke="currentColor" strokeDasharray="4 4" />
              <text x={x(at)} y="14" textAnchor="middle">
                {text(m.label)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
