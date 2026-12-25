// The 3D model draft: what the validator refuses, what a recipe makes, what the stress solver answers.
//   npm test

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { manifold, specWith, staleParts } from "./model-build.mjs";
import { solve } from "./model-stress.mjs";
import { buildPart, measure, num, readStl, valuesOf, write3mf, writeStl } from "./model-viewer/shape.js";

const here = dirname(fileURLToPath(import.meta.url)), example = join(here, "../examples/model"), tmp = mkdtempSync(join(tmpdir(), "open-relics-model-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const model = () => JSON.parse(readFileSync(join(example, "model.json"), "utf8"));
const kernel = await manifold();
const near = (a, b, part = 0.005) => assert.ok(Math.abs(a - b) <= Math.abs(b) * part + 1e-9, `${a} is not ${b}`);

let n = 0;
const said = (edit) => {
  const dir = join(tmp, `m${n++}`);
  cpSync(example, dir, { recursive: true });
  const m = model();
  edit(m, dir);
  writeFileSync(join(dir, "model.json"), JSON.stringify(m));
  const r = spawnSync(process.execPath, [join(here, "validate.mjs"), dir], { encoding: "utf8" });
  return { valid: r.status === 0, text: r.stdout + r.stderr };
};
for (const [what, edit, why] of [
  ["a mesh that isn't there", (m, d) => rmSync(join(d, "parts/arm.stl")), /names parts\/arm\.stl, which isn't in the package/],
  ["a mesh that isn't an STL file", (m, d) => writeFileSync(join(d, "parts/arm.stl"), "hello"), /parts\/arm\.stl isn't an STL file/],
  ["a formula over a param there isn't", (m) => (m.parts[0].recipe[0].tall = "deep * 2"), /base's recipe: "deep \* 2" uses deep, which is no param/],
  ["a formula that breaks at a slider's end", (m) => (m.parts[1].recipe[1].tall = "wall - 4"), /arm's recipe: Back is 0 mm tall/],
  ["code in a formula", (m) => (m.places[0].at[0] = "fetch('x')"), /the place base: .*a formula can't use/],
  ["a param named like a function", (m) => (m.params[0].id = "sin"), /params\/0\/id/],
  ["a param outside its range", (m) => (m.params[0].value = 300), /the param width is 300, outside 60 to 100/],
  ["a place for a part there isn't", (m) => (m.places[0].part = "lid"), /for the part lid/],
  ["two places with one id", (m) => (m.places[1].id = "base"), /two places have the id base/],
  ["a joint that moves nothing there is", (m) => (m.joints[0].moves = ["lid"]), /moves lid/],
  ["a part of no material", (m) => (m.parts[0].material = "oak"), /base's material is oak/],
  ["a test with no name on who worked it out", (m) => delete m.tests[0].by, /tests\/0 must have required property 'by'/],
  ["colors for another mesh", (m) => (m.tests[0].field.mesh = "parts/arm.stl"), /press\.f32 has \d+ bytes: parts\/arm\.stl's 816 triangles take 3264/],
  ["a place no step fills", (m) => m.build.steps[1].places.pop(), /no step fills foot-4/],
  ["a tab with no file", (m) => (m.tabs[0].file = "tabs/none.html"), /names tabs\/none\.html/],
  ["a part with a recipe and a source", (m) => (m.parts[0].source = { language: "openscad", file: "base.scad" }), /parts\/0 must NOT be valid/],
]) test(`refuses ${what}`, () => { const r = said(edit); assert.ok(!r.valid, r.text); assert.match(r.text, why); });
for (const [what, edit, names] of [
  ["a recipe step of another kind", (m) => m.parts[0].recipe.push({ do: "engrave", text: "A" }), /a "engrave" step in base's recipe/],
  ["a part with only a mesh", (m) => delete m.parts[0].recipe],
  ["a part in another tool's language", (m, d) => { delete m.parts[0].recipe; m.parts[0].source = { language: "openscad", file: "base.scad" }; writeFileSync(join(d, "base.scad"), "cube(10);"); }],
  ["a new field", (m) => (m.parts[0].finish = "matte")],
]) test(`keeps ${what}`, () => { const r = said(edit); assert.ok(r.valid, r.text); if (names) assert.match(r.text, names); });

test("formulas", () => {
  const v = { a: 4, b: 10 };
  for (const [f, is] of [[3, 3], ["a + b * 2", 24], ["(a + b) * 2", 28], ["-a - -b", 6], ["b / a / 5", 0.5], ["max(a, b, 3) - min(a, b)", 6], ["sin(30) * 2", 1], ["cos(60)", 0.5], ["round(2.6) + floor(.9)", 3]]) near(num(f, v), is, 1e-9);
  for (const f of ["2;3", "c", "constructor", "toString(1)", "1/0", "(2", "a b", "", "a.b", "a[0]", null, NaN]) assert.throws(() => num(f, v), undefined, String(f));
});

const volume = (recipe, values = {}) => measure(buildPart({ recipe }, values, kernel));
test("recipe steps make the solids they say", () => {
  const box = { flat: { rect: [10, 20] }, tall: 5 };
  near(volume([box]).volume, 1000);
  near(volume([{ ...box, center: true }]).min[2], -2.5);
  near(volume([box, { do: "cut", flat: { circle: 4 }, tall: 5 }]).volume, 1000 - Math.PI * 20, 0.002);
  near(volume([box, { do: "keep", flat: { rect: [4, 4] }, tall: 9 }]).volume, 80);
  near(volume([{ ...box, top: 0 }]).volume, 1000 / 3);
  near(volume([{ flat: { slot: [[0, 0], [10, 0]], wide: 4 }, tall: 1 }]).volume, 40 + Math.PI * 4, 0.01);
  near(volume([{ flat: { rect: [10, 10], round: 2 }, tall: 1 }]).volume, 100 - (4 - Math.PI) * 4, 0.01);
  near(volume([{ flat: { circle: 10, minus: { circle: 6 } }, tall: 1 }]).volume, Math.PI * 16, 0.015);
  near(volume([{ flat: { rect: [2, 4], at: [10, 0] }, turn: 360 }]).volume, 2 * Math.PI * 10 * 8, 0.01);
  near(volume([{ flat: { rect: [2, 4], at: [10, 0] }, turn: 90 }]).volume, (2 * Math.PI * 10 * 8) / 4, 0.01);
  near(volume([{ ball: 10 }]).volume, (Math.PI * 1000) / 6, 0.02);
  near(volume([{ flat: { rect: [2, 2], at: [5, 5] }, tall: 1, mirror: "xy" }]).volume, 16);
  near(volume([{ flat: { rect: [2, 2] }, tall: 1, repeat: { count: 5, by: [3, 0, 0] } }]).volume, 20);
  near(volume([{ flat: { rect: [2, 2], at: [8, 0] }, tall: 1, repeat: { count: 6, about: "z" } }]).volume, 24);
  near(volume([box, { if: "lid", flat: { rect: [10, 20] }, tall: 5, at: [0, 0, 5] }], { lid: 0 }).volume, 1000);
  near(volume([box, { if: "lid", flat: { rect: [10, 20] }, tall: 5, at: [0, 0, 5] }], { lid: 1 }).volume, 2000);
});
test("planes: yz pulls along x, xz along -y", () => {
  const on = (p) => volume([{ on: p, flat: { rect: [2, 4], at: [10, 20] }, tall: 6 }]);
  assert.deepEqual([on("yz").min, on("yz").max].map((v) => v.map((x) => Math.round(x))), [[0, 9, 18], [6, 11, 22]]);
  assert.deepEqual([on("xz").min, on("xz").max].map((v) => v.map((x) => Math.round(x) + 0)), [[9, -6, 18], [11, 0, 22]]);
});

test("the example's meshes are what its recipes make", async () => assert.deepEqual(await staleParts(example, model()), []));
test("the example's parts build at both ends of every slider", () => {
  const m = model(), now = valuesOf(m);
  for (const p of m.params) for (const v of [p.min, p.max]) for (const part of m.parts) assert.ok(measure(buildPart(part, { ...now, [p.id]: v }, kernel)).volume > 0);
});
test("the example carries the viewer and the kernel as they are", () => {
  for (const f of ["viewer.js", "viewer.css", "shape.js"]) assert.equal(readFileSync(join(example, "viewer", f), "utf8"), readFileSync(join(here, "model-viewer", f), "utf8"), `viewer/${f}: node scripts/model-build.mjs examples/model --viewer copies it again`);
  for (const f of ["manifold.js", "manifold.wasm", "LICENSE"]) assert.ok(readFileSync(join(example, "_web/cdn.jsdelivr.net/npm/manifold-3d@4.0.0", f)).equals(readFileSync(join(here, "../node_modules/manifold-3d", f))), f);
});

test("an STL file comes back the same", () => {
  const mesh = buildPart(model().parts[1], valuesOf(model()), kernel), again = readStl(writeStl(mesh));
  near(measure(again).volume, measure(mesh).volume, 1e-5);
  const edges = new Map(), t = again.triangles;
  for (let i = 0; i < t.length; i += 3) for (let k = 0; k < 3; k++) { const [a, b] = [t[i + k], t[i + ((k + 1) % 3)]], key = `${Math.min(a, b)},${Math.max(a, b)}`; edges.set(key, (edges.get(key) || 0) + (a < b ? 1 : -1)); }
  assert.ok([...edges.values()].every((x) => x === 0), "closed, with every triangle facing out");
  assert.throws(() => readStl(new TextEncoder().encode("solid nothing").buffer), /not an STL/);
});
test("a 3MF file is a sound ZIP of sound XML", () => {
  const mesh = buildPart(model().parts[0], valuesOf(model()), kernel), file = join(tmp, "a.3mf");
  writeFileSync(file, new Uint8Array(write3mf("A & B", [{ name: "Base <1>", color: "#2c6e75", mesh, count: 2 }])));
  const r = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
  if (!r.error) assert.equal(r.status, 0, r.stdout + r.stderr);
  const xml = readFileSync(file, "latin1");
  assert.match(xml, /Base &(#60|lt);1&(#62|gt);/);
  assert.equal(xml.match(/<triangle /g).length, mesh.triangles.length / 3);
});

test("the solver answers a beam within 6% of the textbook", () => {
  const beam = buildPart({ recipe: [{ flat: { rect: [100, 10], at: [50, 0] }, tall: 10 }] }, {}, kernel);
  const got = solve(beam, { hold: [{ at: [0, 0, 5], reach: [0.01, 5, 5] }], push: [{ at: [100, 0, 5], reach: [0.01, 5, 5], force: [0, 0, -10] }], stiffness: 2000, size: 1.67 });
  near(got.moves, 2.03, 0.06); // FL³ / 3EI, and the shear
  near(got.sample([50, 0, 9.99]), 3, 0.06); // 6FL / bh², halfway along
  assert.throws(() => solve(beam, { hold: [{ at: [0, 0, 50], reach: [1, 1, 1] }], push: [], stiffness: 2000, size: 5 }), /where the test holds/);
});

test("the spec page has the viewer and the example as they are", () => {
  const html = readFileSync(join(here, "../spec/index.html"), "utf8");
  assert.ok(specWith(html) === html, "node scripts/model-build.mjs --spec writes them again");
});
