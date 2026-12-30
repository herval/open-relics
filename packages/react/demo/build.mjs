import { readdirSync, readFileSync } from "node:fs";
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
const examples = ["dashboard-grid", "dashboard-html", "doc", "page", "canvas", "slides", "design-system-slides", "sheet", "sheet-charts", "whiteboard", "quiz", "design-system"];
const files = Object.fromEntries(examples.map((name) => [name, readFiles("../../examples/" + name)]));
await build({
  entryPoints: ["demo/main.jsx"],
  bundle: true,
  minify: true,
  jsx: "automatic",
  outdir: "demo/build",
  define: { EXAMPLES: JSON.stringify(files) },
});
