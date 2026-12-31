// Each kind of chart, by its name in a file: how it's called, and what lays it out. Those without a layout of their own have
// an x and a y to go by (plot.tsx).
import { told } from "../plot.js";
import type { Panel } from "../data.js";
import type { PanelData } from "../registry.js";
import { calendar, heatmap, treemap } from "./cells.js";
import { boxes, histogram, multiples, waterfall } from "./columns.js";
import { sankey } from "./flows.js";
import type { Picture, Room } from "./marks.js";
import { donut, pie, radar, sunburst } from "./round.js";
import { across, funnel } from "./rows.js";
import { gantt, states } from "./times.js";

type Lay = (room: Room) => Picture | null;
export const KINDS = {
  line: "line chart",
  area: "area chart",
  bar: "bar chart",
  stacked: "stacked bar chart",
  combo: "bars and lines",
  scatter: "scatter chart",
  bubble: "bubble chart",
  pie: "pie chart",
  donut: "donut chart",
  funnel: "funnel",
  waterfall: "waterfall chart",
  histogram: "histogram",
  box: "box plot",
  heatmap: "heatmap",
  calendar: "calendar",
  radar: "radar chart",
  multiples: "small charts",
  treemap: "treemap",
  sunburst: "sunburst",
  sankey: "flow chart",
  gantt: "plan",
  states: "states over time",
} as const;
export type ChartKind = keyof typeof KINDS;
const LAID: Partial<Record<ChartKind, Lay>> = { pie, donut, funnel, waterfall, histogram, box: boxes, heatmap, calendar, radar, multiples, treemap, sunburst, sankey, gantt, states };

/** The kind that a chart is. undefined: one that this reader doesn't know, from a later version or another product. */
export function kindOf(data: PanelData, panel?: Panel): ChartKind | undefined {
  const said = told(data, panel, "kind") ?? "line";
  return typeof said === "string" && Object.hasOwn(KINDS, said) ? (said as ChartKind) : undefined;
}
/** What lays it out, if that isn't by an x and a y. */
export function layoutOf(kind: ChartKind, data: PanelData, panel?: Panel): Lay | undefined {
  if ((kind === "bar" || kind === "stacked") && told(data, panel, "horizontal") === true) return across;
  return LAID[kind];
}
