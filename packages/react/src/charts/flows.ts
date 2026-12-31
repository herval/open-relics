// How much goes from where to where: places in columns, and bands between them that are as thick as what goes along them.
import { items, label } from "../plot.js";
import { cut, near, path, probe, rect, say, sized, wide, type Box, type Mark, type Picture, type Room } from "./marks.js";

interface Place {
  name: string;
  color: string;
  column: number;
  value: number;
  y: number;
  out: Flow[];
  into: Flow[];
}
interface Flow {
  from: Place;
  to: Place;
  value: number;
}
const reaches = (from: Place, to: Place, seen = new Set<Place>()): boolean => {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return from.out.some((flow) => reaches(flow.to, to, seen));
};
const sum = (flows: readonly Flow[]): number => flows.reduce((n, flow) => n + flow.value, 0);

export function sankey(room: Room): Picture | null {
  const { data, width, tall, shown } = room;
  const places = new Map<string, Place>();
  const at = (name: string): Place => {
    let place = places.get(name);
    if (!place) places.set(name, (place = { name, color: room.color(places.size), column: 0, value: 0, y: 0, out: [], into: [] }));
    return place;
  };
  const flows: Flow[] = [];
  let back = 0;
  for (const said of items(data.flows).slice(0, 200)) {
    const [from, to] = [label(said.from), label(said.to)];
    if (!from || !to || !sized(said.value) || said.value <= 0) continue;
    // One that leads back to where it's from has no way to go here.
    if (from === to || reaches(at(to), at(from))) {
      back++;
      continue;
    }
    const same = at(from).out.find((flow) => flow.to === at(to));
    if (same) {
      same.value += said.value;
      continue;
    }
    const flow = { from: at(from), to: at(to), value: said.value };
    flows.push(flow);
    flow.from.out.push(flow);
    flow.to.into.push(flow);
  }
  const all = [...places.values()].filter((p) => p.out.length || p.into.length);
  if (!all.length) return null;
  // Each is right of all that lead to it.
  const columnOf = new Map<Place, number>();
  const column = (p: Place): number => {
    const known = columnOf.get(p);
    if (known !== undefined) return known;
    const n = p.into.length ? 1 + Math.max(...p.into.map((flow) => column(flow.from))) : 0;
    columnOf.set(p, n);
    return n;
  };
  for (const p of all) {
    p.column = column(p);
    p.value = Math.max(sum(p.out), sum(p.into));
  }
  const columns: Place[][] = Array.from({ length: Math.max(...all.map((p) => p.column)) + 1 }, () => []);
  for (const p of all) columns[p.column].push(p);
  const deepest = Math.max(...columns.map((c) => c.length));
  const height = tall ?? Math.min(460, Math.max(180, deepest * 46));
  const gap = Math.min(14, (height * 0.4) / Math.max(1, deepest - 1));
  const unit = Math.min(...columns.map((c) => (height - gap * (c.length - 1)) / c.reduce((n, p) => n + p.value, 0)));
  const stack = (c: Place[]) => {
    let y = (height - gap * (c.length - 1) - c.reduce((n, p) => n + p.value * unit, 0)) / 2;
    for (const p of c) {
      p.y = y;
      y += p.value * unit + gap;
    }
  };
  columns.forEach(stack);
  // Those that belong together come to be across from each other, so that few bands cross.
  const center = (p: Place) => p.y + (p.value * unit) / 2;
  const mean = (links: readonly Flow[], end: "from" | "to", p: Place) => (links.length ? links.reduce((n, flow) => n + center(flow[end]) * flow.value, 0) / sum(links) : center(p));
  for (let turn = 0; turn < 4; turn++) {
    for (const [cs, links, end] of [[columns.slice(1), "into", "from"], [columns.slice(0, -1).reverse(), "out", "to"]] as const)
      for (const c of cs) {
        const by = new Map(c.map((p) => [p, mean(p[links], end, p)]));
        c.sort((a, b) => by.get(a)! - by.get(b)!);
        stack(c);
      }
  }
  const thick = 12;
  const x = (p: Place) => (columns.length === 1 ? 0 : (p.column * (width - thick)) / (columns.length - 1));
  const between = columns.length === 1 ? width : (width - thick) / (columns.length - 1) - thick;
  const starts = new Map<Flow, number>(), ends = new Map<Flow, number>();
  for (const p of all) {
    for (const [links, other, to] of [[p.out, "to", starts], [p.into, "from", ends]] as const) {
      let y = p.y;
      for (const flow of [...links].sort((a, b) => center(a[other]) - center(b[other]))) {
        to.set(flow, y);
        y += flow.value * unit;
      }
    }
  }
  const marks: Mark[] = [];
  const probes = flows.map((flow) => {
    const [x0, x1] = [x(flow.from) + thick, x(flow.to)];
    const [y0, y1, h] = [starts.get(flow)!, ends.get(flow)!, Math.max(1, flow.value * unit)];
    const mid = near((x0 + x1) / 2);
    const d = `M${near(x0)} ${near(y0)}C${mid} ${near(y0)} ${mid} ${near(y1)} ${near(x1)} ${near(y1)}v${near(h)}C${mid} ${near(y1 + h)} ${mid} ${near(y0 + h)} ${near(x0)} ${near(y0 + h)}Z`;
    marks.push(path(d, { fill: flow.from.color, fillOpacity: 0.3 }));
    const place: Box = [mid - 16, (y0 + y1 + h) / 2 - 9, 32, 18];
    return probe(place, `${flow.from.name} to ${flow.to.name}`, [{ name: "", color: flow.from.color, value: shown(flow.value) }, { name: `Of ${flow.from.name}`, color: "", value: `${Math.round((100 * flow.value) / flow.from.value)}%` }], { from: flow.from.name, to: flow.to.name, value: flow.value }, d);
  });
  // The names that are there already, from where to where. The last column's come last, and make room.
  const taken: Box[] = [];
  for (const p of [...all].sort((a, b) => a.column - b.column)) {
    const h = Math.max(1, p.value * unit);
    marks.push(rect(x(p), p.y, thick, h, { fill: p.color, rx: 2 }));
    // The last ones say it on their left, where there's room.
    const last = p.column > 0 && p.column === columns.length - 1;
    const says = `${p.name} ${shown(p.value)}`;
    const y = p.y + h / 2;
    const near_ = last ? taken.filter((t) => t[1] < y + 8 && t[1] + t[3] > y - 8) : [];
    const most = last ? Math.min(between * 0.6, x(p) - 14 - Math.max(0, ...near_.map((t) => t[0] + t[2]))) : between * 0.85;
    const text = wide(says) <= most ? says : most >= 24 ? cut(p.name, most) : "";
    if (text) {
      taken.push([last ? x(p) - 6 - wide(text) : x(p) + thick + 6, y - 8, wide(text), 16]);
      marks.push(say(last ? x(p) - 6 : x(p) + thick + 6, y + 4, text, { textAnchor: last ? "end" : "start", className: "or-chart-over or-chart-name" }));
    }
    probes.push(
      probe([x(p), p.y, thick, h], p.name, [
        ...(p.into.length ? [{ name: "In", color: "", value: shown(sum(p.into)) }] : []),
        ...(p.out.length ? [{ name: "Out", color: "", value: shown(sum(p.out)) }] : []),
      ], { value: p.value }),
    );
  }
  return { width, height, marks, probes, legend: [], note: back ? `Left out: ${back} that ${back > 1 ? "lead" : "leads"} back to where ${back > 1 ? "they come" : "it comes"} from.` : undefined };
}
