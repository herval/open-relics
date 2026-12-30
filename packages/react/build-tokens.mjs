// Puts the code that makes a design system's tokens.css in dist: scripts/tokens-css.mjs without its command, so that it
// runs in a browser too and there's one copy of it to look after.
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, "../../scripts/tokens-css.mjs"), "utf8");
const [from, to] = [script.indexOf("\nconst isObj ="), script.indexOf("\nif (existsSync(process.argv[1]")];
const code = script.slice(from, to).trim();
if (from < 0 || to < from || /"node:|\bprocess\.|^import\b/m.test(code))
  throw Error("scripts/tokens-css.mjs isn't laid out as build-tokens.mjs expects.");
writeFileSync(join(here, "dist/tokens-css.js"), "// From scripts/tokens-css.mjs.\n" + code + "\n");
cpSync(join(here, "src/tokens-css.d.ts"), join(here, "dist/tokens-css.d.ts"));
