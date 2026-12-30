import type { CSSProperties } from "react";
import { filled } from "./colors.js";
import { contents, isTag, tags, type Node, type Tag } from "./html.js";

export function attributes(nodes: Node[]) {
  const overrides = new Map<Tag, Record<string, unknown>>();
  const skip = new Set<Tag>();
  for (const p of tags(nodes, (t) => t.name === "p")) {
    const spec = /^\{:\s*([^}]+)\}$/.exec(contents(p).trim())?.[1];
    if (!spec) continue;
    let previous = p.prev;
    while (previous && previous.type === "text" && !previous.data.trim()) previous = previous.prev;
    if (!previous || !isTag(previous)) continue;
    const align = /\balign=["']?(left|center|right)/.exec(spec)?.[1] as CSSProperties["textAlign"];
    if (align) {
      overrides.set(previous, { style: { textAlign: align } });
      skip.add(p);
    }
    if (previous.name !== "table" || !/(?:widths|fills|spans)=/.test(spec)) continue;
    skip.add(p);
    const fields = Object.fromEntries([...spec.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    const widths = fields.widths?.split(",").map(Number) ?? [];
    const rows = tags([previous], (t) => t.name === "tr").map((r) =>
      r.children.filter(isTag).filter((n) => n.name === "th" || n.name === "td"),
    );
    function patch(cell: Tag, style: CSSProperties) {
      const attrs = overrides.get(cell);
      overrides.set(cell, { ...attrs, style: { ...(attrs?.style as CSSProperties), ...style } });
    }
    rows[0]?.forEach((cell, i) => {
      if (widths[i] > 0) patch(cell, { width: widths[i] });
    });
    for (const [, r, c, hue] of (fields.fills ?? "").matchAll(/(\d+),(\d+):([#\w]+)/g)) {
      const cell = rows[+r]?.[+c];
      const look = filled(hue);
      if (!cell || !look) continue;
      patch(cell, look);
      overrides.get(cell)!["data-filled"] = "";
    }
    for (const [, r, c, w, h] of (fields.spans ?? "").matchAll(/(\d+),(\d+):(\d+)x(\d+)/g)) {
      const cell = rows[+r]?.[+c];
      if (!cell || +w < 1 || +h < 1) continue;
      overrides.set(cell, { ...overrides.get(cell), colSpan: +w, rowSpan: +h });
      for (let y = +r; y < Math.min(+r + +h, rows.length); y++)
        for (let x = +c; x < Math.min(+c + +w, rows[y].length); x++) if (cell !== rows[y][x]) skip.add(rows[y][x]);
    }
  }
  return { overrides, skip };
}
