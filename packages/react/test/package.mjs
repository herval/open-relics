// Pack once, then compile, render and bundle from a clean app outside this workspace.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { openOffice } from "./office-file.mjs";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const app = mkdtempSync(join(tmpdir(), "open-relics-consumer-"));
const [name, formulas] = ["@open-relics/react", "@open-relics/formulas"];
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const manifest = read(join(root, "packages/react/package.json"));
const apart = read(join(root, "packages/formulas/package.json"));
const lock = read(join(root, "package-lock.json")).packages;
const run = (cwd, ...args) =>
  execFileSync(process.execPath, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

try {
  const npm = process.env.npm_execpath;
  assert.ok(npm, "Run npm run test:package from the repository root");
  const packed = (which, { publishConfig }, folder) => {
    const [pack] = JSON.parse(run(root, npm, "pack", "--workspace", which, "--json", "--pack-destination", app));
    assert.equal(pack.name, which);
    assert.equal(pack.version, lock[folder].version);
    assert.equal(publishConfig.access, "public");
    assert.equal(publishConfig.registry, "https://registry.npmjs.org/");
    assert.deepEqual(pack.bundled, []);
    return pack;
  };
  const pack = packed(name, manifest, "packages/react");
  for (const { path } of pack.files) {
    assert.match(path, /^((README|CHANGELOG)\.md|package\.json|dist\/LICENSE|dist\/[\w./-]+\.(js|d\.ts)|dist\/model\/(viewer\.css|manifold\.(wasm|LICENSE))|dist\/(editor\/calculator|office\/command-page)\.LICENSE|dist\/editor\/standalone\/\w+\.css|src\/([\w-]+\.css|styles\.d\.ts))$/);
  }
  // The engine of a sheet's formulas is a package of its own, which only an app that wants it gets. The calculator is made
  // for the version that's in there.
  const extra = packed(formulas, apart, "packages/formulas");
  assert.deepEqual(extra.files.map(({ path }) => path).sort(), [
    ...["README.md", "dist/LICENSE", "dist/engine.LICENSE", "dist/engine.wasm", "index.d.ts", "index.js", "package.json"],
  ]);
  assert.equal(apart.devDependencies.formualizer, manifest.devDependencies.formualizer);
  assert.equal(manifest.peerDependencies[formulas], `^${apart.version}`);
  assert.equal(manifest.peerDependenciesMeta[formulas].optional, true);

  const deps = manifest.devDependencies;
  const consumer = {
    private: true,
    type: "module",
    dependencies: {
      [name]: "file:./" + pack.filename,
      react: deps.react,
      "react-dom": deps["react-dom"],
      "@types/react": lock["node_modules/@types/react"].version,
      "@types/react-dom": lock["node_modules/@types/react-dom"].version,
    },
  };
  writeFileSync(join(app, "package.json"), JSON.stringify(consumer));
  run(app, npm, "install", "--ignore-scripts", "--no-fund", "--no-audit", "--prefer-offline");
  const installed = join(app, "node_modules", name);
  assert.equal(read(join(installed, "package.json")).version, pack.version);
  assert.deepEqual(readFileSync(join(installed, "dist/LICENSE")), readFileSync(join(root, "LICENSE")));
  assert.equal(existsSync(join(app, "node_modules", formulas)), false);

  const entries = {
    styles: `import { RelicView, type Files, type Host } from "@open-relics/react"
      export const View = (files: Files, host?: Host) => <RelicView files={files} host={host} />`,
    dashboard: `import { Dashboard, readGrid } from "@open-relics/react"
      export const Grid = (text: string) => <Dashboard model={readGrid(text)} />`,
    widgets: `import { Chart, DashboardGrid, Diagram, Filter, HtmlPanel, LinkCard, List, MetricPanel, Options,
      Table, TaskList, Tasks, TextBlock, type Panel, type WidgetAction } from "@open-relics/react"
      const act: WidgetAction = async (what, index, label) => Boolean(what && index >= 0 && label)
      export function Widgets({ panels }: { panels: Panel[] }) {
        return <DashboardGrid panels={panels} renderPanel={panel => {
          const data = panel.data ?? {}
          switch (panel.type) {
            case "metric": return <MetricPanel data={data} />
            case "chart": return <Chart data={data} onZoom={(from, to) => console.log(to - from)} />
            case "table": return <Table data={data} manualSort={{ by: null, onSort: console.log }} />
            case "diagram": return <Diagram data={data} />
            case "filter": return <Filter label={panel.id} values={["web"]} onChange={console.log} />
            case "list": return <List data={data} onAction={act} />
            case "options": return <Options data={data} onAction={act} />
            case "link": return <LinkCard data={data} />
            case "html": return <HtmlPanel panel={panel} data={data} host={{ renderFrame: f => f.title }} />
            case "tasks": return <Tasks data={data} />
            default: return <TextBlock><TaskList items={[1]} renderItem={i => <li key={i}>{i}</li>} /></TextBlock>
          }
        }} />
      }`,
    metric: `import { Metric } from "@open-relics/react"
      export const Orders = () => <Metric value={0} series={[1, null, 0]} />`,
    model: `import start from "@open-relics/react/model/manifold"
      import { mountModel, type ModelOptions } from "@open-relics/react/model"
      export const show = (at: HTMLElement, model: object, read: ModelOptions["read"]) => mountModel(at, {
        model, read, kernel: async () => { const k = await start(); k.setup(); return k },
        scene: () => import("@open-relics/react/model/scene"),
      })`,
    editor: `import type { Files } from "@open-relics/react"
      import { RelicEditor, editorOf, type FramedName, type RelicChange } from "@open-relics/react/editor"
      import sheet from "@open-relics/react/editor/sheet"
      import slides from "@open-relics/react/editor/slides"
      import whiteboard from "@open-relics/react/editor/whiteboard"
      export const pages: Record<FramedName, string> = { sheet, slides, whiteboard }
      type Save = (files: Files, change: RelicChange) => Promise<void>
      export const Edit = ({ files, save }: { files: Files, save: Save }) =>
        <>{editorOf(files)} <RelicEditor files={files} onChange={save} /></>`,
    alone: `import { openEditor as sheet } from "@open-relics/react/editor/standalone/sheet"
      import { openEditor as slides } from "@open-relics/react/editor/standalone/slides"
      import { openEditor as whiteboard, type OpenEditor, type OpenProps } from "@open-relics/react/editor/standalone/whiteboard"
      export const open = (at: Omit<OpenProps, "files">, text: string): Promise<OpenEditor>[] =>
        [sheet({ ...at, files: { "sheet.json": text } }), slides({ ...at, files: { "index.html": text } }), whiteboard({ ...at, files: { "board.json": text } })]`,
    office: `import type { Files } from "@open-relics/react"
      import { docToDocx, type DocxOptions } from "@open-relics/react/docx"
      import { deckToPptx, type Lost, type OfficeFile } from "@open-relics/react/pptx"
      export async function save(files: Files, options: DocxOptions): Promise<Blob> {
        const made: OfficeFile = "doc.md" in files ? await docToDocx(files, options) : await deckToPptx(files, options)
        made.lost.forEach(({ kind, name }: Lost) => console.log(kind, name))
        return new Blob([made.bytes as Uint8Array<ArrayBuffer>], { type: made.type })
      }`,
  };
  for (const [style, code] of Object.entries(entries)) {
    writeFileSync(join(app, style + ".tsx"), `import "@open-relics/react/${{ widgets: "dashboard", editor: "styles", alone: "editor/standalone/whiteboard", office: "styles" }[style] ?? style}.css"\n` + code);
  }
  writeFileSync(join(app, "server.tsx"), `
    import { renderToStaticMarkup } from "react-dom/server"
    import { Metric, RelicView, officialReaders } from "@open-relics/react"
    const html = renderToStaticMarkup(<><Metric value={42} /><RelicView files={{"doc.md": "# Delivered"}} /></>)
    if (officialReaders.length !== 7 || !html.includes("Delivered") || !html.includes("42")) throw Error(html)
  `);
  // The 3D viewer loads by its public paths, and the kernel in the package starts with the .wasm beside it.
  writeFileSync(join(app, "model-check.mjs"), `
    import { readFileSync } from "node:fs"
    import { fileURLToPath } from "node:url"
    import start from "@open-relics/react/model/manifold"
    import { mountModel } from "@open-relics/react/model"
    import { mountScene } from "@open-relics/react/model/scene"
    const k = await start({ wasmBinary: readFileSync(fileURLToPath(import.meta.resolve("@open-relics/react/model/manifold.wasm"))) })
    k.setup()
    if (typeof mountModel !== "function" || typeof mountScene !== "function" || Math.round(k.Manifold.cube([2, 3, 4]).volume()) !== 24) throw Error("The 3D viewer")
  `);
  const entryPoints = Object.keys(entries).map((s) => s + ".tsx");
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
  const compile = (...files) => {
    const how = ["--module", "nodenext", "--target", "es2022", "--jsx", "react-jsx", "--strict", "--noUncheckedSideEffectImports"];
    execFileSync(process.execPath, [tsc, ...how, "--outDir", "out", ...files], { cwd: app, stdio: "inherit" });
  };
  compile(...entryPoints, "server.tsx");
  run(app, "out/server.js");
  run(app, "model-check.mjs");
  assert.match(readFileSync(join(installed, "dist/model/manifold.LICENSE"), "utf8"), /Apache License/);
  assert.match(readFileSync(join(installed, "dist/model/three.js"), "utf8").slice(0, 2000), /The MIT License/);
  const calculator = readFileSync(join(installed, "dist/editor/calculator.LICENSE"), "utf8");
  for (const each of ["formualizer", "re2js"]) assert.match(calculator, new RegExp(`^${each} `, "m"));

  // The command that a package brings along. What its page is bundled from comes with its licenses.
  const command = join(app, "node_modules/.bin/open-relics-export");
  const printed = execFileSync(command, [join(root, "examples/doc"), "plan"], { cwd: app, encoding: "utf8" });
  assert.match(printed, /^Wrote .*plan\.docx \(\d+ KB\)/);
  assert.match(openOffice(readFileSync(join(app, "plan.docx"))).get("word/document.xml"), /Launch plan/);
  const licenses = readFileSync(join(installed, "dist/office/command-page.LICENSE"), "utf8");
  for (const each of ["css-tree", "htmlparser2", "markdown-it", "react-dom"]) assert.match(licenses, new RegExp(`^${each} `, "m"));

  const result = await build({
    absWorkingDir: app, entryPoints, bundle: true, jsx: "automatic", format: "esm", platform: "browser",
    minify: true, outdir: "build", write: false, metafile: true, external: ["node:*"],
  });
  for (const [entry, selector] of [["styles", ".or-reader"], ["dashboard", ".or-dashboard"], ["widgets", ".or-options-grid"], ["metric", ".or-metric"], ["model", ".mv"], ["editor", ".or-editor"], ["alone", ".is-typed"]]) {
    const css = result.outputFiles.find((f) => basename(f.path) === entry + ".css");
    assert.ok(css?.text.includes(selector), `Missing ${selector} in ${entry}.css`);
  }

  // Rendering individual widgets must not pull in the file readers or their parsers.
  // And only an app that asks for the 3D viewer gets three.js and Manifold, for Office files what writes them, or an editor.
  for (const entry of ["styles", "dashboard", "widgets", "metric"]) {
    const inputs = result.metafile.outputs["build/" + entry + ".js"].inputs;
    for (const file of Object.keys(inputs)) assert.doesNotMatch(file, /dist\/(model|office|editor)\//);
  }
  // An editor comes in when one opens, and what calculates formulas for a sheet that has some.
  const late = (end) => {
    const [, { imports }] = Object.entries(result.metafile.inputs).find(([file]) => file.endsWith(end));
    return imports.filter(({ kind }) => kind === "dynamic-import").map(({ path }) => path.split("dist/editor/")[1]);
  };
  assert.deepEqual(late("dist/editor/kinds.js"), [
    "whiteboard.js", "slides.js", "sheet.js", "doc/editor.js", "dashboard/editor.js", "canvas/editor.js", "page/editor.js",
    "page/all.js",
  ]);
  assert.deepEqual(late("dist/editor/index.js"), ["calculator.js"]);
  for (const entry of ["metric", "widgets"]) {
    const inputs = result.metafile.outputs["build/" + entry + ".js"].inputs;
    for (const [file, input] of Object.entries(inputs)) {
      if (input.bytesInOutput) assert.doesNotMatch(file, /node_modules\/(css-tree|htmlparser2|markdown-it|mdn-data)\//);
    }
  }

  // And one that wants its sheets' formulas calculated.
  run(app, npm, "install", "--ignore-scripts", "--no-fund", "--no-audit", "--prefer-offline", "./" + extra.filename);
  writeFileSync(join(app, "formulas.tsx"), `import { engineUrl } from "@open-relics/formulas"
    import { RelicEditor, type RelicEditorProps } from "@open-relics/react/editor"
    export const Edit = (props: RelicEditorProps) => <RelicEditor {...props} engineUrl={engineUrl} />`);
  writeFileSync(join(app, "engine-check.mjs"), `
    import { readFileSync } from "node:fs"
    import { fileURLToPath } from "node:url"
    import { engineUrl } from "@open-relics/formulas"
    import { engineSize } from "./node_modules/@open-relics/react/dist/editor/calculator.js"
    if (engineUrl !== import.meta.resolve("@open-relics/formulas/engine.wasm")) throw Error(engineUrl)
    const engine = readFileSync(fileURLToPath(engineUrl))
    if (!WebAssembly.validate(engine) || engine.length !== engineSize) throw Error("The engine: " + engine.length)
  `);
  compile("formulas.tsx");
  run(app, "engine-check.mjs");
  const beside = join(app, "node_modules", formulas);
  assert.deepEqual(readFileSync(join(beside, "dist/LICENSE")), readFileSync(join(root, "LICENSE")));
  assert.match(readFileSync(join(beside, "dist/engine.LICENSE"), "utf8"), /^MIT License[^]*Formualizer contributors/);
  // Bundlers put it beside an app's scripts when it's asked for in these words.
  assert.match(readFileSync(join(beside, "index.js"), "utf8"), /new URL\("\.\/dist\/engine\.wasm", import\.meta\.url\)/);

  console.log(`Verified ${pack.id} and ${extra.id} in a clean React ${deps.react} app (TypeScript, server rendering, JS and CSS bundles).`);
  for (const { filename, size, integrity } of [extra, pack]) {
    copyFileSync(join(app, filename), join(root, filename));
    console.log(`${filename}  ${size} bytes  ${integrity}`);
  }
} finally {
  rmSync(app, { recursive: true, force: true });
}
