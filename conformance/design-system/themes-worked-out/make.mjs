// The package of the case themes, with no tokens.css: a host draws what the tokens come to, and that's the same.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { filesOf } from "../../check.mjs";

const themes = new URL("../themes/", import.meta.url);
export const { "tokens.css": written, ...files } = filesOf(fileURLToPath(new URL("package", themes)));
export const { rule, ...expect } = JSON.parse(readFileSync(new URL("expect.json", themes), "utf8"));
