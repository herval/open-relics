import type { CssNode } from "css-tree";
import generate from "css-tree/generator";
import parse from "css-tree/parser";
import walk from "css-tree/walker";
import { asset } from "./files.js";
import type { Files, Host } from "./registry.js";

/** `counters` lets page numbers through, for one who keeps them going from slide to slide. */
type Options = { files: Files; host?: Host; from?: string; counters?: boolean };
const functions =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient|calc|min|max|clamp|var|repeat|minmax|fit-content|translate[xyz]?|scale[xyz]?|rotate[xyz]?|skew[xy]?|matrix|polygon|circle|ellipse|inset|blur|drop-shadow|brightness|contrast|grayscale|opacity|saturate)$/i;

export function cssAsset(ref: string, opts: Options) {
  const url = asset(ref, opts.files, opts.host, opts.from);
  if (!url || /[\\\s"'()<>]/.test(url)) return;
  return url;
}

// Project ordinary presentation declarations into a shadow root. Discard
// unknown tokens, imports, resource-loading functions and selectors targeting the host.
function declarations(list: Iterable<CssNode>, opts: Options) {
  let output = "";
  for (const node of list) {
    if (node.type !== "Declaration" || !/^(?:--)?[a-z][a-z0-9-]*$/i.test(node.property)) continue;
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
    if (!/[\\{};<>]/.test(value.replace(/url\([^()]*\)/g, ""))) output += node.property + ":" + value + ";";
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
    for (const rule of ast.children) {
      if (rule.type !== "Rule" || rule.prelude.type !== "SelectorList") continue;
      const selector = generate(rule.prelude);
      if (/[:](?:host|slotted|part)|[\\{}<@]/i.test(selector)) continue;
      const values = declarations(rule.block.children, opts);
      if (values) output += inShadow(selector) + "{" + values + "}";
    }
    return output;
  } catch {
    return "";
  }
}
