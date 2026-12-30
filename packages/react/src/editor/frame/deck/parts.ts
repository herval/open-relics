// The parts of a slide as it's drawn: a heading, a list, a picture, a box with some of those in it. What each is called, where
// it is, and what its style has to say for it to be somewhere else or another size. Lengths are the slide's own px, however
// small it's shown.

import type { Rect } from "../../../board-route.js";
import type { Guide } from "../board/change.js";
import { styleWith } from "./change.js";
import type { Style } from "./change.js";
import type { Drawn } from "./slide.js";

export type Part = HTMLElement | SVGElement;
type Point = [x: number, y: number];

/* ---------- which there are ---------- */

const LINES = "h1,h2,h3,h4,h5,h6,p,pre,blockquote,figcaption";
const LISTS = "ul,ol,dl,table";
const WORDS = `${LINES},ul,ol,dl`;
// Nothing in these is a part.
const WHOLE = "img,svg,x-shape,x-icon,x-embed,hr";
const NOT = "aside,style,br,wbr,x-connector";
/** What a layout puts round some of them (layouts.ts) is none, but for the place that it has for a picture. */
export const PLACE = "[data-or-box=picture]";
const AROUND = `[data-or-box]:not(${PLACE})`;

const NAMES: Record<string, string> = {
  img: "Picture",
  svg: "Drawing",
  ul: "List",
  ol: "List",
  dl: "List",
  table: "Table",
  p: "Text",
  pre: "Code",
  blockquote: "Quote",
  figcaption: "Caption",
  hr: "Line",
  "x-shape": "Shape",
  "x-icon": "Icon",
  "x-embed": "Live part",
};
export const nameOf = (el: Element): string =>
  el.matches(PLACE) ? "Place for a picture" : (NAMES[el.localName] ?? (/^h\d$/.test(el.localName) ? "Heading" : "Box"));
export const isPicture = (el: Element): el is HTMLImageElement => el instanceof HTMLImageElement;
export const isWords = (el: Element): boolean => el.matches(WORDS) || (!el.matches(`${WHOLE},table`) && hasWords(el));

const styleOf = (el: Element): CSSStyleDeclaration => getComputedStyle(el);
export const isShown = (el: Element): el is Part =>
  (el instanceof HTMLElement || el instanceof SVGElement) && !el.matches(NOT) && styleOf(el).display !== "none";
const isInline = (el: Element): boolean => /^(inline|contents)$/.test(styleOf(el).display) && !el.matches(WHOLE);
/** Whether some are right in it, and not in a line that's in it. */
export const hasWords = (el: Element): boolean =>
  [...el.childNodes].some(
    (n) => !!n.textContent!.trim() && (n.nodeType === 3 || (n instanceof Element && isShown(n) && isInline(n))),
  );
/** Whether it has a place of its own, which those round it don't know of. */
export const isFree = (el: Element): boolean => /^(absolute|fixed)$/.test(styleOf(el).position);
/** Whether it's only there for what's in it: neither words, nor something that's one thing. */
export const isBox = (el: Element): boolean => !el.matches(`${WHOLE},${NOT},${LINES},${LISTS}`) && !hasWords(el);
/** Whether there's anything to see of a box itself. */
export function shows(el: Element): boolean {
  const { backgroundColor, backgroundImage, borderStyle, borderWidth, boxShadow } = styleOf(el);
  return (
    !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor) ||
    backgroundImage !== "none" ||
    boxShadow !== "none" ||
    (/[^ none]/.test(borderStyle) && /[1-9]/.test(borderWidth))
  );
}
/** What a press on `hit` is on: the innermost, and of a table or a list all of it. Null: only the slide itself. */
export function partAt(hit: Element, section: Element): Part | null {
  if (hit === section || !section.contains(hit) || hit.closest("aside")) return null;
  const outer = (what: string): Element | null => {
    let found: Element | null = null;
    for (let on = hit.closest(what); on && section.contains(on); on = on.parentElement?.closest(what) ?? null)
      found = on;
    return found;
  };
  const whole = hit.closest("img,hr") ?? outer("svg,x-shape,x-icon,x-embed") ?? outer(LISTS) ?? hit.closest(LINES);
  if (whole && section.contains(whole)) return whole as Part;
  for (let on: Element | null = hit; on && on !== section; on = on.parentElement) {
    if (on.matches(PLACE)) return on as Part;
    if (!on.matches(AROUND) && !isInline(on) && (shows(on) || hasWords(on))) return on as Part;
  }
  return null;
}
/** Those in a box or on the slide itself, in the order that the file has them. */
export function partsIn(box: Element, words = box.matches(`${LINES},${LISTS}`) || hasWords(box)): Part[] {
  return [...box.children].flatMap((el): Part[] => {
    if (!isShown(el)) return [];
    // Among words, only the pictures.
    if (words) return el.matches("img,svg") ? [el] : partsIn(el, true);
    return el.matches(AROUND) || isInline(el) ? partsIn(el) : [el];
  });
}
const isIn = (el: Element, section: Element): boolean => el !== section && section.contains(el);
/** What it's in, where that's more than it: null on the slide itself. */
export function boxOf(el: Element, section: Element): Part | null {
  let up = el.parentElement;
  while (up && isIn(up, section) && (up.matches(AROUND) || isInline(up) || (!shows(up) && partsIn(up).length < 2)))
    up = up.parentElement;
  return up && isIn(up, section) ? up : null;
}
/** The one before it or after it, among those that go by each other's places. */
export function besides(el: Part, by: 1 | -1): Part | null {
  let up = el.parentElement!;
  while (up.matches(AROUND)) up = up.parentElement!;
  const all = isFree(el) ? [] : partsIn(up).filter((x) => !isFree(x));
  return all[all.indexOf(el) + by] ?? null;
}
/** Where it is among those, on the screen, wherever it has been put by hand. */
export function placeOf(el: Part): Rect {
  const { left, top, width, height } = el.getBoundingClientRect();
  const { position, left: x, top: y } = styleOf(el);
  const k = position === "relative" && el instanceof HTMLElement ? width / el.offsetWidth || 1 : 0;
  return { x: left - k * number(x), y: top - k * number(y), w: width, h: height };
}
export const everyIn = (box: Element): Part[] =>
  partsIn(box).flatMap((el) => [el, ...(el.matches(WHOLE) ? [] : everyIn(el))]);

/* ---------- where each is ---------- */

/** `turn`: how far it's turned about its middle, in degrees. */
export interface Box extends Rect {
  readonly turn: number;
}
export const turned = ([x, y]: Point, turn: number): Point => {
  const [sin, cos] = [Math.sin((turn * Math.PI) / 180), Math.cos((turn * Math.PI) / 180)];
  return [x * cos - y * sin, x * sin + y * cos];
};
const number = (css: string): number => Number.parseFloat(css) || 0;
export class Plane {
  readonly section: HTMLElement;
  readonly size: Point;
  readonly z: number;
  #left: number;
  #top: number;
  constructor({ host, section }: Drawn) {
    const { left, top, width } = host.getBoundingClientRect();
    this.section = section;
    this.size = [host.offsetWidth, host.offsetHeight];
    this.z = width / host.offsetWidth || 1;
    [this.#left, this.#top] = [left, top];
  }
  /** Where a place in the window is on the slide. */
  at({ clientX, clientY }: { clientX: number; clientY: number }): Point {
    return [(clientX - this.#left) / this.z, (clientY - this.#top) / this.z];
  }
  /** And the other way. */
  on({ x, y, w, h }: Rect): { left: number; top: number; width: number; height: number } {
    const { z } = this;
    return { left: this.#left + x * z, top: this.#top + y * z, width: w * z, height: h * z };
  }
  // What the boxes round an element, or that itself, do to it: turned, or drawn larger.
  #drawn(el: Element | null): DOMMatrix {
    let all = new DOMMatrix();
    for (let on = el; on && on !== this.section.parentElement; on = on.parentElement) {
      const { transform, rotate } = styleOf(on);
      const own = new DOMMatrix(transform === "none" ? "" : transform);
      all = new DOMMatrix().rotate(rotate && rotate !== "none" ? number(rotate) : 0).multiply(own.multiply(all));
    }
    return all;
  }
  box(el: Part): Box {
    const { left, top, width, height } = el.getBoundingClientRect();
    const [x, y] = this.at({ clientX: left + width / 2, clientY: top + height / 2 });
    const { a, b } = this.#drawn(el);
    const turn = (Math.atan2(b, a) * 180) / Math.PI;
    let [w, h] = [width / this.z, height / this.z];
    if (Math.abs(turn) > 0.01) {
      const { width: wide, height: high } = styleOf(el);
      const size = el instanceof HTMLElement ? [el.offsetWidth, el.offsetHeight] : [number(wide), number(high)];
      [w, h] = size.map((px) => px * Math.hypot(a, b));
    }
    return { x: x - w / 2, y: y - h / 2, w, h, turn: Math.abs(turn) > 0.01 ? turn : 0 };
  }
  // A way on the slide as the box that it's in has it.
  within(el: Part, [x, y]: Point): Point {
    const { a, b, c, d } = this.#drawn(el.parentElement);
    const by = new DOMMatrix([a, b, c, d, 0, 0]).inverse().transformPoint({ x, y });
    return Number.isFinite(by.x) && Number.isFinite(by.y) ? [by.x, by.y] : [x, y];
  }

  /* ---------- what they line up with ---------- */

  /** The other parts, the slide itself and its margins. */
  others(el: Part): Rect[] {
    const [w, h] = this.size;
    const seen = (box: Element): Part[] =>
      partsIn(box).flatMap((one) => {
        if (one === el) return [];
        const inside = one.contains(el) || !(one.matches(`${WHOLE},table`) || isWords(one) || shows(one));
        return [...(!inside || shows(one) ? [one] : []), ...(inside ? seen(one) : [])];
      });
    const { paddingLeft, paddingRight, paddingTop, paddingBottom } = styleOf(this.section);
    const edge = (css: string) => (number(css) >= 20 ? number(css) : 100);
    return [
      { x: 0, y: 0, w, h },
      { x: edge(paddingLeft), y: 0, w: 0, h },
      { x: w - edge(paddingRight), y: 0, w: 0, h },
      { x: 0, y: edge(paddingTop), w, h: 0 },
      { x: 0, y: h - edge(paddingBottom), w, h: 0 },
      ...seen(this.section).map((one) => this.box(one)),
    ];
  }
  /** Those that it's over or under. */
  meets(el: Part): Part[] {
    const box = this.box(el);
    const over = (a: Rect, b: Rect) =>
      Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 4 &&
      Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 4;
    return everyIn(this.section).filter((one) => !one.contains(el) && !el.contains(one) && over(box, this.box(one)));
  }
}

/* ---------- somewhere else, or another size ---------- */

export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";
/** What it can be made larger by. Words are as high as they need, and a picture keeps its shape. */
export function handlesOf(el: Element): Handle[] {
  if (el.matches(PLACE)) return [];
  if (el.matches("img,svg,x-icon")) return ["nw", "ne", "se", "sw"];
  if (el.matches(`${WORDS},table,hr`)) return ["w", "e"];
  return ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
}
export const keepsShape = (el: Element): boolean => el.matches("img,svg,x-icon");
const LEAST = 40;
/** `box` with one of its sides or corners pulled some way. The other side stays where it is. */
export function pulled(box: Box, by: Handle, way: Point, keeps: boolean): Box {
  const [dx, dy] = turned(way, -box.turn);
  const across = by.includes("e") ? 1 : by.includes("w") ? -1 : 0;
  const down = by.includes("s") ? 1 : by.includes("n") ? -1 : 0;
  // One that's smaller than that is only made larger, and a side that isn't pulled stays as it is.
  const side = (was: number, by: number) => (by ? Math.max(Math.min(LEAST, was), was + by) : was);
  let [w, h] = [side(box.w, across * dx), side(box.h, down * dy)];
  if (keeps && box.w && box.h) {
    const [x, y] = [w / box.w, h / box.h];
    const least = Math.min(1, LEAST / Math.max(box.w, box.h));
    const k = Math.max(least, Math.abs(x - 1) * box.w > Math.abs(y - 1) * box.h ? x : y);
    [w, h] = [box.w * k, box.h * k];
  }
  const [x, y] = turned([(across * (w - box.w)) / 2, (down * (h - box.h)) / 2], box.turn);
  return { x: box.x + box.w / 2 + x - w / 2, y: box.y + box.h / 2 + y - h / 2, w, h, turn: box.turn };
}
/** The side that's pulled, at another's edge or middle where that's near. */
export function edged(box: Box, by: Handle, others: readonly Rect[], near: number): { way: Point; guides: Guide[] } {
  const way: Point = [0, 0];
  const guides: Guide[] = [];
  if (box.turn) return { way, guides };
  const side = (at: number, marks: (r: Rect) => number[]) => {
    let best: { d: number; at: number; of: Rect } | null = null;
    for (const of of others)
      for (const mark of marks(of))
        if (Math.abs(mark - at) <= near && Math.abs(mark - at) < Math.abs(best?.d ?? Infinity))
          best = { d: mark - at, at: mark, of };
    return best;
  };
  const x = /[ew]/.exec(by) && side(by.includes("e") ? box.x + box.w : box.x, (r) => [r.x, r.x + r.w / 2, r.x + r.w]);
  const y = /[ns]/.exec(by) && side(by.includes("s") ? box.y + box.h : box.y, (r) => [r.y, r.y + r.h / 2, r.y + r.h]);
  if (x) {
    way[0] = x.d;
    guides.push({ x: x.at, from: Math.min(box.y, x.of.y), to: Math.max(box.y + box.h, x.of.y + x.of.h) });
  }
  if (y) {
    way[1] = y.d;
    guides.push({ y: y.at, from: Math.min(box.x, y.of.x), to: Math.max(box.x + box.w, y.of.x + y.of.w) });
  }
  return { way, guides };
}

const px = (n: number): string => `${Math.round(n * 10) / 10 || 0}px`;
const NEAR = 0.5;
export type Sizes = "" | "w" | "h" | "wh";
/**
 * What an element's style, which was `was`, has to say for it to be at `to`, and the drawn one is there. `sizes`: which of
 * its sizes are other ones. What's written is no more than it takes: a deck's own rules may have a say in it.
 */
export function putAt(plane: Plane, el: Part, was: string, to: Rect, sizes: Sizes = ""): Style {
  const says: Style = {};
  const show = (more: Style = {}) => el.setAttribute("style", styleWith(was, { ...says, ...more }) ?? "");
  // What of `all` brings it nearer, one after another, for as long as it isn't there.
  const nearer = (off: () => number, all: Style[]) => {
    show();
    let far = off();
    for (const more of all) {
      if (far < NEAR) return;
      show(more);
      const now = off();
      if (now < far - NEAR / 2) Object.assign(says, more);
      far = Math.min(far, now);
    }
    show();
  };
  show();
  const had = plane.box(el);
  const { position, left, top } = styleOf(el);
  const free = isFree(el);
  if (position === "static") says.position = "relative";
  if (sizes.includes("w")) says.width = px(to.w);
  if (sizes.includes("h")) says.height = px(to.h);
  for (const [k, name, more] of [
    ["w", "width", [{ "max-width": "none" }, { "min-width": "0" }]],
    ["h", "height", [{ "max-height": "none" }, { "min-height": "0" }]],
  ] as const) {
    if (!sizes.includes(k)) continue;
    nearer(() => Math.abs(plane.box(el)[k] - to[k]), [...more, { flex: "none" }]);
    // Its padding may come on top, or it's drawn at another size than it says.
    let [said, got] = [to[k], plane.box(el)[k]];
    let by = 1;
    for (let i = 0; i < 3 && Math.abs(got - to[k]) >= NEAR; i++) {
      const next = Math.max(0, said + (to[k] - got) / by);
      says[name] = px(next);
      show();
      const now = plane.box(el)[k];
      if (next !== said && now !== got) by = (now - got) / (next - said);
      [said, got] = [next, now];
    }
  }
  const go = ([dx, dy]: Point) => {
    Object.assign(says, { left: px(number(says.left ?? "") + dx), top: px(number(says.top ?? "") + dy) });
    show();
  };
  const there = () => {
    for (let i = 0; i < 3; i++) {
      const now = plane.box(el);
      if (Math.max(Math.abs(now.x - to.x), Math.abs(now.y - to.y)) < NEAR) return;
      go(plane.within(el, [to.x - now.x, to.y - now.y]));
    }
  };
  [says.left, says.top] = [px(number(left)), px(number(top))];
  // As far as it was from there, where nothing else moved it on the way.
  if (sizes) show();
  else go(plane.within(el, [to.x - had.x, to.y - had.y]));
  there();
  if (!free) return says;
  // One that's held on its other side as well, or is as wide as there's room, stays as large as it was.
  const [w, h] = [sizes.includes("w") ? to.w : had.w, sizes.includes("h") ? to.h : had.h];
  const off = () => {
    const now = plane.box(el);
    const high = sizes === "w" ? 0 : Math.abs(now.h - h);
    return Math.abs(now.w - w) + high + Math.abs(now.x - to.x) + Math.abs(now.y - to.y);
  };
  nearer(off, [{ right: "auto" }, { bottom: "auto" }, { width: px(w) }, ...(sizes === "w" ? [] : [{ height: px(h) }])]);
  there();
  return says;
}
