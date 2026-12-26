// The 3D model draft: what the validator refuses, what a recipe makes, what the stress solver answers.
//   npm test

import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { manifold, specWith, staleParts } from "./model-build.mjs";
import { importModel, read3mf } from "./model-import.mjs";
import { solve } from "./model-stress.mjs";
import { buildPart, measure, num, readStl, valuesOf, vec, write3mf, writeStl } from "./model-viewer/shape.js";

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

for (const [name, dir] of [["phone stand", example], ["bedside table", join(here, "../examples/model-table")]]) {
  const its = () => JSON.parse(readFileSync(join(dir, "model.json"), "utf8"));
  test(`${name}: the meshes are what the recipes make`, async () => assert.deepEqual(await staleParts(dir, its()), []));
  test(`${name}: the parts build at both ends of every slider`, () => {
    const m = its(), now = valuesOf(m);
    for (const p of m.params) for (const v of [p.min, p.max]) for (const part of m.parts) assert.ok(measure(buildPart(part, { ...now, [p.id]: v }, kernel)).volume > 0);
  });
  test(`${name}: the package has the viewer and the kernel as they are`, () => {
    for (const f of ["viewer.js", "viewer.css", "shape.js"]) assert.ok(readFileSync(join(dir, "viewer", f), "utf8") === readFileSync(join(here, "model-viewer", f), "utf8"), `viewer/${f}: node scripts/model-build.mjs ${relative(join(here, ".."), dir)} --viewer copies it again`);
    for (const f of ["manifold.js", "manifold.wasm", "LICENSE"]) assert.ok(readFileSync(join(dir, "_web/cdn.jsdelivr.net/npm/manifold-3d@4.0.0", f)).equals(readFileSync(join(here, "../node_modules/manifold-3d", f))), f);
  });
}
test("bedside table: nothing runs into anything at any size, but screws into wood", () => {
  const m = JSON.parse(readFileSync(join(here, "../examples/model-table/model.json"), "utf8")), now = valuesOf(m), [drawer] = m.joints, sizes = m.params.flatMap((p) => [{ [p.id]: p.min }, { [p.id]: p.max }]);
  for (const size of [{}, ...sizes, ...[["min"], ["max"]].map(([end]) => Object.fromEntries(m.params.map((p) => [p.id, p[end]])))]) for (const open of [drawer.min, drawer.max]) {
    const v = { ...now, ...size }, solid = Object.fromEntries(m.parts.map((p) => { const mesh = buildPart(p, v, kernel); return [p.id, new kernel.Manifold(new kernel.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.triangles }))]; }));
    const put = m.places.filter((p) => !p.part.startsWith("screw")).map((p) => { const s = solid[p.part].rotate(vec(p.turn, v)).translate(vec(p.at, v)); const there = drawer.moves.includes(p.id) ? s.translate(drawer.axis.map((x) => x * open)) : s; return [p.id, there, there.boundingBox()]; });
    put.forEach(([a, one, p], i) => put.slice(i + 1).forEach(([b, two, q]) => { if ([0, 1, 2].some((k) => p.min[k] >= q.max[k] - 0.001 || q.min[k] >= p.max[k] - 0.001)) return; const both = one.intersect(two).volume(); assert.ok(both < 0.5, `${a} and ${b} share ${both.toFixed(1)} mm³ with ${JSON.stringify(size)}, open ${open}`); }));
    assert.ok(Math.abs(Math.min(...put.map(([, , box]) => box.min[2]))) < 0.01, "stands on the floor");
  }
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

// 3MF files as other programs write them: packed, with units, turns and objects made of objects.
const packed = (files) => {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = deflateRawSync(text), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); list.push(c, n); at += 30 + n.length + d.length;
  }
  const end = Buffer.alloc(22), dir = Buffer.concat(list);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
};
const moved = (m, turn, at) => ({ triangles: m.triangles, positions: m.positions.map((_, i) => { const v = i - (i % 3); return turn[i % 3].reduce((s, x, c) => s + x * m.positions[v + c], at[i % 3]); }) });
const xml = (m) => `<mesh><vertices>${Array.from({ length: m.positions.length / 3 }, (_, i) => `<vertex x="${m.positions[i * 3]}" y="${m.positions[i * 3 + 1]}" z="${m.positions[i * 3 + 2]}"/>`).join("")}</vertices><triangles>${Array.from({ length: m.triangles.length / 3 }, (_, i) => `<triangle v1="${m.triangles[i * 3]}" v2="${m.triangles[i * 3 + 1]}" v3="${m.triangles[i * 3 + 2]}"/>`).join("")}</triangles></mesh>`;
const bed = (resources, build, unit = "millimeter") => read3mf(packed({ "3D/3dmodel.model": `<?xml version="1.0"?><!-- <object id="9"/> --><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${resources}</resources><build>${build}</build></model>` }));
const made = (recipe) => buildPart({ recipe }, {}, kernel), I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
// A wedge with a hole: no turn makes it look the same.
const wedge = made([{ flat: { poly: [[0, 0], [30, 0], [0, 12]] }, tall: 8 }, { do: "cut", flat: { circle: 4, at: [6, 4] }, tall: 8 }]), plate = made([{ flat: { rect: [60, 40] }, tall: 3 }]);

test("3MF in: colors, units, turns, objects of objects, what holds a print up", () => {
  const [a, b, ...none] = bed(`<basematerials id="1"><base name="x" displaycolor="#FF8000FF"/></basematerials>
    <object id="2" type="model" name="Cog &amp; pin" pid="1" pindex="0"><metadatagroup><metadata name="cura:wall_line_count">3</metadata></metadatagroup>${xml(wedge)}</object>
    <object id="3" type="support">${xml(plate)}</object>
    <object id="4" type="model"><components><component objectid="2" transform="0 1 0 -1 0 0 0 0 1 5 0 0"/><component objectid="2" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/><component objectid="3"/></components></object>`, '<item objectid="4" transform="1 0 0 0 1 0 0 0 1 0 0 2"/>', "centimeter");
  assert.equal(none.length, 0);
  assert.deepEqual([a.name, a.color, a.print.walls, a.item === b.item], ["Cog & pin", "#ff8000", "3", true]);
  assert.deepEqual([measure(a.mesh).min, measure(a.mesh).max].map((v) => v.map(Math.round)), [[-70, 0, 20], [50, 300, 100]]);
  near(measure(b.mesh).volume, measure(wedge).volume * 1000, 1e-4); // a mirror image still faces out
  assert.throws(() => read3mf(Buffer.from("hello, this is no ZIP file")), /not a 3MF/);
  assert.throws(() => bed(`<object id="2">${xml(wedge)}</object>`, '<item objectid="7"/>'), /names the object 7/);
  assert.throws(() => bed('<object id="2"><components><component objectid="2"/></components></object>', '<item objectid="2"/>'), /without end/);
  assert.throws(() => bed('<object id="2"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object>', '<item objectid="2"/>'), /a triangle with no corner/);
});
test("3MF in: this viewer's own files", () => {
  const [a, b] = read3mf(write3mf("A & B", [{ name: "Base <1>", color: "#2c6e75", mesh: wedge, count: 2 }]));
  assert.deepEqual([a.name, a.color, b.name], ["Base <1>", "#2c6e75", "Base <1>"]);
  near(measure(b.mesh).min[0], 35);
});
test("copies become one part, and the whole design's STL gives each a place", () => {
  // As 3D Builds writes them: every copy a mesh of its own, where that copy lies.
  const r = Math.SQRT1_2, spun = [[r, -r, 0], [r, r, 0], [0, 0, 1]], up = [[0, 0, 1], [1, 0, 0], [0, 1, 0]], pin = made([{ flat: { circle: 5 }, tall: 20 }]);
  const beds = [
    { items: bed(`<object id="1" name="Wedge">${xml(wedge)}</object><object id="2" name="Wedge">${xml(moved(wedge, spun, [90, 10, 0]))}</object>`, '<item objectid="1"/><item objectid="2"/>'), material: "pla" },
    { items: bed(`<object id="1" name="Plate">${xml(plate)}</object>`, '<item objectid="1"/>'), material: "petg" },
  ];
  const flat = importModel({ title: "Lying", beds });
  assert.deepEqual(flat.model.parts.map((p) => [p.id, p.material]), [["wedge", "pla"], ["plate", "petg"]]);
  assert.deepEqual(flat.model.places.map((p) => [p.id, p.part, p.turn?.[2]]), [["wedge-1", "wedge", undefined], ["wedge-2", "wedge", 45], ["plate", "plate", undefined]]);
  const bodies = [plate, moved(wedge, up, [1, 2, 3]), moved(pin, I, [20, 0, 3]), moved(wedge, spun, [-4, 0, 3]), moved(pin, up, [0, 9, 9])];
  const join = (list) => readStl(writeStl(list.reduce((a, m) => ({ positions: [...a.positions, ...m.positions], triangles: [...a.triangles, ...[...m.triangles].map((v) => v + a.positions.length / 3)] }), { positions: [], triangles: [] })));
  const { model, meshes, notes } = importModel({ title: "Together", beds, whole: join(bodies) });
  assert.deepEqual(model.parts.map((p) => p.name), ["Wedge", "Plate", "Unnamed 1"]);
  assert.equal(model.places.length, 5);
  assert.match(notes.join(" "), /Only in the STL file.*Unnamed 1/);
  // Each part, placed as model.json says, is where the design has a body.
  const cos = (d) => Math.cos((d * Math.PI) / 180), sin = (d) => Math.sin((d * Math.PI) / 180);
  const boxes = bodies.map((m) => measure(m)), left = new Set(boxes);
  for (const p of model.places) {
    const [a, b, c] = p.turn || [0, 0, 0], turn = [[cos(b) * cos(c), sin(a) * sin(b) * cos(c) - cos(a) * sin(c), cos(a) * sin(b) * cos(c) + sin(a) * sin(c)], [cos(b) * sin(c), sin(a) * sin(b) * sin(c) + cos(a) * cos(c), cos(a) * sin(b) * sin(c) - sin(a) * cos(c)], [-sin(b), sin(a) * cos(b), cos(a) * cos(b)]];
    const is = measure(moved(meshes[`parts/${p.part}.stl`], turn, p.at)), found = [...left].find((x) => [...is.min, ...is.max, ...is.center].every((v, i) => Math.abs(v - [...x.min, ...x.max, ...x.center][i]) < 0.02));
    assert.ok(found, `${p.id} is where nothing is`);
    left.delete(found);
  }
  assert.throws(() => importModel({ title: "Other", beds, whole: join([plate, pin]) }), /Wedge isn't in the STL file/);
});

test("the solver answers a beam within 6% of the textbook", () => {
  const beam = buildPart({ recipe: [{ flat: { rect: [100, 10], at: [50, 0] }, tall: 10 }] }, {}, kernel);
  const got = solve(beam, { hold: [{ at: [0, 0, 5], reach: [0.01, 5, 5] }], push: [{ at: [100, 0, 5], reach: [0.01, 5, 5], force: [0, 0, -10] }], stiffness: 2000, size: 1.67 });
  near(got.moves, 2.03, 0.06); // FL³ / 3EI, and the shear
  near(got.sample([50, 0, 9.99]), 3, 0.06); // 6FL / bh², halfway along
  const rests = solve(beam, { hold: [{ at: [0, 0, 0], reach: [0.01, 5, 0.01] }, { at: [100, 0, 0], reach: [0.01, 5, 0.01], only: "z" }], push: [{ at: [50, 0, 10], reach: [1, 5, 0.01], force: [0, 0, -10] }], stiffness: 2000, size: 1.67 });
  near(rests.moves, 0.129, 0.06); // On two ends, one free to slide: FL³ / 48EI, and the shear
  assert.throws(() => solve(beam, { hold: [{ at: [0, 0, 50], reach: [1, 1, 1] }], push: [], stiffness: 2000, size: 5 }), /where the test holds/);
});

test("the spec page has the viewer and the examples as they are", async () => {
  const html = readFileSync(join(here, "../spec/index.html"), "utf8");
  assert.ok((await specWith(html)) === html, "node scripts/model-build.mjs --spec writes them again");
});
