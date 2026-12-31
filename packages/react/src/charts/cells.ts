// Charts that are cells and tiles: stronger for more, or larger for more.
import { paint, threshold } from "../plot.js";
import { columnFor, cut, linesOf, namesOf, near, probe, rect, say, share, tallOf, wide, type Box, type Mark, type Picture, type Room } from "./marks.js";
import { DAY, dayOf, daysOf } from "./moments.js";
import { treeOf, type Part } from "./parts.js";

/** How strong a cell is for its number. What's under 0 has a color of its own. */
function heat({ data, panel, color }: Room, values: readonly number[]) {
  const most = values.reduce((max, v) => Math.max(max, Math.abs(v)), 0) || 1;
  // Where all of them are large, 0 would leave little to tell them apart by.
  const least = values.every((v) => v > 0) ? Math.min(...values) : 0;
  const from = least > most / 2 ? least : 0;
  return {
    from,
    most,
    looks(v: number) {
      const status = threshold(panel, data, v);
      const part = most === from ? 1 : (Math.abs(v) - from) / (most - from);
      return { fill: paint(status, color(v < 0 ? 1 : 0)), fillOpacity: near(0.08 + 0.62 * part), "data-status": status };
    },
  };
}
/** What the strength of a color says, under what's drawn with it. */
function key(room: Room, { from, most, looks }: ReturnType<typeof heat>, values: readonly number[], x: number, y: number): Mark[] {
  const lo = Math.min(from, ...values) < 0 ? -most : from;
  const [a, b] = [room.shown(lo), room.shown(most)];
  const steps = 6;
  return [
    say(x, y + 9, a),
    ...Array.from({ length: steps }, (_, i) => rect(x + wide(a) + 8 + i * 16, y, 15, 10, { ...looks(lo + ((most - lo) * i) / (steps - 1)), "data-status": undefined, fill: room.color(lo + ((most - lo) * i) / (steps - 1) < 0 ? 1 : 0), rx: 2 })),
    say(x + wide(a) + 14 + steps * 16, y + 9, b),
  ];
}

const CELLS = 1000;
export function heatmap(room: Room): Picture | null {
  const { width, tall, shown } = room;
  const lines = linesOf(room, 60);
  if (!lines.length) return null;
  const names = namesOf(room, lines);
  const values = lines.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const warm = heat(room, values);
  const left = columnFor(lines.map((s) => s.name), width, 0.3);
  const w = (width - left) / names.length;
  const high = tall ? Math.max(4, (tall - 46) / lines.length) : Math.max(lines.length > 24 ? 14 : 22, Math.min(34, w));
  const gap = w > 8 ? 1 : 0;
  const longest = Math.max(...values.map((v) => wide(room.axis(v))));
  const said = longest < w - 5 && high >= 16;
  const marks: Mark[] = [];
  lines.forEach((s, r) => {
    const y = r * high;
    if (high >= 12 || r % 2 === 0) marks.push(say(left - 8, y + high / 2 + 4, cut(s.name, left - 8), { textAnchor: "end" }));
    names.forEach((_, c) => {
      const v = s.values[c];
      const x = left + c * w;
      if (v == null) return void marks.push(rect(x + gap, y + gap, w - gap * 2, high - gap * 2, { className: "or-chart-none", rx: gap * 2 }));
      marks.push(rect(x + gap, y + gap, w - gap * 2, high - gap * 2, { ...warm.looks(v), rx: gap * 2 }));
      if (said) marks.push(say(x + w / 2, y + high / 2 + 4, room.axis(v), { textAnchor: "middle", className: "or-chart-on" }));
    });
  });
  const bottom = high * lines.length;
  // As many names as there's room for under their columns.
  const every = Math.max(1, Math.ceil(Math.min(90, Math.max(...names.map(wide)) + 8) / w));
  names.forEach((name, c) => c % every === 0 && marks.push(say(left + (c + 0.5) * w, bottom + 16, cut(name, every * w - 2), { textAnchor: "middle" })));
  marks.push(...key(room, warm, values, left, bottom + 26));
  const cells = lines.length * names.length <= CELLS;
  return {
    width,
    height: bottom + 44,
    marks,
    legend: [],
    probes: cells
      ? lines.flatMap((s, r) =>
          names.map((name, c) =>
            probe(
              [left + c * w, r * high, w, high],
              `${s.name}, ${name}`,
              [{ name: "", color: room.color((s.values[c] ?? 0) < 0 ? 1 : 0), value: s.values[c] == null ? "—" : shown(s.values[c]!, r) }],
              { label: name, name: s.name, ...(s.values[c] != null && { value: s.values[c]! }) },
            ),
          ),
        )
      : // Too many to go through one by one: a row says where it's highest and lowest.
        lines.map((s, r) => {
          const there = s.values.flatMap((v, c) => (v === null ? [] : [{ v, c }]));
          const [least, most] = there.reduce(([a, b], one) => [one.v < a.v ? one : a, one.v > b.v ? one : b], [there[0], there[0]]);
          return probe([left, r * high, width - left, high], s.name, [
            { name: `Highest, ${names[most.c]}`, color: "", value: shown(most.v, r) },
            { name: `Lowest, ${names[least.c]}`, color: "", value: shown(least.v, r) },
          ], { name: s.name, value: most.v });
        }),
  };
}


/** A cell for each day, a column for each week from Monday on, in as many bands as it takes. */
export function calendar(room: Room): Picture | null {
  const { data, width, tall, shown, locale } = room;
  const [line] = linesOf(room, 1);
  if (!line || !Array.isArray(data.x)) return null;
  const said = new Map<number, number>();
  data.x.forEach((x, i) => {
    const day = dayOf(x);
    if (day !== undefined && line.values[i] != null) said.set(day, line.values[i]!);
  });
  const all = [...said.keys()];
  if (!all.length) return null;
  const [first, last] = all.reduce(([a, b], day) => [Math.min(a, day), Math.max(b, day)], [all[0], all[0]]);
  const monday = (day: number) => day - ((new Date(day).getUTCDay() + 6) % 7) * DAY;
  const start = monday(first);
  // Ten years at the most: a day that's far off has no cells up to it.
  const weeks = Math.min(530, Math.round((monday(last) - start) / DAY / 7) + 1);
  const words = daysOf(locale);
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => words.weekday(Date.UTC(2027, 0, 4 + d)));
  const left = 14 + Math.max(...days.map(wide));
  const cell = Math.max(13, Math.min(24, (width - left) / weeks));
  const inBand = Math.min(weeks, Math.max(1, Math.floor((width - left) / cell)));
  const bands = Math.ceil(weeks / inBand);
  const size = tall ? Math.max(5, Math.min(cell, ((tall - 26) / bands - 24) / 7)) : cell;
  const warm = heat(room, [...said.values()]);
  const marks: Mark[] = [];
  const probes: Picture["probes"][number][] = [];
  const band = 7 * size + 24;
  for (let b = 0; b < bands; b++) for (let d = 0; d < 7; d += 2) marks.push(say(left - 6, b * band + 18 + (d + 0.5) * size + 4, days[d], { textAnchor: "end" }));
  let month = -1, free = 0;
  for (let k = 0; k < weeks; k++) {
    const [b, c] = [Math.floor(k / inBand), k % inBand];
    if (!c) [month, free] = [-1, 0];
    const x = left + c * size;
    // The month that begins in it.
    const seventh = Math.min(last, start + (k * 7 + 6) * DAY);
    const now = new Date(seventh).getUTCMonth();
    if (now !== month) {
      const says = words.month(seventh, now === 0 || k === 0);
      // One that has just begun where a band ends is said by the next.
      const ends = c > 0 && c === inBand - 1 && b + 1 < bands;
      if (!ends && x >= free && x + wide(says) <= width) {
        marks.push(say(x, b * band + 11, says));
        free = x + wide(says) + 6;
      }
      month = now;
    }
    for (let d = 0; d < 7; d++) {
      const day = start + (k * 7 + d) * DAY;
      if (day < first || day > last) continue;
      const v = said.get(day);
      const place: Box = [x, b * band + 18 + d * size, size, size];
      const looks = v === undefined ? { className: "or-chart-none" } : warm.looks(v);
      marks.push(rect(place[0] + 1, place[1] + 1, size - 2, size - 2, { ...looks, rx: 2 }));
      if (v !== undefined) probes.push(probe(place, words.day(day), [{ name: line.name, color: line.color, value: shown(v) }], { label: new Date(day).toISOString().slice(0, 10), name: line.name, value: v }));
    }
  }
  const bottom = bands * band;
  marks.push(...key(room, warm, [...said.values()], left, bottom + 2));
  return { width, height: bottom + 20, marks, probes, legend: [] };
}

/** Tiles that are as near to squares as they can be, the largest first, in the place that they have together. */
function tiles(parts: readonly Part[], [x, y, w, h]: Box): { part: Part; box: Box }[] {
  const left = parts.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const sum = left.reduce((n, p) => n + p.value, 0);
  if (!sum || w <= 0 || h <= 0) return [];
  const unit = (w * h) / sum;
  const out: { part: Part; box: Box }[] = [];
  let i = 0;
  while (i < left.length) {
    const short = Math.min(w, h);
    // How far from a square the worst of a row would be.
    const worst = (n: number, area: number) => Math.max((short * short * left[i].value * unit) / (area * area), (area * area) / (short * short * left[n].value * unit));
    let n = i, area = left[i].value * unit;
    while (n + 1 < left.length && worst(n + 1, area + left[n + 1].value * unit) <= worst(n, area)) area += left[++n].value * unit;
    const thick = n === left.length - 1 ? Math.max(w, h) : area / short;
    let at = 0;
    for (; i <= n; i++) {
      const long = (left[i].value * unit) / area * short;
      out.push({ part: left[i], box: w >= h ? [x, y + at, thick, long] : [x + at, y, long, thick] });
      at += long;
    }
    if (w >= h) [x, w] = [x + thick, w - thick];
    else [y, h] = [y + thick, h - thick];
  }
  return out;
}
export function treemap(room: Room): Picture | null {
  const { data, width, shown } = room;
  const { tops, sum } = treeOf(data.parts);
  if (!sum) return null;
  const height = tallOf(room, 0.55, 200, 360);
  const marks: Mark[] = [];
  const probes: Picture["probes"][number][] = [];
  const lay = (parts: readonly Part[], box: Box, color: string | undefined, over: string) => {
    for (const { part, box: tile } of tiles(parts, box)) {
      const mine = color ?? room.color(tops.indexOf(part));
      const [x, y, w, h] = [tile[0] + 1, tile[1] + 1, tile[2] - 2, tile[3] - 2];
      const name = over ? `${over}, ${part.name}` : part.name;
      if (part.parts.length) {
        // It says its name over what's in it, where there's room.
        const head = h > 46 && w > 40 ? 17 : 0;
        if (head) marks.push(say(x + 3, y + 12, cut(part.name, w - 6), { className: "or-chart-name" }));
        lay(part.parts, [x, y + head, w, h - head], mine, name);
        continue;
      }
      const says = shown(part.value);
      marks.push(rect(x, y, w, h, { fill: mine, fillOpacity: 0.3, stroke: mine, strokeWidth: 1, rx: 3 }));
      if (w > 34 && h > 18) marks.push(say(x + 6, y + 15, cut(part.name, w - 14), { className: "or-chart-on" }));
      if (w > wide(says) + 10 && h > 34) marks.push(say(x + 6, y + 30, says, { className: "or-chart-on or-chart-end" }));
      probes.push(probe(tile, name, [{ name: "", color: mine, value: says }, { name: "Of all", color: "", value: share(part.value, sum) }], { label: part.name, value: part.value, ...(over && { name: over }) }));
    }
  };
  lay(tops, [0, 0, width, height], undefined, "");
  return { width, height, marks, probes, legend: [] };
}
