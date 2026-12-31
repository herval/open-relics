import type { PanelData, Params } from "./registry.js";

export const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
export const scalar = (v: unknown): v is string | number =>
  typeof v === "string" || (typeof v === "number" && Number.isFinite(v));
export const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
export const number = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const field = (v: unknown, key: string) => (record(v) && Object.hasOwn(v, key) ? v[key] : undefined);
export function jsonObject(source: string) {
  const data: unknown = JSON.parse(source);
  if (!record(data)) throw new Error("Expected a JSON object.");
  return data;
}

export function uniqueIds(items: unknown[]) {
  const ids = new Set<string>();
  for (const item of items) {
    if (!record(item) || typeof item.id !== "string" || !item.id || ids.has(item.id))
      throw new Error("Missing or duplicate ID.");
    ids.add(item.id);
  }
}

export type Panel = {
  id: string;
  type: string;
  title?: string;
  width?: "quarter" | "third" | "half" | "two-thirds" | "full";
  data?: PanelData;
  dataset?: string;
  shape?: PanelData;
  query?: PanelData;
  stack?: string | null;
  markers?: PanelData;
  thresholds?: { warn?: number; bad?: number };
  /** What a click on a row or on a mark asks. */
  ask?: string;
  buttons?: readonly { label: string; ask: string }[];
  /** Offers its rows as a file. */
  export?: boolean;
};
export type Grid = {
  layout?: "grid";
  title?: string;
  params?: Params;
  panels: Panel[];
  datasets: Record<string, unknown>;
};

// These checks complement schema validation, notably for references between panels and datasets.
export function readGrid(text: string): Grid {
  return grid(JSON.parse(text));
}
export type HtmlDashboard = {
  layout?: "html";
  datasets: Record<string, unknown>;
  params?: Params;
  title?: string;
  panels?: never;
};
export function readDashboard(source: string): Grid | HtmlDashboard {
  const raw: unknown = JSON.parse(source);
  if (
    record(raw) &&
    record(raw.datasets) &&
    (raw.layout === "html" || (raw.layout === undefined && raw.panels === undefined))
  ) {
    return raw as HtmlDashboard;
  }
  return grid(raw);
}
function grid(model: unknown): Grid {
  if (
    !record(model) ||
    (model.layout !== undefined && model.layout !== "grid") ||
    (model.params !== undefined && !record(model.params)) ||
    !Array.isArray(model.panels) ||
    !record(model.datasets)
  )
    throw new Error("Expected a grid dashboard.");
  uniqueIds(model.panels);
  for (const p of model.panels) {
    if (typeof p.type !== "string" || (p.title !== undefined && typeof p.title !== "string"))
      throw new Error("Invalid panel.");
    if (p.dataset !== undefined && (typeof p.dataset !== "string" || !Object.hasOwn(model.datasets, p.dataset)))
      throw new Error("Unknown dataset.");
  }
  return model as Grid;
}

/** The one value that a filter is on, if it's just one. */
export const single = (value: unknown): string | number | boolean | undefined => {
  const one = Array.isArray(value) && value.length === 1 ? value[0] : value;
  return scalar(one) || typeof one === "boolean" ? one : undefined;
};
/** Words to look for something by, however they're written: with an accent or without, in capitals or not. */
const loose = (words: string) => words.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const cellText = (cell: unknown) => String(record(cell) ? (cell.text ?? "") : (cell ?? ""));
/** The filters that somebody types words in. */
export const searchesOf = (panels: readonly Panel[]): ReadonlySet<string> =>
  new Set(panels.flatMap((p) => (p.type === "filter" && p.data?.kind === "search" ? [p.id] : [])));

// data.per contains partial overrides, so values such as the unit can be inherited.
/** `searches`: the filters whose value is words to look for, and not one to be equal to. */
export function savedData(panel: Panel, params: Params, searches?: ReadonlySet<string>): PanelData {
  const base = panel.data ?? {};
  let data = base;
  for (const [id, picked] of Object.entries(params)) {
    const all = Array.isArray(picked) ? picked.map(String) : picked == null ? [] : [String(picked)];
    const search = searches?.has(id);
    if (!all.length || (search && !all[0].trim())) continue;
    const choice = single(picked);
    if (choice === undefined && record(field(base.per, id)))
      data = { ...data, state: { status: "partial", text: "Shown for all of them: it has numbers for one choice at a time." } };
    const override = choice === undefined ? undefined : field(field(base.per, id), String(choice));
    if (record(override)) {
      data = { ...data, ...override };
      continue;
    }
    const column = field(base.match, id);
    if (panel.type === "table" && typeof column === "string" && Array.isArray(data.rows)) {
      const index = Array.isArray(data.columns) ? data.columns.indexOf(column) : -1;
      const words = search ? loose(all[0]).split(/\s+/).filter(Boolean) : [];
      const rows = data.rows.filter((row) => {
        // "*" is any of its columns.
        const cells = column === "*" ? Object.values(row ?? {}) : [Array.isArray(row) ? row[index] : field(row, column)];
        const texts = cells.map(cellText);
        return search ? words.every((word) => texts.some((text) => loose(text).includes(word))) : texts.some((text) => all.includes(text));
      });
      // How many there were in all goes for those that aren't left out.
      data = { ...data, rows, total: undefined };
    }
  }
  return data;
}
