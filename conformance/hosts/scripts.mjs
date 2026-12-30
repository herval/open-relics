// This repository's scripts as a host that writes: tokens.css from the tokens, and AGENTS.md from the names of the parts.

import { agentsMdOf } from "../../scripts/agents-md.mjs";
import { tokensCss } from "../../scripts/tokens-css.mjs";
import { filesOf } from "../check.mjs";

const isObj = (value) => !!value && typeof value === "object" && !Array.isArray(value);

/** Where a theme's own value of a token is: the first theme's in design.tokens.json, another's in its context. */
function valueIn(tree, path) {
  const token = path.reduce((at, key) => (isObj(at) ? at[key] : undefined), tree);
  return isObj(token) && "$value" in token ? token : undefined;
}

function write(folder, change) {
  const files = filesOf(folder);
  const read = (path) => (files[path] ? JSON.parse(files[path]) : undefined);
  const [marker, tokens, resolver] = ["design-system", "design.tokens", "design.resolver"].map((name) => read(`${name}.json`));
  if (change) {
    const { default: first, contexts } = resolver?.modifiers?.theme ?? {};
    const own = change.theme === first ? undefined : contexts?.[change.theme]?.find((source) => valueIn(source, change.token.split(".")));
    valueIn(own ?? tokens, change.token.split(".")).$value = change.value;
    files[own ? "design.resolver.json" : "design.tokens.json"] = JSON.stringify(own ? resolver : tokens, null, 2) + "\n";
    files["tokens.css"] = tokensCss({ tokens, resolver, read, fonts: marker.fonts, title: marker.title }).css;
  }
  files["AGENTS.md"] = agentsMdOf(Object.keys(files), read);
  return files;
}

export default {
  name: "This repository's scripts",
  levels: { "design-system": ["Host", "Editor"] },
  write,
};
