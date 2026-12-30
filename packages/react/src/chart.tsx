import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { Panel } from "./data.js";
import { Drawing } from "./drawing.js";
import { plot, type Plot } from "./plot.js";
import type { PanelData } from "./registry.js";

export type ChartProps = {
  data: PanelData;
  panel?: Panel;
  title?: string | number;
  /** Colors from a trusted theme, in the same order as data.series. */
  colors?: readonly (string | undefined)[];
  formatNumber?: (value: number) => string;
  /** A number of one series, by its index in data.series, when it isn't shown as the axis shows them. */
  formatValue?: (value: number, series: number) => string;
  /** The most decimals formatNumber shows, so that the axis keeps to numbers it doesn't round. */
  decimals?: number;
  formatLabel?: (value: string | number) => string;
  /** Selected endpoints from data.times in milliseconds. */
  onZoom?: (from: number, to: number) => void;
  /** Pixels for the chart and its legend, 120 or more. Without one the height follows the width. */
  height?: number;
};

const Drawn = memo(Drawing);

const percent = (v: number, total: number) => (100 * v) / total + "%";
type Drag = { pointer: number; start: number; end: number };

// Pointer movement only changes the overlay. Keep the focus targets stable for dense charts.
const Navigation = memo(function Navigation({
  model: m,
  setHover,
  setDrag,
}: {
  model: Plot;
  setHover: (index: number | undefined) => void;
  setDrag: (selection: Drag | undefined) => void;
}) {
  const { probes, width, height, top, bottom } = m;
  const [cursor, setCursor] = useState(0);
  const focus = Math.min(cursor, probes.length - 1);
  function step(event: KeyboardEvent<HTMLButtonElement>, i: number) {
    const key = event.key;
    if (key === "Escape") {
      setHover(undefined);
      setDrag(undefined);
      return;
    }
    const next =
      key === "Home"
        ? 0
        : key === "End"
          ? probes.length - 1
          : key === "ArrowRight" || key === "ArrowDown"
            ? i + 1
            : key === "ArrowLeft" || key === "ArrowUp"
              ? i - 1
              : undefined;
    if (next === undefined) return;
    event.preventDefault();
    const sibling = event.currentTarget.parentElement?.children[next] as HTMLButtonElement | undefined;
    sibling?.focus({ preventScroll: true });
  }
  return (
    <div className="or-chart-nav">
      {probes.map((p, i) => {
        const start = m.scatter ? p.x - 9 : i ? (p.x + probes[i - 1].x) / 2 : m.left;
        const stop = m.scatter ? p.x + 9 : i + 1 < probes.length ? (p.x + probes[i + 1].x) / 2 : m.right;
        const label = [p.label, ...p.rows.map((row) => [row.name, row.value].filter(Boolean).join(" "))]
          .filter(Boolean)
          .join(", ");
        return (
          <button
            key={i}
            tabIndex={i === focus ? 0 : -1}
            type="button"
            aria-label={label}
            style={{
              left: percent(start, width),
              width: percent(stop - start, width),
              top: percent(p.y === undefined ? top : p.y - 9, height),
              height: percent(p.y === undefined ? bottom - top : 18, height),
            }}
            onPointerEnter={() => setHover(i)}
            onClick={() => setHover(i)}
            onFocus={() => {
              setHover(i);
              setCursor(i);
            }}
            onBlur={() => setHover(undefined)}
            onKeyDown={(event) => step(event, i)}
          />
        );
      })}
    </div>
  );
});

function Interactive({ model: m, title, data, panel, onZoom }: ChartProps & { model: Plot }) {
  const [hover, setHover] = useState<number>();
  const [drag, setDrag] = useState<Drag>();
  const { width, height, top, bottom, probes } = m;
  const zoom = !!(onZoom && m.times);
  const point = hover === undefined ? undefined : probes[hover];
  const anchor = drag && probes[drag.start],
    end = drag && probes[drag.end];

  function index(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const position = (((event.clientX - box.left) * width) / box.width - m.left) / m.span;
    const i = m.bars ? Math.floor(position * m.count) : Math.round(position * (m.count - 1));
    return Math.max(0, Math.min(i, m.count - 1));
  }
  const begin = (event: PointerEvent<HTMLDivElement>) => {
    if (!zoom || event.button !== 0 || !event.isPrimary) return;
    const start = index(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ pointer: event.pointerId, start, end: start });
  };
  const finish = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    setDrag(undefined);
    setHover(undefined);
    const stop = index(event);
    if (!m.times || stop === drag.start || !anchor || Math.abs(probes[stop].x - anchor.x) < 5) return;
    const low = m.times[Math.min(stop, drag.start)],
      high = m.times[Math.max(stop, drag.start)];
    if (high > low) onZoom?.(low, high);
  };
  return (
    <div
      className="or-chart-area"
      data-zoom={zoom || undefined}
      onPointerDown={begin}
      onPointerUp={finish}
      onLostPointerCapture={() => setDrag(undefined)}
      onPointerCancel={() => {
        setDrag(undefined);
        setHover(undefined);
      }}
      onPointerMove={(event) => {
        if (drag?.pointer === event.pointerId) {
          const end = index(event);
          if (end !== drag.end) setDrag({ ...drag, end });
        }
      }}
      onPointerLeave={() => setHover(undefined)}
    >
      <svg
        className="or-plot-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={String(title ?? panel?.title ?? "Chart")}
      >
        <Drawn model={m} data={data} panel={panel} />
        {anchor && end ? (
          <rect
            fill="var(--or-accent,#146657)"
            fillOpacity=".15"
            x={Math.min(anchor.x, end.x)}
            width={Math.abs(anchor.x - end.x)}
            y={top}
            height={bottom - top}
          />
        ) : (
          point &&
          (point.y !== undefined ? (
            <circle cx={point.x} cy={point.y} r={8} stroke="currentColor" fill="none" />
          ) : (
            <path d={`M${point.x} ${top}V${bottom}`} stroke="currentColor" opacity=".45" />
          ))
        )}
      </svg>
      <Navigation model={m} setHover={setHover} setDrag={setDrag} />
      {point && !drag && (
        <div
          className="or-chart-tip"
          aria-hidden="true"
          style={{ left: percent(point.x, width), transform: "translateX(-" + percent(point.x, width) + ")" }}
        >
          <b>{point.label}</b>
          {point.rows.map((row, i) => (
            <span key={i}>
              <i style={{ backgroundColor: row.color }} />
              {row.name}
              <strong>{row.value}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Chart(props: ChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [{ width, legend, shrunk }, setSize] = useState({ width: 600, legend: 0, shrunk: 1 });
  useEffect(() => {
    const chart = ref.current;
    if (!chart || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const room = entry?.contentRect.width;
      if (!room) return;
      const drawing = chart.querySelector<HTMLElement>(".or-chart-area");
      setSize({
        width: Math.max(240, Math.round(room)),
        legend: drawing ? chart.offsetHeight - drawing.offsetHeight : 0,
        shrunk: Math.max(1, 240 / room),
      });
    });
    observer.observe(chart);
    return () => observer.disconnect();
  }, []);
  const { data, panel, colors, formatLabel, formatNumber, formatValue, decimals, height } = props;
  const tall = height ? Math.max(120, (height - legend) * shrunk) : undefined;
  const m = useMemo(
    () => plot({ data, panel, colors, formatLabel, formatNumber, formatValue, decimals }, width, tall),
    [data, panel, colors, formatLabel, formatNumber, formatValue, decimals, width, tall],
  );
  return (
    <div className="or-chart" ref={ref}>
      {!m ? (
        <p>No chart data.</p>
      ) : (
        <>
          {m.series.length > 1 && (
            <div className="or-legend">
              {m.series.map((s, i) => (
                <span key={i}>
                  <i data-before={s.before || undefined} style={{ borderColor: s.color }} />
                  {s.name}
                </span>
              ))}
            </div>
          )}
          <Interactive key={panel?.id} {...props} model={m} />
        </>
      )}
    </div>
  );
}

export function BarChart(props: ChartProps) {
  return <Chart {...props} data={{ ...props.data, kind: "bar" }} />;
}
