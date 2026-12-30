// What the validator lets by and what it refuses: the examples, each with one thing changed.
//   npm test

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { cssSays } from "./tokens-css.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tmp = mkdtempSync(join(tmpdir(), "open-relics-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
// An example with `file` changed by `edit`, or written as `edit` when that's text: whether it's valid, and what was said.
function said(example, file, edit) {
  const dir = join(tmp, `${example}-${n++}`);
  cpSync(join(root, "examples", example), dir, { recursive: true });
  const at = join(dir, file);
  if (typeof edit === "string") writeFileSync(at, edit);
  else {
    const v = JSON.parse(readFileSync(at, "utf8"));
    edit(v);
    writeFileSync(at, JSON.stringify(v));
  }
  const r = spawnSync(process.execPath, [join(root, "scripts/validate.mjs"), dir], { encoding: "utf8" });
  return { valid: r.status === 0, text: r.stdout + r.stderr };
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
