// What the validator lets by and what it refuses: the examples, each with one thing changed.
//   npm test

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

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
refuses("a formula with no =", "sheet", "rows.json", (r) => (cellOf(r, "e").e = { formula: "SUM(A1)" }), /rows\.json/);
// A limit nobody enforces is worse than none: these stay as they're written in 1.0.
refuses("a word a filter's rule doesn't have", "dashboard-grid", "dashboard.json", (d) => (d.datasets.errors.source.rules.service.only = "api"), /additional properties/);
refuses("a word a row's rule doesn't have", "page", "relic.json", (r) => (r.capabilities.db.rules[0].until = "noon"), /additional properties/);
