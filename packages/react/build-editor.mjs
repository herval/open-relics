// Puts the editors' pages in dist/editor, once tsc has made the rest. An editor runs in a frame that has no origin and loads
// nothing, so its page is one HTML file with its script and its styles in it, and that's a string which a module exports.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const pages = { whiteboard: "board", slides: "deck" };
for (const [name, folder] of Object.entries(pages)) {
  const { outputFiles } = await build({
    absWorkingDir: here,
    entryPoints: [`dist/editor/frame/${folder}/main.js`, `src/editor/frame/${folder}/${folder}.css`],
    entryNames: "[name]",
    outdir: "page",
    write: false,
    bundle: true,
    minify: true,
    format: "iife",
    charset: "utf8",
    target: ["chrome120", "firefox121", "safari17"],
    legalComments: "none",
  });
  const text = (ending) => outputFiles.find((file) => file.path.endsWith(ending)).text.trim();
  // In a page, <!-- in a string or a pattern would be read as HTML's.
  const [script, style] = [text(".js").replaceAll("<!--", "\\x3C!--"), text(".css")];
  if (/<\/script/i.test(script) || /<\/style/i.test(style)) throw Error(`${name}: a tag in it would end it early.`);
  // Only this script runs, so nothing that's in a package can, and nothing is loaded from anywhere.
  const policy = [
    "default-src 'none'",
    `script-src 'sha256-${createHash("sha256").update(script).digest("base64")}'`,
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
    `<title>${name === "slides" ? "Slides" : "Whiteboard"}</title><style>${style}</style></head>` +
    `<body><script>${script}</script></body></html>\n`;
  writeFileSync(
    join(here, `dist/editor/${name}.js`),
    `// The ${name} editor's page, made by build-editor.mjs from src/editor/frame.\nexport default ${JSON.stringify(html)};\n`,
  );
}
