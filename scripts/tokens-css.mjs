#!/usr/bin/env node
// A design system's tokens.json as the CSS its followers load (draft: Design system).
//
//   node scripts/tokens-css.mjs path/to/system          writes its tokens.css
//   node scripts/tokens-css.mjs path/to/system --print  says it instead
//
// tokensCss(tokens, title) gives { css, problems }: a value that can't be used is left out of the CSS and named.
// Nothing in a value can end the declaration it goes in: names, colors, lengths and font stacks are each checked.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const ALIAS = /^\{([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\}$/;
const COLOR = /^(#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|(rgba?|hsla?|hwb|oklch|oklab|lch|lab|color)\([a-z0-9 .,%/+-]*\))$/i;
const LENGTH = /^-?(\d+|\d*\.\d+)(px|rem|em|%)?$/;
const PLAIN = /^[A-Za-z0-9 #%(),./+_-]{1,400}$/;
const STACK = /^[^;{}<>\\()]{1,200}$/;
const FILE = /^(?!\/)(?!.*(^|\/)\.)[A-Za-z0-9 _.~@+/-]{1,200}$/;
const FORMATS = { woff2: "woff2", woff: "woff", ttf: "truetype", otf: "opentype" };

const css = (name) => name.replace(/\./g, "\\.");
const length = (v) => (typeof v === "number" ? (v === 0 ? "0" : `${v}px`) : v);
const lengthOk = (v) => (typeof v === "number" ? Number.isFinite(v) : typeof v === "string" && LENGTH.test(v));
const balanced = (s) => { let n = 0; for (const c of s) if (c === "(") n++; else if (c === ")" && --n < 0) return false; return n === 0; };
const plainOk = (v) => typeof v === "number" || (typeof v === "string" && PLAIN.test(v) && balanced(v) && !/\b(url|var|expression)\s*\(/i.test(v));

export function tokensCss(tokens, title) {
  const problems = [];
  const say = (p) => void problems.push(p);
  if (!isObj(tokens)) return { css: "", problems: ["tokens.json is an object: { color, type, spacing, radius }."] };
  const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);

  // Every token but a type style is one --name, so a name is used once.
  const taken = new Set();
  const takes = (family, t) => {
    if (typeof t.name !== "string" || !NAME.test(t.name)) return say(`${family}: a token's name is letters, digits and _ . -, not ${JSON.stringify(t.name)}`), false;
    if (taken.has(t.name)) return say(`${family}: ${t.name} is the name of another token`), false;
    taken.add(t.name);
    return true;
  };

  const themes = list(tokens.color?.themes).filter((t) => (typeof t.id === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(t.id) ? true : (say(`color.themes: an id is small letters, digits, _ and -, not ${JSON.stringify(t.id)}`), false)));
  if (!themes.length) themes.push({ id: "light" });
  const ids = themes.map((t) => t.id), first = ids[0];
  const perTheme = (family, t) => {
    if (!isObj(t.value)) return { [first]: t.value };
    for (const k of Object.keys(t.value)) if (!ids.includes(k)) say(`${family}: ${t.name} has a value for ${k}, which isn't a theme`);
    return Object.fromEntries(ids.filter((k) => t.value[k] !== undefined).map((k) => [k, t.value[k]]));
  };
  const out = Object.fromEntries(ids.map((k) => [k, []]));

  // Colors: a value for each theme, the first theme's where one is left out; or another color's name in braces.
  const colors = new Map();
  for (const t of list(tokens.color?.tokens)) if (takes("color", t)) colors.set(t.name, { plain: !isObj(t.value), by: perTheme("color", t) });
  const at = (name, theme) => { const by = colors.get(name)?.by; return by?.[theme] ?? by?.[first]; };
  const resolve = (name, theme) => {
    const seen = new Set();
    for (let n = name; ; ) {
      if (seen.has(n)) return { wrong: `goes round to itself` };
      seen.add(n);
      const v = at(n, theme);
      if (v === undefined) return { wrong: colors.has(n) ? `has no value in ${first}` : `is the color ${n}, which isn't there` };
      const alias = typeof v === "string" && ALIAS.exec(v);
      if (!alias) return typeof v === "string" && COLOR.test(v) ? { value: v, through: [...seen] } : { wrong: `is ${JSON.stringify(v)}: a hex, rgb(), hsl(), oklch() or the like, or another color's {name}` };
      n = alias[1];
    }
  };
  for (const [name, { plain, by }] of colors) {
    const wrong = ids.map((k) => [k, resolve(name, k).wrong]).find(([, w]) => w);
    if (wrong) { say(`color: ${name} ${wrong[1]} (${wrong[0]})`); continue; }
    for (const k of ids) {
      const v = by[k] ?? (k === first ? undefined : null);
      if (v == null) continue;
      const alias = ALIAS.exec(v);
      out[k].push([name, alias ? `var(--${css(alias[1])})` : v]);
    }
    // An alias is worked out where it's declared, so one for every theme is said in each, and so is one that names a
    // color this theme changes.
    for (const k of ids.slice(1)) if (by[k] === undefined && ALIAS.test(by[first]) && (plain || resolve(name, k).through.some((n) => colors.get(n).by[k] !== undefined))) out[k].push([name, `var(--${css(ALIAS.exec(by[first])[1])})`]);
  }

  // The other families, each a list of single values. A shadow may change with the theme, as a color does.
  const root = [];
  for (const [family, f] of Object.entries(tokens)) {
    if (["color", "type"].includes(family) || !isObj(f) || !Array.isArray(f.tokens)) continue;
    const ok = ["spacing", "radius"].includes(family) ? lengthOk : plainOk;
    for (const t of list(f.tokens)) {
      if (!takes(family, t)) continue;
      const by = perTheme(family, t);
      if (by[first] === undefined || Object.values(by).some((v) => !ok(v))) { say(`${family}: ${t.name} is ${JSON.stringify(t.value)}, which isn't ${ok === lengthOk ? "a length" : "one plain CSS value"}`); continue; }
      const text = (v) => (ok === lengthOk ? length(v) : String(v));
      if (isObj(t.value)) for (const k of ids) { if (by[k] !== undefined) out[k].push([t.name, text(by[k])]); }
      else if (family === "shadow") out[first].push([t.name, text(by[first])]);
      else root.push([t.name, text(by[first])]);
    }
  }

  // Type: a --font-<key> for each family, a class for each style, and the fonts that come with it.
  const type = isObj(tokens.type) ? tokens.type : {}, families = isObj(type.families) ? type.families : {};
  const styles = [], faces = [];
  for (const [key, stack] of Object.entries(families)) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(key) || typeof stack !== "string" || !STACK.test(stack) || (stack.match(/"/g) || []).length % 2) say(`type.families: ${key} is ${JSON.stringify(stack)}, which isn't a font stack`);
    else root.push([`font-${key}`, stack]);
  }
  const named = new Set();
  for (const g of list(type.groups)) for (const s of list(g.styles)) {
    const family = s.family ?? g.family;
    if (typeof s.name !== "string" || !NAME.test(s.name)) { say(`type: a style's name is letters, digits and _ . -, not ${JSON.stringify(s.name)}`); continue; }
    if (named.has(s.name)) { say(`type: two styles are called ${s.name}`); continue; }
    named.add(s.name);
    if (!Object.hasOwn(families, family ?? "")) { say(`type: ${s.name} is set in ${JSON.stringify(family)}, which families doesn't have`); continue; }
    if (!lengthOk(s.fontSize)) { say(`type: ${s.name} has the size ${JSON.stringify(s.fontSize)}`); continue; }
    const says = [`font-family: var(--font-${family})`, `font-size: ${length(s.fontSize)}`];
    if (s.lineHeight !== undefined) { if (lengthOk(s.lineHeight)) says.push(`line-height: ${typeof s.lineHeight === "number" && s.lineHeight >= 10 ? `${s.lineHeight}px` : s.lineHeight}`); else say(`type: ${s.name} has the line height ${JSON.stringify(s.lineHeight)}`); }
    if (s.fontWeight !== undefined) { if (/^(normal|bold|[1-9]\d{0,3})$/.test(String(s.fontWeight))) says.push(`font-weight: ${{ normal: 400, bold: 700 }[s.fontWeight] ?? s.fontWeight}`); else say(`type: ${s.name} has the weight ${JSON.stringify(s.fontWeight)}`); }
    if (s.letterSpacing !== undefined) { if (lengthOk(s.letterSpacing)) says.push(`letter-spacing: ${length(s.letterSpacing)}`); else say(`type: ${s.name} has the letter spacing ${JSON.stringify(s.letterSpacing)}`); }
    if (["normal", "italic"].includes(s.fontStyle)) says.push(`font-style: ${s.fontStyle}`);
    styles.push(`.${/^\d/.test(s.name) ? `\\3${s.name[0]} ${css(s.name.slice(1))}` : css(s.name)} { ${says.join("; ")}; }`);
  }
  for (const f of list(type.fonts)) {
    const format = FORMATS[/\.([a-z0-9]+)$/i.exec(f.file ?? "")?.[1]?.toLowerCase()];
    if (typeof f.family !== "string" || !/^[^"\\;{}<>()\n]{1,100}$/.test(f.family) || !FILE.test(f.file ?? "") || !format) { say(`type.fonts: ${JSON.stringify(f.family)} names ${JSON.stringify(f.file)}, which isn't a woff2, woff, ttf or otf file of the package`); continue; }
    const weight = String(f.weight ?? "400"), style = f.style ?? "normal";
    if (!/^\d{1,4}( \d{1,4})?$/.test(weight) || !["normal", "italic", "oblique"].includes(style)) { say(`type.fonts: ${f.family} has the weight ${JSON.stringify(f.weight)} and the style ${JSON.stringify(f.style)}`); continue; }
    faces.push(`@font-face { font-family: "${f.family}"; src: url("${f.file}") format("${format}"); font-weight: ${weight}; font-style: ${style}; font-display: swap; }`);
  }

  const block = (sel, rows) => (rows.length ? `${sel} {\n${rows.map(([n, v]) => `  --${css(n)}: ${v};`).join("\n")}\n}\n` : "");
  const name = String(title || tokens.name || "Tokens").replace(/\*\//g, "").replace(/\s+/g, " ").trim();
  return {
    css: `/* ${name} — generated from tokens.json */\n${block(`:root, [data-theme="${first}"]`, out[first])}${ids.slice(1).map((k) => block(`[data-theme="${k}"]`, out[k])).join("")}${block(":root", root)}${[...styles, ...faces].map((l) => `${l}\n`).join("")}`,
    problems,
  };
}

// What a tokens.css says, to compare two: { "[data-theme=dark] --ink": "#fff", ".body": "…" }. For CSS written as above.
export function cssSays(text) {
  const said = {};
  for (const [, sel, body] of text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const on = sel.trim().replace(/\s+/g, " ").replace(/^:root, (\[data-theme=.*\])$/, "$1");
    if (on.startsWith("@font-face")) { said[`@font-face ${body.trim().replace(/\s+/g, " ")}`] = true; continue; }
    for (const d of body.split(/;(?=\s|$)/)) { const m = /^\s*([\w\\.-]+)\s*:\s*([\s\S]+?)\s*$/.exec(d); if (m) said[`${on} ${m[1]}`] = m[2].replace(/\s+/g, " "); }
  }
  return said;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, ...flags] = process.argv.slice(2);
  if (!dir) { console.error("Which system? node scripts/tokens-css.mjs path/to/system"); process.exit(2); }
  const read = (p) => { try { return JSON.parse(readFileSync(join(dir, p), "utf8")); } catch { return null; } };
  const { css: text, problems } = tokensCss(read("tokens.json"), read("design-system.json")?.title);
  for (const p of problems) console.error(p);
  if (flags.includes("--print")) process.stdout.write(text);
  else if (text) writeFileSync(join(dir, "tokens.css"), text);
  process.exit(problems.length ? 1 : 0);
}
