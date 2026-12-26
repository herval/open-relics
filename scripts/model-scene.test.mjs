// A 3D model's scene (a draft): what the validator refuses, what comes in from a .glb and from a three.js page, what's drawn.
//   npm test

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bundle } from "./model-build.mjs";
import { keysOf, staged } from "./model-import-clips.mjs";
import { bright, importScene, writeHdr } from "./model-import-scene.mjs";
import { factsOf, once, pictureOf, readGlb, viewOf, writeGlb } from "./model-viewer/glb.js";

const here = dirname(fileURLToPath(import.meta.url)), example = join(here, "../examples/model-room"), tmp = mkdtempSync(join(tmpdir(), "open-relics-scene-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const check = (dir) => { const r = spawnSync(process.execPath, [join(here, "validate.mjs"), dir], { encoding: "utf8" }); return { valid: r.status === 0, text: r.stdout + r.stderr }; };

let n = 0;
/** The example with its scene, a file of its own or the .glb's JSON changed, and what the validator says. */
const said = (edit) => {
  const dir = join(tmp, `s${n++}`);
  cpSync(example, dir, { recursive: true });
  const m = JSON.parse(readFileSync(join(dir, "model.json"), "utf8"));
  edit(m.scene, dir, (change) => { const g = readGlb(readFileSync(join(dir, "scene.glb"))); change(g.json); writeFileSync(join(dir, "scene.glb"), writeGlb(g.json, g.bin)); }, m);
  writeFileSync(join(dir, "model.json"), JSON.stringify(m));
  return check(dir);
};
const png = (w, h) => { const b = Buffer.alloc(33); b.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]); b.writeUInt32BE(13, 8); b.write("IHDR", 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };

for (const [what, edit, why] of [
  ["a .glb that isn't there", (s, d) => rmSync(join(d, "scene.glb")), /names scene\.glb, which isn't in the package/],
  ["a file that isn't a .glb", (s, d) => writeFileSync(join(d, "scene.glb"), "a file of plain words, and nothing else"), /scene\.glb: not a \.glb file/],
  ["a .glb cut short", (s, d) => writeFileSync(join(d, "scene.glb"), readFileSync(join(d, "scene.glb")).subarray(0, 90000)), /ends early/],
  ["a .glb with its pictures beside it", (s, d, glb) => glb((j) => (j.images[0] = { uri: "https://example.com/oak.png" })), /loads https:\/\/example\.com\/oak\.png/],
  ["an extension not every reader has", (s, d, glb) => glb((j) => (j.extensionsRequired = ["KHR_draco_mesh_compression"])), /needs KHR_draco_mesh_compression/],
  ["too many triangles", (s, d, glb) => glb((j) => (j.accessors[j.meshes[0].primitives[0].indices].count = 9e7)), /draws \d+ triangles: 5,000,000 at most/],
  ["a picture inside that's no picture", (s, d, glb) => glb((j) => (j.bufferViews[j.images[0].bufferView].byteOffset += 1)), /picture .* isn't a PNG/],
  ["a material the file doesn't have", (s) => (s.materials = { Teak: { color: "#885522" } }), /the scene changes the material Teak, which scene\.glb doesn't have/],
  ["a texture that isn't there", (s, d) => rmSync(join(d, "textures/walnut.webp")), /names textures\/walnut\.webp/],
  ["a texture that's no picture", (s, d) => writeFileSync(join(d, "textures/walnut.webp"), "walnut"), /textures\/walnut\.webp isn't a PNG/],
  ["a texture too large", (s, d) => writeFileSync(join(d, "textures/walnut.webp"), png(8192, 8192)), /8192 × 8192: 4,096 a side at most/],
  ["surroundings of another shape", (s, d) => writeFileSync(join(d, "light/around.hdr"), png(512, 512)), /512 × 512: the surroundings are twice as wide as high/],
  ["a color that's a name", (s) => (s.background = "beige"), /background/],
  ["a light of no kind", (s) => s.lights.push({ id: "x", at: [0, 1, 0] }), /lights\/3/],
  ["a light the file doesn't have", (s) => (s.lights[0].node = "Moon"), /the light sun is the light Moon/],
  ["a name two lights share", (s, d, glb) => glb((j) => j.nodes.filter((x) => x.extensions?.KHR_lights_punctual).forEach((x) => (x.name = "Sun"))), /Sun, which 2 things in scene\.glb are called/],
  ["two looks with one id", (s) => (s.looks[1].id = "day"), /two looks have the id day/],
  ["a look for a light there isn't", (s) => (s.looks[1].lights.candle = { strength: 1 }), /the look evening changes the light candle/],
  ["a view from no camera", (s) => (s.views[0] = { id: "room", title: "Room", camera: "Drone" }), /from the camera Drone/],
  ["a view of a look there isn't", (s) => (s.views[0].look = "noon"), /goes with the look noon/],
  ["a view outside orbit", (s) => (s.views[0].from = [0, 1, -3]), /the view room is outside orbit/],
  ["an animation the file doesn't have", (s) => (s.play[0].clip = "Door"), /play has the animation Door/],
  ["a note on nothing", (s) => (s.notes[2].on = "Shelf"), /the note knob is on Shelf/],
  ["a path out of the package", (s) => (s.file = "../scene.glb"), /file/],
]) test(`refuses ${what}`, () => { const r = said(edit); assert.ok(!r.valid, r.text); assert.match(r.text, why); });
for (const [what, edit, names] of [
  ["an extension with a fallback", (s, d, glb) => glb((j) => j.extensionsUsed.push("KHR_materials_subsurface")), /KHR_materials_subsurface, with the file's own fallback/],
  ["a new field", (s) => (s.sound = "rain.mp3")],
  ["a scene of no more than a file", (s) => { for (const k of Object.keys(s)) if (k !== "file") delete s[k]; }],
  ["surroundings in three colors, fog and an area light", (s) => { s.environment = { top: "#ffffff", side: "#cccccc", bottom: "#444444" }; s.fog = { color: "#ccddee", density: 0.1 }; s.lights.push({ id: "panel", kind: "area", at: [0, 2, 1], to: [0, 0, 1], size: [1, 0.5], strength: 40 }); }],
]) test(`keeps ${what}`, () => { const r = said(edit); assert.ok(r.valid, r.text); if (names) assert.match(r.text, names); });

test("a .glb read, written and read again is the same", () => {
  const a = readGlb(readFileSync(join(example, "scene.glb"))), b = readGlb(writeGlb(a.json, a.bin));
  assert.deepEqual(b.json, a.json);
  assert.ok(Buffer.from(b.bin.subarray(0, a.bin.length)).equals(Buffer.from(a.bin)));
  assert.equal(readGlb(writeGlb({ asset: { version: "2.0", generator: "é" } })).json.asset.generator, "é");
});

test("a picture written twice is kept once", () => {
  const one = png(4, 4), other = png(8, 8), bin = Buffer.concat([one, Buffer.alloc(3), one, Buffer.alloc(3), other]);
  const glb = { json: { asset: { version: "2.0" }, buffers: [{ byteLength: bin.length }], bufferViews: [0, 36, 72].map((byteOffset) => ({ buffer: 0, byteOffset, byteLength: 33 })), images: [0, 1, 2].map((bufferView) => ({ bufferView, mimeType: "image/png" })), textures: [{ source: 0 }, { source: 1 }, { extensions: { EXT_texture_webp: { source: 2 } } }] }, bin };
  const small = once(glb);
  assert.equal(small.json.images.length, 2);
  assert.deepEqual(small.json.textures.map((t) => t.source ?? t.extensions.EXT_texture_webp.source), [0, 0, 1]);
  assert.deepEqual(small.json.images.map((x) => pictureOf(viewOf(small, x.bufferView)).width), [4, 8]);
  assert.equal(once(small), small);
});

test("light brighter than white, as a color and how many times", () => {
  assert.deepEqual(bright([4, 2, 0]), { color: "#ffbc00", strength: 4 });
  assert.deepEqual(bright([0.2140, 0.2140, 0.2140]), { color: "#7f7f7f", strength: 1 });
});

test("an .hdr comes back as the numbers that went in", async () => {
  const W = 64, H = 32, rgb = Float32Array.from({ length: W * H * 3 }, (_, i) => (i % 7 === 0 ? 0 : i % 100 < 60 ? 0.5 : (i % 31) * 900)), hdr = writeHdr(W, H, rgb);
  assert.deepEqual(pictureOf(hdr), { type: "image/vnd.radiance", width: W, height: H });
  const { HDRLoader } = await import("three/examples/jsm/loaders/HDRLoader.js"), back = new HDRLoader().setDataType((await import("three")).FloatType).parse(new Uint8Array(hdr).buffer);
  for (let p = 0; p < W * H; p++) { const top = Math.max(rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]); for (let c = 0; c < 3; c++) assert.ok(Math.abs(back.data[p * 4 + c] - rgb[p * 3 + c]) <= top / 100, `${back.data[p * 4 + c]} is not ${rgb[p * 3 + c]}`); }
});

test("a .glb comes in: its cameras are views, its clips play, names are its own", async () => {
  const from = join(tmp, "thing.glb"), dir = join(tmp, "thing"), g = readGlb(readFileSync(join(example, "scene.glb"))), camera = g.json.cameras?.length ?? 0;
  g.json.cameras = [...(g.json.cameras || []), { type: "perspective", perspective: { yfov: 0.6, znear: 0.1 } }];
  for (const x of [0, 1]) { g.json.nodes.push({ name: "Front", camera, translation: [x, 1, 3] }); g.json.scenes[0].nodes.push(g.json.nodes.length - 1); }
  g.json.animations.push(structuredClone(g.json.animations[0]));
  g.json.extensions.KHR_materials_variants = { variants: [{ name: "Sand" }] }; g.json.extensionsUsed.push("KHR_materials_variants");
  writeFileSync(from, writeGlb(g.json, g.bin));
  const { scene } = await importScene(dir, from, { title: "Thing" });
  assert.deepEqual(scene.views.filter((v) => /Front/.test(v.camera)).map((v) => v.camera), ["Front", "Front 2"]);
  assert.deepEqual(scene.play, [{ clip: "Drawer", start: true }, { clip: "Drawer 2" }]);
  assert.deepEqual(scene.variants, [{ id: "sand-1", title: "Sand", variant: "Sand" }]);
  assert.ok(existsSync(join(dir, "viewer/three.js")));
  const r = check(dir); assert.ok(r.valid, r.text);
  await assert.rejects(importScene(dir, from), /has a scene already/);
  await assert.rejects(importScene(join(tmp, "fbx"), join(tmp, "thing.fbx")), /A \.glb, a \.blend or an \.html page/);
});

test("lights Blender wrote in lumens are as bright as Blender shows them", async () => {
  const from = join(tmp, "lamp.glb"), at = (I) => ({ asset: { version: "2.0", generator: "Khronos glTF Blender I/O v5.0.21" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: "Lamp", extensions: { KHR_lights_punctual: { light: 0 } } }], extensionsUsed: ["KHR_lights_punctual"], extensions: { KHR_lights_punctual: { lights: [{ type: "point", intensity: I }] } } });
  for (const [I, is] of [[54351.4, 79.58], [79.58, 79.58]]) {
    writeFileSync(from, writeGlb(at(I)));
    const { facts } = await importScene(join(tmp, `lamp-${I}`), from);
    assert.ok(Math.abs(facts.lights[0].intensity - is) < 0.01, `${facts.lights[0].intensity}`);
  }
});

/** A .glb of nodes and clips, its numbers one after another. */
const moving = (nodes, clips, more = {}) => {
  const parts = [], accessors = [], bufferViews = []; let at = 0;
  const put = (list, type) => { const b = new Uint8Array(new Float32Array(list).buffer), d = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type]; accessors.push({ bufferView: bufferViews.length, componentType: 5126, count: list.length / d, type, ...(type === "SCALAR" ? { min: [Math.min(...list)], max: [Math.max(...list)] } : {}) }); bufferViews.push({ buffer: 0, byteOffset: at, byteLength: b.length }); parts.push(b); at += b.length; return accessors.length - 1; };
  const animations = clips.map(([name, ...tracks]) => ({ name, samplers: tracks.map((t) => ({ input: put(t.times, "SCALAR"), output: put(t.values, t.path === "rotation" ? "VEC4" : "VEC3"), interpolation: "LINEAR" })), channels: tracks.map((t, i) => ({ sampler: i, target: { node: t.node, path: t.path } })) }));
  return { json: { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], meshes: [{ primitives: [{ attributes: { POSITION: put([0, 0, 0, 1, 0, 0, 0, 1, 0], "VEC3") } }] }], nodes, animations, accessors, bufferViews, buffers: [{ byteLength: at }], ...more }, bin: Uint8Array.from(Buffer.concat(parts)) };
};
const numbers = ({ json, bin }, i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], n = a.count * { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type], from = (v.byteOffset || 0) + (a.byteOffset || 0); return [...new Float32Array(Uint8Array.from(bin.subarray(from, from + n * 4)).buffer)].map((x) => +x.toFixed(4)); };
const track = (glb, node, path) => { const a = glb.json.animations[0], c = a.channels.find((x) => glb.json.nodes[x.target.node].name === node && x.target.path === path), s = c && a.samplers[c.sampler]; return s && { times: numbers(glb, s.input), values: numbers(glb, s.output), how: s.interpolation }; };

test("a clip keeps the keys that say something, and no other", () => {
  const times = [...Array(61).keys()].map((i) => i / 30), up = times.map((t) => (t < 1 ? t : 2 - t));
  assert.deepEqual(keysOf(times, up, 1, false, 1e-6).map((i) => times[i]), [0, 1, 2]);
  assert.deepEqual(keysOf(times, times.map(() => 3), 1, false, 1e-6), [0]);
  const turn = times.flatMap((t) => [0, Math.sin(t / 2), 0, Math.cos(t / 2)]);
  assert.deepEqual(keysOf(times, turn, 4, true, 1e-4), [0, 60]);
  assert.deepEqual(keysOf(times, turn.map((x, i) => (i >= 120 ? -x : x)), 4, true, 1e-4), [0, 60], "the same turn, said the other way round");
});

test("what comes and goes in a film is on stage in its own seconds", () => {
  const times = [1, 1.5, 2, 3], glb = moving([{ name: "Room", children: [1, 2] }, { name: "Box", mesh: 0, scale: [2, 2, 2] }, { name: "Ball", mesh: 0 }], [["Scene", { node: 2, path: "translation", times, values: times.flatMap((t) => [t - 1, 0, 0]) }]]);
  const out = staged(glb, { shown: { Box: [[0, 0.5], [1, null]], Ball: [[0.5, null]] }, start: 1, end: 2, now: 0 });
  assert.equal(out.json.animations[0].name, "Timeline"); assert.deepEqual(out.left, []);
  assert.deepEqual(track(out, "Ball", "translation"), { times: [0, 2], values: [0, 0, 0, 2, 0, 0], how: "LINEAR" }, "a clip begins at 0");
  assert.deepEqual(track(out, "Box", "scale"), { times: [0, 0.5, 1], values: [2, 2, 2, 0, 0, 0, 2, 2, 2], how: "STEP" });
  assert.deepEqual(track(out, "Ball", "scale"), { times: [0, 0.5], values: [0, 0, 0, 1, 1, 1], how: "STEP" });
  assert.deepEqual(out.json.nodes.map((n) => n.scale), [undefined, [2, 2, 2], [0, 0, 0]], "a reader that plays nothing sees who's there first");
  assert.equal(glb.json.nodes[2].scale, undefined, "the file that came in is left as it was");
});

test("a figure goes off stage with its bones", () => {
  const glb = moving([{ name: "Rig", children: [1, 2] }, { name: "Hip" }, { name: "Skin", mesh: 0, skin: 0 }], [["Walk", { node: 1, path: "translation", times: [0, 1], values: [0, 0, 0, 1, 0, 0] }]], { skins: [{ joints: [1] }] });
  const out = staged(glb, { shown: { Skin: [[1, null]] }, end: 2 }), stage = out.json.nodes.at(-1);
  assert.deepEqual([stage.name, stage.children, out.json.scenes[0].nodes], ["Rig (stage)", [0], [3]]);
  assert.deepEqual(track(out, "Rig (stage)", "scale"), { times: [0, 1], values: [0, 0, 0, 1, 1, 1], how: "STEP" });
  const shared = moving([{ name: "Rig", children: [1, 2, 3] }, { name: "Hip" }, { name: "Skin", mesh: 0, skin: 0 }, { name: "Hat", mesh: 0 }], [], { skins: [{ joints: [1] }] });
  assert.deepEqual(staged(shared, { shown: { Skin: [[1, null]] }, end: 2 }).left, ["Skin"], "the hat would go too");
});

const blender = [process.env.BLENDER, "/Applications/Blender.app/Contents/MacOS/Blender", "blender"].filter(Boolean).find((at) => spawnSync(at, ["--version"]).status === 0);
test("a Blender film comes in: its shots, who's on stage, its lamp, and colors and bumps as pictures", { skip: !blender && "Blender isn't here" }, async () => {
  const from = join(tmp, "film.blend"), make = join(tmp, "film.py");
  writeFileSync(make, `
import bpy, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine, s.frame_start, s.frame_end, s.render.fps = "CYCLES", 1, 61, 30
s.view_settings.view_transform, s.view_settings.look = "AgX", "AgX - Medium High Contrast"
im = bpy.data.images.new("checks", 8, 8)
im.pixels = [c for y in range(8) for x in range(8) for c in ((1, 1, 1, 1) if (x + y) % 2 else (0.2, 0.2, 0.2, 1))]
im.pack()
def cube(name, at):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    o = bpy.context.object
    o.name = name
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    o.data.materials.append(m)
    return o, m.node_tree, m.node_tree.nodes["Principled BSDF"]
def picture(t):
    n = t.nodes.new("ShaderNodeTexImage")
    n.image = im
    return n
first, t, b = cube("First", (0, 0, 0))
mix, n = t.nodes.new("ShaderNodeMix"), picture(t)
mix.data_type, mix.blend_type = "RGBA", "MIX"
mix.inputs[0].default_value, mix.inputs[7].default_value = 0.5, (1, 0, 0, 1)
t.links.new(n.outputs["Color"], mix.inputs[6])
t.links.new(mix.outputs[2], b.inputs["Base Color"])
wet = t.nodes.new("ShaderNodeValue")
wet.outputs[0].default_value = 0.25
t.links.new(wet.outputs[0], b.inputs["Roughness"])
second, t, b = cube("Second", (0, 0, 0))
n, where, bump = picture(t), t.nodes.new("ShaderNodeNewGeometry"), t.nodes.new("ShaderNodeBump")
n.projection = "BOX"
t.links.new(where.outputs["Position"], n.inputs["Vector"])
t.links.new(n.outputs["Color"], b.inputs["Base Color"])
t.links.new(n.outputs["Color"], bump.inputs["Height"])
t.links.new(bump.outputs["Normal"], b.inputs["Normal"])
for o, keys in ((first, ((1, False), (31, True))), (second, ((1, True), (31, False)))):
    for f, hidden in keys:
        o.hide_render = hidden
        o.keyframe_insert("hide_render", frame=f)
for f, x in ((1, 0), (61, 2)):
    second.location.x = x
    second.keyframe_insert("location", frame=f)
for name, f, x in (("Wide", 1, 0), ("Close", 31, 1)):
    c = bpy.data.objects.new(name, bpy.data.cameras.new(name))
    c.location, c.rotation_euler = (x, -5, 0), (1.5707963, 0, 0)
    s.collection.objects.link(c)
    s.timeline_markers.new(name, frame=f).camera = c
    s.camera = s.camera or c
l = bpy.data.lights.new("Sun", "SUN")
l.energy, l.color = 3, (1, 0.5, 0.25)
l.use_nodes = True
s.collection.objects.link(bpy.data.objects.new("Sun", l))
s.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[-1])
`);
  const made = spawnSync(blender, /python/.test(blender) ? [make, from] : ["-b", "--factory-startup", "--python-exit-code", "1", "-P", make, "--", from], { encoding: "utf8" }); assert.ok(existsSync(from), made.stderr);
  const dir = join(tmp, "film"), { scene, facts, warn } = await importScene(dir, from, { title: "Film" }), glb = readGlb(readFileSync(join(dir, "scene.glb")));
  assert.deepEqual(warn, []);
  assert.deepEqual(scene.views.map((v) => [v.camera, v.at.Timeline, v.focus]), [["Wide", 0, 4.5], ["Close", 1, 4.5]]);
  assert.deepEqual([scene.tone, scene.contrast, scene.play], ["agx", 1.2, [{ clip: "Timeline", title: "Play" }]]);
  assert.deepEqual(track(glb, "First", "scale"), { times: [0, 1], values: [1, 1, 1, 0, 0, 0], how: "STEP" });
  assert.deepEqual(track(glb, "Second", "scale"), { times: [0, 1], values: [0, 0, 0, 1, 1, 1], how: "STEP" });
  assert.deepEqual([facts.lights[0].intensity, facts.lights[0].color.map((x) => +x.toFixed(3))], [3, [1, 0.5, 0.25]]);
  const of = (name) => glb.json.materials.find((m) => m.name === name), first = of("First").pbrMetallicRoughness, second = of("Second");
  assert.ok(Math.abs(first.roughnessFactor - 0.25) < 0.001 && first.baseColorTexture, JSON.stringify(first));
  assert.ok(second.normalTexture && second.pbrMetallicRoughness.baseColorTexture, JSON.stringify(second));
  const r = check(dir); assert.ok(r.valid, r.text);
});

test("a scene goes beside the parts of a package that has some", async () => {
  const dir = join(tmp, "both"), from = join(tmp, "stand.glb"), stand = join(here, "../examples/model");
  cpSync(stand, dir, { recursive: true }); cpSync(join(example, "scene.glb"), from);
  const had = JSON.parse(readFileSync(join(dir, "model.json"), "utf8")); delete had.scene; writeFileSync(join(dir, "model.json"), JSON.stringify(had));
  const { model } = await importScene(dir, from, { title: "Another name" });
  assert.deepEqual([model.title, model.parts.length, model.scene.file], [had.title, had.parts.length, "scene.glb"]);
  assert.ok(existsSync(join(dir, "viewer/scene.js")) && existsSync(join(dir, "viewer/three.js")));
  const r = check(dir); assert.ok(r.valid, r.text);
});
for (const [what, edit, why] of [
  ["neither parts nor a scene", (m) => delete m.scene, /model\.json/],
  ["steps to build with no parts", (m) => (m.build = { steps: [{ title: "Glue" }] }), /parts/],
  ["a poster that isn't there", (m) => (m.poster = "front.webp"), /names front\.webp/],
  ["a poster that's no picture", (m, d) => writeFileSync(join(d, "poster.webp"), "a table"), /poster\.webp isn't a PNG/],
]) test(`refuses ${what}`, () => { const r = said((s, dir, glb, m) => edit(m, dir)); assert.ok(!r.valid, r.text); assert.match(r.text, why); });

test("the example has the scene's viewer as it is", async () => {
  for (const f of ["viewer.js", "scene.js", "shape.js", "viewer.css"]) assert.ok(readFileSync(join(example, "viewer", f)).equals(readFileSync(join(here, "model-viewer", f))), `node scripts/model-build.mjs examples/model-room --viewer writes ${f} again`);
  assert.ok(readFileSync(join(example, "viewer/three.js"), "utf8") === (await bundle()), "node scripts/model-build.mjs examples/model-room --viewer writes three.js again");
});

/* ---------- in a browser ---------- */
const chrome = await import("playwright-core").then(({ chromium }) => chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), args: ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] })).catch(() => null);
after(() => chrome?.close());
const PAGE = `<!doctype html><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js"}}</script><script type="module">
import * as T from "three";
const r = new T.WebGLRenderer(), s = new T.Scene(), c = new T.PerspectiveCamera(40, 1.6, 0.1, 50); r.setSize(640, 400); r.toneMapping = T.AgXToneMapping; r.toneMappingExposure = 2; r.shadowMap.enabled = true; document.body.append(r.domElement);
const paint = Object.assign(document.createElement("canvas"), { width: 8, height: 8 }), g = paint.getContext("2d"); g.fillStyle = "#e02020"; g.fillRect(0, 0, 8, 8);
const map = new T.CanvasTexture(paint); map.colorSpace = T.SRGBColorSpace; map.repeat.set(2, 2); map.wrapS = map.wrapT = T.RepeatWrapping;
const box = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.MeshStandardMaterial({ name: "Red", map })); box.name = "Box"; box.castShadow = true;
box.animations = [new T.AnimationClip("Rise", 1, [new T.VectorKeyframeTrack("Box.position", [0, 1], [0, 0, 0, 0, 1, 0])])];
const floor = new T.Mesh(new T.PlaneGeometry(6, 6).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ name: "Floor" })); floor.position.y = -0.5; floor.receiveShadow = true;
const sun = new T.DirectionalLight("#ffeedd", 3); sun.name = "Sun"; sun.position.set(2, 4, 3); sun.castShadow = true;
const panel = new T.RectAreaLight("#ffffff", 5, 2, 1); panel.name = "Panel"; panel.position.set(0, 3, 0); panel.lookAt(0, 0, 0);
s.background = new T.Color("#203040"); s.fog = new T.FogExp2("#203040", 0.02); s.add(box, floor, sun, panel, new T.HemisphereLight("#ffffff", "#888888", 1));
c.position.set(2, 1.5, 4); c.lookAt(0, 0, 0); r.setAnimationLoop(() => r.render(s, c));
</script>`;

test("a three.js page comes in with its texture, lights, fog, tone and clip, and is drawn", { skip: !chrome && "Chrome isn't here" }, async () => {
  mkdirSync(join(tmp, "page"), { recursive: true }); writeFileSync(join(tmp, "page/box.html"), PAGE);
  const dir = join(tmp, "box"), { scene, facts, warn } = await importScene(dir, join(tmp, "page/box.html"), { title: "Box" });
  assert.deepEqual(warn, []);
  assert.deepEqual([scene.background, scene.tone, scene.exposure, scene.fog, scene.play[0].clip], ["#203040", "agx", 1, { color: scene.fog.color, density: 0.02 }, "Rise"]);
  assert.deepEqual(scene.lights.map((l) => l.node || l.kind).sort(), ["Sun", "area"]);
  assert.ok(scene.environment.top && facts.pictures.length === 1 && facts.materials.includes("Red"));
  const r = check(dir); assert.ok(r.valid, r.text);

  const kinds = { html: "text/html", js: "text/javascript", css: "text/css" }, server = createServer((q, a) => { const p = join(dir, q.url === "/" ? "index.html" : q.url.slice(1)); if (!existsSync(p)) return a.writeHead(404).end(); a.writeHead(200, { "content-type": kinds[p.split(".").at(-1)] || "application/octet-stream", "content-security-policy": "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'" }).end(readFileSync(p)); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  try {
    const tab = await chrome.newPage({ viewport: { width: 480, height: 300 } }), errors = [];
    tab.on("pageerror", (e) => errors.push(e.message)); tab.on("console", (m) => m.type() === "error" && !/favicon|404/.test(m.text()) && errors.push(m.text()));
    await tab.goto(`http://127.0.0.1:${server.address().port}/`); await tab.waitForFunction(() => globalThis.modelView, null, { timeout: 60000 }); await tab.waitForTimeout(500);
    const shot = (await tab.screenshot({ clip: { x: 200, y: 110, width: 80, height: 60 } })).toString("base64");
    const [red, green, blue] = await tab.evaluate(async (shot) => { const i = new Image(); i.src = `data:image/png;base64,${shot}`; await i.decode(); const c = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }), g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, 0, 0, 1, 1); return [...g.getImageData(0, 0, 1, 1).data]; }, shot);
    assert.deepEqual(errors, []);
    assert.ok(red > 90 && red > green * 1.6 && red > blue * 1.6, `the box is ${red}, ${green}, ${blue}, not red`);
  } finally { server.close(); }
});
