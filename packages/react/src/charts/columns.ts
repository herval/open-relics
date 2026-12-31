// Charts that go up from an axis: what adds up step by step, how often values come up, how they spread, and many small lines.
import { items, label, scale, thin, told } from "../plot.js";
import { around, columnNames, cut, dot, goal, goalOf, linesOf, namesOf, near, path, probe, rect, say, sized, tallOf, under, upright, wide, type Mark, type Picture, type Room } from "./marks.js";

export function waterfall(room: Room): Picture | null {
  const { data, panel, width, shown, axis } = room;
  const [line] = linesOf(room, 1);
  if (!line) return null;
  const names = namesOf(room, [line]);
  let sum = 0;
  const steps = names.map((name, i) => {
    const v = line.values[i] ?? null;
    const from = sum;
    sum += v ?? 0;
    return { name, v, from, to: sum, whole: false };
  });
  const total = label(told(data, panel, "total"));
  if (total) steps.push({ name: total, v: sum, from: 0, to: sum, whole: true });
  const good = data.good ?? panel?.shape?.good;
  const [plus, minus] = [good === "down", good === "up"].map((bad) =>
    good !== "up" && good !== "down" ? "" : bad ? "var(--or-negative,#b32928)" : "var(--or-positive,#147454)",
  );
  const up = plus || room.color(0), down = minus || room.color(1), all = "var(--or-muted,#596764)";
  const height = tallOf(room);
  const [top, bottom, right] = [22, height - 24, width - 12];
  const { marks, y, left } = upright(room, [0, ...steps.map((s) => s.to), ...goalOf(room)], { top, bottom, right });
  const each = (right - left) / steps.length;
  const bar = Math.min(56, each * 0.72);
  const x = (i: number) => left + each * (i + 0.5);
  steps.forEach(({ v, from, to, whole }, i) => {
    if (i + 1 < steps.length) marks.push(path(`M${near(x(i) - bar / 2)} ${near(y(to))}H${near(x(i + 1) + bar / 2)}`, { className: "or-chart-step" }));
    if (v === null) return;
    marks.push(rect(x(i) - bar / 2, Math.min(y(from), y(to)), bar, Math.max(1, Math.abs(y(from) - y(to))), { fill: whole ? all : v < 0 ? down : up, rx: Math.min(3, bar / 4) }));
    // The first is where it begins.
    const says = (v > 0 && !whole && i ? "+" : "") + axis(v);
    if (wide(says) < each - 2) marks.push(say(x(i), Math.min(y(from), y(to)) - 5, says, { textAnchor: "middle", className: "or-chart-end" }));
  });
  marks.push(
    ...columnNames(steps.map((s) => s.name), bottom + 18, { left, right, width }),
    ...goal(room, (v) => ({ d: `M${near(left)} ${near(y(v))}H${near(right)}`, x: left + 4, y: y(v) - 6 })),
  );
  return {
    width,
    height,
    marks,
    legend: [
      { name: "Up", color: up },
      { name: "Down", color: down },
      ...(total ? [{ name: total, color: all }] : []),
    ],
    probes: steps.map(({ name, v, to, whole }, i) =>
      probe(
        [left + each * i, top, each, bottom - top],
        name,
        whole
          ? [{ name: "", color: all, value: shown(to) }]
          : [
              { name: line.name, color: (v ?? 0) < 0 ? down : up, value: v === null ? "—" : (v > 0 && i ? "+" : "") + shown(v) },
              { name: "So far", color: "", value: shown(to) },
            ],
        v === null ? undefined : { name: line.name, value: v },
      ),
    ),
  };
}

const BINS = 50;
/** Where each bar of a histogram begins and the last one ends: at round numbers, about `count` of them. */
function binsFor(values: readonly number[], count: number, least: number): number[] {
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of values) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  if (lo === hi) return [lo - 0.5, hi + 0.5];
  const rough = hi / count - lo / count;
  const unit = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(least, unit * ([1, 2, 2.5, 5, 10].find((n) => unit * n >= rough * 0.999) ?? 10));
  const start = Math.floor(lo / step);
  // The last one takes in what's right at its end.
  const n = Math.max(1, Math.ceil(hi / step) - start);
  const edges = n <= BINS * 2 ? Array.from({ length: n + 1 }, (_, i) => Number(((start + i) * step).toPrecision(12))) : [lo, hi];
  return edges.every((v, i) => Number.isFinite(v) && (!i || v > edges[i - 1])) ? edges : [lo, hi];
}
export function histogram(room: Room): Picture | null {
  const { data, panel, width, axis, unit } = room;
  const lines = linesOf(room, 8);
  if (!lines.length) return null;
  const said = Array.isArray(data.edges) && data.edges.length > 1 && data.edges.every((v, i, all) => sized(v) && (!i || v > all[i - 1])) ? (data.edges as number[]) : undefined;
  const asked = told(data, panel, "bins");
  const values = lines.map((s) => s.values.filter((v): v is number => v !== null));
  const edges = said ?? binsFor(values.flat(), sized(asked) ? Math.max(2, Math.min(BINS, Math.round(asked))) : Math.max(5, Math.min(20, Math.ceil(Math.sqrt(values.flat().length)))), room.least);
  const n = edges.length - 1;
  const counts = lines.map((s, k) => {
    if (said) return Array.from({ length: n }, (_, i) => Math.max(0, s.values[i] ?? 0));
    const out = new Array<number>(n).fill(0);
    for (const v of values[k]) {
      let i = 0;
      while (i < n - 1 && v >= edges[i + 1]) i++;
      out[i]++;
    }
    return out;
  });
  const sums = Array.from({ length: n }, (_, i) => counts.reduce((sum, all) => sum + all[i], 0));
  const height = tallOf(room);
  const [top, bottom, right] = [14, height - 24, width - 16];
  const { marks, y, left } = upright(room, [0, ...sums], { top, bottom, right, least: 1 });
  // Bars that say as much of what's across as they are wide.
  const x = (v: number) => left + ((right - left) * (v - edges[0])) / (edges[n] - edges[0]);
  for (let i = 0; i < n; i++) {
    let from = 0;
    const [a, b] = [x(edges[i]), x(edges[i + 1])];
    counts.forEach((all, k) => {
      if (!all[i]) return;
      marks.push(rect(a + 0.5, y(from + all[i]), Math.max(1, b - a - 1), y(from) - y(from + all[i]), { fill: lines[k].color }));
      from += all[i];
    });
  }
  const ticks = thin(edges.map(axis), right - left);
  marks.push(...under(ticks.map(({ v, text }) => ({ x: x(edges[v]), text: text + (v === n ? unit : "") })), bottom + 18, { left, right, width }));
  return {
    width,
    height,
    marks,
    legend: lines,
    probes: sums.map((sum, i) => {
      const name = `${axis(edges[i])}–${axis(edges[i + 1])}${unit}`;
      const rows = lines.map((s, k) => ({ name: s.name, color: s.color, value: axis(counts[k][i]) }));
      if (lines.length > 1) rows.push({ name: "Total", color: "", value: axis(sum) });
      return probe([x(edges[i]), top, x(edges[i + 1]) - x(edges[i]), bottom - top], name, rows, { value: sum });
    }),
  };
}

export function boxes(room: Room): Picture | null {
  const { data, width, shown } = room;
  const all = items(data.boxes)
    .slice(0, 60)
    .flatMap((b) => {
      const [min, q1, median, q3, max] = [b.min, b.q1, b.median, b.q3, b.max].filter(sized).sort((a, c) => a - c);
      if (max === undefined) return [];
      return [{ name: label(b.name), min, q1, median, q3, max, far: Array.isArray(b.far) ? b.far.filter(sized).slice(0, 100) : [] }];
    });
  if (!all.length) return null;
  const height = tallOf(room);
  const [top, bottom, right] = [14, height - 24, width - 12];
  const { marks, y, left } = upright(room, [...all.flatMap((b) => [b.min, b.max, ...b.far]), ...goalOf(room)], { top, bottom, right });
  const each = (right - left) / all.length;
  const w = Math.min(54, each * 0.6);
  const color = room.color(0);
  const line = { stroke: color, strokeWidth: 1.5, fill: "none" };
  all.forEach((b, i) => {
    const x = left + each * (i + 0.5);
    marks.push(
      path(`M${near(x)} ${near(y(b.max))}V${near(y(b.q3))}M${near(x)} ${near(y(b.q1))}V${near(y(b.min))}`, line),
      path(`M${near(x - w / 4)} ${near(y(b.max))}h${near(w / 2)}M${near(x - w / 4)} ${near(y(b.min))}h${near(w / 2)}`, line),
      rect(x - w / 2, y(b.q3), w, Math.max(1, y(b.q1) - y(b.q3)), { ...line, fill: color, fillOpacity: 0.18, rx: 2 }),
      path(`M${near(x - w / 2)} ${near(y(b.median))}h${near(w)}`, { stroke: color, strokeWidth: 3 }),
      ...b.far.map((v) => dot(x, y(v), 2.6, { ...line, strokeWidth: 1.2 })),
    );
  });
  marks.push(
    ...columnNames(all.map((b) => b.name), bottom + 18, { left, right, width }),
    ...goal(room, (v) => ({ d: `M${near(left)} ${near(y(v))}H${near(right)}`, x: left + 4, y: y(v) - 6 })),
  );
  return {
    width,
    height,
    marks,
    legend: [],
    probes: all.map((b, i) =>
      probe(
        [left + each * i, top, each, bottom - top],
        b.name,
        [
          { name: "Highest", color: "", value: shown(b.max) },
          { name: "Three quarters under", color: "", value: shown(b.q3) },
          { name: "Median", color, value: shown(b.median) },
          { name: "A quarter under", color: "", value: shown(b.q1) },
          { name: "Lowest", color: "", value: shown(b.min) },
          ...(b.far.length ? [{ name: "Far off", color: "", value: cut(b.far.map((v) => shown(v)).join(", "), 200) }] : []),
        ],
        { value: b.median },
      ),
    ),
  };
}

export function multiples(room: Room): Picture | null {
  const { width, tall, shown, axis, color } = room;
  const lines = linesOf(room, 60);
  if (!lines.length) return null;
  const names = namesOf(room, lines);
  const { ticks, at } = scale([...lines.flatMap((s) => s.values.filter((v): v is number => v !== null)), ...goalOf(room)], 2, room.least);
  const [lo, hi] = [ticks[0], ticks.at(-1)!];
  const left = Math.min(width * 0.2, 10 + Math.max(axis(lo).length, axis(hi).length) * 7);
  const gap = 18;
  const columns = Math.max(1, Math.min(lines.length, Math.max(2, Math.floor((width - left + gap) / 170))));
  const rows = Math.ceil(lines.length / columns);
  const w = (width - 4 - left - gap * (columns - 1)) / columns;
  const foot = 20;
  const high = tall ? (tall - foot) / rows : 96;
  const marks: Mark[] = [];
  const goals = goalOf(room);
  const probes = lines.map((s, i) => {
    const [c, r] = [i % columns, Math.floor(i / columns)];
    const [x0, top, bottom] = [left + c * (w + gap), r * high + 24, (r + 1) * high - 10];
    const x = (k: number) => x0 + (names.length === 1 ? w / 2 : (w * k) / (names.length - 1));
    const y = (v: number) => bottom - (bottom - top) * at(v);
    for (const v of [lo, hi]) {
      marks.push(path(`M${near(x0)} ${near(y(v))}H${near(x0 + w)}`, { className: "or-chart-grid" }));
      if (!c) marks.push(say(x0 - 8, y(v) + 4, cut(axis(v), left - 7), { textAnchor: "end" }));
    }
    for (const v of goals) marks.push(path(`M${near(x0)} ${near(y(v))}H${near(x0 + w)}`, { className: "or-chart-goal" }));
    // One color says that they're the same thing, of one and of another.
    const d = s.values.map((v, k) => (v === null ? "" : `${k && s.values[k - 1] !== null ? "L" : "M"}${near(x(k))} ${near(y(v))}`)).join("");
    marks.push(path(d, { fill: "none", stroke: color(0), strokeWidth: 2 }));
    const there = s.values.flatMap((v, k) => (v === null ? [] : [{ v, k }]));
    const last = there.at(-1)!;
    marks.push(dot(x(last.k), y(last.v), 3, { fill: color(0) }));
    const says = shown(last.v, i);
    marks.push(
      say(x0, top - 10, cut(s.name, w - wide(says) - 8), { className: "or-chart-name" }),
      say(x0 + w, top - 10, says, { textAnchor: "end", className: "or-chart-end" }),
    );
    if (i + columns >= lines.length && names.length > 1)
      marks.push(say(x0, bottom + 17, cut(names[0], w / 2 - 4)), say(x0 + w, bottom + 17, cut(names.at(-1)!, w / 2 - 4), { textAnchor: "end" }));
    const [least, most] = there.reduce(([a, b], one) => [one.v < a.v ? one : a, one.v > b.v ? one : b], [there[0], there[0]]);
    const place: [number, number, number, number] = [x0 - 4, r * high, w + 8, high];
    return probe(
      place,
      s.name,
      [
        { name: `First, ${names[there[0].k]}`, color: "", value: shown(there[0].v, i) },
        { name: `Last, ${names[last.k]}`, color: color(0), value: says },
        { name: `Highest, ${names[most.k]}`, color: "", value: shown(most.v, i) },
        { name: `Lowest, ${names[least.k]}`, color: "", value: shown(least.v, i) },
      ],
      { name: s.name, value: last.v },
      around(place),
    );
  });
  const target = goal(room, () => ({ d: "", x: 0, y: 0 })).at(-1)?.text;
  return { width, height: rows * high + foot, marks, probes, legend: [], note: target && goals.length ? `Dashed line: ${target}` : undefined };
}
