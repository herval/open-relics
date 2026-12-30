import { useState } from "react";
import { Filter } from "./layout.js";
import { DateRange } from "./range.js";
import { scalar, type Panel } from "./data.js";
import { Metric } from "./metric.js";
import type { PanelData, Files, Host } from "./registry.js";
import { threshold } from "./plot.js";
import { Chart } from "./chart.js";
import { StatusBadge } from "./status.js";
import { Table } from "./table.js";
import { Widget } from "./widgets.js";

const numbers = (list: unknown) =>
  Array.isArray(list) ? list.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null)) : [];

function tone(change: unknown, good: unknown) {
  if (!scalar(change) || (good !== "up" && good !== "down")) return "neutral";
  const amount = parseFloat(String(change).trim().replace(/^−/, "-").replace(",", "."));
  if (!Number.isFinite(amount)) {
    const up = /\b(up|higher|more)\b/i.test(String(change));
    const down = /\b(down|lower|less)\b/i.test(String(change));
    if (up === down) return "neutral";
    return up === (good === "up") ? "positive" : "negative";
  }
  if (amount === 0) return "neutral";
  return amount > 0 === (good === "up") ? "positive" : "negative";
}

export type DashboardPanelProps = { panel: Panel; data?: PanelData; files?: Files; host?: Host };
export function PanelBody({ panel, data = panel.data ?? {}, files = {}, host }: DashboardPanelProps) {
  switch (panel.type) {
    case "metric":
      return <MetricPanel data={data} panel={panel} />;
    case "filter":
      return <FilterPanel panel={panel} data={data} host={host} />;
    case "chart":
      return <Chart data={data} panel={panel} />;
    case "table":
      return <Table data={data} pageSize={Number(data.pageSize ?? panel.shape?.pageSize)} />;
  }
  return <Widget panel={panel} data={data} files={files} host={host} />;
}

export function MetricPanel({ data, panel }: { data: PanelData; panel?: Panel }) {
  const status = data.status ?? (panel && threshold(panel, data, data.value));
  return (
    <Metric
      value={scalar(data.value) ? data.value : null}
      unit={scalar(data.unit) && data.unit !== "" ? data.unit : undefined}
      change={scalar(data.change) && data.change !== "" ? data.change : undefined}
      tone={tone(data.change, data.good ?? panel?.shape?.good)}
      comparison={scalar(data.vs) && data.vs !== "" ? data.vs : undefined}
      extra={status ? <StatusBadge value={status} /> : undefined}
      series={numbers(data.series)}
    />
  );
}

function FilterPanel({ panel, data, host }: { panel: Panel; data: PanelData; host?: Host }) {
  const [choice, pick] = useState<string | null>(null);
  const value = host?.params && Object.hasOwn(host.params, panel.id) ? host.params[panel.id] : choice;
  const change = (next: string | null) => {
    pick(next);
    host?.onParamsChange?.({ ...host.params, [panel.id]: next });
  };
  const custom = data.kind === "time" && data.custom === true &&
    <DateRange value={typeof value === "string" ? value : null} onChange={change} />;
  return <Filter
    label={panel.title || panel.id}
    value={typeof value === "string" ? value : null}
    all={data.kind === "time" ? undefined : scalar(data.all) ? data.all : "All"}
    values={Array.isArray(data.values) ? data.values.filter((v): v is string => typeof v === "string") : []}
    onChange={change}
  >{custom}</Filter>;
}
