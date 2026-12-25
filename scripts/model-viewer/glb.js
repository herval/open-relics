// A binary glTF 2.0 file (.glb): its JSON and its one buffer, read, written and told in numbers.
// https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout

const GLTF = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

/** What a file may need and still be drawn by every Reader. Beside these it may use any other, with a fallback. */
export const NEEDS = ["KHR_lights_punctual", "KHR_mesh_quantization", "KHR_texture_transform", "KHR_materials_unlit", "KHR_materials_variants", "KHR_materials_emissive_strength", "KHR_materials_clearcoat", "KHR_materials_ior", "KHR_materials_iridescence", "KHR_materials_anisotropy", "KHR_materials_sheen", "KHR_materials_specular", "KHR_materials_transmission", "KHR_materials_volume", "KHR_materials_dispersion", "EXT_texture_webp", "EXT_meshopt_compression", "KHR_meshopt_compression", "EXT_mesh_gpu_instancing"];

export function readGlb(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 20 || v.getUint32(0, true) !== GLTF) throw new Error("not a .glb file");
  if (v.getUint32(4, true) !== 2) throw new Error(`glTF ${v.getUint32(4, true)}, not 2`);
  let json, bin = new Uint8Array(0);
  for (let at = 12; at + 8 <= b.length;) {
    const size = v.getUint32(at, true), kind = v.getUint32(at + 4, true), body = b.subarray(at + 8, at + 8 + size);
    if (body.length < size) throw new Error("the file ends early");
    if (kind === JSON_CHUNK) json = JSON.parse(new TextDecoder().decode(body));
    else if (kind === BIN_CHUNK) bin = body;
    at += 8 + size;
  }
  if (!json || typeof json !== "object") throw new Error("no JSON inside");
  return { json, bin };
}

export function writeGlb(json, bin = new Uint8Array(0)) {
  const pad = (n) => (4 - (n % 4)) % 4, text = new TextEncoder().encode(JSON.stringify(json));
  const a = text.length + pad(text.length), z = bin.length + pad(bin.length), out = new Uint8Array(20 + a + (z ? 8 + z : 0)).fill(0x20, 20, 20 + a), v = new DataView(out.buffer);
  [GLTF, 2, out.length, a, JSON_CHUNK].forEach((x, i) => v.setUint32(i * 4, x, true));
  out.set(text, 20);
  if (z) { v.setUint32(20 + a, z, true); v.setUint32(24 + a, BIN_CHUNK, true); out.set(bin, 28 + a); }
  return out;
}

const u16 = (b, i) => (b[i] << 8) | b[i + 1], le = (b, i, n) => { let x = 0; for (let k = n - 1; k >= 0; k--) x = x * 256 + b[i + k]; return x; };
/** A picture's kind and size, from its first bytes. */
export function pictureOf(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return { type: "image/png", width: u16(b, 16) * 65536 + u16(b, 18), height: u16(b, 20) * 65536 + u16(b, 22) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { type: "image/jpeg", width: u16(b, i + 7), height: u16(b, i + 5) };
      i += m === 0xff ? 1 : 2 + u16(b, i + 2);
    }
    return null;
  }
  const s = (i) => String.fromCharCode(...b.subarray(i, i + 4));
  if (s(0) === "RIFF" && s(8) === "WEBP") {
    if (s(12) === "VP8X") return { type: "image/webp", width: 1 + le(b, 24, 3), height: 1 + le(b, 27, 3) };
    if (s(12) === "VP8L") { const x = le(b, 21, 4); return { type: "image/webp", width: 1 + (x % 16384), height: 1 + (Math.floor(x / 16384) % 16384) }; }
    if (s(12) === "VP8 ") return { type: "image/webp", width: le(b, 26, 2) & 0x3fff, height: le(b, 28, 2) & 0x3fff };
  }
  if (s(0) === "#?RA" || s(0) === "#?RG") {
    const m = /[-+]Y (\d+) [-+]X (\d+)\n/.exec(String.fromCharCode(...b.subarray(0, 2048)));
    return m && { type: "image/vnd.radiance", width: +m[2], height: +m[1] };
  }
  return null;
}

/** A file's bytes for one of its buffer views. */
export const viewOf = ({ json, bin }, i) => { const v = json.bufferViews?.[i]; return v && bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); };

/** The same file with each picture in it once: exporters write one again for every texture that shows it. */
export function once(glb) {
  const { json, bin } = glb, seen = new Map(), to = [], images = [], gone = new Set();
  (json.images || []).forEach((im, i) => {
    const b = im.bufferView === undefined ? null : viewOf(glb, im.bufferView), key = b ? `${b.length} ${b.reduce((h, x) => Math.imul(h ^ x, 16777619) >>> 0, 2166136261)}` : `${i}`, had = seen.get(key);
    if (b && had && had.b.every((x, k) => x === b[k])) { to[i] = had.at; gone.add(im.bufferView); } else { to[i] = images.length; seen.set(key, { at: images.length, b }); images.push(im); }
  });
  if (!gone.size) return glb;
  const views = [], at = [], parts = []; let size = 0;
  json.bufferViews.forEach((v, i) => { if (gone.has(i)) return; at[i] = views.length; const b = viewOf(glb, i), pad = (4 - (size % 4)) % 4; parts.push([size + pad, b]); views.push({ ...v, byteOffset: size + pad }); size += pad + b.length; });
  const out = new Uint8Array(size); for (const [o, b] of parts) out.set(b, o);
  const point = (x) => { if (!x || typeof x !== "object") return x; if (Array.isArray(x)) return x.map(point); return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === "bufferView" ? at[v] : point(v)])); };
  const next = point({ ...json, images, bufferViews: undefined, buffers: undefined });
  next.textures = json.textures.map((t) => ({ ...t, ...(t.source === undefined ? {} : { source: to[t.source] }), ...(t.extensions ? { extensions: Object.fromEntries(Object.entries(t.extensions).map(([k, x]) => [k, x.source === undefined ? x : { ...x, source: to[x.source] }])) } : {}) }));
  return { json: { ...next, bufferViews: views, buffers: [{ byteLength: size }] }, bin: out };
}

/** What a file has: triangles as drawn (a mesh in two nodes counts twice), pictures, and the names others can point at. */
export function factsOf(glb) {
  const { json } = glb, list = (k) => (Array.isArray(json[k]) ? json[k] : []), seen = new Set();
  const trianglesIn = (m) => (list("meshes")[m]?.primitives || []).reduce((s, p) => {
    const n = list("accessors")[p.indices ?? p.attributes?.POSITION]?.count || 0, mode = p.mode ?? 4;
    return s + (mode === 4 ? n / 3 : mode > 4 ? Math.max(0, n - 2) : 0);
  }, 0);
  let triangles = 0;
  const walk = (i) => {
    const n = list("nodes")[i]; if (!n || seen.has(i)) return;
    seen.add(i);
    if (n.mesh !== undefined) triangles += trianglesIn(n.mesh) * (list("accessors")[Object.values(n.extensions?.EXT_mesh_gpu_instancing?.attributes || {})[0]]?.count ?? 1);
    (n.children || []).forEach(walk);
  };
  (list("scenes")[json.scene ?? 0]?.nodes || []).forEach(walk);
  const lights = json.extensions?.KHR_lights_punctual?.lights || [], nodes = list("nodes");
  return {
    triangles, used: list("extensionsUsed"), needed: list("extensionsRequired"),
    pictures: list("images").map((x) => ({ name: x.name, uri: x.uri, ...(x.bufferView === undefined ? {} : pictureOf(viewOf(glb, x.bufferView) || []) || { type: x.mimeType, broken: true }) })),
    outside: [...list("buffers"), ...list("images")].map((x) => x.uri).filter((u) => u && !u.startsWith("data:")),
    nodes: nodes.map((n) => n.name), materials: list("materials").map((m) => m.name), clips: list("animations").map((a) => a.name),
    cameras: nodes.filter((n) => n.camera !== undefined).map((n) => n.name),
    lights: nodes.filter((n) => n.extensions?.KHR_lights_punctual).map((n) => ({ ...lights[n.extensions.KHR_lights_punctual.light], name: n.name })),
    variants: (json.extensions?.KHR_materials_variants?.variants || []).map((v) => v.name),
  };
}
