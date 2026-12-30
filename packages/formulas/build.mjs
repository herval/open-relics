// Puts the engine in dist: Formualizer's WebAssembly as its own package has it, with its license.
import { copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const theirs = (path) => fileURLToPath(import.meta.resolve(`formualizer/pkg/${path}`));
mkdirSync(here("dist"), { recursive: true });
copyFileSync(theirs("formualizer_wasm_bg.wasm"), here("dist/engine.wasm"));
copyFileSync(theirs("LICENSE-MIT"), here("dist/engine.LICENSE"));
copyFileSync(here("../../LICENSE"), here("dist/LICENSE"));
