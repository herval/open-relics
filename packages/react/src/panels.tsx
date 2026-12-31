import { useMemo, useState, type ReactNode } from "react";
import { askOf } from "./asks.js";
import { PanelFilter, choicesOf } from "./filters.js";
import { field, record, scalar, type Panel } from "./data.js";
import { Metric } from "./metric.js";
import type { PanelData, Files, Host, Param, Params } from "./registry.js";
import { threshold } from "./plot.js";
import { Chart } from "./chart.js";
import { StatusBadge } from "./status.js";
import { TablePanel } from "./table-panel.js";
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

export type DashboardPanelProps = {
  panel: Panel;
  data?: PanelData;
  files?: Files;
  host?: Host;
  /** What the dashboard's filters are on. Default: the host's. */
  params?: Params;
  /** Asks for its data again, where that took too long. */
  retry?: () => void;
};
const STATES = new Map([
  ["denied", "You don’t have access to this data."],
  ["slow", "This took too long to load."],
  ["partial", "Some of this data is missing."],
]);
const NONE: Params = {};
export function PanelBody({ panel, data = panel.data ?? {}, files = {}, host, params = host?.params ?? NONE, retry }: DashboardPanelProps) {
  const status = field(data.state, "status");
  const words = typeof status === "string" ? STATES.get(status) : undefined;
  const said = field(data.state, "text");
  const text = words && (typeof said === "string" && said.trim() ? said : words);
  if (text && status !== "partial")
    return (
      <div role="status" className="or-state" data-state={status}>
        {text}
        {status === "slow" && retry && (
          <button type="button" onClick={retry}>
            Retry
          </button>
        )}
      </div>
    );
  return (
    <>
      <Shown panel={panel} data={data} files={files} host={host} params={params} />
      {text && <p role="note" className="or-partial">{text}</p>}
      <Buttons panel={panel} host={host} params={params} />
    </>
  );
}
type ShownProps = Required<Pick<DashboardPanelProps, "panel" | "data" | "files" | "params">> & { host?: Host };
function Shown({ panel, data, files, host, params }: ShownProps): ReactNode {
  const ask = useMemo(() => askOf(panel.ask, panel, params, host), [panel, params, host]);
  switch (panel.type) {
    case "metric":
      return <MetricPanel data={data} panel={panel} />;
    case "filter":
      return <FilterPanel panel={panel} data={data} host={host} />;
    case "chart":
      return <Chart data={data} panel={panel} locale={host?.locale} ask={ask} />;
    case "table":
      return <TablePanel panel={panel} data={data} host={host} params={params} ask={ask} />;
  }
  return <Widget panel={panel} data={data} files={files} host={host} />;
}
/** Questions that a panel has of its own. */
function Buttons({ panel, host, params }: Pick<ShownProps, "panel" | "host" | "params">) {
  const all = Array.isArray(panel.buttons) ? panel.buttons.slice(0, 4) : [];
  const asks = all.flatMap((button) => {
    const ask = record(button) && scalar(button.label) && button.label !== "" ? askOf(button.ask, panel, params, host) : undefined;
    return ask ? [{ label: button.label, ask }] : [];
  });
  if (!asks.length) return null;
  return (
    <div className="or-actions or-asks">
      {asks.map(({ label, ask }, i) => (
        <button type="button" key={i} title={ask.says({})} onClick={() => ask.send({})}>
          {label}
        </button>
      ))}
    </div>
  );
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
  const [choice, pick] = useState<Param>(null);
  const value = host?.params && Object.hasOwn(host.params, panel.id) ? host.params[panel.id] : choice;
  const change = (next: Param) => {
    pick(next);
    host?.onParamsChange?.({ ...host.params, [panel.id]: next });
  };
  // By itself it has no queries to go by: all that it says can be picked.
  const choices = choicesOf({ ...panel, data }, { datasets: {}, panels: [] });
  const all = data.kind === "time" ? undefined : scalar(data.all) ? data.all : "All";
  return <PanelFilter panel={{ ...panel, data }} choices={{ ...choices, all }} value={value} onChange={change} />;
}
