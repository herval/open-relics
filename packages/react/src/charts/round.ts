// Charts that go around: a whole in its parts, parts in parts, and several things on the same axes.
import { items, label, scale, told } from "../plot.js";
import { cut, dot, linesOf, namesOf, near, path, probe, rect, rowsAt, say, share, sized, wide, type Box, type Mark, type Picture, type Room } from "./marks.js";
import { treeOf, type Part } from "./parts.js";

const TURN = Math.PI * 2;
/** A part of a ring, from one share of a turn to another, beginning at the top. */
function arc(cx: number, cy: number, inner: number, outer: number, from: number, to: number): string {
  // All the way around, an arc would begin where it ends, and be nothing.
  const end = Math.min(to, from + 0.99999);
  const at = (r: number, t: number) => `${near(cx + r * Math.sin(t * TURN))} ${near(cy - r * Math.cos(t * TURN))}`;
  const large = end - from > 0.5 ? 1 : 0;
  const [o, i] = [near(outer), near(inner)];
  return `M${at(outer, from)}A${o} ${o} 0 ${large} 1 ${at(outer, end)}` + (inner ? `L${at(inner, end)}A${i} ${i} 0 ${large} 0 ${at(inner, from)}Z` : `L${near(cx)} ${near(cy)}Z`);
}
/** A small box in the middle of one, for the keyboard to be on. */
const middle = (cx: number, cy: number, r: number, t: number): Box => [cx + r * Math.sin(t * TURN) - 11, cy - r * Math.cos(t * TURN) - 11, 22, 22];

interface Said {
  name: string;
  color: string;
  value: string;
  share: string;
}
const LINE = 23;
/** What there is around it, a line each: beside it, or under it where it's narrow. */
function beside(room: Room, all: readonly Said[], part = 0.42, most = 240) {
  const { width, tall } = room;
  const aside = width >= 400;
  const list = all.length * LINE;
  const size = Math.max(120, Math.min(tall ? (aside ? tall : tall - list - 14) : most, aside ? width * part : width * 0.76));
  const height = aside ? Math.max(size, list) : size + 14 + list;
  const values = Math.max(...all.map((s) => wide(s.value)));
  const [from, to] = aside ? [size + 30, Math.min(width, size + 30 + 340)] : [0, width];
  const top = aside ? (height - list) / 2 : size + 14;
  const marks: Mark[] = all.flatMap((s, i) => {
    const y = top + LINE * i + 15;
    return [
      rect(from, y - 9, 10, 10, { fill: s.color, rx: 2 }),
      say(from + 17, y, cut(s.name, to - from - values - 74), { className: "or-chart-name" }),
      say(to - 46, y, s.value, { textAnchor: "end", className: "or-chart-end" }),
      say(to, y, s.share, { textAnchor: "end" }),
    ];
  });
  return { marks, height, r: size / 2, cx: aside ? size / 2 : width / 2, cy: aside ? height / 2 : size / 2 };
}
const MOST = 8;
const OTHERS = "var(--or-muted,#596764)";
function whole(room: Room, hole: number): Picture | null {
  const { data, panel, width, shown, color } = room;
  const [line] = linesOf(room, 1);
  if (!line) return null;
  const names = namesOf(room, [line]);
  let slices = names.flatMap((name, i) => {
    const v = line.values[i];
    return v != null && v > 0 ? [{ name, v }] : [];
  });
  const sum = slices.reduce((n, s) => n + s.v, 0);
  if (!sum || !Number.isFinite(sum)) return null;
  const under = line.values.filter((v) => v !== null && v < 0).length;
  // More than the colors there are can't be told apart: the smallest are one.
  let others = "";
  if (slices.length > MOST) {
    const large = new Set([...slices].sort((a, b) => b.v - a.v).slice(0, MOST - 1));
    const rest = slices.filter((s) => !large.has(s));
    others = `${rest.length} others`;
    slices = [...slices.filter((s) => large.has(s)), { name: others, v: rest.reduce((n, s) => n + s.v, 0) }];
  }
  const said = slices.map(({ name, v }, i) => ({ name, color: name === others ? OTHERS : color(i), value: shown(v), share: share(v, sum) }));
  const { marks, height, r, cx, cy } = beside(room, said);
  let from = 0;
  const probes = slices.map(({ name, v }, i) => {
    const to = from + v / sum;
    const d = arc(cx, cy, r * hole, r - 1, from, to);
    marks.push(path(d, { fill: said[i].color, className: "or-chart-slice" }));
    const place = middle(cx, cy, r * (hole ? (1 + hole) / 2 : 0.62), (from + to) / 2);
    from = to;
    return probe(place, name, [{ name: line.name, color: said[i].color, value: said[i].value }, { name: "Of all", color: "", value: said[i].share }], { name: line.name, value: v }, d);
  });
  if (hole) {
    const [center = {}] = items([told(data, panel, "center")]);
    const [value, about] = [label(center.value) || shown(sum), label(center.label)];
    const size = Math.min(26, (r * hole * 1.7) / Math.max(1, value.length * 0.56));
    marks.push(say(cx, cy + (about ? size * 0.12 : size * 0.35), value, { textAnchor: "middle", className: size >= 22 ? "or-chart-figure" : "or-chart-end" }));
    if (about) marks.push(say(cx, cy + 18, cut(about, r * hole * 1.7), { textAnchor: "middle" }));
  }
  return { width, height, marks, probes, legend: [], note: under ? `Left out: ${under} under 0, which can't be a part of a whole.` : undefined };
}
export const pie = (room: Room): Picture | null => whole(room, 0);
export const donut = (room: Room): Picture | null => whole(room, 0.62);

const RINGS = 5;
export function sunburst(room: Room): Picture | null {
  const { data, width, shown } = room;
  const { tops, sum, whole } = treeOf(data.parts);
  if (!sum) return null;
  const there = tops.filter((p) => p.value > 0);
  const color = (p: Part) => room.color(tops.indexOf(p));
  const { marks, height, r, cx, cy } = beside(room, there.slice(0, 12).map((p) => ({ name: p.name, color: color(p), value: shown(p.value), share: share(p.value, sum) })), 0.5, 320);
  const depth = (parts: readonly Part[]): number => (parts.length ? 1 + Math.max(0, ...parts.map((p) => depth(p.parts))) : 0);
  const rings = Math.min(RINGS, depth(there));
  const hole = r * 0.3;
  const thick = (r - 1 - hole) / rings;
  const probes: Picture["probes"][number][] = [];
  const lay = (parts: readonly Part[], ring: number, start: number, mine: string | undefined, over: string) => {
    let from = start;
    for (const p of parts) {
      if (!p.value) continue;
      const to = from + p.value / sum;
      const [a, b] = [hole + ring * thick, hole + (ring + 1) * thick];
      const [of, name] = [mine ?? color(p), over ? `${over}, ${p.name}` : p.name];
      const d = arc(cx, cy, a, b, from, to);
      marks.push(path(d, { fill: of, fillOpacity: Math.max(0.2, 0.62 - ring * 0.18), className: "or-chart-slice" }));
      // Its name, where it's wide enough to have it.
      const [t, m] = [(from + to) / 2, (a + b) / 2];
      const [mx, my] = [m * Math.sin(t * TURN), -m * Math.cos(t * TURN)];
      const fits = (says: string) =>
        [-1, 1].every((right) =>
          [-1, 1].every((down) => {
            const [px, py] = [mx + (right * (wide(says) + 4)) / 2, my + down * 6];
            const [far, turn] = [Math.hypot(px, py), (Math.atan2(px, -py) / TURN + 1) % 1];
            return far >= a && far <= b && (to - from > 0.99 || (turn >= from && turn <= to));
          }),
        );
      const says = [p.name, `${p.name.slice(0, 7).trimEnd()}…`].find((s, k) => fits(s) && (!k || p.name.length > 8));
      if (says) marks.push(say(cx + mx, cy + my + 4, says, { textAnchor: "middle", className: "or-chart-on" }));
      probes.push(probe(middle(cx, cy, m, t), name, [{ name: "", color: of, value: shown(p.value) }, { name: "Of all", color: "", value: share(p.value, sum) }], { label: p.name, value: p.value, ...(over && { name: over }) }, d));
      if (ring + 1 < rings) lay(p.parts, ring + 1, from, of, name);
      from = to;
    }
  };
  lay(there, 0, 0, undefined, "");
  marks.push(say(cx, cy + (whole ? 1 : 4), cut(shown(sum), hole * 1.8), { textAnchor: "middle", className: "or-chart-end" }));
  if (whole) marks.push(say(cx, cy + 15, cut(whole, hole * 1.7), { textAnchor: "middle" }));
  return { width, height, marks, probes, legend: [] };
}

export function radar(room: Room): Picture | null {
  const { data, panel, width, tall, axis } = room;
  const lines = linesOf(room, 8);
  if (!lines.length) return null;
  const names = namesOf(room, lines).slice(0, 40);
  const count = names.length;
  const most = told(data, panel, "max");
  const values = lines.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const { ticks, at } = sized(most) && most > 0 ? { ticks: [0, 0.25, 0.5, 0.75, 1].map((n) => n * most), at: (v: number) => v / most } : scale([0, ...values], 4, room.least);
  const longest = Math.min(width * 0.24, Math.max(...names.map(wide)) + 6);
  const height = tall ?? Math.min(320, Math.max(210, width * 0.62));
  const r = Math.max(40, Math.min(height / 2 - 24, width / 2 - longest));
  const [cx, cy] = [width / 2, height / 2];
  const point = (i: number, part: number) => {
    const turn = (i / count) * TURN;
    return [near(cx + r * part * Math.sin(turn)), near(cy - r * part * Math.cos(turn))] as const;
  };
  // What's past the edge stays on it.
  const far = (v: number) => Math.max(0, Math.min(1, at(v)));
  const marks: Mark[] = ticks.slice(1).map((v) => path(`${names.map((_, i) => `${i ? "L" : "M"}${point(i, at(v)).join(" ")}`).join("")}Z`, { className: "or-chart-grid", fill: "none" }));
  names.forEach((name, i) => {
    const [x, y] = point(i, 1);
    marks.push(path(`M${near(cx)} ${near(cy)}L${x} ${y}`, { className: "or-chart-grid" }));
    const [lx, ly] = point(i, 1 + 12 / r);
    const side = Math.abs(lx - cx) < 8 ? "middle" : lx < cx ? "end" : "start";
    marks.push(say(lx, ly + (ly < cy - r / 2 ? 2 : ly > cy + r / 2 ? 8 : 4), cut(name, side === "middle" ? width / 2 : side === "end" ? lx : width - lx), { textAnchor: side }));
  });
  for (const s of lines) {
    const there = names.flatMap((_, i) => (s.values[i] == null ? [] : [{ i, at: point(i, far(s.values[i]!)) }]));
    // Where there's a number missing it's open: a line past it would say one.
    const closed = there.length === count;
    const d = there.map((p, k) => `${k && there[k - 1].i === p.i - 1 ? "L" : "M"}${p.at.join(" ")}`).join("");
    marks.push(path(closed ? `${d}Z` : d, { fill: closed ? s.color : "none", fillOpacity: closed ? 0.14 : undefined, stroke: s.color, strokeWidth: 2, strokeDasharray: s.before ? "5 4" : undefined }));
    for (const p of there) marks.push(dot(...p.at, 2.6, { fill: s.color }));
  }
  // The numbers go over the shapes, up the first of the axes.
  for (const v of [ticks[0], ticks.at(-1)!]) if (at(v) > 0.2) marks.push(say(cx + 4, cy - r * at(v) + 12, axis(v) + room.unit, { className: "or-chart-over" }));
  return {
    width,
    height,
    marks,
    legend: lines,
    probes: names.map((name, i) => {
      const [x, y] = point(i, 1);
      const half = Math.min(0.5, count > 1 ? 0.5 : 1);
      const d = `M${near(cx)} ${near(cy)}L${point(i - half, 1.12).join(" ")}L${point(i, 1.18).join(" ")}L${point(i + half, 1.12).join(" ")}Z`;
      const k = lines.findIndex((s) => s.values[i] != null);
      return probe([x - 14, y - 14, 28, 28], name, rowsAt(room, lines, i), k < 0 ? undefined : { name: lines[k].name, value: lines[k].values[i]! }, d);
    }),
  };
}
