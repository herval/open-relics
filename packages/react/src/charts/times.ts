// What's when: the bars of a plan, and the states that things were in.
import { items, label, numeric, type Key } from "../plot.js";
import { columnFor, cut, near, path, probe, rect, say, share, wide, type Mark, type Picture, type Room } from "./marks.js";
import { DAY, daysOf, momentOf, momentsIn, type Moment } from "./moments.js";

// What's under a bar that's seen through, so that no line of the axis is.
const CARD = "var(--or-card,#fff)";
interface Span {
  name: string;
  from: number;
  to: number;
  /** From when to when, in words. */
  when: string;
  said: Record<string, unknown>;
}
interface Laid {
  spans: Span[];
  names: string[];
  marks: Mark[];
  x: (at: number) => number;
  left: number;
  top: number;
  high: number;
  height: number;
}
/** The axis over them, a row for each name, and what's marked: that's the same for both. */
function lay(room: Room, byName: boolean): Laid | null {
  const { data, width, tall, locale } = room;
  const said = items(data.spans).slice(0, 400).flatMap((s) => {
    const start = momentOf(s.start);
    return start ? [{ s, start, end: momentOf(s.end) }] : [];
  });
  if (!said.length) return null;
  // One clock for all of them: the first that says how far ahead it is.
  const ahead = said.flatMap(({ start, end }) => [start, end]).find((m) => m?.ahead !== undefined)?.ahead;
  const at = (m: Moment) => (m.ahead === undefined || ahead === undefined ? m.at : m.at + (ahead - m.ahead) * 60_000);
  const now = Date.now() + (ahead ?? -new Date().getTimezoneOffset()) * 60_000;
  const markers = items(data.markers).flatMap((m) => {
    const moment = m.x === "now" ? undefined : momentOf(m.x);
    if (m.x !== "now" && !moment) return [];
    return [{ at: moment ? at(moment) : now, label: label(m.label) || (moment ? "" : "Now"), now: !moment }];
  });
  let [lo, hi] = [Infinity, -Infinity];
  for (const { start, end } of said) {
    lo = Math.min(lo, at(start));
    hi = Math.max(hi, at(start) + (start.day ? DAY : 0), end ? at(end) + (end.day ? DAY : 0) : -Infinity);
  }
  for (const m of markers) if (!m.now) [lo, hi] = [Math.min(lo, m.at), Math.max(hi, m.at)];
  const going = said.some(({ end }) => !end);
  // What's still going on goes on up to now, unless that's long after all the rest.
  if (going && now > hi && now - hi < (hi - lo) * 2) hi = now;
  if (hi <= lo) hi = lo + 60_000;
  const words = daysOf(locale);
  const spans = said.map(({ s, start, end }) => {
    const [from, over] = [at(start), end ? at(end) + (end.day ? DAY : 0) : hi];
    const first = (start.day ? words.date : words.moment)(from);
    const last = end && (end.day ? words.date : words.moment)(at(end));
    return { name: label(s.name), from, to: Math.max(from, over), when: !end ? `Since ${first}` : last === first ? first : `${first} – ${last}`, said: s };
  });
  const names = byName ? [...new Set(spans.map((s) => s.name))] : spans.map((s) => s.name);
  const left = columnFor(names, width);
  const right = width - 8;
  const x = (moment: number) => left + ((right - left) * (moment - lo)) / (hi - lo);
  const top = markers.length ? 38 : 22;
  const high = tall ? (tall - top - 4) / names.length : 30;
  const height = top + high * names.length + 4;
  const marks: Mark[] = [];
  names.forEach((name, i) => {
    if (i) marks.push(path(`M0 ${near(top + high * i)}H${width}`, { className: "or-chart-grid" }));
    marks.push(say(left - 8, top + high * (i + 0.5) + 4, cut(name, left - 8), { textAnchor: "end", className: "or-chart-name" }));
  });
  const line = markers.length ? 30 : 13;
  let free = -Infinity;
  const lines = markers.flatMap((m) => (m.at < lo || m.at > hi ? [] : [x(m.at)]));
  for (const tick of momentsIn(lo, hi, right - left, words)) {
    const [t, w] = [x(tick.at), wide(tick.text)];
    marks.push(path(`M${near(t)} ${top - 5}V${near(height - 4)}`, { className: "or-chart-grid" }));
    const start = Math.min(width - w - 3, Math.max(left - 4, t - w / 2));
    if (start < free || lines.some((l) => l > start - 3 && l < start + w + 3)) continue;
    marks.push(say(start, line, tick.text));
    free = start + w + 8;
  }
  for (const m of markers) {
    if (m.at < lo || m.at > hi) continue;
    const t = x(m.at);
    const w = wide(m.label);
    marks.push(path(`M${near(t)} ${14}V${near(height - 4)}`, { className: "or-chart-when" }), say(Math.max(left, Math.min(width - w, t - w / 2)), 11, m.label, { className: "or-chart-over" }));
  }
  return { spans, names, marks, x, left, top, high, height };
}

export function gantt(room: Room): Picture | null {
  const laid = lay(room, false);
  if (!laid) return null;
  const { spans, marks, x, top, high, height } = laid;
  const color = room.color(0);
  const thick = Math.min(18, high * 0.62);
  const y = (i: number) => top + high * (i + 0.5);
  const first = new Map<string, number>();
  spans.forEach((s, i) => !first.has(s.name) && first.set(s.name, i));
  const after = spans.map(({ said }, i) => (Array.isArray(said.after) ? said.after : []).map((name) => first.get(label(name))).filter((k): k is number => k !== undefined && k !== i));
  spans.forEach((s, i) => {
    for (const k of after[i]) {
      const [x0, x1, y0, y1] = [x(spans[k].to), x(s.from), y(k), y(i)];
      const down = y1 > y0 ? 1 : -1;
      const turn = y0 + (down * high) / 2;
      const way = x1 - x0 >= 12 ? `H${near(x1 - 6)}V${near(y1)}` : `h5V${near(turn)}H${near(x1 - 7)}V${near(y1)}`;
      marks.push(path(`M${near(x0)} ${near(y0)}${way}H${near(x1 - 2)}m-4 -3l4 3l-4 3`, { className: "or-chart-after", fill: "none" }));
    }
  });
  const probes = spans.map((s, i) => {
    const [a, w] = [x(s.from), Math.max(3, x(s.to) - x(s.from))];
    const done = numeric(s.said.done) ? Math.max(0, Math.min(100, s.said.done)) : undefined;
    marks.push(rect(a, y(i) - thick / 2, w, thick, { fill: CARD, rx: 3 }), rect(a, y(i) - thick / 2, w, thick, { fill: color, fillOpacity: done === undefined ? 0.75 : 0.26, stroke: color, strokeWidth: 1, rx: 3 }));
    if (done) marks.push(rect(a, y(i) - thick / 2, (w * done) / 100, thick, { fill: color, fillOpacity: 0.8, rx: 3 }));
    const rows = [{ name: s.when, color, value: "" }];
    if (done !== undefined) rows.push({ name: "Done", color: "", value: `${Math.round(done)}%` });
    if (after[i].length) rows.push({ name: "After", color: "", value: after[i].map((k) => spans[k].name).join(", ") });
    return probe([0, top + high * i, room.width, high], s.name, rows, { ...(done !== undefined && { value: done }), start: label(s.said.start), end: label(s.said.end) });
  });
  return { width: room.width, height, marks, probes, legend: [] };
}

const STATUS = {
  ok: ["Good", "var(--or-positive,#147454)"],
  warn: ["Warning", "var(--or-warning,#b87622)"],
  bad: ["Bad", "var(--or-negative,#b32928)"],
  idle: ["Idle", "var(--or-muted,#596764)"],
} as const;
export function states(room: Room): Picture | null {
  const laid = lay(room, true);
  if (!laid) return null;
  const { spans, names, marks, x, top, high, height } = laid;
  const legend = new Map<string, Key>();
  const thick = Math.min(20, high * 0.7);
  let turn = 0;
  const probes = [...spans]
    .sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name) || a.from - b.from)
    .map((s) => {
      const known = STATUS[s.said.status as keyof typeof STATUS] as readonly [string, string] | undefined;
      const text = label(s.said.text) || known?.[0] || "On";
      if (!legend.has(text)) legend.set(text, { name: text, color: known?.[1] ?? room.color(turn++) });
      const { color } = legend.get(text)!;
      const i = names.indexOf(s.name);
      const [a, w] = [x(s.from), Math.max(1.5, x(s.to) - x(s.from) - 1)];
      const y = top + high * (i + 0.5);
      marks.push(rect(a, y - thick / 2, w, thick, { fill: CARD }), rect(a, y - thick / 2, w, thick, { fill: color, fillOpacity: 0.36, rx: Math.min(2, w / 3) }), rect(a, y + thick / 2 - 3, w, 3, { fill: color }));
      if (wide(text) + 10 < w) marks.push(say(a + 6, y + 2, text, { className: "or-chart-on" }));
      const all = spans.filter((one) => one.name === s.name).reduce((n, one) => n + one.to - one.from, 0);
      return probe([a, top + high * i, Math.max(6, w), high], `${s.name}, ${text}`, [{ name: s.when, color, value: "" }, { name: "Of its time", color: "", value: share(s.to - s.from, all) }], { label: s.name, name: text, start: label(s.said.start), end: label(s.said.end) });
    });
  return { width: room.width, height, marks, probes, legend: [...legend.values()] };
}
