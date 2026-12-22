import { useState } from "react";
import { field, record, scalar, type Panel } from "./data.js";
import { Metric } from "./metric.js";
import type { PanelData, Files, Host } from "./registry.js";
import { Plot, threshold } from "./plot.js";
import { Widget } from "./widgets.js";

const numbers = (list: unknown) =>
  Array.isArray(list) ? list.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)) : [];

const symbols = new Map([
  ["ok", "✓"],
  ["warn", "!"],
  ["bad", "×"],
  ["idle", "–"],
]);
function Status({ value }: { value: unknown }) {
  const status = record(value) ? value.status : value;
  const text = field(value, "text");
  if (typeof status !== "string" || !symbols.has(status)) return null;
  return (
    <span className="or-status" data-status={status}>
      <span aria-hidden="true">{symbols.get(status)}</span> {scalar(text) ? text : status}
    </span>
  );
}

function tone(change: unknown, good: unknown) {
  if (!scalar(change) || (good !== "up" && good !== "down")) return "neutral";
  const amount = parseFloat(String(change).trim().replace(/^−/, "-").replace(",", "."));
  if (!Number.isFinite(amount) || amount === 0) return "neutral";
  return amount > 0 === (good === "up") ? "positive" : "negative";
}

export function BarChart({ data, panel }: { data: PanelData; panel?: Panel }) {
  const [hover, setHover] = useState<number | null>(null);
  const series = Array.isArray(data.series)
    ? data.series.filter(record).map((s) => ({
        name: scalar(s.name) ? s.name : "",
        values: numbers(s.values),
      }))
    : [];
  const labels = Array.isArray(data.x) ? data.x : [];
  const values = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  if (!values.length || !labels.length) return <p>No chart data.</p>;
  const target =
    record(data.target) && typeof data.target.value === "number" && Number.isFinite(data.target.value)
      ? data.target.value
      : undefined;
  if (target !== undefined) values.push(target);
  const markers = Array.isArray(data.markers) ? data.markers.filter(record) : [];
  const labelWidth = Math.max(4, ...labels.map((v) => (scalar(v) ? Math.min(15, String(v).length + 1) : 0)));
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const zero = (-low / span) * 100;
  const ticks = [...new Set([low, 0, high || (low === 0 ? 1 : 0)])];
  const unit = scalar(data.unit) ? data.unit : "";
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
      <div className="or-bars-scroll">
        <div className="or-plot" style={{ minWidth: labelWidth * labels.length + "ch" }}>
          {ticks.map((n) => (
            <div key={n} className="or-guide" style={{ bottom: ((n - low) / span) * 100 + "%" }}>
              <span>{n}</span>
            </div>
          ))}
          {target !== undefined && (
            <div className="or-target" style={{ bottom: ((target - low) / span) * 100 + "%" }}>
              <span>
                {record(data.target) && scalar(data.target.label) && data.target.label} {target}
                {unit}
              </span>
            </div>
          )}
          {labels.map((x, i) => {
            const name = scalar(x) ? x : "";
            const marker = markers.find((m) => String(m.x) === String(name));
            const display = series.map((s) => (s.values[i] == null ? "—" : String(s.values[i]) + unit));
            const spoken = series.map((s, j) => s.name + " " + display[j]).join(", ");
            return (
              <button
                type="button"
                className="or-bars"
                key={i}
                aria-label={name + ", " + spoken}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => setHover(i)}
              >
                {series.map((s, j) => {
                  const percent = ((s.values[i] ?? 0) / span) * 100;
                  return (
                    <i
                      key={j}
                      data-series={j}
                      data-status={panel && threshold(panel, data, s.values[i])}
                      style={{ height: Math.abs(percent) + "%", bottom: zero + Math.min(0, percent) + "%" }}
                    />
                  );
                })}
                <span className="or-day">{name}</span>
                {marker && <span className="or-marker">{scalar(marker.label) ? marker.label : "•"}</span>}
                {hover === i && (
                  <span aria-hidden="true" className="or-tooltip">
                    {series.map((s, j) => (
                      <span key={j}>
                        {s.name} <b>{display[j]}</b>
                      </span>
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function cellValue(cell: unknown) {
  if (record(cell)) return cell.meter ?? cell.text ?? cell.status;
  return cell;
}
function Cell({ value }: { value: unknown }) {
  if (record(value) && typeof value.meter === "number")
    return (
      <>
        <meter min={0} max={100} value={value.meter} aria-label={value.meter + "%"} /> {value.meter}%
      </>
    );
  if (record(value) && value.status) return <Status value={value} />;
  const text = cellValue(value);
  return <>{scalar(text) ? text : "—"}</>;
}

export function Table({ data }: { data: PanelData }) {
  const [picked, setPicked] = useState<{ index: number; reverse: boolean }>();
  const columns = Array.isArray(data.columns) ? data.columns.filter(scalar) : [];
  const defaultSort = scalar(data.sort) ? String(data.sort) : "";
  const by = picked ?? {
    index: columns.findIndex((c) => String(c) === defaultSort.replace(/^-/, "")),
    reverse: defaultSort.startsWith("-"),
  };
  const rows = (Array.isArray(data.rows) ? data.rows : []).map((row, id) => ({
    id,
    cells: columns.map((c, i) => (Array.isArray(row) ? row[i] : field(row, String(c)))),
  }));
  if (!rows.length || !columns.length) return <p>No rows.</p>;
  if (by.index >= 0 && by.index < columns.length)
    rows.sort((a, b) => {
      const x = cellValue(a.cells[by.index]),
        y = cellValue(b.cells[by.index]);
      const order =
        typeof x === "number" && typeof y === "number"
          ? x - y
          : String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true });
      return by.reverse ? -order : order;
    });
  return (
    <div className="or-scroll">
      <table>
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th key={i} scope="col" aria-sort={by.index !== i ? "none" : by.reverse ? "descending" : "ascending"}>
                <button
                  type="button"
                  onClick={() => setPicked({ index: i, reverse: i === by.index ? !by.reverse : false })}
                >
                  {col}
                  <span aria-hidden="true">{i === by.index ? (by.reverse ? "↓" : "↑") : ""}</span>
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ cells, id }) => (
            <tr key={id}>
              {cells.map((cell, i) => (
                <td key={i}>
                  <Cell value={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PanelBody({ panel, data, files, host }: { panel: Panel; data: PanelData; files: Files; host?: Host }) {
  const status = data.status ?? threshold(panel, data, data.value);
  switch (panel.type) {
    case "metric":
      return (
        <Metric
          value={scalar(data.value) ? data.value : null}
          unit={scalar(data.unit) ? data.unit : undefined}
          change={scalar(data.change) ? data.change : undefined}
          tone={tone(data.change, data.good)}
          comparison={scalar(data.vs) ? data.vs : undefined}
          extra={status ? <Status value={status} /> : undefined}
          series={numbers(data.series)}
        />
      );
    case "chart":
      if ((data.kind ?? panel.shape?.kind) === "bar") return <BarChart data={data} panel={panel} />;
      return <Plot panel={panel} data={data} />;
    case "table":
      return <Table data={data} />;
  }
  return <Widget panel={panel} data={data} files={files} host={host} />;
}
