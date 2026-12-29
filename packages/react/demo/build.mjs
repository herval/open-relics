import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Keep the demo usable from file:// and include only the repository fixtures.
function readFiles(dir, prefix = "") {
  const files = {};
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) Object.assign(files, readFiles(dir + "/" + entry.name, path + "/"));
    else if (entry.isFile()) files[path] = readFileSync(dir + "/" + entry.name, "utf8");
  }
  return files;
}
const examples = ["dashboard-grid", "dashboard-html", "doc", "page", "canvas", "slides", "sheet", "sheet-charts", "whiteboard", "quiz"];
const files = Object.fromEntries(examples.map((name) => [name, readFiles("../../examples/" + name)]));
await build({
  entryPoints: ["demo/main.jsx"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  outdir: "demo/build",
  define: { EXAMPLES: JSON.stringify(files) },
  // It says where the sheet editor's engine is itself.
  logOverride: { "empty-import-meta": "silent" },
});
// A page at file:// can't fetch a file, but it can run one: what calculates a sheet's formulas is in a script of its own,
// which the page asks for when a sheet is edited.
const engine = readFileSync(fileURLToPath(import.meta.resolve("@open-relics/react/editor/engine.wasm")));
writeFileSync("demo/build/engine.js", `window.ENGINE = "data:application/wasm;base64,${engine.toString("base64")}";\n`);
