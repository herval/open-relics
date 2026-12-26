// Makes a 3D model's scene (a draft type) from a glTF file, a Blender file or a page made with three.js.
// scripts/model-import.mjs is the command.
//
// A Blender file is opened with its scripts off. A page is a program: this one runs it, so open only one you'd open anyway.
// Blender is the one BLENDER names, or the Mac's, or blender on the path. BLENDER=python3 works too, if that has bpy.
// Chrome is the one CHROME_PATH names, or the one installed.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { putViewer, tidy } from "./model-build.mjs";
import { NEEDS, factsOf, once, readGlb, viewOf, writeGlb } from "./model-viewer/glb.js";
import { repictured, staged } from "./model-import-clips.mjs";

const here = dirname(fileURLToPath(import.meta.url)), round = (x, n = 4) => +(+x).toFixed(n), slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
/** Light brighter than 1 as a color and how many times it: #rrggbb has no room for more. */
export const bright = (rgb) => { const top = Math.max(...rgb, 1e-6), k = top > 1 ? top : 1; return { color: hexOf(rgb.map((x) => x / k)), strength: round(k) }; };
export const hexOf = (rgb) => `#${rgb.map((c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * Math.max(0, c) : 1.055 * Math.min(1, c) ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("")}`;

/** A Radiance picture, from linear floats, top row first. */
export function writeHdr(width, height, rgb) {
  const head = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`), rows = [];
  for (let y = 0; y < height; y++) {
    const four = [0, 1, 2, 3].map(() => new Uint8Array(width));
    for (let x = 0; x < width; x++) {
      const [r, g, b] = [0, 1, 2].map((c) => Math.max(0, rgb[(y * width + x) * 3 + c])), top = Math.max(r, g, b);
      if (top < 1e-32) continue;
      const e = Math.floor(Math.log2(top)) + 1, k = 256 / 2 ** e;
      [r, g, b].forEach((c, i) => { four[i][x] = Math.min(255, Math.floor(c * k)); }); four[3][x] = e + 128;
    }
    const out = [2, 2, width >> 8, width & 255];
    for (const line of four) for (let x = 0; x < width;) {
      let run = 1; while (run < 127 && x + run < width && line[x + run] === line[x]) run++;
      if (run > 2) { out.push(128 + run, line[x]); x += run; continue; }
      const start = x; while (x < width && x - start < 128 && !(x + 2 < width && line[x] === line[x + 1] && line[x] === line[x + 2])) x++;
      out.push(x - start, ...line.subarray(start, x));
    }
    rows.push(Uint8Array.from(out));
  }
  return Buffer.concat([head, ...rows]);
}

/** Names the scene can point at: each camera, light, clip and material called something, and no two the same. */
function named({ json }) {
  let changed = false;
  const each = (list, word) => { const had = new Set(); for (const x of list || []) { const was = x.name || word; let name = was, n = 2; while (had.has(name)) name = `${was} ${n++}`; had.add(name); if (x.name !== name) { x.name = name; changed = true; } } };
  const nodes = json.nodes || []; each(nodes.filter((n) => n.camera !== undefined), "Camera"); each(nodes.filter((n) => n.extensions?.KHR_lights_punctual), "Light"); each(json.animations, "Animation"); each(json.materials, "Material");
  return changed;
}
/** Blender's own export writes lights in lumens, 683 to the watt, unless told otherwise. Here they're as bright as Blender shows them. */
function dimmed({ json }) {
  const lights = json.extensions?.KHR_lights_punctual?.lights || [], all = lights.map((l) => l.intensity ?? 1);
  if (!/Blender/.test(json.asset?.generator) || !lights.some((l, i) => all[i] > (l.type === "directional" ? 100 : 500))) return false;
  lights.forEach((l, i) => { l.intensity = all[i] / 683; });
  return true;
}

/** Blender writes a clip for each thing that moves, unless told otherwise. More than a few that move different things are one. */
function joined({ json }) {
  const all = json.animations || [], moved = new Set(), alone = all.every((a) => { const at = [...new Set(a.channels.map((c) => `${c.target.node} ${c.target.path}`))], free = !at.some((x) => moved.has(x)); at.forEach((x) => moved.add(x)); return free; });
  if (all.length < 7 || !alone) return false;
  const one = { name: "Timeline", channels: [], samplers: [] };
  for (const a of all) { const n = one.samplers.length; one.samplers.push(...a.samplers); one.channels.push(...a.channels.map((c) => ({ ...c, sampler: c.sampler + n }))); }
  json.animations = [one]; return true;
}

/** What a scene says about a file that says it all itself. */
function sceneOf(glb) {
  const f = factsOf(glb), missing = f.needed.filter((x) => !NEEDS.includes(x)), scene = { file: "scene.glb" };
  if (missing.length) throw new Error(`The file needs ${missing.join(" and ")}, which not every reader has. Export it again without.`);
  if (f.outside.length) throw new Error(`The file's pictures are beside it (${f.outside.slice(0, 3).join(", ")}). Export it as one .glb.`);
  if (!f.lights.length) scene.environment = { top: "#ffffff", side: "#dfe3e6", bottom: "#8d8780" };
  const cameras = f.cameras.filter(Boolean);
  if (cameras.length) scene.views = cameras.map((c, i) => ({ id: `${slug(c) || "view"}-${i + 1}`, title: c.slice(0, 60), camera: c }));
  // Clips that move different things play together. Of those that move the same, such as a walk and a run, the first does.
  const moved = new Set();
  const plays = (glb.json.animations || []).filter((a) => a.name).map((a) => { const moves = a.channels.map((c) => `${c.target.node} ${c.target.path}`), start = !moves.some((m) => moved.has(m)); if (start) moves.forEach((m) => moved.add(m)); return { clip: a.name, ...(start ? { start } : {}) }; });
  if (plays.length) scene.play = plays.slice(0, 50).map((p) => (p.clip === "Timeline" ? { ...p, title: "Play" } : p));
  if (f.variants.length) scene.variants = f.variants.map((v, i) => ({ id: `${slug(v) || "variant"}-${i + 1}`, title: v.slice(0, 60), variant: v }));
  return { scene, facts: f };
}

/* ---------- Blender ---------- */
function blender() {
  for (const at of [process.env.BLENDER, "/Applications/Blender.app/Contents/MacOS/Blender", "blender"].filter(Boolean)) try { execFileSync(at, ["--version"], { stdio: "ignore" }); return at; } catch { /* the next one */ }
  throw new Error("Blender isn't here. Install it from blender.org, or say where it is: BLENDER=/path/to/blender");
}
/** What a package may weigh: pictures of 4,096 pixels and 100 million in all, 48 MB with the viewer. Over that, they're made smaller. */
const PIXELS = 99e6; // And the surroundings' own.
function fitted(glb, tmp, warn) {
  const { pictures } = factsOf(glb), side = Math.max(0, ...pictures.map((p) => Math.max(p.width || 0, p.height || 0))), bytes = (glb.json.images || []).map((im) => viewOf(glb, im.bufferView) || []);
  const pixels = (c) => pictures.reduce((n, p) => n + (p.width || 0) * (p.height || 0) * Math.min(1, c / Math.max(p.width || 1, p.height || 1)) ** 2, 0), weight = bytes.reduce((n, b) => n + b.length, 0), room = 45e6 - (glb.bin.length - weight);
  if (side <= 4096 && pixels(side) <= PIXELS && weight <= Math.max(room, 1e6)) return glb;
  let widest = Math.min(4096, 2 ** Math.ceil(Math.log2(side))); while (pixels(widest) > PIXELS) widest /= 2;
  const files = bytes.map((b, i) => { const at = join(tmp, `picture-${i}`); writeFileSync(at, b); return at; });
  for (;; widest /= 2) {
    runs(["pictures", String(widest), ...files]);
    const made = files.map((at, i) => { const b = readFileSync(`${at}.webp`), p = pictures[i]; return b.length < bytes[i].length || Math.max(p.width, p.height) > widest ? b : null; });
    if (made.reduce((n, b, i) => n + (b || bytes[i]).length, 0) > room && widest > 1024) continue;
    if (side > widest) warn.push(`the pictures' full size: ${widest.toLocaleString("en-US")} pixels at most here, to fit in a package`);
    return repictured(glb, made);
  }
}
/** Runs the script in Blender. */
function runs(given) {
  const at = blender(), script = join(here, "model-import-blend.py");
  return execFileSync(at, /python[\d.]*$/.test(at) ? ["-I", script, ...given] : ["--background", "--factory-startup", "--disable-autoexec", "--python-exit-code", "1", "--python", script, "--", ...given], { stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
}
function fromBlend(file, tmp) {
  const out = join(tmp, "scene.glb"), said = join(tmp, "said.json");
  const on = statSync(file); if (on.blocks === 0 && on.size > 65536) throw new Error(`${basename(file)} isn't on this computer, only the name of it: iCloud or another service has the file. Download it first.`);
  try { runs([file, out, said]); } catch (e) { throw new Error(`Blender couldn't export ${basename(file)}: ${String(e.stderr).trim().split("\n").filter((l) => l && !/^\s*(Location|File|~|\^)|Not freed memory/.test(l)).at(-1)}`); }
  return { glb: readFileSync(out), said: JSON.parse(readFileSync(said, "utf8")), env: existsSync(join(tmp, "around.hdr")) ? readFileSync(join(tmp, "around.hdr")) : null };
}

/* ---------- three.js ---------- */
async function fromPage(page) {
  const { chromium } = await import("playwright-core"), { build } = await import("esbuild");
  const take = (await build({ entryPoints: [join(here, "model-import-three.js")], bundle: true, write: false, format: "iife", globalName: "TAKE", minify: true })).outputFiles[0].text;
  const kinds = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp" };
  let server, url = page;
  if (!/^https?:/.test(page)) {
    const root = dirname(resolve(page));
    server = createServer((q, r) => { const p = join(root, normalize(decodeURIComponent(new URL(q.url, "http://x").pathname))); if (!p.startsWith(root) || !existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { "content-type": kinds[extname(p)] || "application/octet-stream" }).end(readFileSync(p)); });
    await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
    url = `http://127.0.0.1:${server.address().port}/${encodeURIComponent(basename(page))}`;
  }
  const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), args: ["--enable-gpu", "--ignore-gpu-blocklist", "--enable-unsafe-swiftshader"] });
  try {
    const tab = await browser.newPage({ viewport: { width: 1280, height: 800 } }), errors = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    // The three.js that's here, for a page that asks a CDN for the same version: no need to be online.
    const mine = join(dirname(fileURLToPath(import.meta.resolve("three"))), ".."), { version } = JSON.parse(readFileSync(join(mine, "package.json"), "utf8"));
    await tab.route(new RegExp(`/three@${version.replaceAll(".", "\\.")}/`), (r) => { const p = join(mine, normalize(new URL(r.request().url()).pathname.split(`/three@${version}/`)[1])); return p.startsWith(mine) && existsSync(p) ? r.fulfill({ body: readFileSync(p), contentType: kinds[extname(p)] }) : r.continue(); });
    // three.js tells its developer tools about each scene and renderer it makes. Here that's who listens.
    await tab.addInitScript(() => {
      const kept = (globalThis.__kept = { renderers: [], drawn: [] }), bus = (globalThis.__THREE_DEVTOOLS__ = new EventTarget());
      bus.addEventListener("observe", (e) => { const r = e.detail; if (r.isScene || typeof r.render !== "function") return; kept.renderers.push(r); const render = r.render; r.render = function (scene, camera, ...rest) { if (scene?.isScene && !kept.busy) { kept.drawn = kept.drawn.filter((d) => d.scene !== scene).slice(-20); kept.drawn.push({ scene, camera, renderer: r }); } return render.call(this, scene, camera, ...rest); }; });
    });
    await tab.goto(url, { waitUntil: "load" });
    await tab.waitForFunction(() => globalThis.__kept.drawn.length > 0, null, { timeout: 30000 }).catch(() => { throw new Error(`${basename(page)} drew no three.js scene in 30 seconds.${errors.length ? ` The page says: ${errors[0]}` : ""}`); });
    await tab.waitForLoadState("networkidle").catch(() => {}); await tab.waitForTimeout(500);
    await tab.addScriptTag({ content: take });
    const got = await tab.evaluate(() => globalThis.TAKE.take(globalThis.__kept));
    return { glb: Buffer.from(got.glb, "base64"), said: got.said, env: got.env && Buffer.from(writeHdr(got.env.width, got.env.height, got.env.rgb)) };
  } finally { await browser.close(); server?.close(); }
}

export const SCENES = /^https?:|\.(glb|blend|html?)$/i;
/** Writes the package, or puts a scene in one that has none, and says what didn't come along. */
export async function importScene(dir, from, { title, keep = false } = {}) {
  const had = existsSync(join(dir, "model.json")) ? JSON.parse(readFileSync(join(dir, "model.json"), "utf8")) : null;
  if (had?.scene) throw new Error(`${dir} has a scene already.`);
  const web = /^https?:/.test(from), kind = web ? ".html" : extname(from).toLowerCase().replace(/^\.htm$/, ".html"), tmp = mkdtempSync(join(tmpdir(), "scene-"));
  try {
    const got = kind === ".glb" ? { glb: readFileSync(from), said: {} } : kind === ".blend" ? fromBlend(resolve(from), tmp) : kind === ".html" ? await fromPage(from) : null;
    if (!got) throw new Error("A .glb, a .blend or an .html page. For another format, open it in Blender and save a .blend.");
    const { warn = [], tool, title: own, timeline, ...said } = got.said, all = readGlb(got.glb), was = once(all), glb = kind === ".blend" ? fitted(staged(was, timeline), tmp, warn) : was;
    const renamed = named(glb), one = kind === ".glb" && joined(glb), lumens = kind === ".glb" && dimmed(glb), { scene, facts } = sceneOf(glb);
    const left = glb.left || [];
    if (left.length) warn.push(`hiding ${left.slice(0, 5).join(", ")}${left.length > 5 ? ` and ${left.length - 5} more` : ""}, moved by bones: they're there all the time`);
    if (facts.triangles > 5e6) { const { meshes = [], nodes = [], accessors } = glb.json, [top] = meshes.map((m, i) => ({ name: m.name, each: m.primitives.reduce((n, p) => n + (accessors[p.indices ?? p.attributes.POSITION].count / 3), 0), times: nodes.filter((n) => n.mesh === i).length })).sort((x, y) => y.each * y.times - x.each * x.times); warn.push(`a limit: ${Math.round(facts.triangles).toLocaleString("en-US")} triangles, where 5,000,000 is the most. ${top.name} has ${Math.round(top.each).toLocaleString("en-US")}, ${top.times} times: thin that one`); }
    if (facts.clips.length > 50) warn.push(`${facts.clips.length - 50} of ${facts.clips.length} clips: 50 at most have a button`);
    if (said.environment || said.lights?.length) delete scene.environment;
    Object.assign(scene, said, { file: "scene.glb" });
    // Blender opens a file on a frame of the timeline, and so does the scene, until someone presses Play.
    if (timeline && scene.play) { for (const p of scene.play) delete p.start; for (const v of scene.views || []) v.at = { [scene.play[0].clip]: v.at ?? timeline.now }; } else for (const v of scene.views || []) if (typeof v.at === "number") delete v.at;
    if (got.env) scene.environment = { file: "light/around.hdr", ...said.environment };
    const model = { ...(had || { title: title || own || basename(from, extname(from)) }), scene };
    mkdirSync(dir, { recursive: true });
    if (keep && !web && !model.source) { const at = `source/${basename(from)}`; mkdirSync(join(dir, "source"), { recursive: true }); copyFileSync(from, join(dir, at)); model.source = { file: at, ...(tool ? { tool } : {}) }; }
    writeFileSync(join(dir, "scene.glb"), glb === all && !renamed && !lumens && !one ? got.glb : writeGlb(glb.json, glb.bin));
    if (got.env) { mkdirSync(join(dir, "light"), { recursive: true }); writeFileSync(join(dir, "light/around.hdr"), got.env); }
    writeFileSync(join(dir, "model.json"), `${tidy(model)}\n`);
    await putViewer(dir, model);
    return { model, scene, warn, facts };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}
