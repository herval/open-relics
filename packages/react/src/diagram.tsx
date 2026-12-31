import { useId } from "react";
import { record } from "./data.js";
import { text } from "./files.js";
import { asApp } from "./own.js";
import type { Host, PanelData } from "./registry.js";

type Node = { id: string; x: number; y: number; width: number; height: number; title: string; detail?: string; tip?: string; state?: string };
type Edge = { path: string; back?: boolean; label?: { x: number; y: number; text: string; width: number } };
export type DiagramLayout = {
  width: number; height: number; minWidth?: number;
  nodes: readonly Node[];
  edges: readonly Edge[];
};
export type DiagramProps = {
  data: PanelData;
  title?: string;
  host?: Host;
  /** Optional host geometry, e.g. for an existing graph layout engine. */
  layout?: DiagramLayout;
};

function arrange(data: PanelData): DiagramLayout | undefined {
  const raw = Array.isArray(data.nodes) ? data.nodes.filter(record) : [];
  if (!raw.length) return;
  const nodes = raw.map((n, i) => ({
    id: text(n.id, String(i)), title: text(n.title), detail: text(n.text), state: text(n.state),
  }));
  const links = (Array.isArray(data.edges) ? data.edges : []).filter(record)
    .map((e) => ({ from: text(e.from), to: text(e.to), label: text(e.label) }));
  // Rank a graph in one walk. Break cycles at the earliest remaining node and
  // draw the incoming edge as a return path. Ignore references outside the graph.
  const pending = new Set(nodes.map((n) => n.id));
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, number>();
  for (const { from, to } of links) {
    if (!pending.has(from) || !pending.has(to)) continue;
    const destinations = outgoing.get(from) ?? [];
    destinations.push(to);
    outgoing.set(from, destinations);
    incoming.set(to, (incoming.get(to) ?? 0) + 1);
  }
  const ranks = new Map<string, number>();
  const ready = [...pending].filter((id) => !incoming.has(id));
  const order = pending.values();
  let head = 0;
  while (pending.size) {
    const id = ready[head] ?? order.next().value;
    if (id === undefined) break;
    if (head < ready.length) head++;
    pending.delete(id);
    for (const to of outgoing.get(id) ?? []) {
      if (!pending.has(to)) continue;
      ranks.set(to, Math.max(ranks.get(to) ?? 0, (ranks.get(id) ?? 0) + 1));
      const remaining = (incoming.get(to) ?? 0) - 1;
      incoming.set(to, remaining);
      if (remaining === 0) ready.push(to);
    }
  }
  const heights = new Map<number, number>();
  let width = 0, height = 0;
  const boxes = nodes.map((n) => {
    const column = ranks.get(n.id) ?? 0;
    const row = heights.get(column) ?? 0;
    heights.set(column, row + 1);
    const x = column * 232 + 8, y = row * 92 + 22;
    width = Math.max(width, x + 160);
    height = Math.max(height, y + 70);
    return { ...n, x, y, width: 152, height: 56 };
  });
  const byId = new Map(boxes.map((box) => [box.id, box]));
  const edges: Edge[] = [];
  for (const link of links) {
    const from = byId.get(link.from), to = byId.get(link.to);
    if (!from || !to) continue;
    const x = from.x + from.width, y = from.y + 28, u = to.x, v = to.y + 28;
    const back = x >= u;
    const path = from === to
      ? "M" + (x - 112) + " " + from.y + " v-12 h72 v12"
      : back
      ? "M" + (x - 76) + " " + from.y + " V" + (from.y - 12) + " H" + (u + 76) + " V" + to.y
      : "M" + x + " " + y + " C" + (x + 40) + " " + y + " " + (u - 40) + " " + v + " " + u + " " + v;
    // Leave part of the connector and the arrowhead visible beside a short caption.
    const label = link.label ? {
      x: (x + u) / 2 - (back ? 0 : 4), y: back ? from.y - 12 : (y + v) / 2,
      width: Math.min(56, link.label.length * 7 + 8), text: link.label,
    } : undefined;
    edges.push({ path, back, label });
  }
  return { width, height, nodes: boxes, edges };
}

const fit = (s: string, width: number) => {
  const size = Math.max(1, Math.floor(width / 7));
  return s.length > size ? s.slice(0, size - 1) + "…" : s;
};

export function Diagram({ data, host, title, layout }: DiagramProps) {
  const id = useId();
  if (typeof data.mermaid === "string" && data.mermaid)
    return asApp(host?.renderBlock?.("mermaid", data.mermaid)) ?? <pre>{data.mermaid}</pre>;
  const scene = layout ?? arrange(data);
  if (!scene) return <p>No nodes.</p>;
  return (
    <div className="or-diagram">
      <svg viewBox={"0 0 " + scene.width + " " + scene.height} role="img" aria-label={title || "Diagram"}
        style={{ minWidth: scene.minWidth ?? scene.width * 0.75, maxWidth: scene.width }}>
        <defs>
          <marker id={id} orient="auto" markerWidth="8" markerHeight="8" refX="7" refY="4">
            <path d="M0 0 L7 4 0 8Z" fill="currentColor" />
          </marker>
        </defs>
        {scene.edges.map((edge, i) => (
          <path key={i} d={edge.path} className="or-edge" data-back={edge.back || undefined}
            markerEnd={"url(#" + id + ")"} />
        ))}
        {scene.nodes.map((n, i) => (
          <g key={i} data-state={n.state ?? ""} transform={"translate(" + n.x + " " + n.y + ")"}>
            <title>{n.tip ?? [n.title, n.detail].filter(Boolean).join(" · ")}</title>
            <rect width={n.width} height={n.height} rx={9} />
            <text x={11} y={n.detail ? 21 : n.height / 2 + 4}>{layout ? n.title : fit(n.title, n.width - 22)}</text>
            {n.detail && <text x={11} y={39} className="or-sub">{layout ? n.detail : fit(n.detail, n.width - 22)}</text>}
          </g>
        ))}
        {scene.edges.map(({ label }, i) => label && (
          <g key={i} className="or-edge-label" transform={"translate(" + label.x + " " + label.y + ")"}>
            <title>{label.text}</title>
            <rect x={-label.width / 2} y={-9} width={label.width} height={15} rx={4} />
            <text y={2} textAnchor="middle">{layout ? label.text : fit(label.text, label.width - 6)}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}
