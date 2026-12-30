// Puts the editors' pages in dist/editor, once tsc has made the rest. An editor runs in a frame that has no origin and loads
// nothing, so its page is one HTML file with its script and its styles in it, and that's a string which a module exports.
// The sheet editor's calculator is a script of its own, which a page asks for when a sheet has formulas. The engine that it
// needs is in @open-relics/formulas: an app has that only if people edit sheets in it.
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const browsers = ["chrome120", "firefox121", "safari17"];
const here = dirname(fileURLToPath(import.meta.url));
const engine = dirname(dirname(fileURLToPath(import.meta.resolve("formualizer"))));
const patterns = dirname(dirname(fileURLToPath(import.meta.resolve("re2js"))));
{
  const { outputFiles } = await build({
    absWorkingDir: here,
    entryPoints: ["dist/editor/calc/worker.js"],
    write: false,
    bundle: true,
    minify: true,
    format: "iife",
    charset: "utf8",
    target: browsers,
    legalComments: "none",
    // Its own start loads the WebAssembly by itself, which a frame that loads nothing can't.
    plugins: [
      {
        name: "engine",
        setup: (on) =>
          on.onResolve({ filter: /formualizer_wasm\.js$/ }, () => ({
            path: join(engine, "pkg/formualizer_wasm_bg.js"),
          })),
      },
    ],
  });
  writeFileSync(
    join(here, "dist/editor/calculator.js"),
    `// The sheet editor's calculator, made by build-editor.mjs from src/editor/calc. And how long its engine is.\nexport default ${JSON.stringify(outputFiles[0].text)};\nexport const engineSize = ${statSync(join(engine, "pkg/formualizer_wasm_bg.wasm")).size};\n`,
  );
  const licenses = [
    [engine, "LICENSE-MIT"],
    [patterns, "LICENSE"],
  ].map(([at, file]) => {
    const { name, version, license } = JSON.parse(readFileSync(join(at, "package.json"), "utf8"));
    return `${name} ${version} (${license})\n\n${readFileSync(join(at, file), "utf8").trim()}\n`;
  });
  writeFileSync(join(here, "dist/editor/calculator.LICENSE"), licenses.join(`\n${"-".repeat(80)}\n\n`));
}

// What a reader and an editor both draw is JSX, and a frame has no React: there it makes the drawing itself.
const drawing = {
  name: "drawing",
  setup: (on) =>
    on.onResolve({ filter: /^react(-dom)?(\/|$)/ }, ({ path, importer }) =>
      path === "react/jsx-runtime"
        ? { path: join(here, "dist/editor/frame/jsx.js") }
        : { errors: [{ text: `${importer} has ${path}, and an editor's frame has no React.` }] },
    ),
};
const pages = [
  { name: "whiteboard", folder: "board", title: "Whiteboard" },
  { name: "slides", folder: "deck", title: "Slides" },
  // Its calculator is a worker, of a script that the app gives it, and WebAssembly.
  { name: "sheet", folder: "sheet", title: "Sheet", runs: "'wasm-unsafe-eval'", workers: "worker-src blob:" },
];
for (const { name, folder, title, runs, workers } of pages) {
  const { outputFiles } = await build({
    absWorkingDir: here,
    stdin: {
      resolveDir: join(here, "dist/editor/frame"),
      contents: `import { listen } from "./page.js"; import { hears } from "./${folder}/main.js"; listen(hears);`,
    },
    entryPoints: [`src/editor/frame/${folder}/${folder}.css`],
    entryNames: "[name]",
    outdir: "page",
    write: false,
    bundle: true,
    minify: true,
    format: "iife",
    charset: "utf8",
    target: browsers,
    legalComments: "none",
    plugins: [drawing],
  });
  const text = (ending) => outputFiles.find((file) => file.path.endsWith(ending)).text.trim();
  // In a page, <!-- in a string or a pattern would be read as HTML's.
  const [script, style] = [text(".js").replaceAll("<!--", "\\x3C!--"), text(".css")];
  if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw Error(`${name}: a tag in it would end it early.`);
  // Only this script runs, so nothing that's in a package can, and nothing is loaded from anywhere.
  const policy = [
    "default-src 'none'",
    `script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'${runs ? ` ${runs}` : ""}`,
    ...(workers ? [workers] : []),
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "font-src data: blob:",
    "media-src data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const html =
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${title}</title><style>${style}</style></head>` +
    `<body><script>${script}</script></body></html>\n`;
  writeFileSync(
    join(here, `dist/editor/${name}.js`),
    `// The ${name} editor's page, made by build-editor.mjs from src/editor/frame.\nexport default ${JSON.stringify(html)};\n`,
  );
}

// The same for an app that has a page for one already (standalone/): a module that has all of it but React, and its styles.
await build({
  absWorkingDir: here,
  entryPoints: pages.flatMap(({ name, folder }) => [
    { in: `dist/editor/standalone/${name}.js`, out: name },
    { in: `src/editor/frame/${folder}/${folder}.css`, out: name },
  ]),
  outdir: "dist/editor/standalone",
  allowOverwrite: true,
  bundle: true,
  format: "esm",
  charset: "utf8",
  target: browsers,
  legalComments: "none",
  external: ["../calculator.js"],
  plugins: [drawing],
});
