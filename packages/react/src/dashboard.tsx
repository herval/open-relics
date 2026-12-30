import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { field, readDashboard, record, savedData, type Grid, type HtmlDashboard, type Panel } from "./data.js";
import { PanelBody } from "./panels.js";
import { defineReader, type Files, type Host, type PanelData, type Params } from "./registry.js";
import { Page } from "./page.js";
import { savedCall, Snapshot } from "./snapshot.js";

import { Designed } from "./designed.js";
import { DashboardGrid, Filter } from "./layout.js";
import { DateRange } from "./range.js";

const supported = (panel: Panel) =>
  ["chart", "table", "metric", "list", "tasks", "note", "doc", "link", "options", "diagram", "html"].includes(
    panel.type,
  );
type Result = { request: object; data?: Readonly<Record<string, PanelData>>; failed?: boolean };

function useReports(model: Grid, params: Params, query: Host["query"]) {
  const [result, setResult] = useState<Result>();
  const [retry, setRetry] = useState(0);
  // The host owns all bindings. Never run query text from a file.
  const request = useMemo(() => {
    const panels = model.panels.filter((p) => supported(p) && !savedCall(model, p));
    const panelIds = panels.filter((p) => p.query || p.markers).map((p) => p.id);
    return {
      datasetIds: [...new Set(panels.flatMap((p) => (p.dataset ? [p.dataset] : [])))],
      ...(panelIds.length ? { panelIds } : {}),
      params,
    };
  }, [model, params, query, retry]);
  useEffect(() => {
    if ((!request.datasetIds.length && !request.panelIds?.length) || !query) return;
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      try {
        const data = await query({ ...request, signal });
        if (!signal.aborted) setResult({ request, data });
      } catch {
        if (!signal.aborted) setResult({ request, failed: true });
      }
    };
    void run();
    return () => controller.abort();
  }, [request, query]);
  // Clear previous results during render, before the replacement effect starts.
  return { current: result?.request === request ? result : undefined, retry: () => setRetry((n) => n + 1) };
}

function GridFilter({
  panel,
  model,
  params,
  pick,
}: {
  panel: Panel;
  model: Grid;
  params: Params;
  pick: (choice: string | null) => void;
}) {
  const data = panel.data;
  const values = Array.isArray(data?.values) ? data.values.filter((v): v is string => typeof v === "string") : [];
  const rules = Object.values(model.datasets)
    .map((ds) => field(field(field(ds, "source"), "rules"), panel.id))
    .concat(model.panels.map((p) => field(p.query?.rules, panel.id)))
    .filter(record);
  const allowed = values.filter((v) => rules.every((r) => !Array.isArray(r.enum) || r.enum.includes(v)));
  const all = data?.kind !== "time" && rules.every((r) => Array.isArray(r.enum) && r.enum.includes(null));
  const value = params[panel.id];
  // A rule that lists its values allows no other period.
  const custom = data?.kind === "time" && data.custom === true && rules.every((r) => !Array.isArray(r.enum));
  return (
    <Filter label={panel.title || panel.id} values={allowed}
      value={typeof value === "string" ? value : null}
      all={all ? (typeof data?.all === "string" ? data.all : "All") : undefined} onChange={pick}>
      {custom && <DateRange value={typeof value === "string" ? value : null} onChange={pick} />}
    </Filter>
  );
}

export function Dashboard({ model, host, files = {} }: { model: Grid | HtmlDashboard; host?: Host; files?: Files }) {
  if (model.layout === "html" || !model.panels) return <Page files={files} host={host} kind="dashboard" />;
  return (
    <Designed files={files} host={host}>
      <GridView model={model} files={files} host={host} />
    </Designed>
  );
}

function GridView({ model, host, files }: { model: Grid; host?: Host; files: Files }) {
  const [changes, change] = useState<Params>({});
  const params = useMemo(
    () => ({ ...model.params, ...changes, ...host?.params }),
    [model.params, changes, host?.params],
  );
  const { current, retry } = useReports(model, params, host?.query);
  function body(panel: Panel) {
    if (!supported(panel)) return <p>Unsupported panel · {panel.type}</p>;
    const dataset = savedCall(model, panel);
    if (dataset) return <Snapshot dataset={dataset} files={files} host={host} panel={panel} params={params} />;
    const data = field(current?.data, panel.id);
    if (!panel.dataset && !panel.query)
      return (
        <PanelBody
          panel={panel}
          data={{ ...savedData(panel, params), ...(panel.markers && record(data) ? data : {}) }}
          files={files}
          host={host}
        />
      );
    if (!host?.query) return <p>Dataset unavailable.</p>;
    if (!current) return <p role="status">Loading data…</p>;
    if (current.failed)
      return (
        <div role="alert" className="or-state">
          Dataset request failed.
          <button type="button" onClick={retry}>
            Retry
          </button>
        </div>
      );
    if (!record(data)) return <p>Dataset unavailable.</p>;
    return <PanelBody panel={panel} data={data} files={files} host={host} />;
  }
  return (
    <div className="or-dashboard">
      {model.panels
        .filter((p) => p.type === "filter")
        .map((p) => (
          <GridFilter
            key={p.id}
            panel={p}
            model={model}
            params={params}
            pick={(value) => {
              change((prev) => ({ ...prev, [p.id]: value }));
              host?.onParamsChange?.({ ...params, [p.id]: value });
            }}
          />
        ))}
      <DashboardGrid
        panels={model.panels.filter((p) => p.type !== "filter")}
        renderPanel={(p, _stacked, span) => (
          <section className="or-panel" data-type={p.type} style={{ "--span": span } as CSSProperties}>
            {p.title && <h3>{p.title}</h3>}
            {body(p)}
          </section>
        )}
      />
    </div>
  );
}
export const dashboard = defineReader({ marker: "dashboard.json", read: readDashboard, View: Dashboard });
