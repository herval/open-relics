#!/usr/bin/env node
// Makes a 3D model package (a draft type). Parts to make come from 3MF files: from Claude's 3D Builds, a slicer, or any
// CAD program. A scene to look at comes from a glTF file, a Blender file, or a page made with three.js; in a package that
// has parts already, the scene is put beside them.
//
//   node scripts/model-import.mjs path/to/new/package plate-1.3mf plate-2.3mf
//   node scripts/model-import.mjs path/to/new/package plate-1.3mf plate-2.3mf --whole design.stl
//   node scripts/model-import.mjs path/to/package thing.glb
//   node scripts/model-import.mjs path/to/package thing.blend    with Blender 4.2 or later
//   node scripts/model-import.mjs path/to/package page.html      with Chrome; also an http address
//   … --title "Tea box"     in place of the first file's name
//   … --keep-source         puts the .blend or the page in the package too. A .blend can have folders of your computer in it.
//
// A 3MF file for a printer has the parts as they lie on the bed, one file for each bed. It doesn't say how they go
// together. 3D Builds also exports the whole design as an STL file: with --whole, each part is found in there by its
// triangles, and gets its place and turn. What the STL has and no 3MF does (bought or sawn parts) comes along too.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { inflateRawSync } from "node:zlib";
import { putViewer, tidy } from "./model-build.mjs";
import { SCENES, importScene } from "./model-import-scene.mjs";
import { measure, readStl, writeStl } from "./model-viewer/shape.js";

const MM = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const PLASTICS = { pla: ["PLA", 1.24], petg: ["PETG", 1.27], abs: ["ABS", 1.04], asa: ["ASA", 1.07], tpu: ["TPU", 1.21], pc: ["Polycarbonate", 1.2] }; // g/cm³
const MOST = { bytes: 512 << 20, triangles: 1_000_000, places: 2000, parts: 200 };
const SAME = 0.03; // mm: how far a corner may be from its twin in another copy of the part

/** { path: () => bytes } for each file of a ZIP. */
function unzip(b) {
  let end = b.length - 22;
  while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a 3MF file");
  const files = {};
  for (let i = 0, at = b.readUInt32LE(end + 16), n = b.readUInt16LE(end + 10); i < n; i++) {
    if (b.readUInt32LE(at) !== 0x02014b50) throw new Error("a broken ZIP");
    const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), name = b.readUInt16LE(at + 28), start = b.readUInt32LE(at + 42);
    files[b.toString("utf8", at + 46, at + 46 + name).replace(/^\//, "")] = () => {
      const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28), d = b.subarray(from, from + size);
      if (how === 0) return d;
      if (how === 8) return inflateRawSync(d, { maxOutputLength: MOST.bytes });
      throw new Error(`ZIP method ${how}, which this script can't unpack`);
    };
    at += 46 + name + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return files;
}

const plain = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, x, d, w) => (x || d ? String.fromCodePoint(Math.min(parseInt(x || d, x ? 16 : 10), 0x10ffff)) : { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }[w] ?? all));
const TAG = /<(\/?)(?:[\w.-]+:)?([\w.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g;
/** Each tag of an XML text: [name, attributes, closing, where its text starts]. Prefixes are left out. */
function* tags(xml) {
  if (/<!DOCTYPE/i.test(xml)) throw new Error("a DOCTYPE, which a 3MF file has no use for");
  for (const m of xml.replace(/<!--[\s\S]*?-->/g, "").matchAll(TAG)) {
    const a = {};
    for (const [, k, x, y] of m[3].matchAll(/([\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[k] = plain(x ?? y);
    yield [m[2], a, !!m[1], m.input, m.index + m[0].length];
  }
}
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const matrix = (s) => { const m = s ? s.trim().split(/\s+/).map(Number) : IDENTITY; if (m.length !== 12 || !m.every(Number.isFinite)) throw new Error(`a transform of "${s}"`); return m; };
/** First a, then b: 3MF writes a point as a row, so x' = x·m0 + y·m3 + z·m6 + m9. */
const then = (a, b) => Array.from({ length: 12 }, (_, i) => { const r = Math.floor(i / 3), c = i % 3; return a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c] + (r === 3 ? b[9 + c] : 0); });

/** A .model file: its objects by id, and what it puts on the bed. */
function modelFile(xml) {
  const objects = {}, colors = {}, build = [];
  let unit = 1, group, object, mesh;
  for (const [name, a, closing, text, at] of tags(xml)) {
    if (closing) { if (name === "object") object = mesh = null; continue; }
    if (name === "model") { unit = MM[a.unit || "millimeter"]; if (!unit) throw new Error(`lengths in ${a.unit}`); }
    else if (name === "basematerials" || name === "colorgroup") group = colors[a.id] = [];
    else if (name === "base") group?.push(a.displaycolor);
    else if (name === "color") group?.push(a.color);
    else if (name === "object") { object = objects[a.id] = { name: a.name, support: /support/.test(a.type || ""), pid: a.pid, pindex: a.pindex, components: [], about: {} }; mesh = null; }
    else if (name === "mesh" && object) mesh = object.mesh = { positions: [], triangles: [] };
    else if (name === "vertex") mesh?.positions.push(+a.x * unit, +a.y * unit, +a.z * unit);
    else if (name === "triangle" && mesh) {
      mesh.triangles.push(+a.v1, +a.v2, +a.v3);
      if (object.pid === undefined && a.pid !== undefined) { object.pid = a.pid; object.pindex = a.p1; }
    }
    else if (name === "component") object?.components.push({ id: a.objectid, path: a.path, by: matrix(a.transform) });
    else if (name === "item") build.push({ id: a.objectid, path: a.path, by: matrix(a.transform) });
    else if (name === "metadata" && object) object.about[a.name] = plain(text.slice(at, text.indexOf("<", at))).trim();
  }
  for (const o of Object.values(objects)) {
    const c = colors[o.pid]?.[+(o.pindex ?? 0)];
    o.color = /^#[0-9a-f]{6}/i.test(c || "") ? c.slice(0, 7).toLowerCase() : undefined;
    // Cura's words, which 3D Builds writes for each part.
    o.print = { walls: o.about.wall_line_count ?? o.about["cura:wall_line_count"], infill: o.about.infill_sparse_density ?? o.about["cura:infill_sparse_density"] };
  }
  const scaled = (x) => { x.by = x.by.map((v, i) => (i > 8 ? v * unit : v)); return x; };
  for (const o of Object.values(objects)) o.components.forEach(scaled);
  return { objects, build: build.map(scaled) };
}

/** What a 3MF file puts on the bed: [{ name, color, print, item, mesh }], each mesh in mm where it lies. Those of one item print as one piece. */
export function read3mf(bytes) {
  const files = unzip(Buffer.from(bytes)), read = {}, out = [];
  const load = (path) => {
    const p = path.replace(/^\//, "");
    if (!files[p]) throw new Error(`it names ${p}, which isn't in there`);
    return (read[p] ||= modelFile(files[p]().toString("utf8")));
  };
  const rels = files["_rels/.rels"] ? [...tags(files["_rels/.rels"]().toString("utf8"))].find(([n, a]) => n === "Relationship" && /3dmodel$/.test(a.Type || "")) : null;
  const main = rels?.[1].Target || Object.keys(files).find((f) => f.endsWith(".model"));
  if (!main) throw new Error("no model in there");
  let count = 0, item = 0;
  const put = (path, id, by, deep) => {
    const o = load(path).objects[id];
    if (!o) throw new Error(`it names the object ${id}, which isn't in there`);
    if (o.support) return;
    if (deep > 20) throw new Error("objects in one another without end");
    if (o.mesh?.triangles.length) {
      count += o.mesh.triangles.length / 3;
      if (count > MOST.triangles || out.length >= MOST.places) throw new Error("over 1,000,000 triangles or 2,000 parts");
      const { positions: p, triangles: t } = o.mesh, moved = new Float32Array(p.length), most = p.length / 3;
      if (t.some((i) => !(Number.isInteger(i) && i >= 0 && i < most)) || p.some((x) => !Number.isFinite(x))) throw new Error(`${o.name || `object ${id}`} has a triangle with no corner`);
      for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) moved[i + c] = p[i] * by[c] + p[i + 1] * by[3 + c] + p[i + 2] * by[6 + c] + by[9 + c];
      const flips = by[0] * (by[4] * by[8] - by[5] * by[7]) - by[1] * (by[3] * by[8] - by[5] * by[6]) + by[2] * (by[3] * by[7] - by[4] * by[6]) < 0;
      const triangles = Uint32Array.from(t);
      if (flips) for (let i = 0; i < triangles.length; i += 3) [triangles[i + 1], triangles[i + 2]] = [triangles[i + 2], triangles[i + 1]];
      out.push({ name: o.name, color: o.color, print: o.print, item, mesh: { positions: moved, triangles } });
    }
    for (const c of o.components) put(c.path || path, c.id, then(c.by, by), deep + 1);
  };
  for (const i of load(main).build) { put(i.path || main, i.id, i.by, 0); item++; }
  if (!out.length) throw new Error("no part with triangles in there");
  return out;
}

const corner = (m, i) => { const v = m.triangles[i] * 3; return [m.positions[v], m.positions[v + 1], m.positions[v + 2]]; };
const minus = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
/** Three corners far from one another, to hold a mesh by. */
function handles(m) {
  const o = corner(m, 0);
  let a = 0, b = 0, far = 0, wide = 0;
  for (let i = 0; i < m.triangles.length; i++) { const d = Math.hypot(...minus(corner(m, i), o)); if (d > far) { far = d; a = i; } }
  const along = unit(minus(corner(m, a), o));
  for (let i = 0; i < m.triangles.length; i++) { const v = Math.hypot(...cross(along, minus(corner(m, i), o))); if (v > wide) { wide = v; b = i; } }
  return [0, a, b];
}
const frame = (m, [o, a, b]) => { const p = corner(m, o), x = unit(minus(corner(m, a), p)), z = unit(cross(x, minus(corner(m, b), p))); return [p, x, cross(z, x), z]; };
/** How b's mesh is a's, turned and moved, if both have the same triangles in the same order: { turn: rows, at }, or null. */
export function twin(a, b, hold = handles(a)) {
  if (a.triangles.length !== b.triangles.length) return null;
  const gap = (m, i, j) => Math.hypot(...minus(corner(m, i), corner(m, j)));
  for (const [i, j] of [[0, 1], [1, 2], [hold[0], hold[1]], [hold[1], hold[2]]]) if (Math.abs(gap(a, i, j) - gap(b, i, j)) > SAME) return null;
  const [p, ...u] = frame(a, hold), [q, ...v] = frame(b, hold);
  const turn = [0, 1, 2].map((r) => [0, 1, 2].map((c) => u.reduce((s, _, k) => s + v[k][r] * u[k][c], 0))), at = q.map((x, r) => x - dot(turn[r], p));
  for (let i = 0; i < a.triangles.length; i++) { const x = corner(a, i), y = corner(b, i); for (let r = 0; r < 3; r++) if (Math.abs(dot(turn[r], x) + at[r] - y[r]) > SAME) return null; }
  return { turn, at };
}
/** Degrees about x, then y, then z. */
const angles = (m) => {
  const y = Math.asin(Math.max(-1, Math.min(1, -m[2][0]))), upright = Math.abs(m[2][0]) < 0.9999999;
  return [upright ? Math.atan2(m[2][1], m[2][2]) : Math.atan2(-m[1][2], m[1][1]), y, upright ? Math.atan2(m[1][0], m[0][0]) : 0].map((r) => (r * 180) / Math.PI);
};
const round = (v, by) => v.map((x) => +x.toFixed(by) + 0);
const slice = (m, from, to) => ({ positions: m.positions, triangles: m.triangles.subarray(from * 3, to * 3) });
/** Only the corners the mesh uses, moved by -at. */
function own(m, at) {
  const seen = new Map(), positions = [], triangles = m.triangles.map((v) => { let i = seen.get(v); if (i === undefined) { seen.set(v, (i = seen.size)); positions.push(...[0, 1, 2].map((c) => m.positions[v * 3 + c] - at[c])); } return i; });
  return { positions: Float32Array.from(positions), triangles };
}
/** Where a mesh's own origin goes: the middle of what stands on the bed. */
const foot = (m) => { const { min, max } = measure(own(m, [0, 0, 0])); return [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, min[2]]; };
/** Runs of triangles that close: the bodies of an STL file of several, one after the other. */
function* bodies(m, from, to) {
  const open = new Map();
  let start = from;
  for (let i = from; i < to; i++) {
    for (let k = 0; k < 3; k++) {
      const a = m.triangles[i * 3 + k], b = m.triangles[i * 3 + ((k + 1) % 3)], key = a < b ? `${a},${b}` : `${b},${a}`, n = (open.get(key) || 0) + (a < b ? 1 : -1);
      if (n) open.set(key, n); else open.delete(key);
    }
    if (!open.size) { yield [start, i + 1]; start = i + 1; }
  }
  if (start < to) yield [start, to];
}

/** { model, meshes: { path: mesh }, notes } from what 3MF files put on their beds, and the whole design's mesh if there is one. */
export function importModel({ title, beds, whole }) {
  const parts = [], notes = [], places = [];
  const add = (item, mesh) => {
    for (const p of parts) if (p.name === item.name && p.color === item.color && p.material === item.material) { const t = twin(p.mesh, mesh, p.hold); if (t) return [p, t]; }
    const at = foot(mesh), p = { ...item, mesh: own(mesh, at) };
    p.hold = handles(p.mesh);
    parts.push(p);
    return [p, { turn: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], at }];
  };
  let right = 0;
  const pieces = new Map(); // what prints as one piece: item => its parts
  for (const bed of beds) {
    const boxes = bed.items.map((i) => measure(i.mesh)), left = Math.min(...boxes.map((b) => b.min[0])), front = Math.min(...boxes.map((b) => b.min[1]));
    for (const item of bed.items) {
      const [p, t] = add({ name: item.name || "Part", color: item.color, print: item.print, material: bed.material, make: "print" }, item.mesh);
      const key = `${beds.indexOf(bed)} ${item.item}`;
      pieces.set(key, (pieces.get(key) || new Set()).add(p));
      places.push({ p, turn: t.turn, at: [t.at[0] - left + right, t.at[1] - front, t.at[2]] });
    }
    right += Math.max(...boxes.map((b) => b.max[0])) - left + 20;
  }
  if (whole) {
    const total = whole.triangles.length / 3, taken = new Uint8Array(total);
    for (const place of places) {
      const n = place.p.mesh.triangles.length / 3;
      let found = null;
      for (let k = 0; k + n <= total && !found; k++) {
        if (taken[k]) continue;
        if (!(found = twin(place.p.mesh, slice(whole, k, k + n), place.p.hold)) || taken.subarray(k, k + n).some(Boolean)) { found = null; continue; }
        taken.fill(1, k, k + n);
      }
      if (!found) throw new Error(`${place.p.name} isn't in the STL file. Export both from the same version of the design.`);
      Object.assign(place, found);
    }
    let made = 0;
    for (let k = 0; k < total; k++) {
      if (taken[k]) continue;
      let to = k;
      while (to < total && !taken[to]) to++;
      for (const [a, b] of bodies(whole, k, to)) {
        const mesh = slice(whole, a, b), before = parts.length, old = parts.find((p) => p.unnamed && twin(p.mesh, mesh, p.hold));
        const [p, t] = add(old ? { name: old.name } : { name: `Unnamed ${made + 1}`, unnamed: true }, mesh);
        if (parts.length > before) made++;
        places.push({ p, ...t });
      }
      k = to;
    }
  }
  if (parts.length > MOST.parts) throw new Error(`${parts.length} parts: a 3D model has ${MOST.parts} at most`);
  const ids = new Set(), id = (name) => { const s = name.normalize("NFKD").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 50) || "part"; let i = s; for (let n = 2; ids.has(i); n++) i = `${s}-${n}`; ids.add(i); return i; };
  for (const p of parts) p.id = id(p.name);
  const meshes = {}, materials = {}, seen = {}, steps = new Map();
  for (const p of parts) {
    meshes[`parts/${p.id}.stl`] = p.mesh;
    if (p.material) materials[p.material] = { name: PLASTICS[p.material][0], density: PLASTICS[p.material][1] };
    if (p.unnamed) continue;
    const text = [p.material && PLASTICS[p.material][0], p.print?.walls && `${p.print.walls} walls`, p.print?.infill && `${p.print.infill}% infill`].filter(Boolean).join(", ");
    if (text) steps.set(text, [...(steps.get(text) || []), p]);
  }
  const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
  const model = {
    title, units: "mm",
    ...(Object.keys(materials).length ? { materials } : {}),
    parts: parts.map((p) => ({ id: p.id, name: p.name, mesh: `parts/${p.id}.stl`, color: p.color, material: p.material, make: p.make })),
    places: places.map(({ p, turn, at }) => {
      const many = places.filter((x) => x.p === p).length > 1, t = round(angles(turn), 3);
      return { id: many ? `${p.id}-${(seen[p.id] = (seen[p.id] || 0) + 1)}` : p.id, part: p.id, turn: t.some(Boolean) ? t : undefined, at: round(at, 3) };
    }),
    ...(steps.size ? { build: { tools: ["3D printer"], steps: [...steps].map(([text, ps]) => { const t = `Print ${list(ps.map((p) => p.name))}`; return { title: t.length > 80 ? `Print ${ps.length} parts` : t, text: `${text}.`, parts: ps.map((p) => p.id) }; }) } } : {}),
  };
  const pale = parts.filter((p) => !p.color && !p.unnamed), extra = parts.filter((p) => p.unnamed);
  if (!whole) notes.push("Places: as the parts lie on the printer's bed. Add --whole design.stl for how they go together.");
  for (const names of new Set([...pieces.values()].filter((x) => x.size > 1).map((x) => list([...x].map((p) => p.name))))) notes.push(`One print in the 3MF, separate parts here: ${names}.`);
  if (pale.length) notes.push(`No color in the 3MF: ${list(pale.map((p) => p.name))}.`);
  if (extra.length) notes.push(`Only in the STL file, with no name, color or material: ${list(extra.map((p) => p.name))}.`);
  return { model, meshes, notes };
}

async function main(args) {
  const option = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const flag = (name) => { const i = args.indexOf(name); return i >= 0 && !!args.splice(i, 1); };
  const whole = option("--whole"), title = option("--title"), keep = flag("--keep-source"), [dir, ...files] = args;
  if (!dir || !files.length || args.some((a) => a.startsWith("--"))) { console.error("node scripts/model-import.mjs path/to/package file.3mf … [--whole design.stl] [--title Name]\n   or: thing.glb | thing.blend | page.html [--title Name] [--keep-source]"); process.exit(2); }
  const stop = (s) => { console.error(s); process.exit(1); };
  if (files.length === 1 && SCENES.test(files[0])) {
    const { model, scene, warn, facts } = await importScene(dir, files[0], { title, keep }).catch((e) => stop(e.message));
    console.log(`${join(dir, "model.json")}: ${model.title}, ${Math.round(facts.triangles).toLocaleString("en")} triangles, ${facts.materials.length} materials, ${facts.pictures.length} textures, ${facts.lights.length + (scene.lights || []).filter((l) => l.kind).length} lights, ${facts.clips.length} animations`);
    for (const w of warn) console.log(`Didn't come along: ${w}`);
    return;
  }
  if (existsSync(join(dir, "model.json"))) stop(`${dir} has a model.json already: name a new folder`);
  const load = (file, how) => { try { return how(readFileSync(file)); } catch (e) { return stop(`${file}: ${e.message}`); } };
  const beds = files.map((file) => {
    const plastic = /-([a-z]+)\.3mf$/i.exec(file)?.[1].toLowerCase(); // 3D Builds ends a file's name with the plastic, if there are several
    return { items: load(file, read3mf), material: Object.hasOwn(PLASTICS, plastic || "") ? plastic : undefined };
  });
  const name = basename(files[0]).replace(/\.3mf$/i, "").replace(/-plate-\d+(-[a-z]+)?$/i, "").replace(/[-_]+/g, " ");
  let made;
  try {
    made = importModel({ title: title || name.charAt(0).toUpperCase() + name.slice(1) || "3D model", beds, whole: whole && load(whole, (b) => readStl(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))) });
  } catch (e) { stop(e.message); }
  for (const [path, mesh] of Object.entries(made.meshes)) {
    const to = join(dir, path);
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, new Uint8Array(writeStl(mesh)));
    console.log(`${path}: ${measure(mesh).size.map((x) => +x.toFixed(1)).join(" × ")} mm, ${mesh.triangles.length / 3} triangles`);
  }
  writeFileSync(join(dir, "model.json"), `${tidy(made.model)}\n`);
  await putViewer(dir, made.model);
  const s = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  console.log(`model.json: ${s(made.model.parts.length, "part")} in ${s(made.model.places.length, "place")}, and index.html with the viewer`);
  made.notes.forEach((x) => console.log(x));
}
if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main(process.argv.slice(2));
