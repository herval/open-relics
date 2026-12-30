import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  RelicView,
  officialReaders,
  quiz,
  selectMarker,
  resolvePath,
  readCanvas,
  slideOrder,
  readDeck,
  readSheet,
  readBoard,
  readDashboard,
  decodeFiles,
} from "@open-relics/react";
import { parseHtml, project } from "../dist/html.js";

function example(name, base = new URL("../../../examples/" + name + "/", import.meta.url), prefix = "") {
  const files = {};
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) Object.assign(files, example(name, new URL(entry.name + "/", base), path + "/"));
    else files[path] = readFileSync(new URL(entry.name, base), "utf8");
  }
  return files;
}
const draw = (files, host, readers) => renderToStaticMarkup(h(RelicView, { files, host, readers }));
const json = JSON.stringify;
test("base64 uploads and byte maps retain UTF-8 and resolve authorized binary assets", () => {
  const source = "# Café ☕";
  const bytes = new TextEncoder().encode(source);
  const map = decodeFiles({
    "doc.md": Buffer.from(bytes).toString("base64"),
    "a.txt": bytes,
    "_blob/abc.png": new Uint8Array([1, 2, 3]),
    "files/photo.webp": "AQID",
  });
  assert.equal(map.files["a.txt"], source);
  assert.match(draw(map.files, map), /Café ☕/);
  assert.equal(map.assetUrl("_blob/abc"), "data:image/png;base64,AQID");
  assert.equal(map.assetUrl("files/photo.webp"), "data:image/webp;base64,AQID");
  assert.equal(map.assetUrl("files/unknown"), undefined);
  assert.throws(() => decodeFiles({ "../bad": bytes }), /Invalid package path/);
});

test("all seven standard readers are registered by default, including both dashboard layouts", () => {
  const fixtures = [
    ["canvas", "canvas.json", /Open Cart/],
    ["slides", "deck.json", /Three bets, one quarter/],
    ["sheet", "sheet.json", /\$4,320\.00/],
    ["whiteboard", "board.json", /Keep the total in view/],
    ["dashboard-grid", "dashboard.json", /Slowest endpoints/],
    ["doc", "doc.md", /Launch plan/],
    ["page", "index.html", /Open in an Open Relics host/],
    ["dashboard-html", "dashboard.json", /Signups/],
  ];
  assert.deepEqual(
    officialReaders.map((r) => r.marker),
    fixtures.slice(0, 7).map((f) => f[1]),
  );
  for (const [name, marker, content] of fixtures) {
    const files = example(name);
    assert.equal(selectMarker(files, officialReaders), marker);
    const html = draw(files);
    assert.match(html, content);
    assert.doesNotMatch(html, /<script|Cannot open|No reader|Unsupported panel/);
  }
});
test("draft readers precede the page fallback only when explicitly added", () => {
  const files = example("quiz");
  assert.doesNotMatch(draw(files), /Question 1 of 5/);
  assert.match(draw(files, undefined, [...officialReaders, quiz]), /Question 1 of 5/);
  assert.match(draw({ ...files, "doc.md": "# A doc" }, undefined, [...officialReaders, quiz]), /A doc/);
  assert.equal(draw(files, { renderPage: () => "Legacy page" }), "Legacy page");
});
test("a corrupt stable marker never silently becomes executable HTML", () => {
  let frames = 0;
  for (const name of ["canvas", "deck", "sheet", "board", "dashboard"]) {
    const file = name + ".json";
    assert.match(
      draw(
        { [file]: "{", "index.html": "Fallback" },
        {
          renderFrame() {
            frames++;
          },
        },
      ),
      /Cannot open/,
    );
  }
  assert.equal(frames, 0);
  assert.match(draw({ "dashboard.json": json({ layout: "html", datasets: {} }) }), /Missing index.html/);
  assert.throws(() => readDashboard('{"layout":"grid","datasets":{}}'));
});
test("local paths normalize within the archive and never escape", () => {
  assert.equal(resolvePath("pay.html#top", "screens/cart.html"), "screens/pay.html");
  assert.equal(resolvePath("../shared/a%20b.css", "screens/cart.html"), "shared/a b.css");
  for (const path of [
    "..",
    "../../x",
    "%2e%2e/x",
    "https://example.org/a",
    "//example.org",
    "a\\b",
    ".private/key",
    "javascript:alert(1)",
    "/node_modules/x",
    "%zz",
  ])
    assert.equal(resolvePath(path), undefined);
});
test("static HTML leaves scripts, executable attributes, external resources and frames out", () => {
  const calls = [];
  const html = draw(
    {
      "index.html":
        '<h1 onclick="run()">Saved</h1><iframe srcdoc="secret"></iframe><script>unsafe</script><style>@import "https://example.org/x";div{background:url(https://example.org/b)}</style><img src="https://example.org/p" onerror="run()"><a href="javascript:run()">Text</a><img src="images/a.png" alt="Logo">',
    },
    {
      assetUrl: (path) => {
        calls.push(path);
        return "blob:local";
      },
    },
  );
  assert.match(html, /Saved/);
  assert.match(html, /blob:local/);
  assert.doesNotMatch(html, /secret|unsafe|run\(\)|example.org|<iframe|<script|onclick|onerror/i);
  assert.deepEqual(calls, ["images/a.png"]);
});
test("a link in a page has the look that its rules give it, wherever it goes", () => {
  const links = ["https://example.org/order", "about.html", "#menu", "files/menu.pdf", "javascript:run()"]
    .map((href, i) => `<a class="go" id="l${i}" style="color:red" href="${href}">Go ${i}</a>`)
    .join("");
  const files = { "index.html": `<style>a.go{padding:14px}</style>${links}`, "about.html": "<h1>About</h1>", "files/menu.pdf": "data:application/pdf;base64,JVBERg==" };
  for (const host of [{}, { openLink() {} }]) {
    const html = draw(files, host);
    const all = [...html.matchAll(/<a ([^>]*)>Go (\d)<\/a>/g)].map(([, looks]) => looks);
    assert.equal(all.length, 5, html);
    all.forEach((looks, i) => assert.match(looks, new RegExp(`class="go" id="l${i}" data-or-node=`)));
    // One that goes nowhere from here isn't one to press.
    assert.deepEqual(all.map((looks) => /href="([^"]*)"/.exec(looks)?.[1].slice(0, 20)), [host.openLink && "#", "#", undefined, "data:application/pdf", undefined]);
    assert.doesNotMatch(html, /example\.org|run\(\)/);
  }
});
test("the host receives distinct page, HTML dashboard and canvas frame requests", () => {
  const frames = [];
  const host = {
    renderFrame: (f) => {
      frames.push([f.kind, f.path]);
      return f.title;
    },
  };
  draw(example("page"), host);
  draw(example("dashboard-html"), host);
  draw(example("canvas"), host);
  assert.deepEqual(frames, [
    ["page", "index.html"],
    ["dashboard", "index.html"],
    ["canvas", "screens/cart.html"],
    ["canvas", "screens/pay.html"],
  ]);
});
test("both canvas encodings preserve screen order, launch state, defaults and unknown fields", () => {
  const raw = {
    artboards: [
      { file: "one.html", extra: 5 },
      { file: "two.html", w: 600 },
    ],
    annotations: [{ text: "Label" }],
    launch: { view: "focused", file: "two.html" },
  };
  const model = readCanvas(json(raw));
  assert.deepEqual(model.raw, raw);
  assert.equal(model.focus, "two.html");
  assert.deepEqual(
    model.screens.map((b) => [b.x, b.w, b.h]),
    [
      [0, 1280, 800],
      [1360, 600, 800],
    ],
  );
  assert.equal(model.annotations.length, 1);
  const saved = readCanvas(json({ boards: { "a.html": {}, "b.html": {} }, order: ["b.html"] }));
  assert.deepEqual(
    saved.screens.map((b) => b.id),
    ["b.html", "a.html"],
  );
  assert.throws(() => readCanvas(json({ artboards: [{ file: "../bad" }] })));
});
test("slides respect explicit then natural order, 4:3 format, steps and speaker notes", () => {
  const files = { "slides/s10.html": "", "slides/s2.html": "", "slides/last.html": "" };
  const model = readDeck(json({ size: "4:3", order: ["last"] }));
  assert.deepEqual(slideOrder(model, files), ["last", "s2", "s10"]);
  assert.equal(model.width, 1440);
  assert.throws(() => readDeck(json({ order: ["a", "a"] })));
  const html = draw({
    "deck.json": "{}",
    "slides/test.html":
      '<section id="test"><p class="fragment" data-fragment-index="1">B</p><p class="fragment" data-fragment-index="1">C</p><div data-build-in="fade 1">D</div><aside>Private notes</aside><script>bad()</script></section>',
  });
  assert.match(html, /0\/2/);
  assert.match(html, /Notes/);
  assert.doesNotMatch(html, /Private notes|bad\(\)/);
  assert.match(draw({ "deck.json": "{}", "slides/x.html": '<section id="y">Wrong</section>' }), /Cannot open slide x/);
});
test("what's in a slide's embed is for a frame of its own", () => {
  const embed = '<x-embed title="Clock"><style>p{color:red}</style><aside>Not notes</aside><b>12:00</b></x-embed>';
  const slide = (more) => `<section id="a"><style>p{color:teal}</style><p>Now</p>${embed}${more}</section>`;
  const { styles } = project(parseHtml(slide("")), { files: {} });
  assert.match(styles, /teal/);
  assert.doesNotMatch(styles, /red/);
  const files = (more) => ({ "deck.json": "{}", "slides/a.html": slide(more) });
  assert.doesNotMatch(draw(files("")), /Notes<\/button>/);
  assert.match(draw(files("<aside>Notes</aside>")), /Notes<\/button>/);
  let given = "";
  draw(files(""), { renderFrame: ({ html }) => ((given = html), null) });
  assert.match(given, /color:red.*Not notes.*12:00/);
});
test("host rows override packaged rows, even when the snapshot is empty", () => {
  assert.match(draw(example("sheet"), { rows: {} }), /No rows/);
  assert.match(draw(example("whiteboard"), { rows: {} }), /No elements/);
  for (const name of ["sheet", "whiteboard"])
    assert.match(draw({ ...example(name), "rows.json": "bad" }), /Cannot open rows.json/);
  const live = {
    "sheet/shape": { tabs: [{ id: "new", name: "Current", columns: [{ id: "k" }] }] },
    "new/end": { at: "b1", cells: { k: "Last row" } },
    "new/start": { at: "a9", cells: { k: "First row" } },
  };
  const html = draw(example("sheet"), { rows: live });
  assert.match(html, /Current/);
  assert.ok(html.indexOf("First row") < html.indexOf("Last row"));
  assert.doesNotMatch(html, /Write the spec/);
});
test("sheet values include retained formulas, spills, dates, people and formatted numbers", () => {
  const shape = { tabs: [{ id: "a", name: "Table", columns: [{ id: "x", format: "0%" }] }] };
  const values = [
    { formula: "=EXT()", value: 0.3, kept: true },
    { spill: "D3", value: 0 },
    { error: "#DIV/0!" },
    { date: "2026-12-22" },
    { time: "12:15" },
    { dateTime: "2026-12-22T13:45" },
    { number: 25, shown: "25 custom" },
    { markdown: "**Word**" },
    [
      { user: "u", name: "Ian" },
      { user: "v", name: "Kim" },
    ],
    false,
  ];
  const rows = { a: values.map((x) => ({ cells: { x } })) };
  const html = draw({ "sheet.json": json(shape), "rows.json": json(rows) });
  for (const part of [
    "30%",
    "0%",
    "#DIV/0!",
    "2026-12-22T13:45",
    "12:15",
    "25 custom",
    "<strong>Word</strong>",
    "Ian, Kim",
    "Unchecked",
  ])
    assert.ok(html.includes(part), part);
  assert.throws(() => readSheet(json({ tabs: [shape.tabs[0], shape.tabs[0]] })));
});
test("board rows draw in depth order and keep future types and deleted pages separate", () => {
  const rows = {
    "elements/first": { type: "text", text: "Known", x: 20, y: 80 },
    "elements/n2": { type: "future", x: 10, metadata: { a: 1 } },
    "elements/n10": { type: "table", cols: { a: { at: 1 } }, rows: { r: { at: 1, a: "Second" } } },
    "elements/edge": { type: "arrow", from: "first", to: [20, 5], bow: 0.2, label: "Right" },
    "elements/ink": {
      type: "stroke",
      points: [
        [0, 0],
        [1, 8],
        [8, 9],
      ],
    },
    "elements/other": { type: "note", page: "p2", text: "Removed" },
    "board/pages": { pages: { p2: { name: "Old", gone: true }, p3: { name: "More" } } },
    "comments/ignore": { text: "Unrelated" },
  };
  const before = json(rows);
  const html = draw({ "board.json": json({ v: 1, order: ["first"] }) }, { rows });
  assert.ok(html.indexOf("future") < html.indexOf("Second") && html.indexOf("Second") < html.indexOf("Known"));
  assert.match(html, /Right/);
  assert.match(html, /d="M0 0Q1 8 4.5 8.5L8 9"/);
  assert.match(html, /More/);
  assert.doesNotMatch(html, /Old|Removed|Unrelated/);
  assert.equal(json(rows), before);
  assert.throws(() => readBoard('{"v":2}'));
});
test("docs render GFM, calls to action and chips without sending a message", () => {
  let drafted = false;
  const html = draw(example("doc"), {
    draftMessage() {
      drafted = true;
    },
    renderBlock: (kind) => h("code", null, kind),
  });
  for (const tag of [
    "<table",
    "<details",
    "<time",
    "Draft message",
    "budget.csv",
    "inlineMath",
    "mermaid",
    "Status: Doing",
    "Notes",
    "2027-01-15",
    "<sup>",
  ])
    assert.ok(html.includes(tag), tag);
  assert.doesNotMatch(html, /Keep the status chips current/);
  assert.equal(drafted, false);
  const picture = draw(
    { "doc.md": "![Cover](files/photo.jpg){width=336 align=center}" },
    { assetUrl: () => "blob:photo" },
  );
  assert.match(picture, /width:336px/);
  assert.match(picture, /margin-left:auto/);
  assert.doesNotMatch(picture, /align=center/);
  const markdown = "# Title\n\n<script>unsafe()</script>\n\n![Test](files/test.html)";
  assert.doesNotMatch(draw({ "doc.md": markdown, "files/test.html": "<script>test()</script>" }), /<script/);
  assert.match(
    draw({ "doc.md": markdown, "files/test.html": "example" }, { renderFrame: (f) => f.kind + " " + f.path }),
    /live files\/test.html/,
  );
});
test("grid widgets, stacks, markers and embedded blocks use the same reader", () => {
  const panels = [
    ["filter", { values: ["A", "B"] }],
    ["metric", { value: 23 }],
    ["table", { columns: ["Name"], rows: [["Alice"]] }],
    ["note", { text: "**Today**" }],
    ["doc", { text: "## Tomorrow" }],
    ["link", { title: "Site", url: "https://example.org" }],
    ["html", { html: "<script>no()</script>" }],
    ["options", { items: [{ name: "A", chosen: true }] }],
    ["tasks", { items: [{ text: "Ship", done: true }] }],
    ["list", { items: [{ text: "Review" }] }],
    [
      "diagram",
      {
        nodes: [
          { title: "Box", id: "a" },
          { title: "Result", id: "b" },
        ],
        edges: [{ from: "a", to: "b" }],
      },
    ],
    ...["line", "stacked", "scatter", "bar"].map((kind) => [
      "chart",
      {
        kind,
        x: ["A", "B", "C"],
        target: { value: 4, label: "Target" },
        markers: [{ x: "B", label: "Change" }],
        series: [{ name: "Sales", values: [-2, 0, 3], points: [{ x: 1, y: 0, label: "Origin" }] }],
      },
    ]),
  ].map(([type, data], i) => ({ id: "panel" + i, type, data, ...(i === 1 || i === 2 ? { stack: "one" } : {}) }));
  const files = { "dashboard.json": json({ panels, datasets: {}, params: { panel0: "A" } }) };
  const html = draw(files, { renderFrame: (f) => f.kind + " " + f.path });
  for (const item of [
    "or-stack",
    "Alice",
    "<strong>Today",
    "Tomorrow",
    "Site",
    "live panel6",
    "Chosen",
    "Ship",
    "Review",
    "Result",
    "Target",
    "Origin",
    "Change",
    "Sales",
  ])
    assert.ok(html.includes(item), item);
  assert.doesNotMatch(html, /Unsupported panel|<script|NaN|Infinity/);
  assert.match(draw(files), /Live block unavailable/);
});
test("imported tool calls show the dated answer without requiring a live connector", () => {
  const usage = {
    source: { kind: "call", connector: "private", tool: "run" },
    saved: { path: "result.json", as: "rows", at: "2026-12-20" },
  };
  const model = { datasets: { usage }, panels: [{ type: "table", id: "volume", dataset: "usage" }] };
  const files = { "dashboard.json": json(model), "result.json": json({ rows: [{ Region: "West", Count: 23 }] }) };
  const html = draw(files);
  assert.match(html, /West/);
  assert.match(html, /2026-12-20/);
  assert.doesNotMatch(html, /private|Loading data/);
});
test("bar targets, annotations and threshold direction follow the panel", () => {
  const bar = {
    id: "health",
    type: "chart",
    thresholds: { warn: 85, bad: 70 },
    shape: { good: "up" },
    data: {
      kind: "bar",
      x: ["a", "b"],
      series: [{ name: "Success", values: [82, 60] }],
      markers: [{ x: "a", label: "Launch" }],
      target: { value: 95, label: "Goal" },
    },
  };
  const html = draw({ "dashboard.json": json({ datasets: {}, panels: [bar] }) });
  for (const s of ["Goal", "Launch", 'data-status="warn"', 'data-status="bad"']) assert.ok(html.includes(s), s);
});
