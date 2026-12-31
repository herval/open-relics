// Pictures that somebody gives a slide: from their machine, pasted, or dropped at a place. Each goes among the package's files
// (../board/picture.ts makes a large one smaller), and lies on the slide where it's put, or in the place of another one.

import type { Rect } from "../../../board-route.js";
import { isImage, taken } from "../board/picture.js";
import { say, unsaid } from "../ui.js";
import { instead, styleWith, WAS, withAttrs, withMore, without } from "./change.js";
import type { Style } from "./change.js";
import { pathOf, placed } from "../../html/source.js";
import { foundIn } from "./hands.js";
import type { Hands, Picked } from "./hands.js";
import { glimpsed, laidOff, seen } from "./layouts.js";
import { isPicture, PLACE, Plane, putAt } from "./parts.js";
import type { Part } from "./parts.js";
import type { Drawn, Look } from "./slide.js";
import { sectionOf } from "./source.js";

const GAP = 40; // px on the slide
type Point = readonly [x: number, y: number];
interface Taken {
  src: string;
  w: number;
  h: number;
}
export interface Around {
  hands: Hands;
  /** The slide that's there. */
  here(): string;
  /** Whether somebody is in the middle of something else, which goes on with the keyboard. */
  isBusy(): boolean;
  look(): Look;
  /** The file of a slide, or "" for one that there isn't. */
  html(id: string): string;
  write(id: string, html: string): boolean;
}
interface Put {
  path: number[];
  to: Rect;
  own?: Rect;
}

// Its file is named by its ending in a slide, as any other one is.
const named = (src: string, type: string): string =>
  `${src.replace(/^\//, "")}.${(/^image\/(\w+)/.exec(type)?.[1] ?? "").replace("jpeg", "jpg")}`;
async function kept(files: readonly File[]): Promise<Taken[]> {
  const slow = setTimeout(
    () => say(files.length > 1 ? `Adding ${files.length} pictures…` : "Adding the picture…"),
    600,
  );
  const why: string[] = [];
  const got = await Promise.all(files.map((file) => taken(file).catch((e: Error) => void why.push(e.message))));
  clearTimeout(slow);
  if (why.length) say(`Couldn't add ${why.length > 1 ? `${why.length} pictures` : "the picture"}: ${why[0]}`);
  else unsaid();
  return got.flatMap((x) => (x ? [{ src: named(x.src, x.type), w: x.w, h: x.h }] : []));
}
const px = (n: number): string => `${Math.round(n)}px`;
const lies = ({ x, y, w, h }: Rect): string =>
  `position: absolute; left: ${px(x)}; top: ${px(y)}; width: ${px(w)}; height: ${px(h)}`;
/** Not right over one that was put there just before. */
export function apart(section: Element, x: number, y: number): [x: number, y: number] {
  const all = [...section.querySelectorAll<HTMLElement>("img,p")].map(({ style }) => `${style.left} ${style.top}`);
  for (; all.includes(`${px(x)} ${px(y)}`); y += GAP) x += GAP;
  return [x, y];
}
/** Last of all that's to be seen. */
export const lastOf = (section: Element): Element | null =>
  [...section.children].filter((el) => !el.matches("aside")).at(-1) ?? null;

// In a layout's place for one: whole, or over all of the slide as that is. Without the layout (`own`) it's one like any other.
function inPlace({ src, w, h }: Taken, place: HTMLElement, [W, H]: Point): { made: string; to: Rect; own?: Rect } {
  const whole = (x: number, y: number, wide: number, high: number, most = Infinity): Rect => {
    const k = Math.min(wide / w, high / h, most);
    return { x: x + (wide - w * k) / 2, y: y + (high - h * k) / 2, w: w * k, h: h * k };
  };
  const { left, top, width, height, objectFit } = place.style;
  const [x, y, wide, high] = [left, top, width, height].map((css) => Number.parseFloat(css) || 0);
  if (objectFit !== "cover") {
    const to = whole(x, y, wide, high);
    return { made: `<img src="${src}" alt="" style="${lies(to)}">`, to };
  }
  const own = whole(W / 4, H * 0.2, W / 2, H * 0.6, 1);
  const style = styleWith(place.getAttribute("style")!, { all: null });
  return {
    made: `<img src="${src}" alt="" ${WAS}="${lies(own)}" style="${style}">`,
    to: { x, y, w: wide, h: high },
    own,
  };
}
// The one that's looked for in a slide that nobody writes, wherever it is there.
const THIS = "data-or-this";
const marked = (html: string, path: readonly number[]): string => {
  const section = sectionOf(html)!;
  return withAttrs(html, section, placed(section, path)!, { [THIS]: "" });
};
const thisIn = ({ section }: Drawn): Part => section.querySelector(`[${THIS}]`) as Part;
const near = (a: Rect, b: Rect): boolean => (["x", "y", "w", "h"] as const).every((k) => Math.abs(a[k] - b[k]) < 1);

export class Pictures {
  #a: Around;
  constructor(a: Around) {
    this.#a = a;
  }
  /** Asks for some from this machine. `one`: in the place of what's picked. */
  browse(one: boolean): void {
    const input = document.createElement("input");
    Object.assign(input, { type: "file", accept: "image/*", multiple: !one, hidden: true, id: "pictures" });
    const { part, picked } = this.#a.hands;
    const was = one && part && isPicture(part) ? picked : null;
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      input.remove();
      void (was ? this.#swap(files[0], was) : this.give(files));
    };
    document.getElementById("pictures")?.remove();
    document.body.append(input);
    input.click();
  }
  /** `at`: the middle of where they go on the slide. */
  async give(files: Iterable<File>, at?: Point): Promise<void> {
    const list = [...files].filter(isImage).slice(0, 20);
    const id = this.#a.here();
    if (!list.length || !id) return;
    const got = await kept(list);
    // The slide may have been changed since, or taken out.
    const html = this.#a.html(id);
    const section = sectionOf(html);
    if (!got.length || !section) return;
    const look = this.#a.look();
    const all: Put[] = [];
    let now = html;
    // The one that a layout has a place for.
    const place = section.querySelector<HTMLElement>(PLACE);
    if (place) {
      const { made, ...to } = inPlace(got.shift()!, place, look.size);
      all.push({ path: pathOf(place, section), ...to });
      now = instead(now, section, place, made);
    }
    if (got.length) now = this.#laid(now, section, got, all, at);
    // The deck may have rules for pictures, which these are no exception to.
    const right = (what: string, to: Rect): string | null =>
      glimpsed(look, what, (drawn) => {
        const [plane, el] = [new Plane(drawn), thisIn(drawn)];
        const style = el.getAttribute("style") ?? "";
        return near(plane.box(el), to) ? null : styleWith(style, putAt(plane, el, style, to, "wh"));
      });
    for (const { path, to, own } of all) {
      const it = marked(now, path);
      const [style, was] = [right(it, to), own ? right(laidOff(it), own) : null];
      const says = { ...(style === null ? {} : { style }), ...(was === null ? {} : { [WAS]: was }) };
      now = withAttrs(now, section, placed(section, path)!, says);
    }
    if (!this.#a.write(id, now) || id !== this.#a.here() || this.#a.isBusy()) return;
    this.#a.hands.pickAt(all.at(-1)!.path);
  }
  // Side by side, and none larger than it is.
  #laid(html: string, section: HTMLElement, got: readonly Taken[], put: Put[], at?: Point): string {
    const [W, H] = this.#a.look().size;
    const most = Math.min(W / 2, (W - 200 - GAP * (got.length - 1)) / got.length);
    const all = got.map((x) => {
      const k = Math.min(1, most / x.w, (H * 0.6) / x.h);
      return { ...x, w: Math.max(1, Math.round(x.w * k)), h: Math.max(1, Math.round(x.h * k)) };
    });
    const wide = all.reduce((sum, { w }) => sum + w + GAP, -GAP);
    const [middle, line] = at ?? [W / 2, H / 2];
    const high = Math.max(...all.map(({ h }) => h));
    const left = Math.max(0, Math.min(W - wide, middle - wide / 2));
    const top = Math.max(0, Math.min(H - high, line - high / 2));
    let [x, y] = apart(section, left, top + (high - all[0].h) / 2);
    y -= (high - all[0].h) / 2;
    let now = html;
    let last = lastOf(section);
    for (const { src, w, h } of all) {
      const to = { x, y: y + (high - h) / 2, w, h };
      now = withMore(now, section, `<img src="${src}" alt="" style="${lies(to)}">`, last);
      last = last ? last.nextElementSibling : section.firstElementChild;
      x += w + GAP;
      put.push({ path: pathOf(last!, section), to });
    }
    return now;
  }
  // Another one in the place of `was`, as large as that is.
  async #swap(file: File | undefined, was: Picked): Promise<void> {
    if (!file || !isImage(file)) return;
    const [got] = await kept([file]);
    if (!got) return;
    // Somebody may have changed the slide since, and somebody else may be at it still.
    const there = () => {
      const html = this.#a.html(was.id);
      const section = sectionOf(html);
      const el = section && foundIn(section, was);
      return el && { html, section, el };
    };
    const had = there();
    const it = had && marked(had.html, pathOf(had.el, had.section));
    const shape = (html: string) =>
      seen(this.#a.look(), html, 1, (drawn) => {
        const el = thisIn(drawn);
        return { ...new Plane(drawn).box(el), fit: getComputedStyle(el).objectFit };
      });
    // With the layout that it's in, and without.
    const [laid, own] = it ? await Promise.all([shape(it), shape(laidOff(it))]) : [];
    const now = there();
    if (!now || !laid) return say("That picture isn't there any more.");
    const { section, el } = now;
    // It fills the place that the other one had. One of another shape is cut there, and not pulled out of its own.
    const says: Record<string, string | null> = { src: got.src, srcset: null, sizes: null };
    for (const [name, { w, h, fit }] of [["style", laid] as const, [WAS, own!] as const]) {
      const isAlike = Math.abs(w / h / (got.w / got.h) - 1) < 0.01;
      if (isAlike || w < 1 || h < 1 || (name === WAS && !el.hasAttribute(WAS))) continue;
      const cut: Style = fit === "fill" ? { "object-fit": "cover" } : {};
      says[name] = styleWith(el.getAttribute(name) ?? "", { width: px(w), height: px(h), ...cut });
    }
    let html = withAttrs(now.html, section, el, says);
    for (const more of el.closest("picture")?.querySelectorAll("source") ?? []) html = without(html, section, more);
    this.#a.write(was.id, html);
  }
}
