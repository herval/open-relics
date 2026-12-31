// Every kind of chart: what it shows of its numbers, what it says to a screen reader, and what it makes of a file that's wrong.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Chart } from "@open-relics/react";
import { KINDS } from "../dist/charts/index.js";

const example = JSON.parse(readFileSync(new URL("../../../examples/dashboard-charts/dashboard.json", import.meta.url), "utf8"));
const schema = JSON.parse(readFileSync(new URL("../../../schemas/widget.schema.json", import.meta.url), "utf8"));
const draw = (data, props = {}) => renderToStaticMarkup(createElement(Chart, { data, locale: "en-US", ...props }));
const labels = (html) => [...html.matchAll(/<button[^>]* aria-label="([^"]*)"/g)].map(([, said]) => said.replaceAll("&#x27;", "'").replaceAll("&amp;", "&"));
const rects = (html, only = "") =>
  [...html.matchAll(/<rect ([^>]+)/g)]
    .filter(([, attrs]) => attrs.includes(only))
    .map(([, attrs]) => Object.fromEntries([...attrs.matchAll(/\b(x|width|y|height|fill-opacity)="([\d.e+-]+)"/g)].map(([, key, v]) => [key, Number(v)])));
const fine = (html, what) => {
  assert.doesNotMatch(html, /NaN|Infinity|undefined|\[object/, what);
  assert.doesNotMatch(html, /(?:width|height|r)="-/, `${what}: nothing is less than nothing wide`);
};

test("the reader has every kind that the format has", () => {
  const { chart, shape } = schema.$defs;
  assert.deepEqual(Object.keys(KINDS).sort(), [...chart.properties.kind.enum].sort());
  assert.deepEqual([...shape.properties.kind.enum].sort(), [...chart.properties.kind.enum].sort());
});

test("the example has them all, and each says what it is and what's in it", () => {
  const charts = example.panels.filter((p) => p.type === "chart");
  const plain = ["line", "bar", "stacked", "scatter"];
  assert.deepEqual(Object.keys(KINDS).filter((kind) => !charts.some((p) => p.data.kind === kind)), ["line", "stacked"]);
  for (const panel of charts) {
    const html = draw(panel.data, { panel });
    fine(html, panel.id);
    const said = html.match(/<svg[^>]*aria-label="([^"]*)"/)[1];
    assert.ok(said.startsWith(panel.title.replaceAll("'", "&#x27;")), panel.id);
    assert.equal(said.endsWith(KINDS[panel.data.kind]), !plain.includes(panel.data.kind), panel.id);
    assert.ok(labels(html).length > 1, panel.id);
    for (const label of labels(html)) assert.match(label, /\S/, panel.id);
  }
});

test("a kind that this version doesn't know is named, and isn't drawn as another", () => {
  const html = draw({ kind: "hologram", x: ["A"], series: [{ name: "One", values: [1] }] });
  assert.match(html, /Unsupported chart · hologram/);
  assert.doesNotMatch(html, /<svg/);
  // Nor is one that only an object knows.
  assert.match(draw({ kind: "constructor", series: [{ values: [1] }] }), /Unsupported chart · constructor/);
  assert.match(draw({ series: [{ name: "One", values: [1, 2] }] }), /<svg/);
});

test("a pie's parts are shares of the whole, and a donut says it in the middle", () => {
  const data = { kind: "donut", unit: "k", x: ["A", "B", "C"], series: [{ name: "Sales", values: [50, 30, 20] }] };
  const html = draw(data);
  assert.deepEqual(labels(html), ["A, Sales 50k, Of all 50%", "B, Sales 30k, Of all 30%", "C, Sales 20k, Of all 20%"]);
  assert.match(html, />100k</);
  assert.match(draw({ ...data, center: { value: "Half", label: "is A" } }), />Half<.*>is A</s);
  assert.doesNotMatch(draw({ ...data, kind: "pie" }), />100k</);
  // The only part is the whole circle, which an arc from a point to itself isn't.
  const one = draw({ kind: "pie", x: ["A"], series: [{ name: "Sales", values: [5] }] });
  assert.match(one, /Of all 100%/);
  fine(one, "one part");
});

test("horizontal bars have a row each, and follow thresholds", () => {
  const panel = { id: "late", type: "chart", thresholds: { warn: 10, bad: 20 } };
  const html = draw({ kind: "bar", horizontal: true, unit: "m", x: ["One", "Two", "Three"], series: [{ name: "Late", values: [5, 10, 20] }] }, { panel });
  const [one, two, three] = rects(html);
  assert.equal(one.x, two.x);
  assert.ok(one.y < two.y && two.y < three.y);
  assert.ok(Math.abs(two.width / one.width - 2) < 0.01 && Math.abs(three.width / one.width - 4) < 0.01);
  assert.match(html, /data-status="warn".*data-status="bad"/s);
  const stacked = rects(draw({ kind: "stacked", horizontal: true, x: ["One"], series: [{ name: "A", values: [3] }, { name: "B", values: [-2] }, { name: "C", values: [4] }] }));
  assert.ok(Math.abs(stacked[0].x + stacked[0].width - stacked[2].x) < 0.05, "What's over 0 goes on from each other");
  assert.ok(Math.abs(stacked[1].x + stacked[1].width - stacked[0].x) < 0.05, "What's under it goes the other way");
});

test("a combo has bars, lines, and a scale of its own for those at the right", () => {
  const html = draw({ kind: "combo", unit: "k", right_unit: "%", x: ["A", "B"], series: [{ name: "Sales", values: [100, 200] }, { name: "Margin", line: true, right: true, values: [10, 20] }] });
  assert.equal(rects(html).length, 2);
  assert.deepEqual(labels(html), ["A, Sales 100k, Margin 10%", "B, Sales 200k, Margin 20%"]);
  assert.match(html, />20%</);
});

test("areas are stacked when they say so", () => {
  const data = { kind: "area", x: ["A", "B"], series: [{ name: "One", values: [1, 2] }, { name: "Two", values: [3, 4] }] };
  assert.ok(labels(draw({ ...data, stacked: true })).every((s) => s.includes("Total")));
  assert.ok(!labels(draw(data)).some((s) => s.includes("Total")));
});

test("a funnel says how much is left of the first, and of the one before", () => {
  const html = draw({ kind: "funnel", x: ["Saw", "Tried", "Paid"], series: [{ name: "People", values: [200, 100, 25] }] });
  assert.deepEqual(labels(html), ["Saw, People 200", "Tried, People 100, Of the first 50%, Of the one before 50%", "Paid, People 25, Of the first 13%, Of the one before 25%"]);
});

test("a waterfall goes on from where the last step ended, and its total is what they add up to", () => {
  const html = draw({ kind: "waterfall", total: "End", x: ["Start", "More", "Less"], series: [{ name: "Profit", values: [80, 40, -30] }] });
  const [start, more, less, end] = rects(html);
  assert.ok(Math.abs(more.y + more.height - start.y) < 0.05);
  assert.ok(Math.abs(less.y - more.y) < 0.05);
  assert.ok(Math.abs(end.y - (less.y + less.height)) < 0.05);
  assert.match(labels(html).at(-1), /^End, .*90/);
  assert.equal(rects(draw({ kind: "waterfall", x: ["Start", "More"], series: [{ name: "Profit", values: [80, 40] }] })).length, 2);
});

test("a histogram counts every value once, also what's on an edge", () => {
  const values = [0, 1, 1, 2, 3, 3, 3, 4, 5, 10];
  const html = draw({ kind: "histogram", bins: 5, series: [{ name: "Orders", values }] });
  const counts = labels(html).map((s) => Number(s.match(/Orders (\d+)/)[1]));
  assert.equal(counts.reduce((a, b) => a + b), values.length);
  const counted = labels(draw({ kind: "histogram", edges: [0, 5, 20], series: [{ name: "Orders", values: [7, 3] }] }));
  assert.match(counted[0], /0.*5.*Orders 7/);
  assert.match(counted[1], /5.*20.*Orders 3/);
  fine(draw({ kind: "histogram", series: [{ name: "Orders", values: [4, 4, 4] }] }), "all the same");
});

test("a box says its five numbers, and how many are far off", () => {
  const [said] = labels(draw({ kind: "box", unit: "m", boxes: [{ name: "Old", min: 1, q1: 2, median: 3, q3: 4, max: 5, far: [9, 12] }] }));
  for (const n of ["1m", "2m", "3m", "4m", "5m"]) assert.ok(said.includes(n), said);
  assert.match(said, /9m|2/);
});

test("a heatmap is stronger for more, leaves a hole for none, and has another color under 0", () => {
  const html = draw({ kind: "heatmap", x: ["A", "B", "C"], series: [{ name: "Mon", values: [1, 10, null] }, { name: "Tue", values: [-10, 5, 0] }] });
  assert.deepEqual(labels(html), ["Mon, A, 1", "Mon, B, 10", "Mon, C, —", "Tue, A, -10", "Tue, B, 5", "Tue, C, 0"]);
  assert.equal((html.match(/or-chart-none/g) ?? []).length, 1);
  const [a, b] = rects(html);
  assert.ok(b["fill-opacity"] > a["fill-opacity"]);
  // One with more cells than anybody goes through has a place for each row.
  const large = draw({ kind: "heatmap", x: Array.from({ length: 60 }, (_, i) => i), series: Array.from({ length: 40 }, (_, r) => ({ name: `Row ${r}`, values: Array.from({ length: 60 }, (_, i) => i * r) })) });
  assert.equal(labels(large).length, 40);
  assert.match(labels(large)[1], /^Row 1, Highest, 59 59, Lowest, 0 0$/);
});

test("a calendar has a day for each date, on its own weekday, wherever it's read", () => {
  const html = draw({ kind: "calendar", x: ["2026-12-28", "2026-12-29", "2027-01-04", "nonsense", "2027-02-30"], series: [{ name: "Cups", values: [1, 2, 3, 4, 5] }] });
  assert.deepEqual(labels(html), ["Mon, Dec 28, 2026, Cups 1", "Tue, Dec 29, 2026, Cups 2", "Mon, Jan 4, 2027, Cups 3"]);
  const cells = rects(html, 'fill-opacity');
  assert.equal(cells[0].y, cells[2].y, "Both are Mondays");
  assert.match(draw({ kind: "calendar", x: ["2026-03-02"], series: [{ name: "Cups", values: [1] }] }, { locale: "pt-BR" }), /mar\. de 2026|março/);
  fine(draw({ kind: "calendar", x: ["0001-01-01", "9999-12-31"], series: [{ name: "Cups", values: [1, 2] }] }), "days far apart");
});

test("tiles are as large as their numbers, and a part is as large as what's in it", () => {
  const parts = [{ name: "Drinks" }, { name: "Milk", in: "Drinks", value: 60 }, { name: "Black", in: "Drinks", value: 20 }, { name: "Food", value: 20 }];
  const html = draw({ kind: "treemap", parts }, { height: 300 });
  assert.ok(labels(html).some((s) => /Milk.*60.*60%/.test(s)));
  const rings = labels(draw({ kind: "sunburst", parts }));
  assert.ok(rings.some((s) => /Drinks.*80.*80%/.test(s)), rings.join("; "));
  // What would be in itself is still shown.
  fine(draw({ kind: "treemap", parts: [{ name: "A", in: "B", value: 1 }, { name: "B", in: "A", value: 2 }] }), "parts in each other");
});

test("a sankey goes one way, adds up at each place, and says what it left out", () => {
  const html = draw({ kind: "sankey", unit: "t", flows: [{ from: "A", to: "B", value: 3 }, { from: "B", to: "C", value: 2 }, { from: "C", to: "A", value: 1 }, { from: "A", to: "B", value: 1 }, { from: "C", to: "C", value: 9 }] });
  const said = labels(html);
  assert.ok(said.includes("A to B, 4t, Of A 100%"), said.join("; "));
  assert.ok(said.includes("B, In 4t, Out 2t"));
  assert.match(html, /Left out: 2 that lead back/);
});

test("a plan has a day to its end, and says what each step waits for", () => {
  const html = draw({ kind: "gantt", spans: [{ name: "Plan", start: "2027-01-04", end: "2027-01-04", done: 100 }, { name: "Build", start: "2027-01-05", end: "2027-01-06", after: ["Plan"] }] });
  assert.deepEqual(labels(html), ["Plan, Jan 4, Done 100%", "Build, Jan 5 – Jan 6, After Plan"]);
  const [plan, , , build] = rects(html);
  assert.ok(Math.abs(build.width / plan.width - 2) < 0.02, "Two days are twice as long as one");
});

test("states are on one clock, a row for each name", () => {
  const html = draw({ kind: "states", spans: [
    { name: "Till", start: "2027-01-04T09:00:00Z", end: "2027-01-04T10:00:00Z", status: "ok" },
    { name: "Till", start: "2027-01-04T07:00:00-03:00", end: "2027-01-04T08:00:00-03:00", status: "bad", text: "Broken" },
  ] });
  assert.deepEqual(labels(html), ["Till, Good, Jan 4, 9:00 AM – Jan 4, 10:00 AM, Of its time 50%", "Till, Broken, Jan 4, 10:00 AM – Jan 4, 11:00 AM, Of its time 50%"]);
  assert.equal((html.match(/>Till</g) ?? []).length, 1);
});

test("a radar and small charts have each of their series", () => {
  const series = [{ name: "One", values: [1, 2, 3] }, { name: "Two", values: [3, 2, null] }];
  assert.deepEqual(labels(draw({ kind: "radar", max: 5, x: ["A", "B", "C"], series }))[2], "C, One 3, Two —");
  const small = draw({ kind: "multiples", x: ["A", "B", "C"], series });
  for (const s of ["One", "Two"]) assert.match(small, new RegExp(`>${s}<`));
  fine(small, "small charts");
});

test("larger bubbles have more in them, by their area", () => {
  const html = draw({ kind: "bubble", series: [{ name: "Shops", points: [{ x: 1, y: 1, size: 100 }, { x: 5, y: 5, size: 400 }] }] });
  // The largest first, so that none is under it.
  const [large, small] = [...html.matchAll(/<circle [^>]*\br="([\d.]+)"/g)].map(([, r]) => Number(r));
  assert.ok(Math.abs(large / small - 2) < 0.02);
});

test("nothing in a file breaks a chart, or the page that it's on", () => {
  let n = 7;
  const next = (max) => (n = (n * 48271) % 2147483647) % max;
  const junk = [null, undefined, "", "x", "<b>", -1, 0, 1, 1e308, -1e308, 1e-320, NaN, Infinity, true, [], {}, "2027-01-04", "2027-13-45", "9999-12-31T23:59:59Z", "constructor", "__proto__", { text: "a" }, [1, null, "2"]];
  const some = () => junk[next(junk.length)];
  const list = (make) => (next(9) ? Array.from({ length: next(7) }, make) : some());
  const object = (keys) => () => (next(9) ? Object.fromEntries(keys.map((key) => [key, next(3) ? some() : next(100)])) : some());
  for (let turn = 0; turn < 3000; turn++) {
    const kind = Object.keys(KINDS)[turn % Object.keys(KINDS).length];
    const data = {
      kind,
      x: list(some),
      series: list(() => ({ ...object(["name", "before", "line", "right"])(), values: list(some), points: list(object(["x", "y", "size", "label"])) })),
      boxes: list(object(["name", "min", "q1", "median", "q3", "max", "far"])),
      parts: list(object(["name", "value", "in", "id"])),
      flows: list(object(["from", "to", "value"])),
      spans: list(object(["name", "start", "end", "status", "text", "done", "after"])),
      markers: list(object(["x", "label"])),
      edges: some(), bins: some(), total: some(), max: some(), center: some(), target: some(), unit: some(), stacked: some(), horizontal: next(2) === 1,
    };
    const props = { panel: { id: "c", type: "chart", thresholds: some(), shape: some() }, height: next(2) ? 200 : undefined };
    let html;
    try {
      html = draw(data, props);
    } catch (error) {
      assert.fail(`${kind} of ${JSON.stringify(data)}: ${error.stack}`);
    }
    assert.doesNotMatch(html.replace(/>[^<]*</g, "><").replace(/aria-label="[^"]*"/g, ""), /NaN|Infinity/, `${kind} of ${JSON.stringify(data)}`);
  }
});
