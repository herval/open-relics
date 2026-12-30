// A slide drawn: its <section> with the deck's rules in a shadow tree of its own, on the deck's size, which whoever has it
// scales. It has what a reader gives it before its own rules (shadow-css.ts). Nothing in it runs: a live part is a box
// with its name, and what the format leaves out stays in its place, unseen, so that each element is where the file has it.
//
// The copy that's drawn isn't the file. What drawing changes in it says what it was, and `unmark` puts that back.

import { inShadow, rootCss, shapeCss, slideCss } from "../../../shadow-css.js";
import { URLS } from "../../styles.js";
import { fetched, urlOf } from "../files.js";
import type { Deck, Face } from "./rules.js";
import { ICONS } from "./icons.js";

export interface Drawn {
  host: HTMLElement;
  section: HTMLElement;
}
// What all the slides of a deck are drawn with.
export interface Look {
  size: Deck["size"];
  sheets: CSSStyleSheet[];
  // Those that a slide itself raises: page numbers, which go on from one to the next.
  counters: string[];
}

const sheet = (css: string): CSSStyleSheet => {
  const s = new CSSStyleSheet();
  s.replaceSync(css);
  return s;
};
const LEFT_OUT = "script,iframe,object,embed,noscript,template,base,meta,title,form,audio,video,textarea,select,link";
const base = sheet(`
:host{display:block;position:relative;overflow:hidden;contain:strict;color-scheme:light;background:#fff;color:#172329;font:16px/1.45 system-ui,sans-serif;text-align:start;user-select:none;-webkit-user-select:none}
${rootCss}${slideCss}${shapeCss("x-shape", "kind")}
:is(aside,${LEFT_OUT}){display:none!important}
x-icon,x-embed{display:block}
x-icon{flex:none;width:48px;height:48px}
x-connector{display:block;flex:none;border:3px solid;border-color:transparent!important;pointer-events:none}
x-connector[x1]{position:absolute;inset:0}
img[data-or-gone]{background:repeating-conic-gradient(#8883 0 25%,#8881 0 50%) 0 0/32px 32px}
/* A step isn't there before its click, unless the deck gives it a look of its own. */
.fragment{opacity:0;transition:opacity .35s}
.fragment.visible{opacity:1}
`);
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
// others that start with an @ are left out, as the reader does it.
function rulesIn(s: CSSStyleSheet, css: string, counters: string[] = [], plain = false): string[] {
  const out: string[] = [];
  s.replaceSync(css.replace(/@import\b[^;]*;/gi, ""));
  const walk = (list: CSSStyleSheet | CSSGroupingRule) => {
    for (let i = list.cssRules.length - 1; i >= 0; i--) {
      const rule = list.cssRules[i];
      if (rule instanceof CSSStyleRule) {
        const selector = inShadow(rule.selectorText);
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
  return out;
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
export function lookOf(deck: Deck): Look {
  const { size, faces, system, css } = deck;
  const all = [...system, faces.map(faceCss).join(""), ...css].map((css) => onSlide(css, size));
  const look: Look = (latest = { size, sheets: all.map(() => new CSSStyleSheet()), counters: [] });
  withFiles(all, (all) => {
    const brought = all.map((css, i) => rulesIn(look.sheets[i], css, look.counters, i < system.length).reverse());
    const now = brought.flat().join("\n").replace(NO_FILE, "");
    // Only a picture may have come: a font that's there is loaded anew when it's said again.
    if (look === latest && fonts.textContent !== now) fonts.textContent = now;
  });
  return look;
}

/* ---------- the copy ---------- */

const WAS = "data-or-was-";
function put(el: Element, name: string, value: string | null): void {
  const had = el.getAttribute(name);
  if (had === value) return;
  try {
    if (!el.hasAttribute(WAS + name)) el.setAttribute(WAS + name, had === null ? "" : `=${had}`);
  } catch {
    return; // A name that only a slip in the HTML makes ("=x"), which does nothing.
  }
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}
export function unmark(el: Element): void {
  for (const e of [el, ...el.querySelectorAll("*")]) {
    e.removeAttribute("data-or-gone");
    for (const { name, value } of [...e.attributes]) {
      if (!name.startsWith(WAS)) continue;
      e.removeAttribute(name);
      if (value) e.setAttribute(name.slice(WAS.length), value.slice(1));
      else e.removeAttribute(name.slice(WAS.length));
    }
  }
}
// What would do something, or show it otherwise than a reader does.
const ACTIVE = /^on|^(contenteditable|autofocus|popover|srcset|accesskey|inert)$/i;
// Everything in `top` as it's drawn: it's still in a document where nothing loads. -> the rules it brings.
export function dress(top: Element, look: Look, live: boolean): CSSStyleSheet[] {
  const own: CSSStyleSheet[] = [];
  for (const el of [top, ...top.querySelectorAll<HTMLElement>("*")]) {
    // A live part's insides are a page of its own.
    const inside = !!el.parentElement?.closest("x-embed");
    const out = inside || el.matches(LEFT_OUT) || el.matches("source,track");
    for (const { name } of [...el.attributes])
      if (!name.startsWith("data-or-") && (out || ACTIVE.test(name))) put(el, name, null);
    if (el.localName === "style") {
      put(el, "media", "not all");
      if (inside) continue;
      const s = new CSSStyleSheet();
      withFiles([onSlide(el.textContent || "", look.size)], ([css]) => rulesIn(s, css));
      own.push(s);
    }
    if (out) continue;
    const style = el.getAttribute("style") || "";
    if (/url\(|\dv[wh]\b/i.test(style)) withFiles([onSlide(style, look.size)], ([css]) => put(el, "style", css));
    if (el instanceof HTMLImageElement) picture(el, "src");
    else if (el instanceof SVGImageElement) picture(el, el.hasAttribute("href") ? "href" : "xlink:href");
    else if (el instanceof SVGElement && el.localName !== "a")
      for (const name of ["href", "xlink:href"]) if (!/^#|^$/.test(el.getAttribute(name) ?? "")) put(el, name, null);
    if (!live && el.classList.contains("fragment") && !el.classList.contains("visible"))
      put(el, "class", `${el.getAttribute("class")} visible`);
  }
  return own;
}
function picture(img: Element, name: string): void {
  const ref = img.getAttribute(name);
  if (!ref) return;
  const show = (url: string | null) => {
    put(img, name, url);
    img.toggleAttribute("data-or-gone", !url);
  };
  const url = urlOf(ref);
  if (url !== undefined) return show(url);
  put(img, name, null);
  void fetched(ref).then(show);
}

// `n`: its place in the deck, from 1. `live`: it's presented, so its motion runs and its steps wait. `edit`: its words can be
// changed.
export function drawSlide(
  look: Look,
  from: HTMLElement | null,
  n: number,
  { live = false, edit = false }: { live?: boolean; edit?: boolean } = {},
): Drawn {
  const host = document.createElement("div");
  host.className = "sl";
  [host.style.width, host.style.height] = look.size.map((px) => `${px}px`);
  const tree = host.attachShadow({ mode: "open" });
  const [root, body] = ["or-root", "or-body"].map((name) =>
    Object.assign(document.createElement("div"), { className: name }),
  );
  const section = from ? (from.cloneNode(true) as HTMLElement) : document.createElement("section");
  if (!from) section.innerHTML = '<p style="margin:120px;font-size:48px">This slide can\'t be opened.</p>';
  put(section, "hidden", null);
  const own = dress(section, look, live);
  tree.adoptedStyleSheets = [base, ...look.sheets, ...own, ...(live ? [] : [still]), ...(edit ? [editing] : [])];
  // What counts pages starts where the slide before leaves off. It takes a box, which the two round the section don't have.
  const count = document.createElement("or-count");
  count.style.cssText = "display:block;width:100%;height:100%";
  count.style.counterReset = look.counters.map((name) => `${name} ${n - 1}`).join(" ");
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
// What it runs is in it, and isn't shown.
class Embed extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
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
