// As much as the type allows. It's made here, since it's large and all alike.

import { tokensCss } from "../../../scripts/tokens-css.mjs";

const themes = Array.from({ length: 8 }, (_, i) => `theme-${i + 1}`);
const names = Array.from({ length: 500 }, (_, i) => `Part${String(i + 1).padStart(3, "0")}`);
// Token n in theme t, a color that no other is.
const color = (n, t) => ({ $value: { colorSpace: "srgb", components: [(n % 50) / 50, Math.floor(n / 50) / 40, t / 8] } });

const all = Array.from({ length: 2000 }, (_, n) => [`c${n}`, color(n, 0)]);
const tokens = { color: { $type: "color", ...Object.fromEntries(all) } };
// Each other theme changes the last of them.
const contexts = themes.map((name, t) => [name, t ? [{ color: { $type: "color", c1999: color(1999, t) } }] : []]);
const resolver = {
  version: "2025.10",
  sets: { base: { sources: [{ $ref: "design.tokens.json" }] } },
  modifiers: { theme: { default: themes[0], contexts: Object.fromEntries(contexts) } },
  resolutionOrder: [{ $ref: "#/sets/base" }, { $ref: "#/modifiers/theme" }],
};
const title = "As large as it gets";
const last = '<p><i class="check last" style="display: block; height: 20px; background-color: var(--color-c1999)"></i></p>\n';

export const files = {
  "design-system.json": JSON.stringify({ title }),
  "README.md": `# ${title}\n`,
  "design.tokens.json": JSON.stringify(tokens),
  "design.resolver.json": JSON.stringify(resolver),
  "tokens.css": tokensCss({ tokens, resolver, title }).css,
  ...Object.fromEntries(names.map((name, i) => [`components/${name}/preview.html`, i ? `<p>${name}</p>\n` : last])),
};
export const expect = {
  title,
  themes,
  components: names.map((name) => ({ name })),
  looks: { [themes[0]]: { last: "background-color: color(srgb 0.98 0.975 0)" } },
};
