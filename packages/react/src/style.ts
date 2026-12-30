import type { Atrule, Block, CssNode } from "css-tree";
import generate from "css-tree/generator";
import parse from "css-tree/parser";
import walk from "css-tree/walker";
import type { Face } from "./faces.js";
import { asset, resolvePath } from "./files.js";
import type { Files, Host } from "./registry.js";
import { inShadow } from "./shadow-css.js";

/**
 * `counters` lets page numbers through, for one who keeps them going from slide to slide. `faces` takes the fonts.
 * `still`: it's for a component in a box of its own, with all that a page of its own would have: conditions, layers and
 * rules inside others, and lengths that go by the box and by its own <html>. `deep` is how many rules it's in. `taken` has the
 * stylesheets that are in already.
 */
type Options = {
  files: Files;
  host?: Host;
  from?: string;
  counters?: boolean;
  faces?: Face[];
  still?: boolean;
  deep?: number;
  taken?: Set<string | undefined>;
};
const functions =
  /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|(?:repeating-)?(?:linear|radial|conic)-gradient|calc|min|max|clamp|var|repeat|minmax|fit-content|light-dark|translate[xyz]?|scale[xyz]?|rotate[xyz]?|skew[xy]?|matrix|polygon|circle|ellipse|inset|blur|drop-shadow|brightness|contrast|grayscale|opacity|saturate|cubic-bezier)$/i;

export function cssAsset(ref: string, opts: Options) {
  const url = asset(ref, opts.files, opts.host, opts.from);
  if (!url || /[\\\s"'()<>]/.test(url)) return;
  return url;
}

// A name may have a dot in it, as --space-1\.5 does, or start with a digit. Any other escape could hide what it says.
const unescaped = (css: string) => css.replace(/\\(?:\.|3\d )/g, "");

const ordinary = /^(?:[a-z][a-z0-9-]*|--[\w-]+)$/i;
// What browsers still only know by a name with their own in front, or what's still written that way.
const prefixed =
  /^-webkit-(?:background-clip|text-(?:fill-color|stroke(?:-(?:color|width))?)|line-clamp|box-orient|mask(?:-(?:image|size|position|repeat))?|font-smoothing|appearance)$/i;

// A window's measures are the still's box, which is a container for its size, and a rem is its own page's.
const lengths = /url\([^()]*\)|"[^"]*"|'[^']*'|(?<![\w#.)-])([-+]?\d*\.?\d+)(?:[sld]?v(w|h|i|b|min|max)|rem)\b/gi;
const inBox = (value: string) =>
  value.replace(lengths, (all, n?: string, side?: string) =>
    n === undefined ? all : side ? `${n}cq${side}` : `calc(${n}*var(--or-rem))`,
  );

// Project ordinary presentation declarations into a shadow root. Discard
// unknown tokens, resource-loading functions and selectors targeting the host.
function declarations(list: Iterable<CssNode>, opts: Options) {
  let output = "";
  for (const node of list) {
    if (node.type !== "Declaration") continue;
    if (!ordinary.test(unescaped(node.property)) && !(opts.still && prefixed.test(node.property))) continue;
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
    if (/[\\{};<>]/.test(unescaped(value).replace(/url\([^()]*\)/g, ""))) continue;
    output += node.property + ":" + (opts.still ? inBox(value) : value) + (node.important && opts.still ? "!important;" : ";");
  }
  return output;
}

// For each thing it can't read, the parser goes through all of the file once more. A large file that's full of them isn't CSS.
export function parsed(css: string, context: "stylesheet" | "declarationList") {
  let cost = 0;
  function onParseError() {
    if ((cost += css.length) > 3e9) throw Error("Not CSS.");
  }
  return parse(css, { context, parseCustomProperty: true, onParseError });
}

export function safeCss(css: string, opts: Options, inline = false) {
  try {
    const ast = parsed(css, inline ? "declarationList" : "stylesheet");
    if (ast.type === "DeclarationList") return declarations(ast.children, opts);
    return ast.type === "StyleSheet" ? rules(ast.children, opts, opts.taken ?? new Set([opts.from])) : "";
  } catch {
    return "";
  }
}

/** `taken`: another stylesheet can be taken in here, until the first rule. */
function rules(list: Iterable<CssNode>, opts: Options, taken?: Set<string | undefined>): string {
  let output = "";
  for (const rule of list) {
    if (rule.type === "Atrule") {
      if (rule.name === "import" && taken) output += imported(rule, opts, taken);
      else if (rule.name === "font-face") takeFace(rule, opts);
      else if (opts.still) output += grouped(rule, opts);
    }
    if (rule.type !== "Rule" || rule.prelude.type !== "SelectorList") continue;
    taken = undefined;
    const selector = generate(rule.prelude);
    if (/[:](?:host|slotted|part)|[\\{}<@]/i.test(unescaped(selector))) continue;
    const values = opts.still ? inside(rule.block, opts) : declarations(rule.block.children, opts);
    if (values) output += inShadow(selector) + "{" + values + "}";
  }
  return output;
}

/** What a block says for itself, and the rules in it. */
function inside({ children }: Block, opts: Options) {
  const { deep = 0 } = opts;
  const list = deep < 8 ? [...opened(children)] : children;
  return declarations(list, opts) + rules(list, { ...opts, deep: deep + 1 });
}

// The parser knows a rule in another by its `&`. One without, such as `.card { h2 { … } a:hover { … } }`, comes as something it
// can't read or as a value, with all that follows up to a semicolon.
function* opened(list: Iterable<CssNode>): Iterable<CssNode> {
  for (const node of list) {
    const unread = node.type === "Raw" || (node.type === "Declaration" && node.value.type === "Raw" && !/^--/.test(node.property));
    const css = unread ? generate(node) : "";
    const end = css.lastIndexOf("}") + 1;
    if (!end) {
      yield node;
      continue;
    }
    for (const read of [parsed(css.slice(0, end), "stylesheet"), parsed(css.slice(end), "declarationList")])
      if (read.type === "StyleSheet" || read.type === "DeclarationList") yield* read.children;
  }
}

// Rules that hold on a condition or in a layer, and what moves. A still isn't as wide as the window it's in, so what goes by
// a window's width goes by its box here, which is the container "or-window".
function grouped({ name, prelude, block }: Atrule, opts: Options): string {
  const kind = name.toLowerCase();
  const says = prelude ? generate(prelude) : "";
  if (/[\\{};@"']|<\/|url\(/i.test(says)) return "";
  if (!block) return kind === "layer" ? `@layer ${says};` : "";
  if (kind === "keyframes") {
    let steps = "";
    for (const step of block.children) {
      const at = step.type === "Rule" ? generate(step.prelude) : "";
      if (step.type === "Rule" && /^(?:from|to|[\d.]+%|,)+$/.test(at)) steps += `${at}{${declarations(step.block.children, opts)}}`;
    }
    return /^[\w-]+$/.test(says) ? `@keyframes ${says}{${steps}}` : "";
  }
  if (!/^(?:media|supports|layer|container)$/.test(kind)) return "";
  // In a rule, what it says for itself can be right in the condition.
  const holds = inside(block, opts);
  const widths = kind === "media" ? says.split(",").map((query) => byWidth.exec(query)?.[1]) : [];
  if (!widths.length || widths.includes(undefined)) return holds && `@${kind} ${says}{${holds}}`;
  // An em is the one that a browser begins with there, whatever a page says.
  const inPx = widths.map((query) => query!.replace(/([\d.]+)r?em\b/g, (_, n) => `${n * 16}px`));
  return holds && `@container or-window ${inPx.length > 1 ? inPx.map((query) => `(${query})`).join(" or ") : inPx[0]}{${holds}}`;
}
const byWidth =
  /^\s*(?:(?:only )?(?:screen|all) and ?)?(\((?:[^()]*[^()\w-])?(?:min-|max-)?width\b[^()]*\)(?: ?and ?\((?:[^()]*[^()\w-])?(?:min-|max-)?width\b[^()]*\))*)\s*$/i;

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
