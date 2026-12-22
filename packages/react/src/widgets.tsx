import { useId } from "react";
import { record, scalar, type Panel } from "./data.js";
import { asset, Link, number, text } from "./files.js";
import { Markdown } from "./markdown.js";
import { Live } from "./page.js";
import type { Files, Host, PanelData } from "./registry.js";

type WidgetProps = { panel: Panel; data: PanelData; files: Files; host?: Host };

function Diagram({ data, host }: WidgetProps) {
  const id = useId();
  const raw = Array.isArray(data.nodes) ? data.nodes.filter(record) : [];
  const nodes = raw.map((n, i) => ({
    id: text(n.id, String(i)),
    title: text(n.title),
    text: text(n.text),
    state: text(n.state),
  }));
  const edges = (Array.isArray(data.edges) ? data.edges : [])
    .filter(record)
    .map((e) => ({ from: text(e.from), to: text(e.to), label: text(e.label) }));
  if (typeof data.mermaid === "string")
    return host?.renderBlock?.("mermaid", data.mermaid) ?? <pre>{data.mermaid}</pre>;
  if (!nodes.length) return <p>No nodes.</p>;
  const ranks = new Map<string, number>();
  const pending = new Set(nodes.map((n) => n.id));
  while (pending.size) {
    const next = [...pending].find((key) => !edges.some((e) => e.to === key && pending.has(e.from))) ?? [...pending][0];
    const incoming = edges.filter((e) => e.to === next).map((e) => ranks.get(e.from) ?? -1);
    ranks.set(next, 1 + Math.max(-1, ...incoming));
    pending.delete(next);
  }
  const heights = new Map<number, number>();
  const slots = new Map(
    nodes.map((n) => {
      const col = ranks.get(n.id) ?? 0;
      const row = heights.get(col) ?? 0;
      heights.set(col, row + 1);
      return [n.id, { x: col * 228 + 8, y: row * 104 + 20 }];
    }),
  );
  const width = Math.max(...ranks.values()) * 228 + 152;
  const height = Math.max(...heights.values()) * 104 + 12;
  return (
    <div className="or-diagram">
      <div style={{ position: "relative", width, height }}>
        <svg width={width} height={height} aria-label="Connections">
          <defs>
            <marker id={id} orient="auto" markerWidth="8" markerHeight="8" refX="7" refY="4">
              <path d="M0 0 L7 4 0 8Z" fill="currentColor" />
            </marker>
          </defs>
          {edges.map((edge, i) => {
            const from = slots.get(edge.from),
              to = slots.get(edge.to);
            if (!from || !to) return null;
            const x = from.x + 136,
              y = from.y + 34,
              u = to.x,
              v = to.y + 34;
            const d =
              x < u
                ? "M" + x + " " + y + " C" + (x + 40) + " " + y + " " + (u - 40) + " " + v + " " + u + " " + v
                : "M" + (x - 68) + " " + from.y + " V" + (from.y - 12) + " H" + (u + 68) + " V" + to.y;
            return (
              <g key={i}>
                <path d={d} stroke="currentColor" fill="none" markerEnd={"url(#" + id + ")"} />
                {edge.label && (
                  <text x={(x + u) / 2} y={(y + v) / 2 - 8} textAnchor="middle" fontSize="12" fill="currentColor">
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {nodes.map((n, i) => {
          const at = slots.get(n.id)!;
          return (
            <div key={i} data-state={n.state} style={{ left: at.x, top: at.y }}>
              <strong>{n.title}</strong>
              {n.text && <div>{n.text}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Widget(props: WidgetProps) {
  const { panel, data, files, host } = props;
  const items = Array.isArray(data.items) ? data.items.filter(record) : [];
  switch (panel.type) {
    case "note":
    case "doc":
      return (
        <div className="or-prose">
          <Markdown source={text(data.text)} host={host} files={files} />
        </div>
      );
    case "link":
      return (
        <Link host={host} files={files} href={text(data.url)}>
          {text(data.title) || text(data.text) || text(data.url)}
        </Link>
      );
    case "list":
    case "tasks":
      return items.length ? (
        <ul className="or-list">
          {items.map((item, i) => {
            const label = text(item.text);
            return (
              <li key={i} data-status={text(item.status)}>
                {panel.type === "tasks" || data.check === true ? (
                  <input disabled type="checkbox" checked={item.done === true} aria-label={label} />
                ) : null}
                <div>
                  {item.link ? (
                    <Link files={files} host={host} href={text(item.link)}>
                      {label}
                    </Link>
                  ) : (
                    label
                  )}
                  {text(item.sub) && <div>{text(item.sub)}</div>}
                </div>
                {item.ask === "ok" ? (
                  <span>
                    {item.ok === true ? "Approved" : item.ok === false ? "Declined" : "Pending"} {text(item.ok_by)}
                  </span>
                ) : (
                  <span>{text(item.label) || text(item.status)}</span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>No items.</p>
      );
    case "options":
      return items.length ? (
        <div className="or-options-grid">
          {items.map((item, i) => {
            const src = asset(text(item.image), files, host);
            return (
              <div key={i} data-picked={item.pick === true || item.chosen === true}>
                {src && <img src={src} alt="" />}
                <strong>{text(item.name)}</strong>
                {item.chosen === true ? <span>Chosen</span> : item.pick === true ? <span>Recommended</span> : null}
                {text(item.text) && <p>{text(item.text)}</p>}
                {["pros", "cons"].map((k) => {
                  const list = item[k];
                  return Array.isArray(list)
                    ? list.filter(scalar).map((value, j) => (
                        <div key={k + j}>
                          {k === "pros" ? "+" : "−"} {value}
                        </div>
                      ))
                    : null;
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <p>No options.</p>
      );
    case "diagram":
      return <Diagram {...props} />;
    case "html":
      return (
        <Live
          host={host}
          frame={{
            kind: "live",
            files,
            title: panel.title ?? panel.id,
            path: panel.id,
            html: text(data.html),
            css: text(data.css),
            js: text(data.js),
            data: data.data,
            height: number(data.height, 300),
          }}
        />
      );
    default:
      return <p>Unsupported panel · {panel.type}</p>;
  }
}
