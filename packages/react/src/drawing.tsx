// What a chart draws, of what plot.tsx makes of its data. The sheet editor draws its charts with this too, and has no React:
// so there are marks alone here, with nothing that's React's.
import type { Panel } from "./data.js";
import type { Picture } from "./charts/marks.js";
import { paint, threshold, type Plot } from "./plot.js";
import type { PanelData } from "./registry.js";

export function fit(text: string, width: number) {
  const limit = Math.max(2, Math.floor(width / 7));
  return text.length > limit ? text.slice(0, limit - 1) + "…" : text;
}

/** The marks of a chart that's laid out as such (pictures.ts), as they are. */
function Marks({ marks }: Pick<Picture, "marks">) {
  return (
    <>
      {marks.map(({ is: Mark, text, ...at }, i) => (
        <Mark key={i} {...at}>
          {text}
        </Mark>
      ))}
    </>
  );
}
export function Drawing({ model, data, panel }: { model: Plot | Picture; data: PanelData; panel?: Panel }) {
  if ("marks" in model) return <Marks marks={model.marks} />;
  const m = model;
  const { x, left, right, top, bottom, width, series, bars, stacked, scatter } = m;
  const group = Math.min(64, (m.span / m.count) * 0.76);
  // Side by side, a combo's lines take no room. In a stack, all that's in it is in one place, and what's on the other scale beside it.
  const barred = bars ? series.filter((s) => !s.line) : [];
  const places = stacked ? [...new Set(barred.map((s) => s.right))] : barred;
  const bar = stacked ? Math.min(48, group) / Math.max(1, places.length) : group / Math.max(1, barred.length);
  const placeOf = (s: (typeof series)[number]) => (stacked ? (places as boolean[]).indexOf(s.right) : barred.indexOf(s));
  const ends = m.ends.map((s) => ({ ...s, at: m.y(s.value) })).sort((a, b) => a.at - b.at);
  // Keep neighboring end labels readable, including at the lower edge.
  ends.forEach(
    (s, i) => (s.at = Math.min(bottom - (ends.length - 1 - i) * 15, Math.max(s.at, i ? ends[i - 1].at + 15 : top))),
  );
  const dense = m.probes.length > 22;
  return (
    <>
      {m.yTicks.map(({ v, text }, i) => (
        <g key={i}>
          <path d={`M${left} ${m.y(v)}H${right}`} className="or-chart-grid" />
          <text x={left - 8} y={m.y(v) + 4} textAnchor="end">
            {fit(text, left - 7)}
          </text>
        </g>
      ))}
      {m.rTicks.map(({ v, text }, i) => (
        <text key={i} x={right + 8} y={m.ry(v) + 4}>
          {fit(text, width - right - 8)}
        </text>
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
      {/* Lines go over the bars, and small bubbles over large ones. */}
      {[...series].sort((a, b) => Number(a.line) - Number(b.line)).map((s, i) => {
        const y = s.right ? m.ry : m.y;
        const barsOf = bars && !s.line;
        const points = m.bubble ? [...s.points].sort((a, b) => (b.r ?? 0) - (a.r ?? 0)) : s.points;
        const path =
          !scatter &&
          !barsOf &&
          s.points
            .map(
              (p, j) => (j && s.points[j - 1].x === p.x - 1 ? "L" : "M") + x(p.x).toFixed(2) + " " + y(p.y).toFixed(2),
            )
            .join(" ");
        return (
          <g key={i} opacity={s.before ? 0.58 : 1}>
            {m.area &&
              runs(s.points).map((run, j) => (
                <path
                  key={j}
                  d={
                    run.map((p, k) => (k ? "L" : "M") + x(p.x).toFixed(2) + " " + y(p.y).toFixed(2)).join("") +
                    [...run].reverse().map((p) => "L" + x(p.x).toFixed(2) + " " + y(p.start).toFixed(2)).join("") +
                    "Z"
                  }
                  fill={s.color}
                  fillOpacity={stacked ? 0.34 : 0.16}
                />
              ))}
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
            {points.map((p, j) => {
              const status = threshold(panel, data, p.value);
              const fill = paint(status, s.color);
              const cx = x(p.x),
                cy = y(p.y);
              if (barsOf) {
                const base = y(p.start);
                return (
                  <rect
                    key={j}
                    x={cx + (placeOf(s) - places.length / 2) * bar}
                    width={stacked && places.length < 2 ? bar : bar * 0.92}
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
                  {p.r === undefined ? (
                    <circle cx={cx} cy={cy} r={scatter || last ? 4 : 2.6} fill={fill} data-status={status} />
                  ) : (
                    <circle cx={cx} cy={cy} r={p.r} fill={fill} fillOpacity="0.42" stroke={fill} data-status={status} />
                  )}
                  {p.r !== undefined && p.label && p.label.length * 7 < p.r * 2 && (
                    <text x={cx} y={cy + 4} textAnchor="middle" className="or-chart-on">
                      {p.label}
                    </text>
                  )}
                  {scatter && p.r === undefined && p.label && m.probes.length <= 15 && (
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
          <path d={`M${left} ${m.y(t.value)}H${right}`} />
          <text x={left + 4} y={m.y(t.value) - 6}>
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
        !m.area &&
        places.length < 2 &&
        m.span / m.count >= 44 &&
        m.probes.map((p, i) => {
          const topValue = series.reduce((sum, s) => sum + (s.line || s.right ? 0 : Math.max(0, s.values[i] ?? 0)), 0);
          const total = p.rows.at(-1);
          return total && p.rows.length > series.length ? (
            <text key={i} x={p.x} y={m.y(topValue) - 5} textAnchor="middle">
              {fit(total.value, m.span / m.count - 3)}
            </text>
          ) : null;
        })}
    </>
  );
}
/** What's between two gaps, a run each. */
function runs<T extends { x: number }>(points: readonly T[]): T[][] {
  const out: T[][] = [];
  for (const p of points) {
    const run = out.at(-1);
    if (run?.at(-1)?.x === p.x - 1) run!.push(p);
    else out.push([p]);
  }
  return out;
}
