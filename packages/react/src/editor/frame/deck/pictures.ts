// Pictures that somebody gives a slide: from their machine, pasted, or dropped at a place. Each goes among the package's files
// (../board/picture.ts makes a large one smaller), and lies on the slide where it's put, or in the place of another one.

import type { Rect } from "../../../board-route.js";
import { isImage, taken } from "../board/picture.js";
import { say, unsaid } from "../ui.js";
import { instead, styleWith, WAS, withAttrs, withMore, withStyle, without } from "./change.js";
import { pathOf } from "./edit.js";
import type { Hands } from "./hands.js";
import { isPicture, PLACE } from "./parts.js";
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
  /** The slide that's there, and how large slides are. */
  here(): string;
  size(): readonly [number, number];
  /** The file of a slide, or "" for one that there isn't. */
  html(id: string): string;
  write(id: string, html: string, how?: { join?: string }): boolean;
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

// In a layout's place for one: whole, or over all of the slide as that is. Without the layout it's one like any other.
function inPlace({ src, w, h }: Taken, place: HTMLElement, [W, H]: Point): { made: string; to: Rect } {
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
  const own = lies(whole(W / 4, H * 0.2, W / 2, H * 0.6, 1));
  const style = styleWith(place.getAttribute("style")!, { all: null });
  return { made: `<img src="${src}" alt="" ${WAS}="${own}" style="${style}">`, to: { x, y, w: wide, h: high } };
}

export class Pictures {
  #a: Around;
  #n = 0;
  constructor(a: Around) {
    this.#a = a;
  }
  /** Asks for some from this machine. `one`: in the place of what's picked. */
  browse(one: boolean): void {
    const input = document.createElement("input");
    Object.assign(input, { type: "file", accept: "image/*", multiple: !one, hidden: true, id: "pictures" });
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      const { part } = this.#a.hands;
      input.remove();
      void (one && part && isPicture(part) ? this.#swap(files[0], part) : this.give(files));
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
    const [W, H] = this.#a.size();
    const join = `given ${++this.#n}`;
    // The one that a layout has a place for.
    const place = section.querySelector<HTMLElement>(PLACE);
    if (place) {
      const [first, ...more] = got;
      const at = pathOf(place, section);
      const { made, to } = inPlace(first, place, [W, H]);
      if (!this.#a.write(id, instead(html, section, place, made), { join })) return;
      this.#put(id, at, to, join);
      if (more.length) this.#lay(id, more, join);
      return;
    }
    this.#lay(id, got, join, at);
  }
  // The deck may have rules for pictures, which these are no exception to.
  #put(id: string, path: number[], to: Rect, join: string): void {
    if (id !== this.#a.here()) return;
    this.#a.hands.pickAt(path);
    this.#a.hands.put(to, join);
  }
  #lay(id: string, got: readonly Taken[], join: string, at?: Point): void {
    const html = this.#a.html(id);
    const section = sectionOf(html)!;
    const [W, H] = this.#a.size();
    // Side by side, and none larger than it is.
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
    const made = all.map(({ src, w, h }) => {
      const to = { x, y: y + (high - h) / 2, w, h };
      now = withMore(now, section, `<img src="${src}" alt="" style="${lies(to)}">`, last);
      last = last ? last.nextElementSibling : section.firstElementChild;
      x += w + GAP;
      return { path: pathOf(last!, section), to };
    });
    if (this.#a.write(id, now, { join })) for (const { path, to } of made) this.#put(id, path, to, join);
  }
  // Another one in the place of what's picked, as large as that is.
  async #swap(file: File | undefined, part: HTMLImageElement): Promise<void> {
    const { hands } = this.#a;
    if (!file || !isImage(file)) return;
    const [got] = await kept([file]);
    const { plane } = hands;
    if (!got || !plane || hands.part !== part) return;
    const { w, h } = plane.box(part);
    // It fills the place that the other one had. One of another shape is cut there, and not pulled out of its own.
    const isAlike = Math.abs(w / h / (got.w / got.h) - 1) < 0.01;
    const { objectFit } = getComputedStyle(part);
    const looks = { width: px(w), height: px(h), ...(objectFit === "fill" ? { "object-fit": "cover" } : {}) };
    hands.edit((html, section, el) => {
      let now = withAttrs(html, section, el, { src: got.src, srcset: null, sizes: null });
      for (const more of el.closest("picture")?.querySelectorAll("source") ?? []) now = without(now, section, more);
      return { html: isAlike ? now : withStyle(now, section, el, looks), pick: el };
    });
  }
}
