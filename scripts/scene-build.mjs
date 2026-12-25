#!/usr/bin/env node
// Puts a 3D scene's viewer (a draft type) in the package, for readers without 3D scenes.
//
//   node scripts/scene-build.mjs path/to/package   index.html and viewer/, which draw its scene.json
//   node scripts/scene-build.mjs --spec            the viewer and examples/scene into spec/index.html, which loads nothing

import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { tidy } from "./model-build.mjs";

const here = dirname(fileURLToPath(import.meta.url)), from = join(here, "scene-viewer");
const three = join(here, "../node_modules/three"), MIT = readFileSync(join(three, "LICENSE"), "utf8").replace(/\r/g, ""), terms = MIT.slice(MIT.indexOf("Permission is hereby granted")).trim();
// The MIT License asks that its words go with every copy, and the bundle is one.
const NOTICE = `/*! three.js ${JSON.parse(readFileSync(join(three, "package.json"), "utf8")).version}, ${/Copyright.*/.exec(MIT)[0].trim()}\nmeshoptimizer, ${/Copyright.*/.exec(readFileSync(join(three, "examples/jsm/libs/meshopt_decoder.module.js"), "utf8"))[0].trim()}\n\nThe MIT License\n\n${terms} */`;

/** three.js as one file, with only what the viewer uses; or, for the spec page, the viewer with it, as one script. */
export async function bundle(whole = false) {
  const { build } = await import("esbuild");
  const entry = whole ? { stdin: { contents: 'export { mountScene } from "./viewer.js"; export { NEEDS, factsOf, readGlb } from "./glb.js";', resolveDir: from } } : { entryPoints: [join(from, "three.entry.js")] };
  const { outputFiles } = await build({ ...entry, bundle: true, write: false, minify: true, format: whole ? "iife" : "esm", ...(whole ? { globalName: "SCENE" } : {}), target: "es2022", legalComments: "none", banner: { js: NOTICE }, plugins: [{ name: "three", setup: (b) => b.onResolve({ filter: /^\.\/three\.js$/ }, () => ({ path: join(from, "three.entry.js") })) }] });
  return outputFiles[0].text;
}

export async function putViewer(dir, scene) {
  mkdirSync(join(dir, "viewer"), { recursive: true });
  for (const f of ["viewer.js", "viewer.css"]) cpSync(join(from, f), join(dir, "viewer", f));
  writeFileSync(join(dir, "viewer/three.js"), await bundle());
  writeFileSync(join(dir, "index.html"), readFileSync(join(from, "index.html"), "utf8").replace("<title>3D scene</title>", () => `<title>${String(scene.title).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</title>`));
}

/** spec/index.html with the viewer and the example as they are now, between the marks that say who writes them. */
export async function specWith(html) {
  const at = join(here, "../examples/scene"), scene = JSON.parse(readFileSync(join(at, "scene.json"), "utf8"));
  // The page shows the scene itself, so the still picture and what the file was made from stay in the example.
  delete scene.poster; delete scene.source;
  const text = (s) => `\`${s.replace(/[\\`]|\$\{/g, "\\$&")}\``, files = ["scene.glb", ...new Set([...JSON.stringify(scene).matchAll(/"((?:light|textures)\/[^"]+)"/g)].map((m) => m[1]))];
  // Node's zlib packs the same bytes another way from one version to the next, so a copy on the page that unpacks to the file stays.
  const packed = (name, bytes) => {
    const had = html.split(`  ${JSON.stringify(name)}: "`)[1]?.split('"')[0];
    try { if (had && gunzipSync(Buffer.from(had, "base64")).equals(bytes)) return had; } catch { /* not a sound copy: pack the file again */ }
    return gzipSync(bytes, { level: 9 }).toString("base64");
  };
  const code = `const SCENE_FILES = { // gzip, base64: the viewer with three.js, and the example's files
${[["viewer", Buffer.from(await bundle(true))], ...files.map((f) => [f, readFileSync(join(at, f))])].map(([f, b]) => `  ${JSON.stringify(f)}: "${packed(f, b)}",`).join("\n")}
};
EX.scene = { marker: "scene.json", open: "scene.json", files: { "scene.json": ${text(`${tidy(scene)}\n`)}, ${files.map((f) => `${JSON.stringify(f)}: null`).join(", ")} } };\n`;
  const put = (s, a, b, what) => { const i = s.indexOf(a), j = s.indexOf(b); if (i < 0 || j < i) throw new Error(`spec/index.html lacks ${a}`); return s.slice(0, i + a.length) + what + s.slice(j); };
  html = put(html, "/* 3D scenes, written by scripts/scene-build.mjs --spec */\n", "/* end of 3D scenes */", code);
  return put(html, "/* scene viewer, written by scripts/scene-build.mjs --spec */\n", "/* end of the scene viewer */", readFileSync(join(from, "viewer.css"), "utf8"));
}

async function main([dir]) {
  if (dir === "--spec") { const at = join(here, "../spec/index.html"); writeFileSync(at, await specWith(readFileSync(at, "utf8"))); console.log("spec/index.html"); return; }
  if (!dir) { console.error("Which package? node scripts/scene-build.mjs path/to/package"); process.exit(2); }
  await putViewer(dir, JSON.parse(readFileSync(join(dir, "scene.json"), "utf8")));
  console.log("index.html and its viewer");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
