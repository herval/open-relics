#!/usr/bin/env node
// A design system's tokens as the CSS its followers load (draft: Design system). The tokens are in the W3C community
// group's format, version 2025.10: design.tokens.json, and design.resolver.json where there is more than one theme.
//
//   node scripts/tokens-css.mjs path/to/system          writes its tokens.css
//   node scripts/tokens-css.mjs path/to/system --print  says it instead
//
// tokensCss({ tokens, resolver, read, fonts, title }) gives { css, problems, hints, themes, tokens }: a value that can't be
// used is left out of the CSS and named. Nothing in a value can end the declaration it goes in: each is checked by its type.
// A hint is a mistake that shows somewhere else, such as a hex that isn't what a color's components come to.

import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const OURS = "open-relics"; // our key in $extensions
const WEIGHTS = { thin: 100, hairline: 100, "extra-light": 200, "ultra-light": 200, light: 300, normal: 400, regular: 400, book: 400, medium: 500, "semi-bold": 600, "demi-bold": 600, bold: 700, "extra-bold": 800, "ultra-bold": 800, black: 900, heavy: 900, "extra-black": 950, "ultra-black": 950 };
const COMPOSITE = ["border", "gradient", "shadow", "transition", "typography"];
const LINES = ["solid", "dashed", "dotted", "double", "groove", "ridge", "outset", "inset"];
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-(serif|sans-serif|monospace|rounded)|-apple-system|BlinkMacSystemFont)$/;
const FORMATS = { woff2: "woff2", woff: "woff", ttf: "truetype", otf: "opentype" };
// Each color space: how CSS writes it, and the largest and smallest each component can be.
const unit = [[0, 1], [0, 1], [0, 1]], xyz = [[-9, 9], [-9, 9], [-9, 9]], hue = [0, 360], cent = [0, 100], any = [-1e3, 1e3], up = [0, 1e3];
const SPACES = {
  srgb: ["color", unit], "srgb-linear": ["color", unit], "display-p3": ["color", unit], "a98-rgb": ["color", unit], "prophoto-rgb": ["color", unit], rec2020: ["color", unit], "xyz-d65": ["color", xyz], "xyz-d50": ["color", xyz],
  hsl: ["hsl", [hue, cent, cent], ["", "%", "%"]], hwb: ["hwb", [hue, cent, cent], ["", "%", "%"]],
  lab: ["lab", [cent, any, any]], lch: ["lch", [cent, up, hue]], oklab: ["oklab", [[0, 1], any, any]], oklch: ["oklch", [[0, 1], up, hue]],
};
const trim = (n) => String(Math.round(n * 1e5) / 1e5);
const merge = (a, b) => {
  if (!isObj(a) || !isObj(b) || "$value" in b || "$value" in a || "$ref" in b) return b;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = Object.hasOwn(a, k) ? (k.startsWith("$") ? b[k] : merge(a[k], b[k])) : b[k];
  return out;
};
const pointer = (root, ref) => ref.replace(/^#?\/?/, "").split("/").filter(Boolean).map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~")).reduce((at, k) => (at !== null && typeof at === "object" && Object.hasOwn(at, k) ? at[k] : undefined), root);

const hexOf = (c) => `#${c.map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
const steps = (a, b) => Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
// The colors in a value that have a hex beside their components. It's for whoever can't draw those, and has to be the same.
const hexed = (v) => (v === null || typeof v !== "object" ? [] : v.hex !== undefined && v.colorSpace === "srgb" && !v.components.includes("none") ? [v] : Object.values(v).flatMap(hexed));

// The tokens under each theme: the resolver's sets and modifiers put together in its order.
function layers(tokens, resolver, read, say) {
  if (!resolver) return { themes: ["light"], trees: { light: tokens } };
  if (resolver.version !== "2025.10") say(`design.resolver.json: version is "2025.10", not ${JSON.stringify(resolver.version)}`);
  const order = [];
  for (const item of Array.isArray(resolver.resolutionOrder) ? resolver.resolutionOrder : []) {
    const m = isObj(item) && typeof item.$ref === "string" && /^#\/(sets|modifiers)\/(.+)$/.exec(item.$ref);
    // What's beside a $ref takes the place of what's there.
    const named = m && pointer(resolver, item.$ref), found = m ? isObj(named) && { ...named, ...item } : item;
    if (!isObj(found) || (!m && !["set", "modifier"].includes(item.type))) { say(`design.resolver.json: resolutionOrder has ${JSON.stringify(item).slice(0, 80)}, which is no set and no modifier`); continue; }
    order.push({ ...found, name: m ? m[2].replace(/~1/g, "/").replace(/~0/g, "~") : item.name, set: m ? m[1] === "sets" : item.type === "set" });
  }
  if (!order.length) say("design.resolver.json: resolutionOrder names no set");
  const contexts = (mod) => (isObj(mod.contexts) ? Object.keys(mod.contexts) : []);
  const usual = (mod) => {
    const has = contexts(mod);
    if (!has.length) say(`design.resolver.json: the modifier ${mod.name} has no contexts`);
    else if (mod.default !== undefined && !has.includes(mod.default)) say(`design.resolver.json: ${mod.name}'s default is ${JSON.stringify(mod.default)}, which isn't one of its contexts`);
    else if (mod.default === undefined && mod.name !== "theme") say(`design.resolver.json: the modifier ${mod.name} has no default, so nobody knows which of ${has.join(", ")} to use`);
    return has.includes(mod.default) ? mod.default : has[0];
  };
  const theme = order.find((o) => !o.set && o.name === "theme"), first = theme && usual(theme);
  const themes = theme && first !== undefined ? [first, ...contexts(theme).filter((c) => c !== first)] : ["light"];
  for (const t of themes) if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(t)) say(`design.resolver.json: a theme's name is letters, digits, _ and -, not ${JSON.stringify(t)}`);
  const source = (s, seen = []) => {
    if (!isObj(s)) return say("design.resolver.json: a source is tokens, or a $ref to some"), {};
    if (typeof s.$ref !== "string") return s;
    const { $ref: ref, ...own } = s;
    if (seen.includes(ref)) return say(`design.resolver.json: ${ref} goes round to itself`), {};
    if (ref.startsWith("#")) {
      const found = /^#\/sets\//.test(ref) ? pointer(resolver, ref) : undefined;
      if (!isObj(found)) return say(`design.resolver.json: ${ref} isn't one of its sets`), {};
      return { ...sources(found.sources, [...seen, ref]), ...own };
    }
    const [file, at] = ref.split("#"), json = file === "design.tokens.json" ? tokens : /^[a-z]+:|^\/|\.\./i.test(file) ? undefined : read(file);
    const found = json && at ? pointer(json, at) : json;
    if (!isObj(found)) return say(`design.resolver.json: ${ref} isn't in the package`), {};
    return { ...found, ...own };
  };
  const sources = (list, seen) => (Array.isArray(list) ? list : []).map((s) => source(s, seen)).reduce(merge, {});
  const others = new Map(order.filter((o) => !o.set && o !== theme).map((o) => [o, usual(o)]));
  const trees = Object.fromEntries(themes.map((t) => [t, order.map((o) => sources(o.set ? o.sources : o.contexts?.[o === theme ? t : others.get(o)])).reduce(merge, {})]));
  return { themes, trees };
}

// One theme's tokens, each with its type, its name in CSS, and what it says there.
function readTokens(tree, say, hint) {
  const at = (path) => path.reduce((n, k) => (isObj(n) && Object.hasOwn(n, k) ? n[k] : undefined), tree);
  const target = (ref) => (ref.startsWith("#") ? ref.slice(2).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~")) : ref.slice(1, -1).split("."));
  // A token's $ref may point at another's value, or at the other token itself. At a group, it's a group.
  const valued = (ref) => /\/\$value(\/|$)/.test(ref);
  const isToken = (n, seen = []) => isObj(n) && ("$value" in n || (typeof n.$ref === "string" && (valued(n.$ref) || (!seen.includes(n.$ref) && isToken(at(target(n.$ref)), [...seen, n.$ref])))));
  // Groups that extend others, written out.
  const extended = (n, path, seen) => {
    if (!isObj(n) || isToken(n)) return n;
    const ref = n.$extends ?? n.$ref;
    let own = n;
    if (typeof ref === "string") {
      const to = target(ref), key = to.join(".");
      const { $extends: _e, $ref: _r, ...rest } = n;
      if (seen.includes(key) || path.join(".") === key || path.join(".").startsWith(`${key}.`)) { say(`${path.join(".")} extends ${key}, which goes round to itself`); own = rest; }
      else if (!isObj(at(to)) || isToken(at(to))) { say(`${path.join(".")} extends ${key}, which isn't a group`); own = rest; }
      else own = merge(extended(at(to), to, [...seen, key]), rest);
    }
    return Object.fromEntries(Object.entries(own).map(([k, v]) => [k, k.startsWith("$") && k !== "$root" ? v : extended(v, [...path, k], seen)]));
  };
  tree = extended(tree, [], []);

  const tokens = new Map();
  (function walk(n, path, prefix, type, off) {
    for (const [k, v] of Object.entries(n)) {
      if (k.startsWith("$") && k !== "$root") continue;
      const p = [...path, k], id = p.join(".");
      if (!isObj(v)) { say(`${id} is ${JSON.stringify(v)}: a token is { "$value": … }, a group is tokens by name`); continue; }
      if (/[{}.]/.test(k)) { say(`${JSON.stringify(k)}: a name has no { } or . in it`); continue; }
      const part = k === "$root" ? "" : k.replace(/[^A-Za-z0-9_-]+/g, "-"), given = v.$extensions?.[OURS]?.css;
      if (given !== undefined && !(typeof given === "string" && /^[A-Za-z0-9_.-]{0,64}$/.test(given))) say(`${id}: its name in CSS is ${JSON.stringify(given)}, which isn't letters, digits and _ . -`);
      const name = typeof given === "string" && /^[A-Za-z0-9_.-]{0,64}$/.test(given) ? given : [prefix, part].filter(Boolean).join("-");
      if (isToken(v)) {
        if (Object.keys(v).some((x) => !x.startsWith("$"))) say(`${id} has a $value and tokens in it: it's a token or a group, not both`);
        tokens.set(id, { id, path: p, name, own: v.$type, inherited: type, node: v, value: "$value" in v ? v.$value : { $ref: valued(v.$ref) ? v.$ref : `${v.$ref}/$value` }, about: typeof v.$description === "string" ? v.$description : "", deprecated: v.$deprecated ?? off, more: v.$extensions?.[OURS] });
      } else walk(v, p, name, v.$type ?? type, v.$deprecated ?? off);
    }
  })(tree, [], "", tree.$type, tree.$deprecated);

  const alias = (v) => (typeof v === "string" && /^\{[^{}]+\}$/.test(v) ? v.slice(1, -1) : isObj(v) && typeof v.$ref === "string" && /^#\/.+\/\$value$/.test(v.$ref) ? target(v.$ref).slice(0, -1).join(".") : null);
  const no = (why) => { throw new Error(why); };
  const typeOf = (t, seen = []) => {
    if (t.own) return t.own;
    const a = alias(t.value);
    if (a) { if (seen.includes(t.id)) no("goes round to itself"); return typeOf(tokens.get(a) ?? no(`is {${a}}, which isn't a token`), [...seen, t.id]); }
    return t.inherited ?? no("has no $type, and no group round it has one");
  };
  // A value with every alias in it followed.
  const plain = (v, seen = []) => {
    const a = alias(v);
    if (a) { if (seen.includes(a)) no("goes round to itself"); return plain((tokens.get(a) ?? no(`is {${a}}, which isn't a token`)).value, [...seen, a]); }
    if (isObj(v) && typeof v.$ref === "string") {
      if (seen.includes(v.$ref)) no("goes round to itself");
      const found = v.$ref.startsWith("#/") ? pointer(tree, v.$ref) : undefined;
      return found === undefined ? no(`is ${v.$ref}, which isn't there`) : plain(found, [...seen, v.$ref]);
    }
    if (Array.isArray(v)) return v.map((x) => plain(x, seen));
    return isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x, seen)])) : v;
  };

  const number = (v, what = "a number") => (typeof v === "number" && Number.isFinite(v) ? v : no(`is ${JSON.stringify(v)}, which isn't ${what}`));
  const list = (v, what) => (Array.isArray(v) && v.length ? v : no(what)), whole = (v, ...keys) => keys.reduce((_, k) => (v[k] === undefined ? no(`lacks its ${k}`) : v), v);
  const deref = (v) => (isObj(v) && typeof v.$ref === "string" && !alias(v) ? plain(v) : v);
  const measure = (v, units, what) => (isObj(v) && units.includes(v.unit) ? (number(v.value) === 0 && units[0] === "px" ? "0" : `${trim(v.value)}${v.unit}`) : no(`is ${JSON.stringify(v)}, which isn't ${what}`));
  const WRITE = {
    color: (v) => {
      const [fn, range, units = ["", "", ""]] = (isObj(v) && Object.hasOwn(SPACES, v.colorSpace) && SPACES[v.colorSpace]) || no(`is ${JSON.stringify(v)}, which isn't a color: { "colorSpace": "srgb", "components": [1, 0.72, 0.11] }`);
      const c = v.components, a = v.alpha ?? 1;
      if (!Array.isArray(c) || c.length !== 3 || c.some((x, i) => x !== "none" && !(typeof x === "number" && x >= range[i][0] && (range[i] === hue ? x < 360 : x <= range[i][1])))) no(`has the components ${JSON.stringify(c)}: ${v.colorSpace} takes three, from ${range.map((r) => `${r[0]} to ${r === hue ? "less than " : ""}${r[1]}`).join(", ")}`);
      if (!(typeof a === "number" && a >= 0 && a <= 1)) no(`has the alpha ${JSON.stringify(a)}, which isn't 0 to 1`);
      if (v.colorSpace === "srgb" && !c.includes("none")) {
        const bytes = c.map((x) => x * 255);
        if (bytes.every((b) => Math.abs(b - Math.round(b)) < 0.06)) return a === 1 ? hexOf(c) : `rgb(${bytes.map(Math.round).join(" ")} / ${trim(a)})`;
      }
      return `${fn}(${fn === "color" ? `${v.colorSpace} ` : ""}${c.map((x, i) => (x === "none" ? x : trim(x) + units[i])).join(" ")}${a === 1 ? "" : ` / ${trim(a)}`})`;
    },
    dimension: (v) => measure(v, ["px", "rem"], 'a dimension: { "value": 16, "unit": "px" }'),
    duration: (v) => measure(v, ["ms", "s"], 'a duration: { "value": 200, "unit": "ms" }'),
    number: (v) => trim(number(v)),
    fontWeight: (v) => (Object.hasOwn(WEIGHTS, v) ? String(WEIGHTS[v]) : typeof v === "number" && v >= 1 && v <= 1000 ? trim(v) : no(`is ${JSON.stringify(v)}, which isn't a font weight`)),
    fontFamily: (v) => {
      const names = [].concat(v);
      if (!names.length || names.some((n) => typeof n !== "string" || !/^[^"\\;{}<>()\n]{1,100}$/.test(n))) no(`is ${JSON.stringify(v)}, which isn't a font's name or a list of them`);
      return names.map((n) => (GENERIC.test(n) ? n : `"${n}"`)).join(", ");
    },
    cubicBezier: (v) => (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === "number") && [v[0], v[2]].every((x) => x >= 0 && x <= 1) ? `cubic-bezier(${v.map(trim).join(", ")})` : no(`is ${JSON.stringify(v)}, which isn't a curve: four numbers`)),
    strokeStyle: (v) => (LINES.includes(v) ? v : isObj(v) && Array.isArray(v.dashArray) ? "dashed" : no(`is ${JSON.stringify(v)}, which isn't a line's style`)),
    shadow: (v, sub) => [].concat(v).map(deref).map((s) => (alias(s) ? sub("shadow", s) : isObj(s) && whole(s, "color", "offsetX", "offsetY", "blur", "spread") ? `${s.inset === true ? "inset " : ""}${["offsetX", "offsetY", "blur", "spread"].map((k) => sub("dimension", s[k])).join(" ")} ${sub("color", s.color)}` : no(`has ${JSON.stringify(s)}, which isn't a shadow`))).join(", ") || no("has no shadow in it"),
    border: (v, sub) => (isObj(v) && whole(v, "color", "width", "style") ? `${sub("dimension", v.width)} ${sub("strokeStyle", v.style)} ${sub("color", v.color)}` : no("isn't a border: { color, width, style }")),
    transition: (v, sub) => (isObj(v) && whole(v, "duration", "timingFunction") ? `${sub("duration", v.duration)} ${sub("cubicBezier", v.timingFunction)} ${sub("duration", v.delay ?? { value: 0, unit: "ms" })}` : no("isn't a transition: { duration, delay, timingFunction }")),
    gradient: (v, sub) => {
      const place = (s) => (isObj(s) && whole(s, "color", "position") ? Math.min(1, Math.max(0, number(plain(s.position)))) : no("has a stop that isn't { color, position }"));
      const stops = list(v, "isn't a gradient: a list of { color, position }").map(deref).map((s) => {
        if (alias(s)) return [sub("gradient", s), Math.min(...[].concat(plain(s)).map(place))];
        const at = place(s);
        return [`${sub("color", s.color)} ${trim(at * 100)}%`, at];
      });
      // By their places, since CSS has a stop that's written after one further on begin there.
      return stops.sort(([, a], [, b]) => a - b).map(([says]) => says).join(", ");
    },
    typography: (v, sub) => (isObj(v) && whole(v, "fontFamily", "fontSize", "fontWeight", "letterSpacing", "lineHeight") ? `font-family: ${sub("fontFamily", v.fontFamily)}; font-size: ${sub("dimension", v.fontSize)}; font-weight: ${sub("fontWeight", v.fontWeight)}; letter-spacing: ${sub("dimension", v.letterSpacing)}; line-height: ${sub("number", v.lineHeight)}` : no("isn't a type style: { fontFamily, fontSize, fontWeight, letterSpacing, lineHeight }")),
  };
  // As it's written, an alias a var(); and as it comes out, for telling whether a theme changes it.
  const write = (type, v, vars) => {
    if (v === undefined) no("has no value");
    const a = alias(v), to = a && tokens.get(a);
    if (a && !to) no(`is {${a}}, which isn't a token`);
    if (to && typeOf(to) !== type) no(`is {${a}}, a ${typeOf(to)} where a ${type} goes`);
    if (to && vars && type !== "typography") { plain(v); return `var(--${css(to.name)})`; }
    if (!Object.hasOwn(WRITE, type)) no(`has the type ${JSON.stringify(type)}, which the format doesn't have`);
    if (a) plain(v);
    const own = to ? to.value : isObj(v) && typeof v.$ref === "string" ? plain(v) : v;
    if (to) return write(type, own, vars);
    // Each part of a composite value is written by its own type, so an alias there is a var() too.
    return WRITE[type](COMPOSITE.includes(type) ? own : plain(own), (t, x) => write(t, x, vars));
  };
  for (const t of tokens.values()) {
    try { t.type = typeOf(t); plain(t.value, [t.id]); t.says = write(t.type, t.value, true); t.comes = write(t.type, t.value, false); if (t.more?.fontStyle === "italic" && t.type === "typography") { t.says += "; font-style: italic"; t.comes = t.says; } } catch (e) { say(`${t.id} ${e.message}`); }
    if (t.comes) for (const { hex, components } of hexed(t.value)) if (!/^#[0-9a-f]{6}$/i.test(hex)) hint(`${t.id} has the hex ${JSON.stringify(hex)}, which isn't six digits`); else if (steps(hex, hexOf(components)) > 1) hint(`${t.id} has the hex ${hex}, and components that come to ${hexOf(components)}, which is what's drawn`);
  }
  return tokens;
}
const css = (name) => name.replace(/\./g, "\\.");
const cls = (name) => `.${css(name).replace(/^(\d)/, "\\3$1 ")}`; // a class can't begin with a digit

export function tokensCss({ tokens, resolver, read = () => undefined, fonts, title }) {
  const [problems, hints] = [[], []], once = (all) => (p) => void (all.includes(p) || all.push(p)), say = once(problems);
  if (!isObj(tokens)) return { css: "", problems: ["design.tokens.json is an object: groups of tokens, each { \"$value\": … }"], hints, themes: ["light"], tokens: [] };
  const { themes, trees } = layers(tokens, isObj(resolver) ? resolver : null, read, say), [first, ...rest] = themes;
  const by = Object.fromEntries(themes.map((t) => [t, readTokens(trees[t], (p) => say(t === first || problems.includes(p) ? p : `${p} (${t})`), once(hints))]));
  const all = [...by[first].values()], taken = new Map();
  for (const t of rest) for (const id of by[t].keys()) if (!by[first].has(id)) say(`${id} is only in ${t}: ${first} lacks it`);
  const same = [], varies = Object.fromEntries(themes.map((t) => [t, []])), styles = [];
  for (const t of all) {
    if (t.says === undefined) continue;
    const kind = t.type === "typography" ? "." : "--", key = kind + t.name;
    if (!t.name) { say(`${t.id} has no name in CSS`); continue; }
    if (taken.has(key)) { say(`${t.id} and ${taken.get(key)} are both ${key} in CSS`); continue; }
    taken.set(key, t.id);
    const other = (th) => by[th].get(t.id);
    if (kind === ".") {
      // What a theme changes of a type style is a variable too, so that a part has it from the theme nearest to it.
      const parts = (says) => ({ "font-style": "normal", ...Object.fromEntries(says.split("; ").map((d) => d.split(/: (.*)/))) });
      const own = parts(t.says), theirs = rest.filter((th) => other(th)?.says !== undefined).map((th) => [th, parts(other(th).says)]);
      for (const [prop, value] of Object.entries(own)) {
        if (theirs.every(([, o]) => o[prop] === value)) continue;
        const name = `${t.name}.${prop}`; // no token's path has a dot in it
        for (const [th, o] of [[first, own], ...theirs]) if (th === first || o[prop] !== value) varies[th].push([name, o[prop]]);
        own[prop] = `var(--${css(name)})`;
      }
      styles.push(`${cls(t.name)} { ${Object.entries(own).filter(([prop, value]) => prop !== "font-style" || value !== "normal").map((d) => d.join(": ")).join("; ")}; }`);
    } else if (rest.some((th) => other(th)?.says !== undefined && (other(th).says !== t.says || other(th).comes !== t.comes))) {
      // An alias is worked out where it's declared, so a theme that changes what one comes to says it again.
      varies[first].push([t.name, t.says]);
      for (const th of rest) if (other(th)?.says !== undefined && (other(th).says !== t.says || other(th).comes !== t.comes)) varies[th].push([t.name, other(th).says]);
    } else same.push([t.name, t.says]);
  }
  const faces = [];
  for (const f of Array.isArray(fonts) ? fonts.filter(isObj) : []) {
    const format = FORMATS[/\.([a-z0-9]+)$/i.exec(f.file ?? "")?.[1]?.toLowerCase()], weight = String(f.weight ?? "400"), style = f.style ?? "normal";
    if (typeof f.family !== "string" || !/^[^"\\;{}<>()\n]{1,100}$/.test(f.family) || !format || !/^(?!\/)(?!.*(^|\/)\.)[A-Za-z0-9 _.~@+/-]{1,200}$/.test(f.file) || !/^\d{1,4}( \d{1,4})?$/.test(weight) || !["normal", "italic", "oblique"].includes(style)) { say(`fonts: ${JSON.stringify(f)} isn't { family, file, weight, style }, with a woff2, woff, ttf or otf file`); continue; }
    faces.push(`@font-face { font-family: "${f.family}"; src: url("${f.file}") format("${format}"); font-weight: ${weight}; font-style: ${style}; font-display: swap; }`);
  }
  if (all.length > 2000) say(`${all.length} tokens: 2,000 at most`);
  if (themes.length > 8) say(`${themes.length} themes: 8 at most`);
  const block = (sel, rows) => (rows.length ? `${sel} {\n${rows.map(([n, v]) => `  --${css(n)}: ${v};`).join("\n")}\n}\n` : "");
  const name = String(title || "Tokens").replace(/\*\//g, "").replace(/\s+/g, " ").trim();
  return {
    css: `/* ${name} — generated from design.tokens.json */\n${block(":root", same)}${block(`:root, [data-theme="${first}"]`, varies[first])}${rest.map((t) => block(`[data-theme="${t}"]`, varies[t])).join("")}${[...styles, ...faces].map((l) => `${l}\n`).join("")}`,
    problems, hints, themes, tokens: all, by,
  };
}

// CSS has several ways to write one value. This takes one of them, so that a tokens.css by another hand is compared by what it says.
function spelled(value) {
  const color = (all, c, alpha = 1) => {
    if (c.length !== 3 || !c.every((x) => Math.abs(x - Math.round(x)) < 0.06)) return all;
    const [bytes, a] = [c.map(Math.round), Math.round(alpha * 100) / 100];
    return a === 1 ? `#${bytes.map((x) => x.toString(16).padStart(2, "0")).join("")}` : `rgb(${bytes.join(" ")} / ${a})`;
  };
  const hex = (all, digits) => {
    const pairs = (digits.length < 5 ? digits.replace(/./g, "$&$&") : digits).match(/../g).map((x) => parseInt(x, 16));
    return color(all, pairs.slice(0, 3), (pairs[3] ?? 255) / 255);
  };
  const list = (says) => says.trim().split(/[\s,/]+/), part = (x, of) => (x.endsWith("%") ? (parseFloat(x) / 100) * of : Number(x));
  const rgb = (all, fn, says) => {
    const whole = /^color/i.test(fn) ? 255 : 1, c = list(says).map((x, i) => (i > 2 ? part(x, 1) : x.endsWith("%") ? part(x, 255) : x * whole));
    return color(all, c.slice(0, 3), c[3]);
  };
  const other = (all, fn, says) => {
    const c = list(says), n = /^color$/i.test(fn) ? 4 : 3, a = c[n] === undefined ? 1 : part(c[n], 1);
    if (/^(ok)?l/i.test(fn)) c[0] = trim(part(c[0], /^ok/i.test(fn) ? 1 : 100));
    return `${fn.toLowerCase()}(${c.slice(0, n).map((x) => x.replace(/deg$/i, "")).join(" ")}${a === 1 ? "" : ` / ${trim(a)}`})`;
  };
  const number = (all, n, unit = "") => (Number(n) === 0 && /^(px|r?em)$/i.test(unit) ? "0" : unit.toLowerCase() === "s" ? `${trim(n * 1000)}ms` : trim(n) + unit.toLowerCase());
  return value.replace(/["']/g, "").replace(/\s+/g, " ").replace(/ ?, ?/g, ", ")
    .replace(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, hex)
    .replace(/\b(rgba?\(|color\(srgb )([^()]*)\)/gi, rgb)
    .replace(/\b(hsl|hwb|lab|lch|oklab|oklch|color)a?\(([^()]*)\)/gi, other)
    .replace(/(?<![\w#.-])(-?(?:\d+(?:\.\d+)?|\.\d+))(px|r?em|m?s|%)?(?![\w.-])/gi, number);
}
// What a tokens.css says where nothing else has to hold, such as a window's width or a rule around it. It's for comparing two:
// { '[data-theme="dark"] --color-ink': "#ffffff", ".type-body font-size": "16px", "@font-face Harbor 400 normal": "fonts/harbor.woff2" }.
// It goes through the file once: a string, a comment or an address that nobody closed ends with it.
const PARTS = /\/\*[^]*?(?:\*\/|$)|"[^"\\]*(?:\\[^]?[^"\\]*)*(?:"|$)|'[^'\\]*(?:\\[^]?[^'\\]*)*(?:'|$)|\burl\((?!\s*["'])[^)]*(?:\)|$)|[{};]/gi;
export function cssSays(text) {
  const said = {}, open = [{ on: "", rows: [], free: true }];
  const take = ({ on, rows, free }) => {
    if (!free) return;
    const says = rows.map((row) => /^([\w\\.-]+)\s*:\s*([^]+)$/.exec(row)).filter(Boolean).map(([, name, value]) => [name, spelled(value)]);
    if (/^@font-face$/i.test(on)) {
      const { "font-family": family, "font-weight": weight = 400, "font-style": style = "normal", src = "" } = Object.fromEntries(says);
      said[`@font-face ${family} ${{ normal: 400, bold: 700 }[weight] ?? weight} ${style}`] = /url\( ?(?:\.\/)?([^)]*)\)/i.exec(src)?.[1].trim();
      return;
    }
    const each = on.startsWith("@") ? [] : on.replace(/\s+/g, " ").replace(/^:(?:where|is)\(([^()]*)\)$/i, "$1").split(/ ?, ?/).slice(0, 8);
    const themes = each.map((one) => one.replace(/^html$/i, ":root").replace(/^(?::root|html)?\[data-theme ?= ?(["']?)([\w-]+)\1 ?\]$/i, '[data-theme="$2"]'));
    // The first theme has what :root has.
    for (const one of themes) if (!themes.includes(":root") || !one.startsWith("[data-theme=")) for (const [name, value] of says) said[`${one} ${name}`] = value;
  };
  let row = "", from = 0;
  for (const { 0: part, index } of text.matchAll(PARTS)) {
    row += text.slice(from, index);
    from = index + part.length;
    if (part.startsWith("/*")) continue;
    if (!/^[{};]$/.test(part)) { row += part; continue; }
    const now = open.at(-1);
    if (part === "{") open.push({ on: row.trim(), rows: [], free: now.free && (open.length === 1 || /^@layer\b/i.test(now.on)) });
    else now.rows.push(row.trim());
    row = "";
    if (part === "}" && open.length > 1) take(open.pop());
  }
  return said;
}

if (existsSync(process.argv[1] || "") && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const [dir, ...flags] = process.argv.slice(2);
  if (!dir) { console.error("Which system? node scripts/tokens-css.mjs path/to/system"); process.exit(2); }
  const read = (p) => { try { return JSON.parse(readFileSync(join(dir, p), "utf8")); } catch { return undefined; } };
  const marker = read("design-system.json");
  const { css: text, problems, hints } = tokensCss({ tokens: read("design.tokens.json"), resolver: read("design.resolver.json"), read, fonts: marker?.fonts, title: marker?.title });
  for (const p of [...problems, ...hints]) console.error(p);
  if (flags.includes("--print")) process.stdout.write(text);
  else if (text) writeFileSync(join(dir, "tokens.css"), text);
  process.exit(problems.length + hints.length ? 1 : 0);
}
