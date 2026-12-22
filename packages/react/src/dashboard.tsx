import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { field, readGrid, record, savedData, type Grid, type Panel } from "./data.js";
import { PanelBody } from "./panels.js";
import { defineReader, type Host, type PanelData, type Params } from "./registry.js";

const spans = { quarter: 3, third: 4, half: 6, "two-thirds": 8, full: 12 };
const supported = (panel: Panel) => ["chart", "table", "metric"].includes(panel.type);
type Result = { request: object; data?: Readonly<Record<string, PanelData>>; failed?: boolean };

function useReports(model: Grid, params: Params, query: Host["query"]) {
  const [result, setResult] = useState<Result>();
  const [retry, setRetry] = useState(0);
  // The host owns all bindings. Never run query text from a file.
  const request = useMemo(
    () => ({
      datasetIds: [...new Set(model.panels.flatMap((p) => (p.dataset && !p.query && supported(p) ? [p.dataset] : [])))],
      params,
    }),
    [model, params, query, retry],
  );
  useEffect(() => {
    if (!request.datasetIds.length || !query) return;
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

function Filter({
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
    .filter(record);
  const allowed = values.filter((v) => rules.every((r) => !Array.isArray(r.enum) || r.enum.includes(v)));
  const all = data?.kind !== "time" && rules.every((r) => Array.isArray(r.enum) && r.enum.includes(null));
  const choices = all ? [null, ...allowed] : allowed;
  return (
    <div className="or-filter" role="group" aria-label={panel.title || panel.id}>
      {choices.map((v, i) => (
        <button type="button" key={i} aria-pressed={(params[panel.id] ?? null) === v} onClick={() => pick(v)}>
          {v ?? (typeof data?.all === "string" ? data.all : "All")}
        </button>
      ))}
    </div>
  );
}

export function Dashboard({ model, host }: { model: Grid; host?: Host }) {
  const [changes, change] = useState<Params>({});
  const params = useMemo(() => ({ ...model.params, ...changes }), [model.params, changes]);
  const { current, retry } = useReports(model, params, host?.query);
  function body(panel: Panel) {
    if (!supported(panel)) return <p>Unsupported panel · {panel.type}</p>;
    if (panel.query) return <p>Inline query unavailable.</p>;
    if (!panel.dataset) return <PanelBody panel={panel} data={savedData(panel, params)} />;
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
    const data = field(current.data, panel.id);
    if (!record(data)) return <p>Dataset unavailable.</p>;
    return <PanelBody panel={panel} data={data} />;
  }
  return (
    <div className="or-dashboard">
      {model.panels
        .filter((p) => p.type === "filter")
        .map((p) => (
          <Filter
            key={p.id}
            panel={p}
            model={model}
            params={params}
            pick={(value) => change((prev) => ({ ...prev, [p.id]: value }))}
          />
        ))}
      <div className="or-grid">
        {model.panels
          .filter((p) => p.type !== "filter")
          .map((p) => (
            <section
              className="or-panel"
              key={p.id}
              data-type={p.type}
              style={{ "--span": spans[p.width ?? (p.type === "metric" ? "quarter" : "half")] } as CSSProperties}
            >
              {p.title && <h3>{p.title}</h3>}
              {body(p)}
            </section>
          ))}
      </div>
    </div>
  );
}
export const dashboard = defineReader({ marker: "dashboard.json", read: readGrid, View: Dashboard });
