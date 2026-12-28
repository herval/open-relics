// Runs inside a three.js page that model-import-scene.mjs opened: takes out the scene it draws as a .glb, and says for
// model.json what glTF has no field for.
import { EquirectangularReflectionMapping, FloatType, Matrix4, NearestFilter, PerspectiveCamera, Quaternion, RGBAFormat, Vector3, WebGLRenderTarget } from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";

const r4 = (x) => +x.toFixed(4), point = (v) => [r4(v.x), r4(v.y), r4(v.z)], hex = (c) => `#${c.getHexString()}`;
const TONES = { 0: "none", 1: "none", 4: "aces", 6: "agx", 7: "neutral" };

/** The surroundings as an equirectangular picture, whatever they were: six views of them with nothing in front. */
function around({ scene, renderer }, map, W) {
  const H = W / 2, S = W / 2, was = renderer.getRenderTarget(), empty = scene.clone(false), camera = new PerspectiveCamera(90, 1, 0.1, 10), target = new WebGLRenderTarget(S, S, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter });
  Object.assign(empty, { environment: null, background: map, fog: null, backgroundIntensity: 1, backgroundBlurriness: 0 }); empty.backgroundRotation?.set(0, 0, 0);
  const faces = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((d) => {
    camera.up.set(0, d[1] ? 0 : 1, d[1] ? 1 : 0); camera.lookAt(...d); camera.updateMatrixWorld();
    renderer.setRenderTarget(target); renderer.clear(); renderer.render(empty, camera);
    const px = new Float32Array(S * S * 4); renderer.readRenderTargetPixels(target, 0, 0, S, S, px);
    const m = camera.matrixWorld.elements; return { d, px, x: [m[0], m[1], m[2]], y: [m[4], m[5], m[6]] };
  });
  renderer.setRenderTarget(was); target.dispose();
  const rgb = new Float32Array(W * H * 3), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const lon = ((x + 0.5) / W - 0.5) * 2 * Math.PI, lat = (0.5 - (y + 0.5) / H) * Math.PI, v = [Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)];
    const f = faces.reduce((a, b) => (dot(b.d, v) > dot(a.d, v) ? b : a)), k = dot(f.d, v), col = Math.min(S - 1, Math.floor(((dot(f.x, v) / k + 1) / 2) * S)), row = Math.min(S - 1, Math.floor(((dot(f.y, v) / k + 1) / 2) * S));
    for (let c = 0; c < 3; c++) rgb[(y * W + x) * 3 + c] = f.px[(row * S + col) * 4 + c];
  }
  return { width: W, height: H, rgb: [...rgb].map((x) => +x.toPrecision(4)) };
}

export async function take({ drawn, ...kept }) {
  kept.busy = true;
  const count = (s) => { let n = 0; s.traverse((o) => { n += o.isMesh ? 1 : 0; }); return n; }, main = drawn.reduce((a, b) => (count(b.scene) >= count(a.scene) ? b : a)), { scene, camera, renderer } = main;
  const warn = [], said = { warn, lights: [] }, materials = new Set(), textures = new Set(), shaders = new Set(), clips = [], names = new Map(), aims = [];
  if (scene.name) said.title = scene.name;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    clips.push(...(o.animations || []));
    for (const m of o.isMesh || o.isPoints || o.isLine ? [o.material].flat() : []) { materials.add(m); if (m.isShaderMaterial || m.isNodeMaterial || Object.hasOwn(m, "onBeforeCompile")) shaders.add(m.name || o.name || m.type); }
    if (o.isSprite) warn.push(`the sprite ${o.name || "without a name"}: glTF has none`);
    if (!o.isLight || !o.visible) return;
    if (!o.name) o.name = o.type;
    names.set(o.name, (names.get(o.name) || 0) + 1); if (names.get(o.name) > 1) o.name += ` ${names.get(o.name)}`;
    const id = o.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || `light-${said.lights.length + 1}`, casts = renderer.shadowMap?.enabled && o.castShadow;
    if (o.isRectAreaLight) { const e = o.matrixWorld.elements, at = new Vector3(e[12], e[13], e[14]), z = new Vector3(e[8], e[9], e[10]).normalize(); said.lights.push({ id, kind: "area", at: point(at), to: point(at.clone().sub(z)), size: [r4(o.width), r4(o.height)], color: hex(o.color), strength: r4(o.intensity), shadow: false }); }
    else if (o.isDirectionalLight || o.isPointLight || o.isSpotLight) {
      // glTF turns a light by its node, along -z. three.js points it at a target, which the exporter leaves behind.
      if (o.target) { const at = new Vector3().setFromMatrixPosition(o.matrixWorld), to = new Vector3().setFromMatrixPosition(o.target.matrixWorld), up = Math.abs(to.clone().sub(at).normalize().y) > 0.999 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0); aims.push([o, new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(at, to, up))]); }
      said.lights.push({ id, node: o.name, ...(casts ? {} : { shadow: false }) });
    }
  });
  for (const [o, q] of aims) { const p = new Quaternion(); if (o.parent) o.parent.matrixWorld.decompose(new Vector3(), p, new Vector3()); o.quaternion.copy(p.invert().multiply(q)); o.add(o.target); o.target.position.set(0, 0, -1); o.updateMatrixWorld(true); }
  if (shaders.size) warn.push(`shaders of your own (${[...shaders].slice(0, 5).join(", ")}): a scene like that is a page, with three.js inside`);
  // Light from every side: a hemisphere and an ambient light are surroundings in three colors.
  const flat = []; scene.traverse((o) => { if (o.visible && (o.isAmbientLight || o.isHemisphereLight)) flat.push(o); });
  if (scene.environment) said.environment = { turn: r4(((scene.environmentRotation?.y || 0) * 180) / Math.PI), strength: r4(scene.environmentIntensity ?? 1) };
  else if (flat.length) {
    const top = [0, 0, 0], bottom = [0, 0, 0]; for (const l of flat) for (let c = 0; c < 3; c++) { const k = "rgb"[c]; top[c] += (l.color[k] * l.intensity) / Math.PI; bottom[c] += ((l.groundColor || l.color)[k] * l.intensity) / Math.PI; }
    const k = Math.max(...top, ...bottom, 1e-6), col = (v) => hex(flat[0].color.clone().setRGB(...v.map((x) => x / k))); said.environment = { top: col(top), bottom: col(bottom), strength: r4(k) };
  }
  if (scene.background?.isColor) said.background = hex(scene.background); else if (scene.background?.isTexture) { if (!scene.environment) said.environment = { ...said.environment, strength: 1 }; said.background = scene.backgroundBlurriness ? { blur: r4(scene.backgroundBlurriness) } : "environment"; } else if (scene.background) warn.push("the background");
  const map = scene.environment || (scene.background?.isTexture && scene.background), env = map ? around(main, map, Math.min(1024, Math.max(64, map.mapping === EquirectangularReflectionMapping && map.image?.width ? 2 ** Math.round(Math.log2(map.image.width)) : 512))) : null;
  if (env && said.environment.top) said.environment = { strength: 1 };
  const tone = renderer.toneMapping ?? 0, gain = tone ? renderer.toneMappingExposure : 1; said.tone = TONES[tone] || "neutral"; if (!TONES[tone]) warn.push("the tone mapping: neutral in its place");
  if (gain !== 1 && gain > 0) said.exposure = r4(Math.log2(gain));
  if (scene.fog) said.fog = { color: hex(scene.fog.color.clone().multiplyScalar(gain)), density: r4(scene.fog.isFogExp2 ? scene.fog.density : 0.8326 / ((scene.fog.near + scene.fog.far) / 2)) };
  if (camera.isPerspectiveCamera) {
    camera.updateWorldMatrix(true, false); const from = new Vector3().setFromMatrixPosition(camera.matrixWorld), e = camera.matrixWorld.elements, ahead = new Vector3(-e[8], -e[9], -e[10]).normalize(), middle = new Vector3(); let n = 0;
    scene.traverse((o) => { if (o.isMesh) { middle.add(new Vector3().setFromMatrixPosition(o.matrixWorld)); n++; } }); const far = Math.max(middle.divideScalar(n || 1).sub(from).dot(ahead), camera.near * 2);
    said.views = [{ id: "opening", title: "Opening view", from: point(from), to: point(from.clone().addScaledVector(ahead, far)), fov: r4(camera.aspect < 1 ? (2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) * 180) / Math.PI : camera.fov) }];
  } else warn.push("the camera: a flat one has no place in a view");
  // Pictures as WebP, which are small; what's a direction and not a color as PNG, which keeps every value.
  for (const m of materials) for (const k of Object.keys(m)) if (m[k]?.isTexture) { textures.add(m[k]); m[k].userData.mimeType ??= /normal/i.test(k) ? "image/png" : "image/webp"; }
  if (!clips.length) delete said.play;
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [...new Set(clips)], includeCustomExtensions: false });
  said.tool = `three.js ${globalThis.__THREE__ || ""}`.trim(); if (!said.lights.length) delete said.lights;
  const bytes = new Uint8Array(glb); let s = ""; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { glb: btoa(s), said, env };
}
