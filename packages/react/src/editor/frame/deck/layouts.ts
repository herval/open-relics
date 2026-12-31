// A slide laid out another way: its words in two columns, beside a picture, or under one that's as large as the slide. For
// that nothing is moved in its file. There are boxes round some of it, and other styles in the place of its own, each marked
// as a layout's (`data-or-…`, which no deck calls its own), so that it comes off again and leaves the slide as it was
// written, but for what was changed since.

import type { Rect } from "../../../board-route.js";
import { pathOf, placed } from "../../html/source.js";
import { arrived, refOf } from "../files.js";
import {
  boxed,
  setAside,
  styleWith,
  takenBack,
  unboxed,
  WAS,
  withAttrs,
  withMore,
  without,
  withStyle,
} from "./change.js";
import type { Style } from "./change.js";
import { everyIn, hasWords, isBox, isFree, isPicture, isShown, partsIn, PLACE, Plane, putAt, shows } from "./parts.js";
import type { Part } from "./parts.js";
import { drawSlide } from "./slide.js";
import type { Drawn, Look } from "./slide.js";
import { sectionOf } from "./source.js";

export type Layout = "title" | "columns" | "text-picture" | "picture-text" | "full";
export const LAYOUTS: Readonly<Record<Layout, string>> = {
  title: "Title",
  columns: "Two columns",
  "text-picture": "Text and picture",
  "picture-text": "Picture and text",
  full: "Full picture",
};
/** Of what a new slide has for somebody to fill, or what a layout has (`HERS`). Until then only an editor shows it. */
export const NEW = "data-or-new";
const HERS = "layout";
/** Which one a slide has. None: it's as it was written. */
export const layoutOf = (section: Element): string => section.getAttribute("data-or-layout") ?? "";
/** Whether there's nothing in it yet. */
export const isEmpty = (el: Element): boolean =>
  !el.textContent!.trim() && !el.querySelector("img,svg,x-embed,x-icon,hr");
// As high as it will be, so that the rest is where it will be.
export const empty = (tag: string, style = "", mark = ""): string =>
  `<${tag} ${NEW}="${mark}" style="${style}min-height: 1lh"></${tag}>`;
/** What an editor shows in those. */
export const prompts = new CSSStyleSheet();
prompts.replaceSync(`
[${NEW}]:empty::before{content:"Text";opacity:.45}
:is(h1,h2,h3)[${NEW}]:empty::before{content:"Heading"}
${PLACE}:empty{display:grid!important;place-items:center!important;outline:4px dashed #8a949e!important;outline-offset:-4px!important;background:#8a949e26!important;cursor:pointer!important}
${PLACE}:empty::before{content:"Add a picture";color:#fff;padding:.4em .9em;border-radius:9em;background:#59636e;font:600 36px/1.3 system-ui,sans-serif;opacity:1}
/* Where the words that are over it leave room. */
${PLACE}[style*=cover]:empty::before{align-self:start;margin-top:160px}`);

/* ---------- off ---------- */

export function laidOff(html: string): string {
  const section = sectionOf(html);
  if (!section) return html;
  let now = html;
  const all = (what: string) => [...section.querySelectorAll(what)];
  for (const el of all(`[${NEW}=${HERS}]`)) now = isEmpty(el) ? without(now, section, el) : filled(now, section, el);
  for (const el of all("[data-or-box]")) now = unboxed(now, section, el);
  for (const el of [section, ...all(`[${WAS}]`)]) if (el.hasAttribute(WAS)) now = takenBack(now, section, el);
  return layoutOf(section) ? withAttrs(now, section, section, { "data-or-layout": null }) : now;
}
/** With something in it, it's like any other. Without, it's as it was, with that `mark`. */
export function filled(html: string, section: HTMLElement, el: Element, mark = ""): string {
  const isNew = isEmpty(el);
  const style = styleWith(el.getAttribute("style") ?? "", { "min-height": isNew ? "1lh" : null });
  return withAttrs(html, section, el, { [NEW]: isNew ? mark : null, style });
}
/** A style that somebody gives it by hand. The one that it has in a layout is that layout's: its own comes back without it. */
export const restyled = (html: string, section: HTMLElement, el: Element, to: Style): string =>
  layoutOf(section) && !el.hasAttribute(WAS)
    ? setAside(html, section, el, styleWith(el.getAttribute("style") ?? "", to))
    : withStyle(html, section, el, to);
/** Some of a slide's file as it is without a layout. */
export function ownMarkup(html: string): string {
  const [open, close] = ["<section>", "</section>"];
  return laidOff(open + html + close).slice(open.length, -close.length);
}

/* ---------- drawn, to measure it ---------- */

const off = document.createElement("div");
off.className = "off";
off.ariaHidden = "true";
document.body.append(off);
/** What there is to see of a slide that's drawn out of sight, at once: maybe without its pictures. */
export function glimpsed<T>(look: Look, html: string, sees: (drawn: Drawn) => T): T {
  const drawn = drawSlide(look, sectionOf(html), 1, { small: true });
  off.append(drawn.host);
  try {
    return sees(drawn);
  } finally {
    drawn.host.remove();
  }
}
const LONG = 2000; // ms
let most = LONG;
/** The same once they're there. */
export async function seen<T>(look: Look, html: string, n: number, sees: (drawn: Drawn) => T | Promise<T>): Promise<T> {
  const drawn = drawSlide(look, sectionOf(html), n, { small: true });
  off.append(drawn.host);
  try {
    if (drawn.section.querySelector("img")) {
      const ready = async () => {
        await arrived();
        await new Promise((done) => setTimeout(done));
        await Promise.all([...drawn.section.querySelectorAll("img")].map((x) => x.decode().catch(() => {})));
        return LONG;
      };
      // One that doesn't come is waited for once, and not in each layout.
      const late = new Promise<number>((late) => setTimeout(late, most, 100));
      most = await Promise.race([ready(), late]);
    }
    return await sees(drawn);
  } finally {
    drawn.host.remove();
  }
}

/* ---------- what's on it ---------- */

const PICTURES = "img,svg[viewBox],x-embed";
const LEAST = 0.02; // of the slide: one that's smaller is a sign or a logo
const flow = (box: Element): Part[] => [...box.children].filter((el): el is Part => isShown(el) && !isFree(el));
const isHeading = (el: Element): boolean => el.matches("h1,h2,h3,h4,h5,h6,header,hgroup");
const number = (css: string): number => Number.parseFloat(css) || 0;
/** Whether what's in it is side by side. */
function isRow(box: Element): boolean {
  const { display, flexDirection, gridTemplateColumns } = getComputedStyle(box);
  if (flow(box).length < 2) return false;
  return display.includes("flex")
    ? flexDirection.startsWith("row")
    : display.includes("grid") && gridTemplateColumns.split(" ").length > 1;
}
// With a box that has nothing but one in it, as one.
function picturesIn(box: Element, plane: Plane): Part[] {
  const [w, h] = plane.size;
  const isLarge = (el: Part) => {
    const at = plane.box(el);
    return at.w * at.h >= LEAST * w * h;
  };
  return [...box.children].flatMap((el): Part[] => {
    if (!isShown(el)) return [];
    if (el.matches(PICTURES)) return isLarge(el) ? [el] : [];
    if (!isBox(el)) return [];
    const inside = [...el.querySelectorAll(PICTURES)].filter((x) => !x.parentElement!.closest("svg,x-embed"));
    const words = [...el.querySelectorAll("*")].some((x) => !x.closest("svg,x-embed") && hasWords(x));
    if (inside.length === 1 && !words) return isLarge(el) ? [el] : [];
    return isFree(el) || shows(el) ? [] : picturesIn(el, plane);
  });
}
interface Read {
  section: HTMLElement;
  plane: Plane;
  /** What its parts are in: the slide itself, or a box round all of them that nobody sees. */
  box: HTMLElement;
  /** Those of them that go by each other's places. */
  units: Part[];
  /** The first of these: its heading, with what's over that. */
  head: number;
  pictures: Part[];
}
function read(drawn: Drawn): Read {
  const { section } = drawn;
  const plane = new Plane(drawn);
  let box = section;
  for (let all = flow(box); all.length === 1 && !hasWords(box); all = flow(box)) {
    const [only] = all;
    if (!(only instanceof HTMLElement) || !isBox(only) || shows(only) || !flow(only).length) break;
    box = only;
  }
  const units = flow(box);
  const every = picturesIn(section, plane);
  const inFlow = every.filter((el) => !isFree(el));
  const head = units.slice(0, 3).findIndex(isHeading) + 1;
  return { section, plane, box, units, head, pictures: inFlow.length ? inFlow : every };
}
/** What's to be said of a slide as it was written. */
export interface Own {
  name: string;
  /** All of it has a place of its own, which no layout knows of. */
  isFree: boolean;
}
export function ownOf(drawn: Drawn): Own {
  const { section, units, head, pictures } = read(drawn);
  const words = units.every((el) => isHeading(el) || el.matches("p,ul,ol,dl,table,pre,blockquote"));
  const all = everyIn(section);
  const name =
    all.length === 0
      ? "Blank"
      : words && head && units.length === all.length
        ? units.length === head
          ? "Heading only"
          : "Heading and text"
        : "Original";
  const isFree = !units.length && partsIn(section).some((el) => !pictures.includes(el));
  return { name, isFree };
}

/* ---------- on ---------- */

const EACH = "minmax(0, 1fr)";
// A box of a layout's own: a deck's rules for boxes aren't meant for it.
const PLAIN: Style = { all: "unset" };
const STACKED: Style = { display: "grid", "grid-template-columns": EACH };
const px = (n: number): string => `${Math.round(n * 10) / 10}px`;
// Its place among the others, wherever somebody has dragged it.
const BACK: Style = { position: null, left: null, top: null, right: null, bottom: null, inset: null };
const isDragged = ({ style }: Part): boolean => style.position === "relative" && !!(style.left || style.top);

interface Plan {
  /** What the styles of some of it say besides, by the element as it's drawn. */
  styles: Map<Element, Style>;
  /** Those in one column and in the other. `over`: what room the first in each keeps above it, and `room`: both together. */
  columns?: [Part[], Part[]];
  over: number[];
  room: number;
  /** What a box round all the words says. */
  words?: Style;
  /** What nobody has given it yet: a heading and a text, in the box where the words are, and a picture. */
  blanks: string[];
  place?: Style;
  /** Where its pictures are to be. */
  rects: Map<Part, Rect>;
  /** As wide as those in the flow can be. */
  wide: number;
}
const styled = (style: Style): string => styleWith("", style)?.trim() ?? "";

const add = (plan: Plan, el: Element, more: Style): void =>
  void plan.styles.set(el, { ...plan.styles.get(el), ...more });

function columns(r: Read, plan: Plan, gap: number): boolean {
  const { box, units, head, pictures } = r;
  if (isRow(box) || hasWords(box) || (!units.length && pictures.length)) return false;
  const body = units.slice(head);
  const [first] = body;
  if (body.length === 1) {
    if (isRow(first)) {
      add(plan, first, { display: "grid", "grid-template-columns": `${EACH} ${EACH}` });
      return true;
    }
    // A long list runs on in the other one.
    if (first.matches("ul,ol") && first.children.length > 5) {
      add(plan, first, { columns: "2", "column-gap": px(gap), orphans: "9", widows: "9" });
      return true;
    }
  }
  // Where they come nearest to as high as each other, and not after a heading.
  const boxes = body.map((el) => r.plane.box(el));
  const top = boxes[0]?.y ?? 0;
  const end = Math.max(top, ...boxes.map((b) => b.y + b.h));
  let [at, best] = [body.length, Infinity];
  for (let i = 1; i < body.length; i++) {
    const off = Math.abs(boxes[i].y - top - (end - boxes[i].y));
    if (off < best && !isHeading(body[i - 1])) [at, best] = [i, off];
  }
  plan.columns = [body.slice(0, at), body.slice(at)];
  return true;
}
function beside(r: Read, plan: Plan, gap: number, side: "left" | "right"): boolean {
  const { section, box, plane, pictures, units } = r;
  const [w, h] = plane.size;
  const all = getComputedStyle(section);
  const [left, right, top, bottom] = [all.paddingLeft, all.paddingRight, all.paddingTop, all.paddingBottom].map(number);
  // Beside words that go up to the slide's edge the picture does too.
  const isWhole = !left && !right;
  const half = isWhole ? w / 2 : (w - left - right - gap) / 2;
  const over = isWhole ? 0 : Math.min(top, bottom) || 100;
  const place = { x: side === "right" ? w - right - half : left, y: over, w: half, h: h - 2 * over };
  plan.styles.set(section, { [`padding-${side}`]: px((side === "right" ? right : left) + half + (isWhole ? 0 : gap)) });
  // There's no room for three beside each other in half of it, nor for the halves of the slide itself.
  if (isRow(box)) add(plan, box, STACKED);
  for (const el of units) if (isRow(el) && flow(el).length > 2) add(plan, el, STACKED);
  plan.wide = half;
  // One over another, each as large as there's room for.
  const some = pictures.slice(0, 4);
  const high = (place.h - (gap / 2) * (some.length - 1)) / (some.length || 1);
  some.forEach((el, i) => {
    const was = plane.box(el);
    const y = place.y + i * (high + gap / 2);
    // A live part has no shape of its own.
    const k = Math.min(place.w / was.w, high / was.h);
    const [pw, ph] = el.matches("x-embed") ? [place.w, high] : [was.w * k, was.h * k];
    plan.rects.set(el, { x: place.x + (place.w - pw) / 2, y: y + (high - ph) / 2, w: pw, h: ph });
  });
  if (!some.length)
    plan.place = { position: "absolute", left: px(place.x), top: px(place.y), width: px(place.w), height: px(place.h) };
  const words = units.filter((el) => !some.some((x) => x === el));
  if (!words.length) plan.blanks = ["h2", "p"];
  else if (words.length === r.head) plan.blanks = ["p"];
  return true;
}
const COVERS: Style = { "object-fit": "cover", "z-index": "-1", "border-radius": "0" };
function full(r: Read, plan: Plan): boolean {
  const { section, plane, pictures } = r;
  const [picture, ...more] = pictures;
  if (more.length || isRow(r.box) || (picture && !isPicture(picture) && !picture.querySelector("img"))) return false;
  const [w, h] = plane.size;
  const own = getComputedStyle(section);
  // What's left of its words is in a band at the bottom, on what the slide itself has behind it.
  const few = (css: string) => px(Math.min(60, number(css)));
  const { paddingTop: top, paddingRight: right, paddingBottom: bottom, paddingLeft: left } = own;
  const isClear = own.backgroundImage === "none" && /^(transparent|rgba\(.*, 0\))$/.test(own.backgroundColor);
  plan.words = {
    ...PLAIN,
    display: "block",
    background: isClear ? "#fff" : "inherit",
    padding: `${few(top)} ${px(number(right))} ${few(bottom)} ${px(number(left))}`,
  };
  if (/flex|grid/.test(own.display))
    for (const name of ["display", "flex-direction", "align-items", "justify-items", "gap", "grid-template-columns"])
      plan.words[name] = own.getPropertyValue(name);
  plan.styles.set(section, {
    display: "flex",
    "flex-direction": "column",
    "justify-content": "flex-end",
    "align-items": "stretch",
    gap: "0",
    padding: "0",
    isolation: "isolate",
  });
  if (picture) {
    plan.rects.set(picture, { x: 0, y: 0, w, h });
    plan.styles.set(picture, COVERS);
  } else plan.place = { position: "absolute", left: "0", top: "0", width: px(w), height: px(h), ...COVERS };
  return true;
}
function title(r: Read, plan: Plan): boolean {
  if (r.pictures.length || r.units.length > 4 || !r.units.every((el) => isHeading(el) || el.matches("p"))) return false;
  const { display, flexDirection, paddingTop, paddingBottom } = getComputedStyle(r.section);
  const by = !display.includes("flex")
    ? "align-content"
    : flexDirection.startsWith("column")
      ? "justify-content"
      : "align-items";
  const [top, bottom] = [paddingTop, paddingBottom].map(number);
  const least = px(Math.min(top, bottom));
  const even: Style = Math.abs(top - bottom) > 1 ? { "padding-top": least, "padding-bottom": least } : {};
  plan.styles.set(r.section, { [by]: "center", ...even });
  return true;
}
// A picture's own box, and what's round it in that.
function inside(el: Part): Element[] {
  const out: Element[] = [];
  for (let on = el.matches(PICTURES) ? null : el.querySelector(PICTURES); on && on !== el; on = on.parentElement)
    out.push(on);
  return out;
}
function planned(r: Read, layout: Layout): Plan | null {
  const [w] = r.plane.size;
  const gap = Math.round(w / 24);
  const plan: Plan = { styles: new Map(), over: [], room: 0, blanks: [], rects: new Map(), wide: w };
  // Those that somebody has dragged go back to their places.
  for (const el of r.units) if (isDragged(el)) plan.styles.set(el, BACK);
  const does =
    layout === "columns"
      ? columns(r, plan, gap)
      : layout === "full"
        ? full(r, plan)
        : layout === "title"
          ? title(r, plan)
          : beside(r, plan, gap, layout === "text-picture" ? "right" : "left");
  if (!does) return null;
  for (const [el, { x, y, w, h }] of plan.rects) {
    add(plan, el, { ...BACK, position: "absolute", left: px(x), top: px(y) });
    add(plan, el, { width: px(w), height: px(h), margin: "0" });
    // All that's round it in a box of its own is as large.
    for (const on of inside(el))
      add(plan, on, { width: "100%", height: "100%", ...(layout === "full" ? { "object-fit": "cover" } : {}) });
  }
  return plan;
}

interface Made {
  html: string;
  section: HTMLElement;
  /** An element of the slide's own form in it. */
  of(el: Element): Element;
}
function made(own: string, r: Read, layout: Layout, plan: Plan): Made {
  const section = sectionOf(own)!;
  // Found before there are boxes round them.
  const all = new Map(
    [r.section, ...r.section.querySelectorAll("*")].map((el) => [el, placed(section, pathOf(el, r.section))!]),
  );
  const of = (el: Element): Element => all.get(el)!;
  let html = own;
  for (const [el, to] of plan.styles)
    html = setAside(html, section, of(el), styleWith(of(el).getAttribute("style") ?? "", to));
  const box = of(r.box);
  const put = (what: string, after: Element | null): Element => {
    html = withMore(html, section, what, after, box);
    return after ? after.nextElementSibling! : box.firstElementChild!;
  };
  const round = (first: Element, last: Element, name: string, style: Style): Element => {
    const says = styled(style);
    html = boxed(html, section, first, last, `<div data-or-box="${name}"${says && ` style="${says}"`}>`);
    return first.parentElement!;
  };
  const pictures = new Set<Element>(plan.rects.keys());
  let last =
    r.units
      .filter((el) => !pictures.has(el))
      .map(of)
      .at(-1) ?? null;
  for (const tag of plan.blanks) last = put(empty(tag, "", HERS), last);
  if (plan.columns) {
    const heads = r.units.slice(0, r.head).map(of);
    const [left, right] = plan.columns.map((units) => units.map(of));
    if (!left.length) left.push(put(empty("p", "", HERS), heads.at(-1) ?? null));
    if (!right.length) right.push(put(empty("p", "", HERS), left.at(-1)!));
    const both = [left, right].map((units, i) => {
      const top: Style = plan.over[i] ? { "margin-top": px(-plan.over[i]) } : {};
      return round(units[0], units.at(-1)!, "column", { ...PLAIN, display: "block", ...top });
    });
    const { display } = getComputedStyle(r.box);
    const gap = px(Math.round(r.plane.size[0] / 24));
    const wide: Style = /flex|grid/.test(display) ? { "align-self": "stretch", width: "100%" } : {};
    const row = { ...PLAIN, display: "grid", "grid-template-columns": `${EACH} ${EACH}`, gap, ...wide };
    round(both[0], both[1], "row", { ...row, ...(plan.room ? { "margin-top": px(plan.room) } : {}) });
  }
  if (plan.words) {
    const units = flow(r.section)
      .filter((el) => !pictures.has(el))
      .map(of);
    if (units.length) round(units[0], units.at(-1)!, "words", plan.words);
  }
  if (plan.place) {
    const [end] = [...section.children].filter((el) => !el.matches("aside,style")).slice(-1);
    const place = `<div data-or-box="picture" ${NEW}="${HERS}" style="${styled({ ...PLAIN, ...plan.place })}"></div>`;
    html = withMore(html, section, place, end ?? null);
  }
  html = withAttrs(html, section, section, { "data-or-layout": layout });
  return { html, section, of };
}
const SIDES = ["top", "right", "bottom", "left"];
const LOOKS = [
  ...["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-transform"],
  ...["color", "text-align", "list-style-type", "border-radius", "box-shadow"],
  ...["color", "image", "position", "size", "repeat"].map((what) => `background-${what}`),
  ...["opacity", "margin-top", "margin-bottom", ...SIDES.map((side) => `padding-${side}`)],
  ...SIDES.flatMap((side) => ["width", "style", "color"].map((what) => `border-${side}-${what}`)),
];
const LARGE = 4000; // letters of a style
// A picture is drawn from an address that this page alone knows: in the file it has the package's own name. Null: none, or
// all of it is written in the deck's rules, and is too much to have in each slide as well.
function byPaths(css: string): string | null {
  let isKnown = true;
  const says = css.replace(/url\((?:"([^"]*)"|([^)]*))\)/g, (all, a?: string, b?: string) => {
    const url = a ?? b ?? "";
    const ref = refOf(url);
    isKnown &&= ref !== undefined || /^(#|data:)/.test(url);
    return ref === undefined ? all : `url("${ref}")`;
  });
  return isKnown && says.length < LARGE ? says : null;
}
const boxesOf = (r: Read): [Part, Rect][] => everyIn(r.section).map((el) => [el, r.plane.box(el)]);
// What the deck's own rules make of it, and what it takes besides for each to be where it's meant to. -> whether it looks as
// it did in the first place.
function fitted(r: Read, plan: Plan, { of, section }: Made, laid: Drawn): boolean {
  const plane = new Plane(laid);
  const there = (el: Element) => placed(laid.section, pathOf(of(el), section)) as Part;
  const far = (a: Rect, b: Rect) => Math.max(...(["x", "y", "w", "h"] as const).map((k) => Math.abs(a[k] - b[k])));
  const isSame = !plan.place && !plan.blanks.length && !plan.columns;
  if (isSame && !boxesOf(r).some(([el, was]) => far(was, plane.box(there(el))) > 2)) return true;
  for (const [el, to] of plan.rects) {
    const on = there(el);
    if (far(to, plane.box(on)) > 1) add(plan, el, putAt(plane, on, on.getAttribute("style") ?? "", to, "wh"));
  }
  if (plan.columns) {
    // The first in each column is as high as the other, and as far below the heading as what came after that.
    const under = (plane: Plane, a: Rect, b: Part) => plane.box(b).y - a.y - a.h;
    const [one, two] = laid.section.querySelectorAll<HTMLElement>("[data-or-box=column]");
    plan.over = [one, two].map((el) => plane.box(el.firstElementChild as Part).y - plane.box(el).y);
    plan.room = plan.over[0];
    const [head, first] = [r.units[r.head - 1], plan.columns[0][0]];
    if (head && first && !isDragged(head) && !isDragged(first)) {
      const now = under(plane, plane.box(there(head)), one.parentElement!);
      const more = under(r.plane, r.plane.box(head), first) - now;
      // Of two margins that meet, only the larger one counts. In a column with a gap they don't.
      const meet = more > 0 && !/flex|grid/.test(getComputedStyle(r.box).display);
      plan.room = meet ? more + Math.max(0, now) : more;
    }
  }
  for (const el of r.units) {
    const on = there(el);
    const room = plan.columns ? plane.box(on.parentElement as Part).w : plan.wide;
    if (plan.rects.has(el) || plane.box(on).w <= room + 1) continue;
    add(plan, el, { "max-width": "100%", ...(on.matches("img,svg") ? { height: "auto" } : {}) });
  }
  // What the deck says of what's right on a slide ("section > h2") isn't said of what's in a box on it.
  if (plan.columns || plan.words)
    for (const el of r.units.flatMap((el) => [el, ...el.querySelectorAll("*")])) {
      const [was, now] = [getComputedStyle(el), getComputedStyle(there(el))];
      if (!isShown(el) || el.closest("svg,x-embed,x-icon")) continue;
      const lost = LOOKS.filter((name) => was.getPropertyValue(name) !== now.getPropertyValue(name));
      const own = plan.styles.get(el) ?? {};
      for (const name of lost) {
        const says = byPaths(was.getPropertyValue(name));
        if (says !== null && !Object.hasOwn(own, name)) add(plan, el, { [name]: says });
      }
    }
  return false;
}
/** A slide in its own form laid out like that. Null: it has nothing for that, or looks like that already. */
export async function laidOut(look: Look, own: string, n: number, layout: Layout): Promise<string | null> {
  if (!sectionOf(own)) return null;
  return seen(look, own, n, async (drawn) => {
    const r = read(drawn);
    const plan = planned(r, layout);
    if (!plan) return null;
    const first = made(own, r, layout, plan);
    const isSame = await seen(look, first.html, n, (laid) => fitted(r, plan, first, laid));
    return isSame ? null : made(own, r, layout, plan).html;
  });
}

/* ---------- a new slide ---------- */

/** What a new one starts with. */
export const NEWS = {
  title: "Title",
  text: "Heading and text",
  columns: "Two columns",
  "text-picture": "Text and picture",
  "picture-text": "Picture and text",
  full: "Full picture",
  heading: "Heading only",
  blank: "Blank",
} as const;
export type New = keyof typeof NEWS;
const STARTS: Partial<Record<New, string[]>> = {
  title: ["h1", "p"],
  heading: ["h2"],
  columns: ["h2"],
  full: [],
  blank: [],
};
/** With the look of the one beside it. */
export function newSlide(id: string, beside: HTMLElement | null, like: New = "text"): string {
  const keep = ["class", "style", "lang", "dir"].flatMap((name) => {
    const says = beside?.getAttribute(name === "style" && beside.hasAttribute(WAS) ? WAS : name);
    return says ? [` ${name}="${says.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`] : [];
  });
  const parts = (STARTS[like] ?? ["h2", "p"]).map((tag) => `  ${empty(tag)}\n`);
  return `<section id="${id}"${keep.join("")}>\n${parts.join("")}</section>\n`;
}
export const isLayout = (name: string): name is Layout => Object.hasOwn(LAYOUTS, name);
