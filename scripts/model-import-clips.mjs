// What model-import-scene.mjs does to a clip that comes out of Blender: who's on stage when becomes keys that every reader of
// glTF plays, and the keys that say nothing new go.
import { viewOf } from "./model-viewer/glb.js";

const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, FLOAT = 5126;

/** An accessor's numbers, where they're floats one after another, as an exporter writes a clip's. */
export function floatsOf(glb, i) {
  const a = glb.json.accessors[i], n = a.count * SIZES[a.type], b = viewOf(glb, a.bufferView), stride = glb.json.bufferViews[a.bufferView]?.byteStride;
  if (a.componentType !== FLOAT || a.sparse || !b || (stride && stride !== SIZES[a.type] * 4)) return null;
  return new Float32Array(Uint8Array.from(b.subarray(a.byteOffset || 0, (a.byteOffset || 0) + n * 4)).buffer);
}

const between = (v, d, a, b, k, turns, out) => {
  let ka = 1 - k, kb = k;
  if (turns) {
    let dot = 0; for (let c = 0; c < 4; c++) dot += v[a * 4 + c] * v[b * 4 + c];
    const sign = dot < 0 ? -1 : 1, angle = Math.acos(Math.min(1, Math.abs(dot))), s = Math.sin(angle);
    if (s > 1e-6) { ka = Math.sin((1 - k) * angle) / s; kb = Math.sin(k * angle) / s; }
    kb *= sign;
  }
  for (let c = 0; c < d; c++) out[c] = v[a * d + c] * ka + v[b * d + c] * kb;
};
/** Which keys to keep so that going straight from one to the next stays within `off` of every key there was. */
export function keysOf(times, v, d, turns, off) {
  const n = times.length, keep = new Uint8Array(n), todo = [[0, n - 1]], got = new Float64Array(d);
  keep[0] = keep[n - 1] = 1;
  while (todo.length) {
    const [a, b] = todo.pop(); let far = off, at = -1;
    for (let i = a + 1; i < b; i++) {
      between(v, d, a, b, (times[i] - times[a]) / (times[b] - times[a]), turns, got);
      let e = 0, same = 0;
      for (let c = 0; c < d; c++) { e = Math.max(e, Math.abs(got[c] - v[i * d + c])); same += got[c] * v[i * d + c]; }
      if (turns && same < 0) { e = 0; for (let c = 0; c < d; c++) e = Math.max(e, Math.abs(got[c] + v[i * d + c])); }
      if (e > far) { far = e; at = i; }
    }
    if (at > 0) { keep[at] = 1; todo.push([a, at], [at, b]); }
  }
  let kept = [...keep.keys()].filter((i) => keep[i]);
  if (kept.length === 2) { let e = 0; for (let c = 0; c < d; c++) e = Math.max(e, Math.abs(v[c] - v[(n - 1) * d + c])); if (e <= off) kept = [0]; }
  return kept;
}

/**
 * The file with its clips thinned, and each node of `shown` on stage only in its spans, [from, to] in seconds (to null: until the
 * end). `start` is where the timeline begins: the clips begin at 0. Says who couldn't be hidden.
 */
export function staged({ json: was, bin }, { shown = {}, start = 0, end = 0, now = 0 } = {}) {
  const json = structuredClone(was), glb = { json: was, bin }, nodes = json.nodes || [], left = [], made = [], thin = [];
  // A clip's numbers go by themselves into the file, so the ones it had are dropped.
  const put = (data, type) => {
    const d = SIZES[type], key = `${type} ${data.length} ${Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString("latin1")}`, had = made.findIndex((m) => m.key === key);
    if (had >= 0) return { made: had };
    const low = Array(d).fill(Infinity), high = Array(d).fill(-Infinity); data.forEach((x, i) => { low[i % d] = Math.min(low[i % d], x); high[i % d] = Math.max(high[i % d], x); });
    made.push({ key, data, accessor: { componentType: FLOAT, count: data.length / d, type, ...(type === "SCALAR" ? { min: low, max: high } : {}) } });
    return { made: made.length - 1 };
  };
  const keys = new Map();
  for (const a of json.animations || []) {
    const samplers = [], channels = [];
    for (const c of a.channels) {
      const s = a.samplers[c.sampler], times = floatsOf(glb, s.input), v = floatsOf(glb, s.output), turns = c.target.path === "rotation", d = times && v ? v.length / times.length : 0;
      if (!times || !v || !Number.isInteger(d)) return { json: was, bin, left: Object.keys(shown), thinned: false };
      const from = times.map((t) => Math.max(0, t - start)), step = s.interpolation === "STEP", cubic = s.interpolation === "CUBICSPLINE";
      let kept = [...times.keys()];
      if (!step && !cubic && times.length > 1) {
        let wide = 0; for (let k = 0; k < d; k++) { let lo = Infinity, hi = -Infinity; for (let i = k; i < v.length; i += d) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); } wide = Math.max(wide, hi - lo); }
        kept = keysOf(times, v, d, turns, turns ? 0.0004 : Math.max(wide * 0.001, 1e-6));
      }
      const pick = cubic ? v : Float32Array.from(kept.flatMap((i) => [...v.subarray(i * d, i * d + d)])), own = nodes[c.target.node]?.[c.target.path] || { translation: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }[c.target.path];
      if (kept.length === 1 && own && d === own.length && pick.every((x, i) => Math.abs(x - own[i]) < 1e-5)) continue; // Never moves.
      keys.set(times.length, (keys.get(times.length) || 0) + 1);
      channels.push({ ...c, sampler: samplers.length }); samplers.push({ input: put(Float32Array.from(kept.map((i) => from[i])), "SCALAR"), output: put(pick, c.target.path === "weights" ? "SCALAR" : turns ? "VEC4" : "VEC3"), interpolation: s.interpolation || "LINEAR" });
    }
    if (channels.length) thin.push({ ...a, channels, samplers });
  }
  // Scale 0 or 1, in steps. On a node of its own where the one there has others under it, or a scale that moves.
  const named = new Map(nodes.map((n, i) => [n.name, i])), stage = Object.entries(shown).filter(([name]) => named.has(name));
  if (end && thin.length === 1) thin[0].name = "Timeline";
  if (stage.length) {
    let clip = thin[0]; if (!clip) thin.push((clip = { name: "Timeline", channels: [], samplers: [] }));
    const spans = new Map(), skins = new Map();
    const steps = (i, full, at) => {
      const times = [0], on = [at[0][0] <= 0 ? 1 : 0];
      for (const [a, b] of at) { if (a > 0) { times.push(a); on.push(1); } if (b !== null && b < end) { times.push(b); on.push(0); } }
      const key = JSON.stringify([full, times, on]);
      if (!spans.has(key)) { spans.set(key, clip.samplers.length); clip.samplers.push({ input: put(Float32Array.from(times), "SCALAR"), output: put(Float32Array.from(on.flatMap((x) => full.map((s) => s * x))), "VEC3"), interpolation: "STEP" }); }
      clip.channels.push({ sampler: spans.get(key), target: { node: i, path: "scale" } });
      if (!at.some(([a, b]) => a <= now && (b === null || now < b))) nodes[i].scale = [0, 0, 0];
    };
    for (const [name, at] of stage) {
      let i = named.get(name); const n = nodes[i];
      if (n.mesh === undefined) continue; // A lamp or an empty: nothing to see, and what's under it is on stage by itself.
      if (n.skin !== undefined) { skins.set(n.skin, [...(skins.get(n.skin) || []), [name, at]]); continue; } // Its bones place it, not its node.
      if (n.children?.length || clip.channels.some((c) => c.target.node === i && c.target.path === "scale")) { nodes.push({ name: `${name} (shape)`, mesh: n.mesh, ...(n.weights ? { weights: n.weights } : {}) }); (n.children ||= []).push(nodes.length - 1); for (const a of thin) for (const c of a.channels) if (c.target.node === i && c.target.path === "weights") c.target = { ...c.target, node: nodes.length - 1 }; delete n.mesh; delete n.weights; i = nodes.length - 1; }
      steps(i, nodes[i].scale || [1, 1, 1], at);
    }
    // What bones move goes off stage with its skeleton, where everything on that skeleton goes at once.
    const over = (i) => nodes.findIndex((n) => n.children?.includes(i)), under = (i) => [i, ...(nodes[i].children || []).flatMap(under)], figures = new Map();
    for (const [s, list] of skins) {
      const joints = new Set(json.skins[s].joints), tops = [...joints].filter((j) => !joints.has(over(j))), holds = new Set(tops.map(over));
      const root = holds.size === 1 && !holds.has(-1) ? [...holds][0] : tops.length === 1 ? tops[0] : -1, had = figures.get(root) || { list: [], skins: new Set() };
      if (root < 0) { left.push(...list.map((x) => x[0])); continue; }
      had.list.push(...list); had.skins.add(s); figures.set(root, had);
    }
    for (const [root, { list, skins: of }] of figures) {
      const at = JSON.stringify(list[0][1]), names = list.map((x) => x[0]), kids = new Set(under(root)), within = (a, b) => a.every(([p, q]) => b.some(([r, s]) => p >= r && (s === null || (q !== null && q <= s))));
      const alone = nodes.every((n, i) => n.mesh === undefined || (n.skin !== undefined ? !of.has(n.skin) || names.includes(n.name) : !kids.has(i) || (shown[n.name] && within(shown[n.name], list[0][1]))));
      if (!alone || list.some((x) => JSON.stringify(x[1]) !== at)) { left.push(...names); continue; }
      const up = over(root), top = up < 0 ? json.scenes[json.scene ?? 0].nodes : nodes[up].children;
      nodes.push({ name: `${nodes[root].name} (stage)`, children: [root] }); top[top.indexOf(root)] = nodes.length - 1; steps(nodes.length - 1, [1, 1, 1], list[0][1]);
    }
  }
  if (!thin.length) delete json.animations; else json.animations = thin;
  return { ...swept(json, bin, made), left, thinned: true };
}

/** The file with WebP pictures in place of those it had, where there's one. */
export function repictured({ json: was, bin, left }, made) {
  const json = structuredClone(was), webp = made.some(Boolean), list = (k) => [...new Set([...(json[k] || []), "EXT_texture_webp"])];
  if (!webp) return { json, bin, left };
  json.images.forEach((im, i) => { if (made[i]) { im.mimeType = "image/webp"; im.made = made[i]; delete im.bufferView; } });
  for (const t of json.textures || []) if (made[t.source]) { (t.extensions ||= {}).EXT_texture_webp = { source: t.source }; delete t.source; }
  json.extensionsUsed = list("extensionsUsed"); json.extensionsRequired = list("extensionsRequired");
  return { ...swept(json, bin, []), left };
}

/** The file with only the numbers something in it uses, and the new ones. */
function swept(json, bin, made) {
  const uses = []; // Every place that names an accessor.
  const each = (o, k) => { if (o?.[k] !== undefined) uses.push([o, k]); }, all = (o) => { for (const k of Object.keys(o || {})) each(o, k); };
  for (const m of json.meshes || []) for (const p of m.primitives) { each(p, "indices"); all(p.attributes); (p.targets || []).forEach(all); }
  for (const s of json.skins || []) each(s, "inverseBindMatrices");
  for (const n of json.nodes || []) all(n.extensions?.EXT_mesh_gpu_instancing?.attributes);
  for (const a of json.animations || []) for (const s of a.samplers) { each(s, "input"); each(s, "output"); }
  const accessors = [], at = new Map(), views = [], view = new Map(), parts = []; let size = 0;
  const lay = (b, more = {}) => { const pad = (4 - (size % 4)) % 4; views.push({ ...more, buffer: 0, byteOffset: size + pad, byteLength: b.length }); parts.push([size + pad, b]); size += pad + b.length; return views.length - 1; };
  const viewAt = (i) => { if (!view.has(i)) { const { byteOffset, byteLength, buffer, ...more } = json.bufferViews[i]; view.set(i, lay(viewOf({ json, bin }, i), more)); } return view.get(i); };
  const numbers = (x) => {
    const key = typeof x === "object" ? `made ${x.made}` : x; if (at.has(key)) return at.get(key);
    let a;
    if (typeof x === "object") { const m = made[x.made]; a = { ...m.accessor, bufferView: lay(new Uint8Array(m.data.buffer, m.data.byteOffset, m.data.byteLength)) }; }
    else { a = { ...json.accessors[x] }; if (a.bufferView !== undefined) a.bufferView = viewAt(a.bufferView); if (a.sparse) a.sparse = { ...a.sparse, indices: { ...a.sparse.indices, bufferView: viewAt(a.sparse.indices.bufferView) }, values: { ...a.sparse.values, bufferView: viewAt(a.sparse.values.bufferView) } }; }
    accessors.push(a); at.set(key, accessors.length - 1); return accessors.length - 1;
  };
  for (const [o, k] of uses) o[k] = numbers(o[k]);
  for (const im of json.images || []) if (im.made) { im.bufferView = lay(im.made); delete im.made; } else if (im.bufferView !== undefined) im.bufferView = viewAt(im.bufferView);
  const out = new Uint8Array(size); for (const [o, b] of parts) out.set(b, o);
  return { json: { ...json, accessors, bufferViews: views, buffers: [{ byteLength: size }] }, bin: out };
}
