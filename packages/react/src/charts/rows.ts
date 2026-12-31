// Charts that go down in rows, each with its name at the left: bars that go across, and the steps of a funnel.
import { paint, scale, threshold } from "../plot.js";
import { columnFor, cut, goal, goalOf, linesOf, namesOf, near, path, probe, rect, rowsAt, say, share, under, wide, type Mark, type Picture, type Room } from "./marks.js";

const ROWS = 400;

export function across(room: Room): Picture | null {
  const { data, panel, width, tall, shown, axis } = room;
  const lines = linesOf(room, 8);
  if (!lines.length) return null;
  const stacked = data.kind === "stacked" || (data.kind === undefined && panel?.shape?.kind === "stacked");
  const names = namesOf(room, lines).slice(0, ROWS);
  const count = names.length;
  // Above and below 0 each have a stack of their own.
  const piles = names.map((_, i) => {
    let [up, down] = [0, 0];
    return lines.map((s) => {
      const v = s.values[i];
      if (v == null) return null;
      if (!stacked) return { from: 0, to: v, v };
      const from = v < 0 ? down : up;
      if (v < 0) down += v;
      else up += v;
      return { from, to: from + v, v };
    });
  });
  const sums = piles.map((pile) => pile.reduce((sum, one) => sum + (one?.v ?? 0), 0));
  const single = stacked || lines.length === 1;
  const ends = single ? sums.map((n, i) => (piles[i].some(Boolean) ? shown(n) : "")) : [];
  const left = columnFor(names, width);
  const right = width - Math.max(12, ...ends.map((s) => 10 + wide(s)));
  const top = goalOf(room).length ? 20 : 6;
  const least = Math.max(count > 40 ? 18 : 26, single ? 0 : lines.length * 11 + 8);
  const high = tall ? (tall - top - 24) / count : least;
  const bottom = top + high * count;
  const { ticks, at } = scale([0, ...piles.flat().flatMap((one) => (one ? [one.to] : [])), ...goalOf(room)], right - left < 260 ? 3 : 5, room.least);
  const x = (v: number) => left + (right - left) * at(v);
  const thick = Math.min(28, high * 0.72) / (single ? 1 : lines.length);
  const marks: Mark[] = [
    ...ticks.map((v) => path(`M${near(x(v))} ${top}V${near(bottom)}`, { className: "or-chart-grid" })),
    ...under(ticks.map((v, i) => ({ x: x(v), text: axis(v) + (i === ticks.length - 1 ? room.unit : "") })), bottom + 16, { left, right, width }),
  ];
  // What the bars come to is said over the goal, and the goal is over the bars.
  const words: Mark[] = [];
  names.forEach((name, i) => {
    const middle = top + high * (i + 0.5);
    marks.push(say(left - 8, middle + 4, cut(name, left - 8), { textAnchor: "end" }));
    let end = 0;
    piles[i].forEach((one, k) => {
      if (!one) return;
      end = Math.max(end, one.to);
      const status = threshold(panel, data, one.v);
      marks.push(
        rect(Math.min(x(one.from), x(one.to)), middle + (single ? -thick / 2 : (k - lines.length / 2) * thick), Math.abs(x(one.to) - x(one.from)), single ? thick : thick * 0.9, {
          fill: paint(status, lines[k].color),
          rx: stacked ? 0 : Math.min(3, thick / 4),
          opacity: lines[k].before ? 0.58 : undefined,
          "data-status": status,
        }),
      );
    });
    if (ends[i]) words.push(say(x(end) + 6, middle + 4, ends[i], { className: "or-chart-over or-chart-end" }));
  });
  marks.push(...goal(room, (v) => ({ d: `M${near(x(v))} ${top - 4}V${near(bottom)}`, x: x(v) + 4, y: 10 })), ...words);
  return {
    width,
    height: bottom + 24,
    marks,
    legend: lines,
    probes: names.map((name, i) => {
      const rows = rowsAt(room, lines, i);
      if (stacked && lines.length > 1) rows.push({ name: "Total", color: "", value: shown(sums[i]) });
      const k = lines.findIndex((s) => s.values[i] != null);
      return probe([0, top + high * i, width, high], name, rows, k < 0 ? undefined : { name: lines[k].name, value: single ? sums[i] : lines[k].values[i]! });
    }),
  };
}

export function funnel(room: Room): Picture | null {
  const { width, tall, shown } = room;
  const [line] = linesOf(room, 1);
  if (!line) return null;
  const names = namesOf(room, [line]).slice(0, 40);
  const values = names.map((_, i) => Math.max(0, line.values[i] ?? 0));
  const most = Math.max(...values);
  const first = values.find((v) => v > 0) ?? 0;
  const says = values.map((v, i) => (line.values[i] == null ? "—" : `${shown(v)} · ${share(v, first)}`));
  const left = columnFor(names, width, 0.3);
  const right = width - Math.min(width * 0.36, 12 + Math.max(...says.map(wide)));
  const high = tall ? tall / names.length : 40;
  const thick = high * 0.66;
  const center = (left + right) / 2;
  const half = (v: number) => (most ? ((right - left) / 2) * (v / most) : 0);
  const marks: Mark[] = [];
  const probes = names.map((name, i) => {
    const y = high * i + (high - thick) / 2;
    const w = half(values[i]);
    if (i + 1 < names.length) {
      const next = half(values[i + 1]);
      marks.push(path(`M${near(center - w)} ${near(y + thick)}H${near(center + w)}L${near(center + next)} ${near(y + high)}H${near(center - next)}Z`, { fill: line.color, fillOpacity: 0.18 }));
    }
    marks.push(
      rect(center - w, y, Math.max(1, w * 2), thick, { fill: line.color, rx: 3 }),
      say(left - 8, y + thick / 2 + 4, cut(name, left - 8), { textAnchor: "end" }),
      say(width, y + thick / 2 + 4, cut(says[i], width - right), { textAnchor: "end", className: "or-chart-end" }),
    );
    const rows = [{ name: line.name, color: line.color, value: line.values[i] == null ? "—" : shown(values[i]) }];
    if (i) rows.push({ name: "Of the first", color: "", value: share(values[i], first) }, { name: "Of the one before", color: "", value: share(values[i], values[i - 1]) });
    return probe([0, high * i, width, high], name, rows, { name: line.name, value: values[i] });
  });
  return { width, height: high * names.length, marks, probes, legend: [] };
}
