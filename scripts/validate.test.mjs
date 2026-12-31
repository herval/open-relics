// What the validator lets by and what it refuses: the examples, each with one thing changed.
//   npm test

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { agentsMdOf } from "./agents-md.mjs";
import { cssSays } from "./tokens-css.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "open-relics-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
const script = (name, dir) => spawnSync(process.execPath, [join(root, "scripts", name), dir], { encoding: "utf8" });
// An example with `file` changed by `edit`, or written as `edit` when that's text: whether it's valid, and what was said.
function said(example, file, edit, then) {
  const dir = join(tmp, `${example}-${n++}`);
  cpSync(join(root, "examples", example), dir, { recursive: true });
  const at = join(dir, file);
  if (typeof edit === "string") writeFileSync(at, edit);
  else {
    const v = JSON.parse(readFileSync(at, "utf8"));
    edit(v);
    writeFileSync(at, JSON.stringify(v));
  }
  then?.(dir);
  const r = script("validate.mjs", dir);
  return { valid: r.status === 0, text: r.stdout + r.stderr, dir };
}
const keeps = (what, example, file, edit, names) =>
  test(`keeps ${what}`, () => {
    const r = said(example, file, edit);
    assert.ok(r.valid, r.text);
    if (names) assert.match(r.text, names);
  });
const refuses = (what, example, file, edit, why) =>
  test(`refuses ${what}`, () => {
    const r = said(example, file, edit);
    assert.ok(!r.valid, r.text);
    assert.match(r.text, why);
  });
// The cells of the first row whose cell there is a formula or the like, not plain words.
const cellOf = (rows, id) => rows.t1.find((r) => r.cells[id] && typeof r.cells[id] === "object").cells;

test("every example is valid", () => {
  const r = spawnSync(process.execPath, [join(root, "scripts/validate.mjs")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(r.stdout, /kept, unknown/);
});

// A reader keeps files, fields, rows and element types it doesn't understand.
keeps("a file a sheet has no use for", "sheet", "notes.txt", "hi", /kept, unknown: notes\.txt/);
keeps("a widget of another type", "dashboard-grid", "dashboard.json", (d) => d.panels.push({ id: "where", type: "globe", spin: true }), /panels\.where, a widget of type "globe"/);
keeps("a whiteboard element of another type", "whiteboard", "rows.json", (r) => (r["elements/t1"] = { type: "timer", x: 0, y: 0 }), /elements\/t1, an element of type "timer"/);
keeps("a question of another kind", "quiz", "quiz.json", (q) => q.questions.push({ id: "zz", kind: "order", text: "Sort these", answer: [2, 0, 1] }), /zz, a question of kind "order"/);
keeps("a new field in a sheet's cell", "sheet", "rows.json", (r) => (cellOf(r, "e").e.note = "x"));
keeps("a new field in a dropdown's choice", "sheet", "sheet.json", (s) => (s.tabs[0].columns.find((c) => c.options).options[0].icon = "x"));
keeps("a new field in a widget's table cell", "dashboard-grid", "dashboard.json", (d) => (d.panels.find((p) => p.type === "table").data.rows[0][2].icon = "x"));

// What it does know is still checked.
refuses("a widget with no type", "dashboard-grid", "dashboard.json", (d) => d.panels.push({ id: "where" }), /type/);
refuses("a chart whose data isn't a chart's", "dashboard-grid", "dashboard.json", (d) => d.panels.push({ id: "c", type: "chart", data: { series: "none" } }), /series/);
refuses("a meter over 100", "dashboard-grid", "dashboard.json", (d) => (d.panels.find((p) => p.type === "table").data.rows[0][2] = { meter: 500 }), /cell|rows/);
refuses("a date that isn't one", "sheet", "rows.json", (r) => (cellOf(r, "e").e = { date: "soon" }), /rows\.json/);
refuses("a formula with no =", "sheet", "rows.json", (r) => (cellOf(r, "e").e = { formula: "SUM(A1)", value: 1 }), /rows\.json/);
refuses("a formula with no value", "sheet", "rows.json", (r) => delete cellOf(r, "e").e.value, /the formula in "e" has no value/);
// A limit nobody enforces is worse than none: these stay as they're written in 1.0.
refuses("a word a filter's rule doesn't have", "dashboard-grid", "dashboard.json", (d) => (d.datasets.errors.source.rules.service.only = "api"), /additional properties/);
refuses("a word a row's rule doesn't have", "page", "relic.json", (r) => (r.capabilities.db.rules[0].until = "noon"), /additional properties/);

// What a chart, a table and a filter have that goes by something else in them.
const panel = (d, id) => d.panels.find((p) => p.id === id);
const chartsKeep = (what, edit, names) => keeps(what, "dashboard-charts", "dashboard.json", edit, names);
const chartsRefuse = (what, edit, why) => refuses(what, "dashboard-charts", "dashboard.json", edit, why);
chartsRefuse("a kind of chart that there isn't", (d) => (panel(d, "mix").data.kind = "ring"), /kind/);
chartsRefuse("two series in a pie", (d) => panel(d, "payments").data.series.push({ name: "More", values: [1, 2, 3, 4] }), /panels\/\d+\/data\/series/);
chartsKeep("a heatmap of more than eight rows", (d) => { panel(d, "hours").data.series = Array.from({ length: 24 }, (_, i) => ({ name: `Row ${i}`, values: [i] })); });
chartsRefuse("more than eight lines", (d) => { panel(d, "sales").data.series = Array.from({ length: 9 }, (_, i) => ({ name: `Row ${i}`, values: [i] })); }, /series/);
chartsRefuse("a calendar of words", (d) => (panel(d, "year").data.x[0] = "Monday"), /data\/x\/0/);
chartsRefuse("a sankey with no flows", (d) => delete panel(d, "green").data.flows, /panels\.green: a sankey has its flows/);
chartsKeep("a sankey that a query fills", (d) => { d.datasets.beans = { title: "Beans", source: { kind: "query", source: "postgres", lang: "sql", text: "select 1", rules: {} } }; Object.assign(panel(d, "green"), { data: {}, dataset: "beans", shape: { kind: "sankey", fields: { from: "origin" } } }); });
chartsRefuse("a histogram with as many edges as bars", (d) => { panel(d, "waits").data = { kind: "histogram", edges: [0, 5, 10], series: [{ name: "Orders", values: [1, 2, 3] }] }; }, /3 edges are of 2 bars, and Orders has 3/);
chartsRefuse("a histogram whose edges fall", (d) => { panel(d, "waits").data = { kind: "histogram", edges: [0, 5, 5], series: [{ name: "Orders", values: [1, 2] }] }; }, /edges rise/);
chartsRefuse("a box whose median is under its first quarter", (d) => (panel(d, "roasts").data.boxes[0].median = 1), /the box Old drum: min, q1, median, q3 and max go up/);
chartsRefuse("a part in one that isn't there", (d) => (panel(d, "shelf").data.parts[1].in = "Tea"), /the part Colombia is in Tea, which isn't one of the parts/);
chartsRefuse("a part that's in itself", (d) => (panel(d, "shelf").data.parts[0].in = "Colombia"), /is in itself, by way of others/);
chartsRefuse("two parts of one name with more in them", (d) => panel(d, "shelf").data.parts.push({ name: "Beans" }), /two parts are called Beans/);
chartsRefuse("flows in a circle", (d) => panel(d, "green").data.flows.push({ from: "Cups", to: "Colombia", value: 1 }), /back to/);
chartsRefuse("a span that ends before it starts", (d) => (panel(d, "opening").data.spans[0].end = "2026-02-01"), /Lease ends before it starts/);
chartsKeep("a span of a single day, and one with a time zone", (d) => panel(d, "opening").data.spans.push({ name: "Party", start: "2026-05-10", end: "2026-05-10" }, { name: "Speech", start: "2026-05-10T18:00:00+0200", end: "2026-05-10T17:00:00Z" }));
chartsRefuse("a time that isn't one", (d) => (panel(d, "opening").data.spans[0].start = "in May"), /start/);
chartsRefuse("a step after one that isn't there", (d) => panel(d, "opening").data.spans[2].after.push("Paint"), /Building work comes after Paint, which isn't in the plan/);
chartsRefuse("steps that wait for each other", (d) => (panel(d, "opening").data.spans[0].after = ["Opening day"]), /comes after itself, by way of others/);
chartsRefuse("a format for a column that isn't there", (d) => (panel(d, "wholesale").data.formats.Total = { kind: "number" }), /formats has Total/);
chartsRefuse("money in no currency", (d) => (panel(d, "wholesale").data.formats.Amount = { kind: "currency" }), /currency/);
chartsRefuse("numbers for one value of a filter that takes several", (d) => (panel(d, "mix").data.per = { city: { Porto: { unit: "k" } } }), /that filter takes several/);
chartsRefuse("a question with a name that nothing has", (d) => (panel(d, "wholesale").ask = "Where is {Customr}?"), /ask has \{Customr\}, which is neither/);
chartsRefuse("a button about something clicked", (d) => (panel(d, "sales").buttons[0].ask = "Why {label}?"), /the button Explain the autumn has \{label\}/);
chartsKeep("a question with a filter in it", (d) => (panel(d, "sales").buttons[0].ask = "How was the autumn in {city}?"));
chartsRefuse("a question about a click on a note", (d) => (panel(d, "about").ask = "Why?"), /a note has none: give it buttons/);
chartsKeep("what there is to say about the data", (d) => (panel(d, "sales").data.state = { status: "partial", text: "Hill is missing since Monday." }));
chartsRefuse("a state that there isn't", (d) => (panel(d, "sales").data.state = { status: "tired" }), /status/);
const listed = (d, first) => { d.datasets.sold = { title: "Sold", source: { kind: "query", source: "postgres", lang: "sql", text: "select * from sold where city = any($city)", rules: { city: { type: "string", items: { enum: ["Porto", "Lisbon"] } } } } }; d.params.city = first; delete d.datasets.sold.source.rules.city.type; };
chartsKeep("a filter of several that a query takes", (d) => listed(d, []));
chartsRefuse("one value to begin with, where a query takes a list", (d) => listed(d, null), /is for a list: \[\] for none/);
chartsRefuse("a list that begins with a value the rule doesn't have", (d) => listed(d, ["Faro"]), /doesn't allow/);

// Draft: a sheet's charts, merged cells, colors and conditional formats.
const budget = (s) => s.tabs[0], hours = (s) => s.tabs[1];
const sheetKeeps = (what, file, edit, names) => keeps(what, "sheet-charts", file, edit, names);
const sheetRefuses = (what, file, edit, why) => refuses(what, "sheet-charts", file, edit, why);
sheetKeeps("a conditional format of another kind", "sheet.json", (s) => budget(s).conditionalFormats.push({ range: "B3:B8", bars: { color: "blue" } }), /kept, unknown: .*Budget: a conditional format on B3:B8 of a kind/);
sheetKeeps("a test a conditional format doesn't have yet", "sheet.json", (s) => budget(s).conditionalFormats.push({ range: "B3:B8", when: { top: 3 }, style: { fill: "green" } }), /kept, unknown: .*with the test "top"/);
sheetKeeps("a new field in a style, a chart and a merged cell", "rows.json", (r) => { r.budget[8].style.bold = true; r.budget[0].merged.month.align = "center"; });
sheetKeeps("every test there is", "sheet.json", (s) => budget(s).conditionalFormats.push({ range: "A3:E", when: [{ "<>": "x", contains: "a", starts: "a", ends: "a", empty: false }, { column: "left", ">=": 1, "<=": { today: -7 } }, { "=": { date: "2027-01-08" }, "<": { column: "left" } }], style: { color: "#112233" } }));
sheetKeeps("a chart of another tab's cells, and one open at the bottom", "sheet.json", (s) => { budget(s).charts[0].series[0].values = "'busy hours'!B3:B8"; hours(s).charts[0] = { id: "all", x: "A3:A", series: [{ values: "B3:B" }], at: "I1:L9" }; });
// A tab whose rows are yet to come: nothing is under its header, or not even that.
const later = (id) => ({ id, name: "Later", columns: [{ id: "day" }, { id: "cups" }], conditionalFormats: [{ range: "B2:B", when: { ">": 9 }, style: { fill: "green" } }], charts: [{ id: "c", x: "A2:A", series: [{ values: "B2:B" }], at: "D1:H12" }] });
sheetKeeps("ranges with no rows in them yet", "sheet.json", (s) => s.tabs.push(later("later")));
sheetKeeps("a tab whose id every object knows", "sheet.json", (s) => s.tabs.push(later("constructor")));
sheetKeeps("a chart of one column, its label in the header row", "sheet.json", (s) => Object.assign(budget(s).charts[0], { x: "B2", series: [{ values: "B3" }, { values: "B4" }] }));
sheetKeeps("a merged cell of a single one", "rows.json", (r) => (r.budget[3].merged = { month: { columns: 1 } }));
sheetKeeps("a range of conditional formats past the last row", "sheet.json", (s) => (budget(s).conditionalFormats[0].range = "C3:C900"));

sheetRefuses("a color that isn't one", "sheet.json", (s) => (budget(s).columns[0].style = { fill: "beige" }), /style\/fill/);
sheetRefuses("a condition with no look", "sheet.json", (s) => delete budget(s).conditionalFormats[0].style, /style/);
sheetRefuses("a scale with one color", "sheet.json", (s) => hours(s).conditionalFormats[0].scale.pop(), /scale/);
sheetRefuses("a scale whose numbers fall", "sheet.json", (s) => (hours(s).conditionalFormats[0].scale = [{ color: "red", at: 9 }, { color: "green", at: 3 }]), /numbers rise/);
sheetRefuses("a conditional format past the last column", "sheet.json", (s) => (budget(s).conditionalFormats[0].range = "C3:F8"), /C3:F8 is past Budget's last column, E/);
sheetRefuses("a conditional format on a column that isn't there", "sheet.json", (s) => (budget(s).conditionalFormats[0].when = { ">": { column: "plan" } }), /looks at the column "plan"/);
sheetRefuses("colors for a column that isn't there", "rows.json", (r) => (r.budget[8].styles = { total: { fill: "red" } }), /row 9: colors for the column "total"/);
sheetRefuses("a merged cell past the last column", "rows.json", (r) => (r.budget[0].merged.month.columns = 6), /merged cell at A1 is past the last column, E/);
sheetRefuses("a merged cell past the last row", "rows.json", (r) => (r.budget[8].merged = { month: { rows: 2 } }), /merged cell at A9 is past the last row, 9/);
sheetRefuses("a merged cell that hides something", "rows.json", (r) => (r.budget[0].cells.actual = "Draft"), /row 1: C1 holds something that the merged cell at A1 hides/);
sheetRefuses("a merged cell that hides a formula with no answer yet", "rows.json", (r) => (r.budget[0].cells.actual = { formula: "=C9", value: null }), /row 1: C1 holds something that the merged cell at A1 hides/);
sheetRefuses("two merged cells that overlap", "rows.json", (r) => (r.hours[1].merged = { day: { columns: 2 } }), /merged cell at A2 overlaps the one at A1/);
sheetRefuses("a chart that covers cells", "sheet.json", (s) => (budget(s).charts[0].at = "E2:H12"), /chart spend lies over E2, which holds something/);
sheetRefuses("a chart that covers part of a merged cell", "sheet.json", (s) => (budget(s).charts[0].at = "E1:H1"), /chart spend lies over part of the merged cell at A1, which holds something/);
sheetRefuses("two charts in one place", "sheet.json", (s) => budget(s).charts.push({ ...budget(s).charts[0], id: "again" }), /chart again lies over the chart spend/);
sheetRefuses("a chart whose labels and values don't match", "sheet.json", (s) => (budget(s).charts[0].series[1].values = "C3:C7"), /has 6 labels in A3:A8 and 5 values in C3:C7/);
sheetRefuses("a chart with a header row among its values", "sheet.json", (s) => { budget(s).charts[0].x = "A2:A8"; budget(s).charts[0].series = [{ values: "B2:B8" }]; }, /takes values from B2:B8, which has the header row 2 in it/);
sheetRefuses("a chart of words", "sheet.json", (s) => (budget(s).charts[0].series[1].values = "E3:E8"), /takes values from E3:E8, which holds no numbers/);
sheetRefuses("a chart of an open range with a header row in it", "sheet.json", (s) => (budget(s).charts[0].series[1].values = "C1:C"), /takes values from C1:C, which has the header row 1 in it/);
sheetRefuses("a chart of a block of cells", "sheet.json", (s) => (budget(s).charts[0].series[1].values = "B3:C8"), /isn't one row or one column/);
sheetRefuses("a chart of a tab that isn't there", "sheet.json", (s) => (budget(s).charts[0].x = "Costs!A3:A8"), /no tab is called Costs/);
sheetRefuses("a chart past the last row", "sheet.json", (s) => (budget(s).charts[0].x = "A3:A12"), /past Budget's last row, 9/);

test("the spec page shows the sheet with charts as examples/ has it", () => {
  const page = readFileSync(join(root, "spec/index.html"), "utf8");
  for (const name of ["sheet.json", "rows.json"])
    assert.ok(page.includes("`" + readFileSync(join(root, "examples/sheet-charts", name), "utf8").trimEnd() + "`"), `${name} differs`);
});

test("the spec page makes tokens.css with the script's own code", () => {
  const page = readFileSync(join(root, "spec/index.html"), "utf8"), script = readFileSync(join(root, "scripts/tokens-css.mjs"), "utf8");
  const code = script.slice(script.indexOf("const isObj ="), script.indexOf("\nif (existsSync(process.argv[1]")).replace(/^export /gm, "").trim();
  assert.ok(code.length > 9000 && page.includes(code), "copy it to the page again, without the word export");
});

test("a hex that isn't what a color's components come to is told of, and the components are the color", () => {
  const { valid, text } = said("design-system", "design.tokens.json", (tokens) => (tokens.color.ink.$value.hex = "#ff0000"));
  assert.ok(!valid && text.includes("color.ink has the hex #ff0000, and components that come to #0f2a2e, which is what's drawn"), text);
  assert.ok(!/tokens\.css .*says/.test(text), text);
});

test("a tokens.css by another hand is compared by what it says", () => {
  const css = readFileSync(join(root, "examples/design-system/tokens.css"), "utf8") + '@font-face { font-family: "Deck"; src: url("fonts/deck.woff2") format("woff2"); font-weight: 700; font-style: normal; font-display: swap; }\n';
  const due = cssSays(css), off = (text) => { const said = cssSays(text); return Object.keys(due).filter((k) => said[k] !== due[k]); };
  assert.equal(due['[data-theme="dark"] --color-deck'], "#0c1a1c");
  const dark = (as) => css.replaceAll('[data-theme="dark"]', as);
  for (const [name, text] of Object.entries({
    "with no spaces": css.replace(/\/\*[^]*?\*\//g, "").replace(/\s*([{};:,])\s*/g, "$1").replace(/;}/g, "}"),
    "its hex in capitals": css.replace(/#[0-9a-f]{6}/g, (hex) => hex.toUpperCase()),
    "a theme without quotes": dark("[data-theme=dark]"),
    "a theme on the page alone": dark(":root[data-theme='dark']"),
    "in a layer": `@layer tokens {\n${css}}`,
    "a font said in another order": css.replace(/font-family: "Deck"; src: (.*?); font-weight: 700; .*? }/, "src: $1; font-weight: bold; font-family: Deck }"),
    "dark where the window is, too": `${css}@media (prefers-color-scheme: dark) { :root { --color-deck: #000 } }`,
  })) assert.deepEqual(off(text), [], name);
  const same = (...ways) => assert.equal(new Set(ways.map((value) => cssSays(`a { b: ${value} }`)["a b"])).size, 1, ways.join(" and "));
  same("#0f2a2e", "rgb(15, 42, 46)", "rgb(15 42 46 / 100%)", "color(srgb 0.05882 0.16471 0.18039)");
  same("hsl(210 50% 40% / 0.5)", "hsla(210deg, 50%, 40%, 50%)");
  same("oklch(0.62 0.1 250)", "oklch(62% .10 250deg)");
  same("0 1px 2px #0003", "0px 1px 2.0px rgb(0 0 0 / 20%)");
  // One that says another thing is told of.
  assert.deepEqual(off(css.replace("--color-buoy: #ffb81c", "--color-buoy: #ffb81d")), [":root --color-buoy"]);
  assert.deepEqual(off(css.replace("fonts/deck.woff2", "fonts/other.woff2")), ["@font-face Deck 700 normal"]);
  // None of these takes longer the more there is to go back over.
  const start = Date.now();
  for (const text of [" ".repeat(1e6), '"\\"'.repeat(3e5) + "\\", "/*".repeat(5e5), "@layer a{".repeat(1e5), `a{b:${"1".repeat(1e6)}x}`, `a{b:c${" ".repeat(1e6)}d}`, "url(".repeat(2e5)]) cssSays(text);
  assert.ok(Date.now() - start < 5000);
});

// Draft: which of a design system's values a doc, a sheet, a whiteboard and a dashboard's grid are drawn in.
for (const [example, at] of [["design-system", ""], ["design-system-doc", "ds/harbor/"]])
  test(`what a design system gives a doc is checked in ${example}`, () => {
    // The tokens changed, and what's made from them made again.
    const given = (edit) => said(example, `${at}design.tokens.json`, (tokens) => edit(tokens.relic, tokens), (dir) => { script("tokens-css.mjs", join(dir, at)); script("agents-md.mjs", dir); });
    const keeps = (edit, why) => { const { valid, text } = given(edit); assert.ok(valid, text); if (why) assert.match(text, why); else assert.doesNotMatch(text, /kept|note/); };
    const refuses = (edit, why) => { const { valid, text } = given(edit); assert.ok(!valid, text); assert.match(text, why); };
    keeps(() => {});
    keeps((relic) => { for (const name of ["ground", "text", "card", "muted", "line", "action", "on-action", "negative"]) delete relic[name]; });
    keeps((relic) => (relic.series = { 1: { $value: "{color.buoy}" }, 2: { $value: "{color.late}" } }));
    keeps((relic) => (relic.glow = { $value: "{color.buoy}" }), /kept, unknown: .*design\.tokens\.json: relic\.glow, which nothing is drawn with/);
    refuses((relic) => (relic.radius = { $value: "{color.buoy}" }), /relic\.radius is a color, where a dimension goes/);
    refuses((relic) => (relic.body = { $value: "{font.board}" }), /relic\.body is a fontFamily, where a typography goes/);
    refuses((relic) => delete relic.text, /relic has ground, card, muted and no text\. A reader takes no color without both/);
    refuses((relic) => (relic.series = { 1: { $value: "{color.buoy}" }, 3: { $value: "{color.late}" } }), /relic\.series\.3 has no 2 before it, so a chart ends there/);
    if (at) keeps((_, tokens) => delete tokens.relic, /note: ds\/harbor has no tokens called relic, so this doc is drawn as one that follows no system/);
    else keeps((_, tokens) => delete tokens.relic);
  });

test("a relic that has no CSS says its theme in relic.json, by a name that the system has", () => {
  const themed = (example, theme) => said(example, "relic.json", (relic) => (relic.design.theme = theme));
  for (const theme of ["light", "dark"]) assert.match(themed("design-system-doc", theme).text, /^✓ [^\n]*\n\nAll 1 packages/);
  assert.match(themed("design-system-dashboard", "dusk").text, /design\.theme is "dusk", and ds\/harbor has light, dark/);
  const page = themed("design-system-page", "dark");
  assert.ok(page.valid, page.text);
  assert.match(page.text, /note: relic\.json's design\.theme is for a doc, a sheet, a whiteboard and a dashboard's grid\. A page, a canvas and a deck say it with data-theme/);
});

test("AGENTS.md says who draws what follows a system", () => {
  const copy = "examples/design-system-doc/ds/harbor", names = ["README.md", "design.tokens.json", "design.resolver.json", "tokens.css"].map((name) => `ds/harbor/${name}`);
  const says = (marker, more = {}, tokens = {}) => {
    const all = { "relic.json": { title: "Sailings", design: { files: "ds/harbor" } }, [marker]: more };
    return agentsMdOf([...Object.keys(all), ...names], (p) => all[p] ?? { ...JSON.parse(readFileSync(join(root, copy, p.slice("ds/harbor/".length)), "utf8")), ...(p.endsWith("tokens.json") && tokens) });
  };
  for (const [marker, it] of [["doc.md", "doc"], ["sheet.json", "sheet"], ["board.json", "whiteboard"], ["dashboard.json", "dashboard"]]) {
    assert.match(says(marker), new RegExp(`The app draws this ${it} in them by itself\\.`));
    assert.doesNotMatch(says(marker), /data-theme|var\(/);
    assert.match(says(marker, {}, { relic: {} }), new RegExp(`doesn't say which of them a ${it} is drawn in`));
  }
  assert.match(says("board.json"), /This whiteboard is in the first, unless `design\.theme` in `relic\.json` names another/);
  // These load the system's file themselves.
  for (const [marker, more] of [["deck.json"], ["canvas.json"], ["index.html"], ["dashboard.json", { layout: "html" }]]) assert.match(says(marker, more), /Load it, and use its names, such as `var\(--[\w-]+\)`.*\n- Themes: light, dark\. `data-theme`/);
});
