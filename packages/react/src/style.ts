import type { Atrule, CssNode } from "css-tree";
import generate from "css-tree/generator";
import parse from "css-tree/parser";
import walk from "css-tree/walker";
import type { Face } from "./faces.js";
import { asset, resolvePath } from "./files.js";
import type { Files, Host } from "./registry.js";

/**
 * `counters` lets page numbers through, for one who keeps them going from slide to slide. `faces` takes the fonts.
 * `taken` has the stylesheets that are in already.
 */
type Options = {
  files: Files;
  host?: Host;
  from?: string;
  counters?: boolean;
  faces?: Face[];
  taken?: Set<string | undefined>;
};
const functions =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient|calc|min|max|clamp|var|repeat|minmax|fit-content|translate[xyz]?|scale[xyz]?|rotate[xyz]?|skew[xy]?|matrix|polygon|circle|ellipse|inset|blur|drop-shadow|brightness|contrast|grayscale|opacity|saturate|cubic-bezier)$/i;

export function cssAsset(ref: string, opts: Options) {
  const url = asset(ref, opts.files, opts.host, opts.from);
  if (!url || /[\\\s"'()<>]/.test(url)) return;
  return url;
}

// A name may have a dot in it, as --space-1\.5 does, or start with a digit. Any other escape could hide what it says.
const unescaped = (css: string) => css.replace(/\\(?:\.|3\d )/g, "");

// Project ordinary presentation declarations into a shadow root. Discard
// unknown tokens, resource-loading functions and selectors targeting the host.
function declarations(list: Iterable<CssNode>, opts: Options) {
  let output = "";
  for (const node of list) {
    if (node.type !== "Declaration" || !/^(?:[a-z][a-z0-9-]*|--[\w-]+)$/i.test(unescaped(node.property))) continue;
    let ok = true;
    walk(node.value, (part) => {
      if (part.type === "Raw") ok = false;
      if (part.type === "Function" && !functions.test(part.name) && !(opts.counters && /^counters?$/i.test(part.name)))
        ok = false;
      if (part.type === "Url") {
        const url = cssAsset(part.value, opts);
        if (url) part.value = url;
        else ok = false;
      }
    });
    if (!ok) continue;
    const value = generate(node.value);
    // cssAsset has checked each url(), and a data URL has a semicolon of its own.
    if (!/[\\{};<>]/.test(unescaped(value).replace(/url\([^()]*\)/g, ""))) output += node.property + ":" + value + ";";
  }
  return output;
}

// A shadow tree has no <html> or <body>. Shadow and project draw an element for each.
const inShadow = (selector: string) =>
  selector
    .replace(/:root\b/g, ".or-root")
    .replace(/(^|[\s,>+~])html\b/g, "$1.or-root")
    .replace(/(^|[\s,>+~])body\b/g, "$1.or-body");

export function safeCss(css: string, opts: Options, inline = false) {
  try {
    const ast = parse(css, { context: inline ? "declarationList" : "stylesheet", parseCustomProperty: true });
    if (ast.type === "DeclarationList") return declarations(ast.children, opts);
    if (ast.type !== "StyleSheet") return "";
    let output = "";
    let begun = false;
    const taken = opts.taken ?? new Set([opts.from]);
    for (const rule of ast.children) {
      if (rule.type === "Atrule" && rule.name === "import" && !begun) output += imported(rule, opts, taken);
      if (rule.type === "Atrule" && rule.name === "font-face") takeFace(rule, opts);
      if (rule.type !== "Rule" || rule.prelude.type !== "SelectorList") continue;
      begun = true;
      const selector = generate(rule.prelude);
      if (/[:](?:host|slotted|part)|[\\{}<@]/i.test(unescaped(selector))) continue;
      const values = declarations(rule.block.children, opts);
      if (values) output += inShadow(selector) + "{" + values + "}";
    }
    return output;
  } catch {
    return "";
  }
}

// Another stylesheet of the package, each file once. One from the web is left out, and so is one with conditions.
function imported({ prelude }: Atrule, opts: Options, taken: Set<string | undefined>): string {
  const said = prelude?.type === "AtrulePrelude" ? [...prelude.children] : [];
  const [ref] = said;
  if (said.length !== 1 || (ref.type !== "Url" && ref.type !== "String")) return "";
  const path = resolvePath(ref.value, opts.from);
  if (!path || !Object.hasOwn(opts.files, path) || taken.has(path)) return "";
  taken.add(path);
  return safeCss(opts.files[path], { ...opts, from: path, taken });
}

function takeFace({ block }: Atrule, opts: Options) {
  const said = new Map<string, string>();
  let url: string | undefined;
  for (const node of block?.children ?? []) {
    if (node.type !== "Declaration") continue;
    said.set(node.property.toLowerCase(), generate(node.value));
    if (node.property.toLowerCase() !== "src") continue;
    walk(node.value, (part) => {
      if (part.type !== "Url") return;
      const inside = /^data:font\/[\w.+-]+;base64,[a-z0-9+/=]+$/i.test(part.value);
      url ??= inside ? part.value : cssAsset(part.value, opts);
    });
  }
  const one = (name: string, shape: RegExp) => shape.exec(said.get(name) ?? "")?.[0];
  const family = one("font-family", /^[^"\\;{}<>()]{1,100}$|(?<=^")[^"\\;{}<>()]{1,100}(?="$)/);
  if (!family) return;
  opts.faces?.push({
    family,
    url,
    weight: one("font-weight", /^(?:normal|bold|\d{1,4}(?: \d{1,4})?)$/i) ?? "normal",
    style: one("font-style", /^(?:normal|italic|oblique(?: -?\d{1,2}deg){0,2})$/i) ?? "normal",
    range: one("unicode-range", /^[\dA-FU+?,-]+$/i),
  });
}
