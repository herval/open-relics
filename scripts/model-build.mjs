#!/usr/bin/env node
// Makes a 3D model's meshes from the recipes in its model.json (a draft type), with the Manifold kernel.
//
//   node scripts/model-build.mjs path/to/package            parts/<id>.stl for each part with a recipe
//   node scripts/model-build.mjs path/to/package --viewer   and index.html with its viewer, for readers without 3D models;
//                                                           with a scene, three.js comes along
//   node scripts/model-build.mjs path/to/package --check    writes nothing: says which meshes differ from their recipe
//   node scripts/model-build.mjs --spec                     the viewer and two examples into spec/index.html, which loads nothing
//
// A part without a recipe keeps the mesh it has.

import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { buildPart, measure, readStl, valuesOf, writeStl } from "./model-viewer/shape.js";

const here = dirname(fileURLToPath(import.meta.url)), from = join(here, "model-viewer");
let kernel;
export async function manifold() {
  if (kernel) return kernel;
  const { default: start } = await import("manifold-3d");
  kernel = await start();
  kernel.setup();
  return kernel;
}
const bytes = (file) => { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** Each part whose mesh isn't what its recipe makes, and why. */
export async function staleParts(dir, model) {
  const k = await manifold(), values = valuesOf(model), out = [];
  for (const p of (model.parts || []).filter((p) => p.recipe)) {
    let due;
    try { due = measure(buildPart(p, values, k)); } catch (e) { out.push(`${p.id}'s recipe doesn't build: ${e.message}`); continue; }
    if (!existsSync(join(dir, p.mesh))) continue;
    let is;
    try { is = measure(readStl(bytes(join(dir, p.mesh)))); } catch { continue; }
    if (Math.abs(is.volume - due.volume) > due.volume * 0.002 || [...is.min, ...is.max].some((x, i) => Math.abs(x - [...due.min, ...due.max][i]) > 0.02)) out.push(`${p.mesh} isn't what ${p.id}'s recipe makes: node scripts/model-build.mjs writes it again`);
  }
  return out;
}

/** three.js as one file, with only what scene.js uses; or, for the spec page, scene.js with it, as one script. */
export async function bundle(whole = false) {
  const { build } = await import("esbuild"), three = join(here, "../node_modules/three"), read = (f) => readFileSync(join(three, f), "utf8").replace(/\r/g, "");
  const MIT = read("LICENSE"), who = (text) => /Copyright.*/.exec(text)[0].trim();
  // The MIT License asks that its words go with every copy, and the bundle is one.
  const js = `/*! three.js ${JSON.parse(read("package.json")).version}, ${who(MIT)}\nmeshoptimizer, ${who(read("examples/jsm/libs/meshopt_decoder.module.js"))}\n\nThe MIT License\n\n${MIT.slice(MIT.indexOf("Permission is hereby granted")).trim()} */`;
  const entry = whole ? { stdin: { contents: 'export { mountScene } from "./scene.js"; export { factsOf, readGlb } from "./glb.js";', resolveDir: from } } : { entryPoints: [join(from, "three.entry.js")] };
  const { outputFiles } = await build({ ...entry, bundle: true, write: false, minify: true, format: whole ? "iife" : "esm", ...(whole ? { globalName: "SCENE" } : {}), target: "es2022", legalComments: "none", banner: { js }, plugins: [{ name: "three", setup: (b) => b.onResolve({ filter: /^\.\/three\.js$/ }, () => ({ path: join(from, "three.entry.js") })) }] });
  return outputFiles[0].text;
}

/** spec/index.html with the viewer and the examples as they are now, between the marks that say who writes them. */
export async function specWith(html) {
  const js = (f) => readFileSync(join(from, f), "utf8").replace(/^import .*\n/gm, "").replace(/^export /gm, ""), at = (name) => join(here, "../examples", name);
  const [stand, room] = ["model", "model-room"].map((name) => JSON.parse(readFileSync(join(at(name), "model.json"), "utf8")));
  // The page has no frames of its own and no room for everything: the examples keep the rest.
  delete stand.tabs; delete stand.scene; for (const t of stand.tests) delete t.field;
  for (const m of [stand, room]) { delete m.poster; delete m.source; }
  const text = (s) => `\`${s.replace(/[\\`]|\$\{/g, "\\$&")}\``;
  const meshes = stand.parts.map((p) => p.mesh), seen = [room.scene.file, ...new Set([...JSON.stringify(room).matchAll(/"((?:light|textures)\/[^"]+)"/g)].map((m) => m[1]))];
  // Node's zlib packs the same bytes another way from one version to the next, so a copy on the page that unpacks to the file stays.
  const packed = (name, bytes) => {
    const had = html.split(`  ${JSON.stringify(name)}: "`)[1]?.split('"')[0];
    try { if (had && gunzipSync(Buffer.from(had, "base64")).equals(bytes)) return had; } catch { /* not a sound copy: pack the file again */ }
    return gzipSync(bytes, { level: 9 }).toString("base64");
  };
  const files = [["scene.js", Buffer.from(await bundle(true))], ...meshes.map((f) => [f, readFileSync(join(at("model"), f))]), ...seen.map((f) => [f, readFileSync(join(at("model-room"), f))])];
  const example = (model, names) => `{ marker: "model.json", open: "model.json", files: { "model.json": ${text(`${tidy(model)}\n`)}, ${names.map((m) => `${JSON.stringify(m)}: null`).join(", ")} } }`;
  const code = `const MODEL = (() => {\n${js("shape.js")}${js("viewer.js")}return { mountModel, buildPart, dryKernel, vec, valuesOf };\n})();
const MODEL_FILES = { // gzip, base64: scene.js with three.js, and the examples' files
${files.map(([f, b]) => `  ${JSON.stringify(f)}: "${packed(f, b)}",`).join("\n")}
};
EX.model = ${example(stand, meshes)};
EX["model-room"] = ${example(room, seen)};\n`;
  const put = (s, a, b, what) => { const i = s.indexOf(a), j = s.indexOf(b); if (i < 0 || j < i) throw new Error(`spec/index.html lacks ${a}`); return s.slice(0, i + a.length) + what + s.slice(j); };
  html = put(html, "/* 3D models, written by scripts/model-build.mjs --spec */\n", "/* end of 3D models */", code);
  return put(html, "/* 3D viewer, written by scripts/model-build.mjs --spec */\n", "/* end of the 3D viewer */", readFileSync(join(from, "viewer.css"), "utf8"));
}
/** model.json as people write one: an entry a line, unless the line gets long. */
export function tidy(v, pad = "", room = 150) {
  const line = JSON.stringify(v, null, 1)?.replace(/\n\s*/g, " ").replace(/\[ /g, "[").replace(/ \]/g, "]") ?? "null";
  if (!v || typeof v !== "object" || line.length + pad.length <= room) return line;
  const inner = `${pad}  `;
  return Array.isArray(v) ? `[\n${v.map((x) => inner + tidy(x, inner, room)).join(",\n")}\n${pad}]` : `{\n${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${inner}${JSON.stringify(k)}: ${tidy(x, inner, room)}`).join(",\n")}\n${pad}}`;
}

/** index.html and what it loads, for readers without 3D models. The kernel comes along only if a part has a recipe, and
 *  three.js only if there's a scene. */
export async function putViewer(dir, model) {
  const web = join(dir, "_web/cdn.jsdelivr.net/npm/manifold-3d@4.0.0");
  mkdirSync(join(dir, "viewer"), { recursive: true });
  for (const f of ["viewer.js", "viewer.css", "shape.js", ...(model.scene ? ["scene.js"] : [])]) cpSync(join(from, f), join(dir, "viewer", f));
  if (model.scene) writeFileSync(join(dir, "viewer/three.js"), await bundle());
  if (model.parts?.some((p) => p.recipe)) {
    const lib = dirname(fileURLToPath(import.meta.resolve("manifold-3d")));
    for (const f of ["manifold.js", "manifold.wasm", "LICENSE"]) cpSync(join(lib, f), join(web, f));
  }
  writeFileSync(join(dir, "index.html"), readFileSync(join(from, "index.html"), "utf8").replace("<title>3D model</title>", () => `<title>${String(model.title).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</title>`));
}

async function main([dir, ...flags]) {
  if (dir === "--spec") { const at = join(here, "../spec/index.html"); writeFileSync(at, await specWith(readFileSync(at, "utf8"))); console.log("spec/index.html"); return; }
  if (!dir || dir.startsWith("--")) { console.error("Which package? node scripts/model-build.mjs path/to/package [--viewer] [--check]"); process.exit(2); }
  const model = JSON.parse(readFileSync(join(dir, "model.json"), "utf8"));
  if (flags.includes("--check")) {
    const off = await staleParts(dir, model);
    off.forEach((x) => console.log(x));
    process.exit(off.length ? 1 : 0);
  }
  const made = (model.parts || []).filter((p) => p.recipe), k = made.length && (await manifold()), values = valuesOf(model);
  for (const p of made) {
    const mesh = buildPart(p, values, k), m = measure(mesh), to = join(dir, p.mesh);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, new Uint8Array(writeStl(mesh)));
    const d = model.materials?.[p.material]?.density;
    console.log(`${p.mesh}: ${m.size.map((x) => +x.toFixed(1)).join(" × ")} mm, ${mesh.triangles.length / 3} triangles${d ? `, ${((m.volume * d) / 1000).toFixed(1)} g solid` : ""}`);
  }
  if (flags.includes("--viewer")) { await putViewer(dir, model); console.log("index.html and its viewer"); }
}
if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main(process.argv.slice(2));
