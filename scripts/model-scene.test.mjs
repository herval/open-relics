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
  ["too many triangles", (s, d, glb) => glb((j) => (j.accessors[j.meshes[0].primitives[0].indices].count = 9e6)), /draws \d+ triangles: 1,000,000 at most/],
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
