// What a chart draws, of what plot.tsx makes of its data. The sheet editor draws its charts with this too, and has no React:
// so there are marks alone here, with nothing that's React's.
import type { Panel } from "./data.js";
import { threshold, type Plot } from "./plot.js";
import type { PanelData } from "./registry.js";

function fit(text: string, width: number) {
  const limit = Math.max(2, Math.floor(width / 7));
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
}

export function Drawing({ model: m, data, panel }: { model: Plot; data: PanelData; panel?: Panel }) {
  const { x, y, left, right, top, bottom, width, series, bars, stacked, scatter } = m;
  const group = Math.min(64, (m.span / m.count) * 0.76);
  const bar = stacked ? Math.min(48, group) : group / series.length;
  const ends = m.ends.map((s) => ({ ...s, at: y(s.value) })).sort((a, b) => a.at - b.at);
  // Keep neighboring end labels readable, including at the lower edge.
  ends.forEach(
    (s, i) => (s.at = Math.min(bottom - (ends.length - 1 - i) * 15, Math.max(s.at, i ? ends[i - 1].at + 15 : top))),
  );
  const dense = m.probes.length > 22;
  return (
    <>
      {m.yTicks.map(({ v, text }, i) => (
        <g key={i}>
          <path d={`M${left} ${y(v)}H${right}`} className="or-chart-grid" />
          <text x={left - 8} y={y(v) + 4} textAnchor="end">
            {fit(text, left - 7)}
          </text>
        </g>
      ))}
      {m.xTicks.map(({ v, text }, i) => {
        if (i && text === m.xTicks[i - 1].text) return null;
        const at = x(v);
        const anchor = at < 35 ? "start" : at > width - 36 ? "end" : "middle";
        return (
          <text key={i} x={at} y={bottom + 18} textAnchor={anchor}>
            {fit(text, m.span / Math.max(1, m.xTicks.length - 1) - 4)}
          </text>
        );
      })}
      {series.map((s, i) => {
        const path =
          !scatter &&
          !bars &&
          s.points
            .map(
              (p, j) => (j && s.points[j - 1].x === p.x - 1 ? "L" : "M") + x(p.x).toFixed(2) + " " + y(p.y).toFixed(2),
            )
            .join(" ");
        return (
          <g key={i} opacity={s.before ? 0.58 : 1}>
            {path && (
              <path
                d={path}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
                strokeDasharray={s.before ? "5 4" : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {s.points.map((p, j) => {
              const status = threshold(panel, data, p.value);
              const fill =
                status === "bad"
                  ? "var(--or-negative,#b32928)"
                  : status === "warn"
                    ? "var(--or-warning,#b87622)"
                    : s.color;
              const cx = x(p.x),
                cy = y(p.y);
              if (bars) {
                const base = y(p.start);
                return (
                  <rect
                    key={j}
                    x={cx + (stacked ? -bar / 2 : (i - series.length / 2) * bar)}
                    width={stacked ? bar : bar * 0.92}
                    y={Math.min(cy, base)}
                    height={Math.abs(cy - base)}
                    rx={stacked ? 0 : Math.min(3, bar / 4)}
                    data-status={status}
                    fill={fill}
                  />
                );
              }
              const last = !s.before && j === s.points.length - 1;
              const isolated = s.points[j - 1]?.x !== p.x - 1 && s.points[j + 1]?.x !== p.x + 1;
              if (dense && !scatter && !isolated && !last && !status) return null;
              return (
                <g key={j}>
                  <circle cx={cx} cy={cy} r={scatter || last ? 4 : 2.6} fill={fill} data-status={status} />
                  {scatter && p.label && m.probes.length <= 15 && (
                    <text x={cx + (cx > width / 2 ? -7 : 7)} y={cy + 4} textAnchor={cx > width / 2 ? "end" : "start"}>
                      {fit(p.label, m.span / 2 - 7)}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
      {m.targets.map((t, i) => (
        <g className="or-chart-target" data-tone={t.tone} key={i}>
          <path d={`M${left} ${y(t.value)}H${right}`} />
          <text x={left + 4} y={y(t.value) - 6}>
            {fit(t.label, m.span - 10)}
          </text>
        </g>
      ))}
      {m.markers.map((mark, i) => {
        const at = x(mark.x);
        return (
          <g key={i} className="or-chart-mark">
            <path d={`M${at} ${top - 3}V${bottom}`} />
            <text x={at} y="12" textAnchor={at > width / 2 ? "end" : "start"}>
              {fit(mark.label, m.span / 2)}
            </text>
          </g>
        );
      })}
      {ends.map((s, i) => (
        <text key={i} className="or-chart-end" x={right + 8} y={s.at + 4}>
          {fit(s.text.length * 7 <= width - right - 8 ? s.text : s.number, width - right - 8)}
        </text>
      ))}
      {stacked &&
        m.span / m.count >= 44 &&
        m.probes.map((p, i) => {
          const topValue = series.reduce((sum, s) => sum + Math.max(0, s.values[i] ?? 0), 0);
          const total = p.rows.at(-1);
          return total && p.rows.length > series.length ? (
            <text key={i} x={p.x} y={y(topValue) - 5} textAnchor="middle">
              {fit(total.value, m.span / m.count - 3)}
            </text>
          ) : null;
        })}
    </>
  );
}
