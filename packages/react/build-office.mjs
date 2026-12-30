// Puts the export command in dist/office, once tsc has made the rest: the command as it is, and the page it opens in
// Chrome as one file with all it needs, and the licenses of the packages in it.
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url)),
  to = join(here, "dist/office");
const page = join(to, "command-page.js");
const { metafile } = await build({
  absWorkingDir: here,
  entryPoints: [page],
  outfile: page,
  allowOverwrite: true,
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  legalComments: "none",
  define: { "process.env.NODE_ENV": '"production"' },
  metafile: true,
});
cpSync(join(here, "src/office/command.js"), join(to, "command.js"));

const packages = new Set(
  Object.keys(metafile.inputs).flatMap((file) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(file) ?? []),
);
const licenses = [...packages].sort().map((path) => {
  const at = join(here, ...path.split("/"));
  const { name, version, license } = JSON.parse(readFileSync(join(at, "package.json"), "utf8"));
  const file = readdirSync(at).find((name) => /^licen[cs]e/i.test(name));
  if (!file) throw Error(`${name} has no license file in ${at.split(sep).join("/")}`);
  return `${name} ${version} (${license})\n\n${readFileSync(join(at, file), "utf8").trim()}\n`;
});
if (!existsSync(page) || !licenses.length) throw Error("The command's page wasn't made.");
writeFileSync(join(to, "command-page.LICENSE"), licenses.join(`\n${"-".repeat(80)}\n\n`));
