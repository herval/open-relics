#!/usr/bin/env node
// Estimates how a part of a 3D model (a draft type) bends and how hard its material works under a load, and keeps the
// answer in the package: the figures of the test in model.json, and a mesh with one stress a triangle to color.
//
//   node scripts/model-stress.mjs path/to/package [test id …] [--size 1.5]
//
// Linear finite elements on a grid of cubes, --size mm each or a size that suits the part, solved by conjugate gradients. One part at a time, one
// even material, small bends. Layers of a print, screws, heat, wear and sudden knocks are left out: an estimate.

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { manifold, tidy } from "./model-build.mjs";
import { measure, readStl, valuesOf, vec, writeStl } from "./model-viewer/shape.js";

const CORNERS = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
// How strain follows from the corners' moves, at a point of a unit cube (each from 0 to 1).
function strains(x, y, z) {
  const B = Array.from({ length: 6 }, () => new Float64Array(24));
  CORNERS.forEach(([a, b, c], i) => {
    const X = a ? x : 1 - x, Y = b ? y : 1 - y, Z = c ? z : 1 - z, dx = (a ? 1 : -1) * Y * Z, dy = (b ? 1 : -1) * X * Z, dz = (c ? 1 : -1) * X * Y;
    B[0][i * 3] = dx; B[1][i * 3 + 1] = dy; B[2][i * 3 + 2] = dz;
    B[3][i * 3] = dy; B[3][i * 3 + 1] = dx; B[4][i * 3 + 1] = dz; B[4][i * 3 + 2] = dy; B[5][i * 3] = dz; B[5][i * 3 + 2] = dx;
  });
  return B;
}
const elastic = (nu) => { const k = 1 / ((1 + nu) * (1 - 2 * nu)), a = (1 - nu) * k, b = nu * k, g = 1 / (2 * (1 + nu)); return [[a, b, b, 0, 0, 0], [b, a, b, 0, 0, 0], [b, b, a, 0, 0, 0], [0, 0, 0, g, 0, 0], [0, 0, 0, 0, g, 0], [0, 0, 0, 0, 0, g]]; };

/** mesh in mm; hold and push: { at, reach: half sizes of a box, force in N }; a hold with only: "z" is free to slide. Gives moves in mm and stress in MPa. */
export function solve(mesh, { hold, push, stiffness, poisson = 0.35, size = 1.5 }) {
  const { positions: p, triangles: t } = mesh, box = measure(mesh), n = box.size.map((x) => Math.max(1, Math.round(x / size))), h = box.size.map((x, k) => x / n[k]);
  const [nx, ny, nz] = n, cell = (i, j, k) => i + nx * (j + ny * k), node = (i, j, k) => i + (nx + 1) * (j + (ny + 1) * k);
  // Which cubes are in the part: where a line up through the middle of each column goes in and out.
  const full = new Uint8Array(nx * ny * nz), cross = Array.from({ length: nx * ny }, () => []);
  for (let f = 0; f < t.length; f += 3) {
    const [A, B, C] = [0, 1, 2].map((k) => [p[t[f + k] * 3], p[t[f + k] * 3 + 1], p[t[f + k] * 3 + 2]]), det = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    if (Math.abs(det) < 1e-12) continue;
    const lo = [0, 1].map((k) => Math.max(0, Math.floor((Math.min(A[k], B[k], C[k]) - box.min[k]) / h[k] - 1))), hi = [0, 1].map((k) => Math.min(n[k] - 1, Math.ceil((Math.max(A[k], B[k], C[k]) - box.min[k]) / h[k])));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) {
      const x = box.min[0] + (i + 0.5003) * h[0], y = box.min[1] + (j + 0.5007) * h[1];
      const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / det, v = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) cross[i + nx * j].push(A[2] + u * (B[2] - A[2]) + v * (C[2] - A[2]));
    }
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const zs = cross[i + nx * j].sort((a, b) => a - b); for (let k = 0; k < nz; k++) { const z = box.min[2] + (k + 0.5) * h[2]; if (zs.filter((q) => q < z).length % 2) full[cell(i, j, k)] = 1; } }

  const cells = [], id = new Int32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(-1), where = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (full[cell(i, j, k)]) cells.push(CORNERS.map(([a, b, c]) => { const q = node(i + a, j + b, k + c); if (id[q] < 0) { id[q] = where.length; where.push([box.min[0] + (i + a) * h[0], box.min[1] + (j + b) * h[1], box.min[2] + (k + c) * h[2]]); } return id[q]; }));
  const N = where.length * 3, D = elastic(poisson), K = Array.from({ length: 24 }, () => new Float64Array(24)), G = [0.5 - Math.sqrt(1 / 12), 0.5 + Math.sqrt(1 / 12)];
  const scaled = (x, y, z) => { const B = strains(x, y, z), d = [[0], [1], [2], [1, 0], [2, 1], [2, 0]]; for (let r = 0; r < 6; r++) for (let c = 0; c < 24; c++) if (B[r][c]) B[r][c] /= h[r < 3 ? d[r][0] : d[r][c % 3 === d[r][0] ? 1 : 0]]; return B; };
  for (const x of G) for (const y of G) for (const z of G) {
    const B = scaled(x, y, z), w = (h[0] * h[1] * h[2]) / 8;
    for (let a = 0; a < 24; a++) for (let b = 0; b < 24; b++) { let s = 0; for (let r = 0; r < 6; r++) for (let q = 0; q < 6; q++) if (D[r][q]) s += B[r][a] * D[r][q] * B[q][b]; K[a][b] += s * w * stiffness; }
  }
  const inside = (q, r) => [0, 1, 2].every((k) => Math.abs(q[k] - r.at[k]) <= r.reach[k] + 1e-6);
  const fixed = new Uint8Array(N), F = new Float64Array(N);
  let held = 0;
  where.forEach((q, i) => { for (const r of hold) if (inside(q, r)) { held++; for (const way of r.only || "xyz") fixed[i * 3 + "xyz".indexOf(way)] = 1; } });
  if (!held) throw new Error("nothing of the part is where the test holds");
  for (const r of push) { const on = where.flatMap((q, i) => (inside(q, r) ? [i] : [])); if (!on.length) throw new Error("nothing of the part is where the test pushes"); for (const i of on) for (let k = 0; k < 3; k++) F[i * 3 + k] += r.force[k] / on.length; }

  const flat = Int32Array.from(cells.flat()), stiff = Float64Array.from(K.flatMap((r) => [...r])), diag = new Float64Array(N), ue = new Float64Array(24);
  for (let e = 0; e < flat.length; e += 8) for (let a = 0; a < 24; a++) diag[flat[e + ((a / 3) | 0)] * 3 + (a % 3)] += K[a][a];
  const times = (u, out) => {
    out.fill(0);
    for (let e = 0; e < flat.length; e += 8) {
      for (let a = 0; a < 8; a++) { const q = flat[e + a] * 3; ue[a * 3] = u[q]; ue[a * 3 + 1] = u[q + 1]; ue[a * 3 + 2] = u[q + 2]; }
      for (let a = 0; a < 24; a++) { let s = 0; const row = a * 24; for (let b = 0; b < 24; b++) s += stiff[row + b] * ue[b]; out[flat[e + ((a / 3) | 0)] * 3 + (a % 3)] += s; }
    }
    for (let i = 0; i < N; i++) if (fixed[i]) out[i] = 0;
  };
  const u = new Float64Array(N), r = new Float64Array(N), z = new Float64Array(N), d = new Float64Array(N), q = new Float64Array(N);
  for (let i = 0; i < N; i++) { r[i] = fixed[i] ? 0 : F[i]; z[i] = r[i] / diag[i]; d[i] = z[i]; }
  const inner = (a, b) => { let s = 0; for (let i = 0; i < N; i++) s += a[i] * b[i]; return s; };
  let rz = inner(r, z), turns = 0;
  const goal = Math.sqrt(inner(r, r)) * 1e-6;
  for (; turns < 20000 && Math.sqrt(inner(r, r)) > goal; turns++) {
    times(d, q);
    const a = rz / inner(d, q);
    for (let i = 0; i < N; i++) { u[i] += a * d[i]; r[i] -= a * q[i]; z[i] = r[i] / diag[i]; }
    const was = rz; rz = inner(r, z);
    for (let i = 0; i < N; i++) d[i] = z[i] + (rz / was) * d[i];
  }
  if (turns >= 20000) throw new Error("the solver didn't settle: hold more of the part, or use a larger --size");

  // Stress at each corner of each cube, the mean of the cubes that share the corner (which evens out the false shear a
  // cube shows when bent), then von Mises's one figure.
  const six = new Float64Array(where.length * 6), share = new Uint8Array(where.length), at = CORNERS.map((c) => scaled(...c));
  for (const c of cells) {
    const m = c.flatMap((i) => [u[i * 3], u[i * 3 + 1], u[i * 3 + 2]]);
    c.forEach((i, k) => { const e = at[k].map((row) => row.reduce((s, x, j) => s + x * m[j], 0)); D.forEach((row, q) => (six[i * 6 + q] += stiffness * row.reduce((a, x, j) => a + x * e[j], 0))); share[i]++; });
  }
  const stress = Float64Array.from(where, (_, i) => { const [a, b, c, d, e, f] = six.subarray(i * 6, i * 6 + 6).map((x) => x / share[i]); return Math.sqrt(0.5 * ((a - b) ** 2 + (b - c) ** 2 + (c - a) ** 2) + 3 * (d * d + e * e + f * f)); });
  let moves = 0, peak = 0;
  where.forEach((w, i) => {
    moves = Math.max(moves, Math.hypot(u[i * 3], u[i * 3 + 1], u[i * 3 + 2]));
    // Right at a clamp the figure grows without end as the cubes shrink, so the peak is taken a cube and a half away.
    if (!hold.some((r) => inside(w, { at: r.at, reach: r.reach.map((x, k) => x + h[k] * 1.5) }))) peak = Math.max(peak, stress[i]);
  });
  const sample = (q) => {
    const g = [0, 1, 2].map((k) => (q[k] - box.min[k]) / h[k]), b = g.map((x, k) => Math.min(n[k] - 1, Math.max(0, Math.floor(x))));
    let s = 0, w = 0;
    for (const [a, c, e] of CORNERS) { const i = id[node(b[0] + a, b[1] + c, b[2] + e)], f = [a, c, e].reduce((m, x, k) => m * Math.max(0.02, x ? g[k] - b[k] : 1 - g[k] + b[k]), 1); if (i >= 0) { s += stress[i] * f; w += f; } }
    return w ? s / w : 0;
  };
  return { moves, peak, sample, cubes: cells.length, turns };
}

async function main(args) {
  const at = args.indexOf("--size"), size = at < 0 ? undefined : Number(args.splice(at, 2)[1]), [dir, ...ids] = args;
  if (!dir) { console.error("Which package? node scripts/model-stress.mjs path/to/package [test id …] [--size 1.5]"); process.exit(2); }
  const file = join(dir, "model.json"), model = JSON.parse(readFileSync(file, "utf8")), values = valuesOf(model), { Manifold, Mesh } = await manifold();
  const bytes = (f) => { const b = readFileSync(join(dir, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };
  for (const test of (model.tests || []).filter((t) => t.push && t.part && (!ids.length || ids.includes(t.id)))) {
    const part = model.parts.find((p) => p.id === test.part), made = model.materials?.[part.material];
    if (!(made?.stiffness && made?.strength)) throw new Error(`${part.id}'s material needs a stiffness and a strength, in MPa`);
    const mesh = readStl(bytes(part.mesh)), place = (r) => ({ at: vec(r.at, values), reach: vec(r.reach, values), force: r.force && vec(r.force, values) });
    // About 50,000 cubes, none under 1.5 mm, and three or more through the thinnest way: fewer make a plate too stiff.
    const long = measure(mesh).size, fits = size || Math.min(Math.max(1.5, Math.cbrt((long[0] * long[1] * long[2]) / 50000)), Math.max(0.5, Math.min(...long) / 3));
    const got = solve(mesh, { hold: test.hold.map((r) => ({ ...place(r), only: r.only })), push: test.push.map(place), stiffness: made.stiffness, size: fits });
    const of = { safety: made.strength / got.peak, moves: got.moves, peak: got.peak }, short = (x, way = Math.ceil) => { const u = 10 ** (Math.floor(Math.log10(x)) - 1); return Number((way(x / u - (way === Math.ceil ? 1e-9 : -1e-9)) * u).toPrecision(2)); }; // Two digits, never rounded to the kinder side.
    for (const f of test.figures) if (Object.hasOwn(of, f.of)) f.value = short(of[f.of], f.of === "safety" ? Math.floor : Math.ceil);
    // The picture: the part's surface in triangles of a few mm, each with its stress.
    const solid = new Manifold(new Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.triangles })).refineToLength(Math.max(3, Math.max(...long) / 36)), g = solid.getMesh();
    const fine = readStl(writeStl({ positions: g.vertProperties, triangles: g.triVerts })), list = new Float32Array(fine.triangles.length / 3);
    for (let i = 0; i < list.length; i++) list[i] = got.sample([0, 1, 2].map((k) => [0, 1, 2].reduce((s, c) => s + fine.positions[fine.triangles[i * 3 + c] * 3 + k] / 3, 0)));
    test.field = { mesh: `tests/${test.id}.stl`, values: `tests/${test.id}.f32`, unit: "MPa", max: short(got.peak) };
    test.with = values; test.by = "Open Relics model-stress, finite elements"; test.on = new Date().toISOString().slice(0, 10);
    mkdirSync(join(dir, "tests"), { recursive: true });
    writeFileSync(join(dir, test.field.mesh), new Uint8Array(writeStl(fine))); writeFileSync(join(dir, test.field.values), new Uint8Array(list.buffer));
    console.log(`${test.id}: peak ${got.peak.toFixed(2)} MPa of ${made.strength}, moves ${got.moves.toFixed(2)} mm, safety factor ${of.safety.toFixed(1)} (${got.cubes} cubes, ${got.turns} turns, ${list.length} triangles)`);
  }
  writeFileSync(file, `${tidy(model)}\n`);
}
if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await main(process.argv.slice(2));
