import { useId } from "react";
import { point, type Item, type connector } from "./board-model.js";
import { color, number, text } from "./files.js";

const paths = new Map([
  ["diamond", "M50 0 L100 50 50 100 0 50Z"],
  ["hexagon", "M20 0 H80 L100 50 80 100 H20 L0 50Z"],
  ["parallelogram", "M20 0 H100 L80 100 H0Z"],
  ["database", "M0 14 A50 14 0 0 1 100 14 V86 A50 14 0 0 1 0 86Z M0 14 A50 14 0 0 0 100 14"],
  ["queue", "M14 0 H86 A14 50 0 0 1 86 100 H14 A14 50 0 0 1 14 0Z M86 0 A14 50 0 0 0 86 100"],
  ["document", "M0 0 H100 V88 C72 57 30 118 0 90Z"],
  ["cloud", "M20 89 C-5 87 -6 46 15 41 C13 20 32 2 51 17 C66 -4 93 10 89 40 C106 49 104 92 76 89Z"],
  ["person", "M50 43 A20 20 0 1 1 50 3 A20 20 0 1 1 50 43 M10 98 C10 29 90 29 90 98Z"],
]);
export function Shape({ item }: { item: Item }) {
  const kind = text(item.kind, "rounded");
  const path = paths.get(kind);
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill={item.hollow ? "none" : color(item.color, "#c6efd7")}
      stroke={color(item.stroke, "#425258", true)}
      strokeWidth={1.8}
    >
      {path ? (
        <path d={path} vectorEffect="non-scaling-stroke" />
      ) : kind === "ellipse" ? (
        <ellipse cx={50} cy={50} rx={50} ry={50} vectorEffect="non-scaling-stroke" />
      ) : (
        <rect
          width="100"
          height="100"
          rx={kind === "pill" ? 50 : kind === "rect" ? 0 : 9}
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  );
}
export function Stroke({ item }: { item: Item }) {
  if (!Array.isArray(item.points)) return null;
  return (
    <svg className="or-ink" width={1} height={1} aria-label="Pen stroke">
      <polyline
        points={item.points.map(point).join(" ")}
        fill="none"
        stroke={color(item.color, "#203034", true)}
        strokeWidth={number(item.width, 3)}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={item.brush === "highlighter" ? 0.34 : item.brush === "watercolor" ? 0.62 : 1}
      />
    </svg>
  );
}

export function Arrow({ item, line }: { item: Item; line: NonNullable<ReturnType<typeof connector>> }) {
  const key = useId();
  const ink = color(item.color, "#263740", true);
  const heads = Array.isArray(item.heads)
    ? item.heads
    : [item.head === "both" ? "arrow" : "none", item.head === "none" ? "none" : "arrow"];
  const marker = (head: unknown) =>
    head === "none" ? undefined : "url(#" + key + (head === "circle" ? "dot" : "tip") + ")";
  return (
    <>
      <svg className="or-ink" width={1} height={1} aria-hidden="true">
        <defs>
          <marker id={key + "tip"} markerWidth="9" markerHeight="8" orient="auto-start-reverse" refX="8" refY="4">
            <path fill={ink} d="M0 0 L8 4 0 8 2 4Z" />
          </marker>
          <marker id={key + "dot"} markerWidth="8" markerHeight="8" refX="4" refY="4">
            <circle fill={ink} cx="4" cy="4" r="3" />
          </marker>
        </defs>
        <path
          d={line.d}
          fill="none"
          stroke={ink}
          strokeWidth={number(item.weight, 2)}
          strokeDasharray={item.dash ? "8 6" : undefined}
          markerStart={marker(heads[0])}
          markerEnd={marker(heads[1])}
        />
      </svg>
      {text(item.label) && (
        <span className="or-arrow-label" style={{ left: line.label[0], top: line.label[1], color: ink }}>
          {text(item.label)}
        </span>
      )}
    </>
  );
}
