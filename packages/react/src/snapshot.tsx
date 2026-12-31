import { record, field, savedData, type Grid, type Panel } from "./data.js";
import { resolvePath, text } from "./files.js";
import { PanelBody } from "./panels.js";
import type { Files, Host, Params } from "./registry.js";

export function savedCall(model: Grid, panel: Panel) {
  if (!panel.dataset) return;
  const dataset = model.datasets[panel.dataset];
  if (record(dataset) && field(dataset.source, "kind") === "call") return dataset;
}

// What a chart has its marks in.
const CHARTED = ["series", "boxes", "parts", "flows", "spans"];
function parseAnswer(value: unknown) {
  if (Array.isArray(value)) return { rows: value };
  if (!record(value)) return;
  return record(value.data) ? value.data : value;
}

// Imported calls have a frozen answer. The host must never be asked to replay a tool call.
export function Snapshot({
  dataset,
  files,
  panel,
  host,
  params,
  searches,
}: {
  dataset: Record<string, unknown>;
  files: Files;
  panel: Panel;
  host?: Host;
  params: Params;
  searches?: ReadonlySet<string>;
}) {
  const path = resolvePath(text(field(dataset.saved, "path")));
  const at = text(field(dataset.saved, "at")) || text(field(dataset.updated, "at"));
  const raw = path && Object.hasOwn(files, path) ? files[path] : undefined;
  if (raw === undefined) return <p>Saved answer unavailable.</p>;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = raw;
  }
  const answer = parseAnswer(value);
  function body() {
    if (panel.type === "table" && answer && Array.isArray(answer.rows)) {
      const first = answer.rows[0];
      const columns = answer.columns ?? (record(first) ? Object.keys(first) : undefined);
      if (Array.isArray(columns))
        return (
          <PanelBody
            panel={panel}
            data={savedData({ ...panel, data: { ...answer, columns } }, params, searches)}
            host={host}
            files={files}
            params={params}
          />
        );
    }
    if (
      answer &&
      ((panel.type === "metric" && "value" in answer) || (panel.type === "chart" && CHARTED.some((key) => Array.isArray(answer[key]))))
    ) {
      return <PanelBody panel={panel} data={answer} host={host} files={files} params={params} />;
    }
    return <pre>{typeof value === "string" ? value : JSON.stringify(value, null, 2)}</pre>;
  }
  return (
    <>
      {body()}
      {at && <time dateTime={at}>{at}</time>}
    </>
  );
}
