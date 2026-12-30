import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  Chart, DashboardGrid, DashboardPanel, Diagram, Filter, groupPanels, HtmlPanel, LinkCard, List, MetricPanel,
  DateRange, Options, readRange, StatusBadge, Table, TaskList, Tasks, TextBlock,
} from "@open-relics/react";

const render = (component, props) => renderToStaticMarkup(h(component, props));

test("the same panel API renders all twelve grid types with no host", () => {
  const examples = {
    metric: [{ value: 0 }, /or-figure">0</],
    chart: [{ series: [{ name: "Sales", values: [1, 2] }] }, /or-plot-svg/],
    table: [{ rows: [{ Orders: 12 }] }, /<td[^>]*>12</],
    note: [{ text: "**Note**" }, /<strong>Note/],
    doc: [{ text: "# Guide" }, /<h1[^>]*>Guide/],
    list: [{ items: [{ text: "Check" }] }, /or-list/],
    options: [{ items: [{ name: "West" }] }, /or-options-grid/],
    tasks: [{ items: [{ text: "Work" }] }, /<input[^>]+disabled/],
    diagram: [{ nodes: [{ id: "a", title: "API" }] }, /or-diagram/],
    link: [{ title: "Help", url: "https://example.org" }, /<strong>Help/],
    filter: [{ values: ["Day", "Month"] }, /or-filter/],
    html: [{ html: "<script>bad()</script>" }, /Live block unavailable/],
  };
  for (const [type, [data, expected]] of Object.entries(examples)) {
    const html = render(DashboardPanel, { panel: { id: type, type, data } });
    assert.match(html, expected, type);
    assert.doesNotMatch(html, /Unsupported|<script|<iframe|NaN/, type);
  }
});

test("metric status uses explicit text, direction and thresholds without coercing gaps to zero", () => {
  const panel = { id: "slo", type: "metric", shape: { good: "up" }, thresholds: { warn: 98, bad: 95 } };
  const html = render(MetricPanel, {
    panel, data: { value: 98, series: [1, 2, null, 3, 4], change: "−2%", vs: "vs Monday" },
  });
  assert.match(html, /data-status="warn"/);
  assert.match(html, /data-tone="negative">−2%/);
  assert.match(html, /vs Monday/);
  assert.equal(html.match(/<path d="([^"]+)"/)[1].split("M").length, 3);
  const explicit = render(MetricPanel, { panel, data: { value: 0, change: "lower", good: "down", status: { status: "ok", text: "Recovered" } } });
  assert.match(explicit, /data-tone="positive"/);
  assert.match(explicit, /Recovered/);
  assert.doesNotMatch(explicit, /data-status="bad"/);
  assert.equal(render(StatusBadge, { value: "constructor" }), "");
});

test("object and array rows share sorting, bar positions and rich cells", () => {
  const data = { sort: "-Count", rows: [
    { Name: "One", Count: 1, Status: { status: "ok", text: "Done" } },
    ["Two", 2, { meter: 130 }],
  ] };
  const bars = new Map([[1, [25, 75]]]);
  const html = render(Table, { data, bars });
  assert.match(html, /aria-sort="descending"/);
  assert.match(html, /Two.*--or-bar:75%.*<meter[^>]*value="100".*One.*--or-bar:25%.*Done/);
  assert.equal(data.rows[0].Name, "One");
  const manual = render(Table, { data, bars, manualSort: { by: { col: 1, dir: "asc" } } });
  assert.match(manual, /aria-sort="ascending".*One.*Two/);
  assert.doesNotMatch(manual, /<button/);
  assert.equal(render(Table, { data: {}, empty: "No records" }), "No records");
});

test("a table shows its rows in pages only when it has more than one", () => {
  const rows = Array.from({ length: 5 }, (_, i) => ["Row " + i, i]);
  const data = { columns: ["Name", "Count"], rows, sort: "-Count" };
  assert.doesNotMatch(render(Table, { data }), /or-pages/);
  assert.doesNotMatch(render(Table, { data: { ...data, pageSize: 5 } }), /or-pages/);
  for (const pageSize of [0, -1, "many", null]) assert.match(render(Table, { data: { ...data, pageSize } }), /Row 0/);
  const html = render(Table, { data: { ...data, pageSize: 2 } });
  assert.match(html, /Row 4.*Row 3/);
  assert.doesNotMatch(html, /Row 2/);
  assert.match(html.replaceAll("<!-- -->", ""), /1–2 of 5/);
  const shaped = render(DashboardPanel, { panel: { id: "t", type: "table", shape: { pageSize: 3 } }, data });
  assert.match(shaped.replaceAll("<!-- -->", ""), /1–3 of 5/);
});

test("a custom period is two real days in order, and named periods leave its button unpressed", () => {
  assert.deepEqual(readRange("2026-12-01/2026-12-15"), ["2026-12-01", "2026-12-15"]);
  assert.deepEqual(readRange("2026-12-01T09:00:00Z/2026-12-01T10:00:00Z"), ["2026-12-01", "2026-12-01"]);
  for (const bad of [null, "7d", "2026-12-15/2026-12-01", "2026-02-30/2026-03-01", "2026-12-01/", "a/b"])
    assert.equal(readRange(bad), undefined, String(bad));
  assert.match(render(DateRange, { value: "7d" }), /aria-pressed="false"[^>]*>Custom</);
  const picked = render(DateRange, { value: "2026-12-01/2026-12-15", locale: "en-US" });
  assert.match(picked, /aria-pressed="true"[^>]*>Dec 1, 2026 – Dec 15, 2026</);
});

test("stack order and width follow the first occurrence, including a one-panel stack", () => {
  const panels = [
    { id: "a", stack: "left", width: "third" }, { id: "b" },
    { id: "c", stack: "left", width: "half" }, { id: "d", stack: "right", width: "quarter" },
  ];
  assert.deepEqual(groupPanels(panels).map((group) => group.map((p) => p.id)), [["a", "c"], ["b"], ["d"]]);
  const html = render(DashboardGrid, {
    panels, className: "grid", stackClassName: "stack",
    renderPanel: (p, stacked, span) => h("b", null, [p.id, stacked, span].join("-")), children: "End",
  });
  assert.match(html, /data-span="4".*a-true-4.*c-true-4.*b-false-6.*data-span="3".*d-true-3.*End/);
});

test("a filter distinguishes a required choice from an optional all button", () => {
  const props = { label: "Service", values: ["api", "web"], value: "api", format: (v) => v.toUpperCase(), onChange: assert.fail };
  const required = render(Filter, props);
  assert.match(required, /aria-label="Service".*aria-pressed="true">API/);
  assert.equal(required.match(/<button/g).length, 2);
  const clear = render(Filter, { ...props, value: null, all: "All services" });
  assert.match(clear, /aria-pressed="true">All services/);
  assert.equal(clear.match(/<button/g).length, 3);
});

test("decisions require a host action and task snapshots have no mutation capability", () => {
  const data = { items: [{ text: "Ship", ask: "ok", sub: "Preview" }, { text: "Plan", ask: "ok", ok: true, ok_by: "Pat" }] };
  const read = render(List, { data, viewer: "Pat" });
  assert.match(read, /Preview.*Pending.*Approved by you/);
  assert.doesNotMatch(read, /<button/);
  const interactive = render(List, { data, onAction: assert.fail });
  assert.equal(interactive.match(/<button/g).length, 2);
  assert.match(interactive, /Approve.*Not now.*Approved by @Pat/);
  const choices = { items: [{ name: "Fast", chosen: true, image: "https://example.org/image" }] };
  const saved = render(Options, { data: choices });
  assert.match(saved, /Fast.*Chosen/);
  assert.doesNotMatch(saved, /<button|<img/);
  assert.match(render(Options, { data: choices, onAction: assert.fail, numbered: true }), /A\. Fast.*aria-pressed="true"/);
  const tasks = render(Tasks, { data: { items: [{ text: "Test", done: true }] } });
  assert.match(tasks, /disabled.*checked/);
  // A line may be no more than its words. One that's to do may say who it's for, and more about it.
  const plain = render(Tasks, { data: { items: ["Call the baker", { text: "Order", note: "25 kg", for: "Ana" }] } });
  assert.match(plain, /Call the baker/);
  assert.match(plain, /Order.*25 kg.*Ana/);
  assert.match(render(List, { data: { items: ["The oven is fixed"] } }), /<ul class="or-list">.*The oven is fixed/);
  assert.equal(render(TaskList, { items: [], renderItem: assert.fail, empty: "None" }), "None");
  assert.match(render(TaskList, { items: [7], renderItem: (id) => h("li", { key: id }, id) }), /<li>7/);
});

test("HTML and navigation are inert by default, and host callbacks receive their inputs once", () => {
  const panel = { id: "frame", title: "Forecast" };
  const data = { html: "<script>bad()</script>", js: "bad()", css: "h1{}", height: 120, data: { value: 7 } };
  assert.doesNotMatch(render(HtmlPanel, { panel, data }), /bad|<iframe|<script/);
  const frames = [];
  const host = { renderFrame: (frame) => { frames.push(frame); return h("strong", null, frame.title); } };
  assert.equal(render(HtmlPanel, { panel, data, host }), '<span class="or-own"><strong>Forecast</strong></span>');
  assert.deepEqual(frames, [{ kind: "live", title: "Forecast", path: "frame", files: {}, ...data }]);
  const link = { title: 0, text: "Summary", url: "https://example.org/help" };
  assert.doesNotMatch(render(LinkCard, { data: link }), /href=|<button/);
  assert.match(render(LinkCard, { data: link, linkHref: (url) => url }), /noopener noreferrer.*<strong>0.*Summary/);
  assert.doesNotMatch(render(LinkCard, { data: link, linkHref: () => null }), /href=/);
  assert.match(render(TextBlock, { children: "<i>text</i>" }), /&lt;i&gt;text/);
});

test("diagrams handle a cycle, self-loop and missing link, with unique markers across cards", () => {
  const data = {
    nodes: [{ id: "a", title: "Query" }, { id: "b", title: "Cache", state: "done" }],
    edges: [{ from: "a", to: "b" }, { from: "b", to: "a" }, { from: "b", to: "b" }, { from: "a", to: "missing" }],
  };
  const html = render("div", { children: [h(Diagram, { key: 1, data }), h(Diagram, { key: 2, data })] });
  assert.equal(html.match(/class="or-edge"/g).length, 6);
  assert.equal(html.match(/data-back="true"/g).length, 4);
  assert.equal(new Set([...html.matchAll(/<marker id="([^"]+)"/g)].map((m) => m[1])).size, 2);
  assert.doesNotMatch(html, /NaN|Infinity/);
  const mermaid = { mermaid: "graph LR; a-->b" };
  assert.match(render(Diagram, { data: mermaid }), /<pre>graph/);
  assert.equal(render(Diagram, { data: mermaid, host: { renderBlock: (kind) => kind } }), '<div class="or-own">mermaid</div>');
});

test("target labels keep the supplied value and unit exactly once", () => {
  const series = [{ name: "Latency", values: [1, 2] }];
  const draw = (label) => render(Chart, { data: { series, unit: "ms", target: { value: 250, label } } });
  assert.match(draw("Budget"), />Budget 250ms</);
  assert.match(draw("Budget 250 ms"), />Budget 250 ms</);
});
