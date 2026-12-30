// Puts the 3D model viewer (a draft type) in dist/model, once tsc has made the rest: scripts/model-viewer's files as they
// are, three.js as one file, and the Manifold kernel, each with its license. So an app gets them with no dependency more.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "../../scripts/model-build.mjs";
import "./build-tokens.mjs"; // Here, so that the build stays one command.

const here = dirname(fileURLToPath(import.meta.url)), to = join(here, "dist/model");
const viewer = join(here, "../../scripts/model-viewer"), kernel = dirname(fileURLToPath(import.meta.resolve("manifold-3d")));
mkdirSync(to, { recursive: true });
for (const f of ["viewer.js", "scene.js", "shape.js", "viewer.css"]) cpSync(join(viewer, f), join(to, f));
writeFileSync(join(to, "three.js"), await bundle());
for (const f of ["manifold.js", "manifold.wasm"]) cpSync(join(kernel, f), join(to, f));
cpSync(join(kernel, "LICENSE"), join(to, "manifold.LICENSE"));
for (const f of ["viewer", "scene", "manifold"]) cpSync(join(here, "src/model", `${f}.d.ts`), join(to, `${f}.d.ts`));
