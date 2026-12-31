import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { KINDS, kindOf, layoutOf } from "./charts/index.js";
import { roomOf, type Picture } from "./charts/marks.js";
import { scalar, type Panel } from "./data.js";
import { Drawing } from "./drawing.js";
import { plot, told, type Cursor, type Plot } from "./plot.js";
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
  /** The language of its days and times, as in "pt-BR". Default: the browser's. */
  locale?: string;
  /** What a click on one of its marks asks, by what that mark is about: its label, name and value. */
  ask?: { says: (about: About) => string; send: (about: About) => void };
};
type About = NonNullable<Cursor["about"]>;
type Model = Plot | Picture;

const Drawn = memo(Drawing);
// Those whose title says enough, as what they show is said mark by mark.
const PLAIN: ReadonlySet<string> = new Set(["line", "bar", "stacked", "scatter"]);

const percent = (v: number, total: number) => (100 * v) / total + "%";
type Drag = { pointer: number; start: number; end: number };
/** Where a place is that has no box of its own: around a point, or from the middle to one neighbor to that to the other. */
function boxOf(m: Plot, i: number): readonly [number, number, number, number] {
  const { probes } = m;
  const p = probes[i];
  if (m.scatter) {
    const r = Math.max(9, p.r ?? 0);
    return [p.x - r, p.y! - r, r * 2, r * 2];
  }
  const start = i ? (p.x + probes[i - 1].x) / 2 : m.left;
  const stop = i + 1 < probes.length ? (p.x + probes[i + 1].x) / 2 : m.right;
  return [start, m.top, stop - start, m.bottom - m.top];
}

// Pointer movement only changes the overlay. Keep the focus targets stable for dense charts.
const Navigation = memo(function Navigation({
  model: m,
  setHover,
  setDrag,
  pick,
}: {
  model: Model;
  setHover: (index: number | undefined) => void;
  setDrag: (selection: Drag | undefined) => void;
  pick: (index: number, byKey: boolean) => void;
}) {
  const { width, height } = m;
  const probes: readonly Cursor[] = m.probes;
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
    // A mark with an outline of its own has the pointer itself, and here is where the keyboard finds it.
    <div className="or-chart-nav" data-laid={"marks" in m || undefined}>
      {probes.map((p, i) => {
        const [x, y, w, h] = p.box ?? boxOf(m as Plot, i);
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
              left: percent(x, width),
              width: percent(w, width),
              top: percent(y, height),
              height: percent(h, height),
            }}
            onPointerEnter={() => setHover(i)}
            onClick={(event) => pick(i, event.detail === 0)}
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
const Outlines = memo(function Outlines({
  probes,
  setHover,
  pick,
}: {
  probes: readonly Cursor[];
  setHover: (index: number | undefined) => void;
  pick: (index: number, byKey: boolean) => void;
}) {
  return (
    <g className="or-chart-hits">
      {probes.map((p, i) => (
        <path key={i} d={p.d} onPointerEnter={() => setHover(i)} onClick={() => pick(i, false)} />
      ))}
    </g>
  );
});
/** Beside the mark that it's about, on the side with more room. */
function tipAt({ box }: Cursor, height: number) {
  if (!box || box[3] > height / 2) return {};
  const [, y, , h] = box;
  return y + h / 2 < height / 2
    ? { top: percent(y + h + 6, height), maxHeight: "none" }
    : { top: "auto", bottom: percent(height - y + 6, height), maxHeight: "none" };
}

function Interactive({ model, title, words, data, panel, onZoom, ask }: ChartProps & { model: Model; words?: string }) {
  const [hover, setHover] = useState<number>();
  const [drag, setDrag] = useState<Drag>();
  const { width, height } = model;
  const probes: readonly Cursor[] = model.probes;
  const m = "marks" in model ? undefined : model;
  const zoom = !!(onZoom && m?.times);
  const point = hover === undefined ? undefined : probes[hover];
  const anchor = drag && probes[drag.start],
    end = drag && probes[drag.end];

  // A finger has no way to look before it asks: its first tap on a mark says what's there, and the next one asks.
  const touch = useRef(false);
  const looked = useRef<number>(undefined);
  const asks = useRef(ask);
  asks.current = ask;
  const pick = useCallback(
    (i: number, byKey: boolean) => {
      setHover(i);
      const about = probes[i].about;
      const again = looked.current === i;
      looked.current = i;
      if (asks.current && about && (byKey || !touch.current || again)) asks.current.send(about);
    },
    [probes],
  );

  function index(event: PointerEvent<HTMLDivElement>) {
    if (!m) return 0;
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
    if (!m?.times || stop === drag.start || !anchor || Math.abs(probes[stop].x - anchor.x) < 5) return;
    const low = m.times[Math.min(stop, drag.start)],
      high = m.times[Math.max(stop, drag.start)];
    if (high > low) onZoom?.(low, high);
  };
  return (
    <div
      className="or-chart-area"
      data-zoom={zoom || undefined}
      data-asks={ask ? "" : undefined}
      onPointerDownCapture={(event) => void (touch.current = event.pointerType !== "mouse")}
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
        aria-label={[title ?? panel?.title ?? (words ? "" : "Chart"), words].filter((s) => s !== "" && s !== undefined).join(", ")}
      >
        <Drawn model={model} data={data} panel={panel} />
        {point?.d && <path className="or-chart-here" d={point.d} />}
        {!m && <Outlines probes={probes} setHover={setHover} pick={pick} />}
        {m && anchor && end ? (
          <rect
            fill="var(--or-accent,#146657)"
            fillOpacity=".15"
            x={Math.min(anchor.x, end.x)}
            width={Math.abs(anchor.x - end.x)}
            y={m.top}
            height={m.bottom - m.top}
          />
        ) : (
          m &&
          point &&
          (point.y !== undefined ? (
            <circle cx={point.x} cy={point.y} r={Math.max(8, (point.r ?? 0) + 2)} stroke="currentColor" fill="none" />
          ) : (
            <path d={`M${point.x} ${m.top}V${m.bottom}`} stroke="currentColor" opacity=".45" />
          ))
        )}
      </svg>
      <Navigation model={model} setHover={setHover} setDrag={setDrag} pick={pick} />
      {point && !drag && (
        <div
          className="or-chart-tip"
          aria-hidden="true"
          style={{ ...tipAt(point, height), left: percent(point.x, width), transform: "translateX(-" + percent(point.x, width) + ")" }}
        >
          <b>{point.label}</b>
          {point.rows.map((row, i) => (
            <span key={i}>
              <i style={{ backgroundColor: row.color }} />
              {row.name}
              <strong>{row.value}</strong>
            </span>
          ))}
          {ask && point.about && <em>{ask.says(point.about)}</em>}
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
  const { data, panel, colors, formatLabel, formatNumber, formatValue, decimals, height, locale } = props;
  const tall = height ? Math.max(120, (height - legend) * shrunk) : undefined;
  const kind = kindOf(data, panel);
  const m = useMemo(() => {
    if (!kind) return null;
    const given = { data, panel, colors, formatLabel, formatNumber, formatValue, decimals, locale };
    const lay = layoutOf(kind, data, panel);
    return lay ? lay(roomOf(given, width, tall)) : plot(given, width, tall);
  }, [kind, data, panel, colors, formatLabel, formatNumber, formatValue, decimals, locale, width, tall]);
  const said = told(data, panel, "kind");
  return (
    <div className="or-chart" ref={ref}>
      {!kind ? (
        <p>Unsupported chart · {scalar(said) ? said : "kind"}</p>
      ) : !m ? (
        <p>No chart data.</p>
      ) : (
        <>
          {m.legend.length > 1 && (
            <div className="or-legend">
              {m.legend.map((s, i) => (
                <span key={i}>
                  <i data-before={s.before || undefined} style={{ borderColor: s.color }} />
                  {s.name}
                </span>
              ))}
            </div>
          )}
          <Interactive key={panel?.id} {...props} model={m} words={PLAIN.has(kind) ? undefined : KINDS[kind]} />
          {"note" in m && m.note && <p className="or-chart-note">{m.note}</p>}
        </>
      )}
    </div>
  );
}

export function BarChart(props: ChartProps) {
  return <Chart {...props} data={{ ...props.data, kind: "bar" }} />;
}
