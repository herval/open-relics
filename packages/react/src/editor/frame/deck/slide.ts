// A slide drawn: its <section> with the deck's rules in a shadow tree of its own, on the deck's size, which whoever has it
// scales. It has what a reader gives it before its own rules (shadow-css.ts), or what the app says (`SlideWays`). Nothing in
// it runs, unless the app lets it: a live part is a box with its name, and what the format leaves out stays in its place,
// unseen, so that each element is where the file has it.

import { inShadow, rootCss, shapeCss, slideCss } from "../../../shadow-css.js";
import { ACTIVE, asCalled, put } from "../../html/marks.js";
import type { SlideWays } from "../../messages.js";
import { URLS } from "../../styles.js";
import { fetched, located, urlOf } from "../files.js";
import type { Deck, Face } from "./rules.js";
import { ICONS } from "./icons.js";

export interface Drawn {
  host: HTMLElement;
  section: HTMLElement;
}
// What all the slides of a deck are drawn with.
export interface Look {
  size: Deck["size"];
  ways: SlideWays;
  under: CSSStyleSheet;
  sheets: CSSStyleSheet[];
  // Those that a slide itself raises: page numbers, which go on from one to the next.
  counters: string[];
}

const sheet = (css: string): CSSStyleSheet => {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
};
const LEFT_OUT = "script,iframe,object,embed,noscript,template,base,meta,title,form,textarea,select,link";
const PLAYED = "audio,video"; // these too, unless they're to play
const base = sheet(`
:host{display:block;position:relative;overflow:hidden;contain:strict;color-scheme:light;background:#fff;color:#172329;font:16px/1.45 system-ui,sans-serif;text-align:start;user-select:none;-webkit-user-select:none}
:where(.or-root,.or-body){display:contents}
:is(aside,${LEFT_OUT}){display:none!important}
x-connector{border-color:transparent!important;pointer-events:none}
x-connector[x1]{position:absolute;inset:0}
img[data-or-gone]{background:repeating-conic-gradient(#8883 0 25%,#8881 0 50%) 0 0/32px 32px}
`);
const READER = `
${rootCss}${slideCss}${shapeCss("x-shape", "kind")}
x-icon,x-embed{display:block}
x-icon{flex:none;width:48px;height:48px}
x-connector{display:block;flex:none;border:3px solid}
/* A step isn't there before its click, unless the deck gives it a look of its own. */
.fragment{opacity:0;transition:opacity .35s}
.fragment.visible{opacity:1}
`;
// Drawn still, on the page and in print, and for someone with Reduce Motion: each as its rules leave it.
const still = sheet("*,*::before,*::after{animation:none!important;transition:none!important}");
const editing = sheet(`
:is(h1,h2,h3,h4,h5,h6,p,ul,ol,td,th,pre,blockquote,figcaption):hover{outline:3px solid #2f6feb66;outline-offset:6px;cursor:text}
[contenteditable]{user-select:text;-webkit-user-select:text;outline:4px solid #2f6feb!important;outline-offset:6px;cursor:text;caret-color:auto}
`);

/* ---------- css, with the deck's files in it ---------- */

// `use` gets all of it at once, with those files that are here, and again once the rest have come.
function withFiles(all: string[], use: (all: string[]) => void): void {
  const wanted = new Set<string>();
  const now = () =>
    all.map((css) =>
      css.replace(URLS, (all, a, b, c) => {
        const ref: string = a ?? b ?? c ?? "";
        if (!ref || /^(data:|#)/i.test(ref)) return all;
        const url = urlOf(ref);
        if (url === undefined) wanted.add(ref);
        return `url("${url ?? ""}")`;
      }),
    );
  use(now());
  if (wanted.size) void Promise.all([...wanted].map(fetched)).then(() => use(now()));
}
// A length of the window's is one of the slide's.
const onSlide = (css: string, [w, h]: Deck["size"]): string =>
  css.replace(
    /(^|[\s:(,+*/-])(-?[\d.]+)(vw|vh)\b/gi,
    (_, at, n, u) => `${at}${(Number(n) * (u.toLowerCase() === "vw" ? w : h)) / 100}px`,
  );
// A deck's rules, or a slide's own, as they go in a shadow tree. -> what only a document takes: its fonts, say. `plain`: all
// others that start with an @ are left out, as the reader does it. `of`: the drawing that they're for alone, by its mark.
function rulesIn(s: CSSStyleSheet, css: string, counters: string[] = [], { plain = false, of = "" } = {}): string[] {
  const out: string[] = [];
  s.replaceSync(css.replace(/@import\b[^;]*;/gi, ""));
  const walk = (list: CSSStyleSheet | CSSGroupingRule) => {
    for (let i = list.cssRules.length - 1; i >= 0; i--) {
      const rule = list.cssRules[i];
      if (rule instanceof CSSStyleRule) {
        const selector = of ? rule.selectorText.replace(/:root\b/g, ":scope") : inShadow(rule.selectorText);
        if (/::?(host|slotted|part)\b/i.test(selector)) list.deleteRule(i);
        else if (selector !== rule.selectorText) rule.selectorText = selector;
        if (/(^|[\s,])section(?![\w-])[^\s>+~]*\s*(,|$)/.test(selector))
          for (const [name] of rule.style.counterIncrement.matchAll(/[a-z_][\w-]*/gi))
            if (name !== "none" && !counters.includes(name)) counters.push(name);
      } else if (rule instanceof CSSFontFaceRule || (!plain && /^@property/i.test(rule.cssText))) {
        out.push(rule.cssText);
        list.deleteRule(i);
      } else if (plain) list.deleteRule(i);
      else if (rule instanceof CSSGroupingRule) walk(rule);
    }
  };
  walk(s);
  if (of) {
    const [mine, rest]: string[][] = [[], []];
    for (const rule of s.cssRules)
      (rule instanceof CSSStyleRule || rule instanceof CSSGroupingRule ? mine : rest).push(rule.cssText);
    s.replaceSync(`${rest.join("\n")}\n@scope(${of}){${mine.join("\n")}}`);
  }
  return out;
}
const unders = new Map<string, CSSStyleSheet>();
function underOf({ css = READER, plays }: SlideWays): CSSStyleSheet {
  const all = plays ? css : `${css}\n:is(${PLAYED}){display:none!important}`;
  let s = unders.get(all);
  if (!s) {
    unders.set(all, (s = new CSSStyleSheet()));
    rulesIn(s, all);
  }
  return s;
}
const faceCss = (f: Face): string =>
  f.files
    .map(
      (x) =>
        `@font-face{font-family:"${f.family}";src:url("${encodeURI(x.src)}");font-display:swap;${x.weight && `font-weight:${x.weight};`}${x.style && `font-style:${x.style};`}${x.stretch && `font-stretch:${x.stretch.replace(/%?$/, "%")};`}}`,
    )
    .join("");
const fonts = document.createElement("style");
document.head.append(fonts);
// Where a font's file isn't there, or not yet: a browser would load this page itself for it.
const NO_FILE = /,\s*url\(""\)[^,;}]*|url\(""\)[^,;}]*,?\s*/g;
let latest: Look;
export function lookOf(deck: Deck, ways: SlideWays = {}): Look {
  const { size, faces, system, css } = deck;
  const all = [...system, faces.map(faceCss).join(""), ...css].map((css) => onSlide(css, size));
  const sheets = all.map(() => new CSSStyleSheet());
  const look: Look = (latest = { size, ways, under: underOf(ways), sheets, counters: [] });
  withFiles(all, (all) => {
    const brought = all.map((css, i) =>
      rulesIn(sheets[i], css, look.counters, { plain: i < system.length }).reverse(),
    );
    const now = brought.flat().join("\n").replace(NO_FILE, "");
    // Only a picture may have come: a font that's there is loaded anew when it's said again.
    if (look === latest && fonts.textContent !== now) fonts.textContent = now;
  });
  return look;
}

/* ---------- the copy ---------- */

// `live`: it's presented, so its motion runs and its steps wait. `small`: it's one of many beside each other.
interface How {
  live?: boolean;
  small?: boolean;
}
const SCOPES = "CSSScopeRule" in globalThis;
let drawings = 0;
// The one that a <style> is in.
function drawingOf(style: Element): string {
  let svg = style.closest("svg");
  for (let up = svg; (up = up?.parentElement?.closest("svg") ?? null); ) svg = up;
  if (!svg) return "";
  if (!svg.hasAttribute("data-or-apart")) svg.setAttribute("data-or-apart", String(++drawings));
  return `[data-or-apart="${svg.getAttribute("data-or-apart")}"]`;
}
// Everything in `top` as it's drawn: it's still in a document where nothing loads. -> the rules it brings.
export function dress(top: Element, look: Look, { live = false, small = false }: How): CSSStyleSheet[] {
  const own: CSSStyleSheet[] = [];
  const { plays, apart } = look.ways;
  const leftOut = plays ? LEFT_OUT : `${LEFT_OUT},${PLAYED},source,track`;
  for (const el of [top, ...top.querySelectorAll<HTMLElement>("*")]) {
    // A live part's insides are a page of its own.
    const inside = !!el.parentElement?.closest("x-embed");
    const out = inside || el.matches(leftOut);
    for (const { name } of [...el.attributes])
      if (!name.startsWith("data-or-") && (out || ACTIVE.test(name))) put(el, name, null);
    if (el.localName === "style") {
      put(el, "media", "not all");
      if (inside) continue;
      const s = new CSSStyleSheet();
      const of = apart && SCOPES ? drawingOf(el) : "";
      withFiles([onSlide(el.textContent || "", look.size)], ([css]) => rulesIn(s, css, [], { of }));
      own.push(s);
    }
    if (out) continue;
    const style = el.getAttribute("style") || "";
    if (/url\(|\dv[wh]\b/i.test(style)) withFiles([onSlide(style, look.size)], ([css]) => put(el, "style", css));
    if (el instanceof HTMLImageElement) picture(el, "src");
    else if (el.matches(`${PLAYED},source,track`)) {
      const again = () => el.localName === "source" && (el.parentElement as Partial<HTMLMediaElement>).load?.();
      for (const name of ["src", "poster"]) sourced(el, name, again);
      if (small) put(el, "autoplay", null);
    } else if (el instanceof SVGImageElement) picture(el, el.hasAttribute("href") ? "href" : "xlink:href");
    else if (el instanceof SVGElement && el.localName !== "a")
      for (const name of ["href", "xlink:href"]) if (!/^#|^$/.test(el.getAttribute(name) ?? "")) put(el, name, null);
    if (!live && el.classList.contains("fragment") && !el.classList.contains("visible"))
      put(el, "class", `${el.getAttribute("class")} visible`);
  }
  return own;
}
// What `name` says it's from, now or once that's here.
function sourced(el: Element, name: string, came: (url: string | null) => void): void {
  const ref = el.getAttribute(name);
  if (!ref) return;
  if (urlOf(ref) === undefined) put(el, name, null);
  located(ref, (url) => {
    put(el, name, url);
    came(url);
  });
}
const picture = (img: Element, name: string): void =>
  sourced(img, name, (url) => img.toggleAttribute("data-or-gone", !url));

// `n`: its number, from 1. `edit`: its words can be changed.
export function drawSlide(
  look: Look,
  from: HTMLElement | null,
  n: number,
  { live = false, small = false, edit = false }: How & { edit?: boolean } = {},
): Drawn {
  const host = document.createElement("div");
  host.className = "sl";
  [host.style.width, host.style.height] = look.size.map((px) => `${px}px`);
  const tree = host.attachShadow({ mode: "open" });
  // Not a <div> each, which a deck's rules for those would be for too.
  const [root, body] = ["or-root", "or-body"].map((name) =>
    Object.assign(document.createElement(name), { className: name }),
  );
  const section = from ? (from.cloneNode(true) as HTMLElement) : document.createElement("section");
  if (!from) section.innerHTML = '<p style="margin:120px;font-size:48px">This slide can\'t be opened.</p>';
  put(section, "hidden", null);
  // Beside others, a slide shows none of what runs in it.
  if (look.ways.plays)
    for (const x of section.querySelectorAll("x-embed")) pages.set(x, small ? "" : asCalled(x.innerHTML));
  const own = dress(section, look, { live, small });
  const rules = [base, look.under, ...look.sheets, ...own];
  tree.adoptedStyleSheets = [...rules, ...(live ? [] : [still]), ...(edit ? [editing] : [])];
  // What counts pages starts where the slide before leaves off. It takes a box, which the two round the section don't have,
  // and it's none of the deck's, so a rule for everything on a slide (`*`) isn't for it.
  const count = document.createElement("or-count");
  const from0 = look.counters.map((name) => `${name} ${n - 1}`).join(" ");
  count.style.cssText = `all:unset!important;display:block!important;width:100%!important;height:100%!important;counter-reset:${from0 || "none"}!important`;
  body.append(section);
  root.append(body);
  count.append(root);
  tree.append(count);
  tree.addEventListener(
    "error",
    (e) => e.target instanceof HTMLImageElement && e.target.toggleAttribute("data-or-gone", true),
    true,
  );
  return { host, section };
}

/* ---------- the elements a slide has that HTML doesn't ---------- */

const SVG = 'xmlns="http://www.w3.org/2000/svg"';
class Icon extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const name = this.getAttribute("name") || "";
    const lines = ICONS[name.replace(/[^a-z0-9]/gi, "").toLowerCase()];
    const tree = this.attachShadow({ mode: "open" });
    if (lines)
      tree.innerHTML = `<svg ${SVG} viewBox="-3 -3 30 30" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="display:block" aria-hidden="true">${lines}</svg>`;
    else tree.textContent = name;
  }
}
// What it runs is in it, and isn't shown: in a frame of its own (`pages`), or not at all.
const pages = new WeakMap<Element, string>();
class Embed extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const page = pages.get(this);
    if (page === "") return;
    if (page !== undefined) {
      const frame = document.createElement("iframe");
      frame.setAttribute("sandbox", "allow-scripts");
      frame.style.cssText = "display:block;width:100%;height:100%;border:0;pointer-events:none";
      frame.srcdoc = page;
      frame.tabIndex = -1;
      this.attachShadow({ mode: "open" }).append(frame);
      return;
    }
    const box = document.createElement("div");
    box.style.cssText =
      "display:grid;place-items:center;box-sizing:border-box;width:100%;height:100%;min-height:120px;padding:24px;border:3px dashed #8a949e;background:#8a949e22;color:#59636e;font:600 32px/1.3 system-ui,sans-serif;text-align:center";
    box.textContent = this.getAttribute("title") || this.getAttribute("aria-label") || "Live part";
    this.attachShadow({ mode: "open" }).append(box);
  }
}
// A line from one point to another, with its heads: straight, bent in two or three, or curved (`bend`).
class Connector extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const style = getComputedStyle(this);
    const w = Math.min(32, Number.parseFloat(style.borderTopWidth) || 3);
    const a = (name: string) => this.getAttribute(name);
    const at = (v: string | null, whole: number) =>
      v && /%\s*$/.test(v) ? (Number.parseFloat(v) / 100) * whole : Number.parseFloat(v || "0") || 0;
    const [bw, bh] = [this.offsetWidth, this.offsetHeight];
    let p1: Pt;
    let p2: Pt;
    if (a("x1") != null) {
      p1 = [at(a("x1"), bw), at(a("y1"), bh)];
      p2 = [at(a("x2"), bw), at(a("y2"), bh)];
    } else {
      const from = a("from") || "tl";
      // A flat one is a level line, whatever its border makes it.
      const [x, y] = [bw <= 2 * w ? 0 : bw, bh <= 2 * w ? 0 : bh];
      p1 = [from.endsWith("r") ? x : 0, from.startsWith("b") ? y : 0];
      p2 = [x - p1[0], y - p1[1]];
    }
    const pts = bent(p1, p2, a("route") || "straight");
    const bend = (a("bend") || "").trim().split(/\s+/).map(Number);
    let d = `M${pts.map((p) => p.join(" ")).join("L")}`;
    let [out, into]: [Pt, Pt] = [pts[1], pts[pts.length - 2]];
    if (bend.length === 2 && bend.every(Number.isFinite) && bend[1] && pts.length === 2) {
      const [dx, dy] = [p2[0] - p1[0], p2[1] - p1[1]];
      const mid: Pt = [p1[0] + bend[0] * dx - bend[1] * dy, p1[1] + bend[0] * dy + bend[1] * dx];
      const c: Pt = [2 * mid[0] - (p1[0] + p2[0]) / 2, 2 * mid[1] - (p1[1] + p2[1]) / 2];
      d = `M${p1.join(" ")}Q${c.join(" ")} ${p2.join(" ")}`;
      out = into = c;
    }
    const both = a("head") || "end";
    const heads = [
      a("head-start") || (both === "both" ? "filled" : "none"),
      a("head-end") || (both === "none" ? "none" : "filled"),
    ];
    const dash = { dashed: `${w * 4} ${w * 3}`, dotted: `0 ${w * 2.5}` }[style.borderTopStyle];
    this.attachShadow({ mode: "open" }).innerHTML =
      `<svg ${SVG} width="1" height="1" style="position:absolute;left:${-w}px;top:${-w}px;overflow:visible" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"${dash ? ` stroke-dasharray="${dash}"` : ""}/>${head(p1, out, w, heads[0])}${head(p2, into, w, heads[1])}</svg>`;
    if (style.position === "static") put(this, "style", `${this.getAttribute("style") || ""};position:relative`);
  }
}
type Pt = [number, number];
function bent(a: Pt, b: Pt, how: string): Pt[] {
  if (a[0] === b[0] || a[1] === b[1] || how === "straight") return [a, b];
  if (how === "hv") return [a, [b[0], a[1]], b];
  if (how === "vh") return [a, [a[0], b[1]], b];
  const wide = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]);
  const mid = wide ? (a[0] + b[0]) / 2 : (a[1] + b[1]) / 2;
  return wide ? [a, [mid, a[1]], [mid, b[1]], b] : [a, [a[0], mid], [b[0], mid], b];
}
function head(tip: Pt, from: Pt, w: number, kind: string): string {
  if (kind === "none") return "";
  const len = Math.hypot(tip[0] - from[0], tip[1] - from[1]) || 1;
  const [ux, uy] = [(tip[0] - from[0]) / len, (tip[1] - from[1]) / len];
  const [l, s] = [w * 4, w * 2];
  const side = (k: number) => `${tip[0] - ux * l - uy * s * k} ${tip[1] - uy * l + ux * s * k}`;
  return kind === "open"
    ? `<path d="M${side(1)}L${tip.join(" ")}L${side(-1)}"/>`
    : `<path d="M${tip.join(" ")}L${side(1)}L${side(-1)}Z" fill="currentColor"/>`;
}
customElements.define("x-icon", Icon);
customElements.define("x-embed", Embed);
customElements.define("x-connector", Connector);
