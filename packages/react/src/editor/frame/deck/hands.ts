// What's picked on a slide, and what's done with it by hand: it's moved, pulled larger, copied, taken out, or put before
// another one or in front of it. A press on a picture, a drawing or a box picks it. One in words puts the cursor there
// (edit.ts) with the frame round them, and that's what they're moved by. Escape picks what's typed in.

import { byFinger, composes, keyOf } from "../ui.js";
import { lined } from "../../boxes.js";
import type { Guide } from "../../boxes.js";
import { pathOf, placed } from "../../html/source.js";
import { apart } from "../../weave.js";
import { Bar } from "./bar.js";
import { anew, markupOf, traded, twice, withMore, withStyle, without } from "./change.js";
import type { Style } from "./change.js";
import { wordsAt } from "./edit.js";
import { layoutOf, ownMarkup, prompts, restyled } from "./layouts.js";
import { Over } from "./over.js";
import {
  besides,
  boxOf,
  edged,
  handlesOf,
  isFree,
  isPicture,
  isShown,
  isWords,
  keepsShape,
  nameOf,
  partAt,
  partsIn,
  PLACE,
  Plane,
  pulled,
  putAt,
} from "./parts.js";
import type { Box, Handle, Part, Sizes } from "./parts.js";
import type { Drawn } from "./slide.js";
import { sectionOf } from "./source.js";

const SLIP = 4; // px: a press that moves less than this is a click
const LONG = 450; // ms: a finger that stays on words for this long picks them, and doesn't type in them
const NEAR = 6; // px: something lines up from this far
// The frame is round what's typed in, but for one cell or item of it.
const looks = new CSSStyleSheet();
looks.replaceSync("[contenteditable]:not(td,th,dt,dd){outline:none!important}");

export interface Shown {
  id: string;
  /** Its file, as it is now. */
  html: string;
  drawn: Drawn;
}
export interface Around {
  /** What the slide is drawn in. */
  stage: HTMLElement;
  /** The slide that's there. Null: none that can be changed. */
  slide(): Shown | null;
  /** The file of a slide is another one. `join`: one step to undo with those before. `drawn`: it's drawn like that already. */
  write(id: string, html: string, how?: { join?: string; drawn?: boolean }): boolean;
  /** Draws what's there by now. */
  draw(): void;
  type(box: HTMLElement, at?: { x: number; y: number }): void;
  /** The words that are typed in. */
  typed(): HTMLElement | null;
  /** They aren't any more. */
  end(): void;
  /** Asks for a picture: one in the place of what's picked. */
  browse(): void;
}
/** What's picked: by its place in the slide's file, which is where it's drawn too, and as the file had it. */
export interface Picked {
  /** The slide that it's on. */
  id: string;
  path: number[];
  was: Element;
}
// How many letters two elements differ in, in what their tags say too.
const unlike = (a: string, b: string): number =>
  apart(...([a, b].map((x) => x.replace(/[<>]/g, "\n")) as [string, string]));
/** That one in the slide's file as it is now, wherever somebody else has put it. Null: it isn't there any more. */
export function foundIn(section: HTMLElement, { path, was }: Picked): Element | null {
  const [name, text] = [was.localName, was.outerHTML];
  const there = placed(section, path);
  if (there?.outerHTML === text) return there;
  const same = [...section.querySelectorAll(name)].filter((el) => el.outerHTML === text);
  if (same.length === 1) return same[0];
  if (there?.localName !== name) return null;
  // Somebody has changed it, or taken it out, and there's another one now that was somewhere else on the slide: the one that
  // it's most like.
  const now = there.outerHTML;
  const far = unlike(text, now);
  const others = [...(was.getRootNode() as ParentNode).querySelectorAll(name)];
  return others.some((el) => el !== was && unlike(el.outerHTML, now) < far) ? null : there;
}
interface Made {
  html: string;
  /** What's picked then, in the section that it was made in. */
  pick: Element | null;
}
type Way = [x: number, y: number];
// With its lines apart.
const textOf = (el: Element): string => (el instanceof HTMLElement ? el.innerText : el.textContent!);
// As it was before something was tried.
const back = (el: Element, style: string | null): void =>
  style === null ? el.removeAttribute("style") : el.setAttribute("style", style);

export class Hands {
  readonly over = new Over();
  readonly bar: Bar;
  dragging = false;
  /** There's a press on the slide. What others change in it is drawn once that's over, or it would come to nothing. */
  holds = false;
  #a: Around;
  #pick: Picked | null = null;
  #el: Part | null = null; // as it's drawn
  #nudged = 0;
  #stop: (() => void) | null = null;
  #went = false; // a click that a drag ends with isn't one
  // `laid`: as it's written in a layout. `had`: how many of it a slide has at the same place.
  #copied: { text: string; own: string; laid: { by: string; html: string }; had: Map<string, number> } | null = null;
  #size = new ResizeObserver(() => this.placed());
  #seen: Part | null = null;

  constructor(a: Around) {
    this.#a = a;
    this.bar = new Bar(this, () => a.browse());
    const { frame } = this.over;
    const { stage } = a;
    // A picture on its way, or a font, may move the others.
    this.#size.observe(stage);
    document.fonts.addEventListener("loadingdone", () => this.placed());
    for (const on of [stage.parentElement!, frame]) {
      on.addEventListener("pointerdown", (e) => (this.holds = !e.button), true);
      // Chrome may take a quick drag for a swipe, and a tap right after it for what stops that. Then the tap does nothing.
      on.addEventListener("touchmove", (e) => this.dragging && e.cancelable && e.preventDefault(), { passive: false });
    }
    for (const what of ["pointerup", "pointercancel", "contextmenu"])
      addEventListener(what, () => setTimeout(() => this.holds && this.#over()));
    let held = false;
    // A press beside the slide lets go of what's picked, as one on the slide itself does.
    stage.parentElement!.addEventListener("pointerdown", (e) => {
      held = this.#went = false;
      this.#hover(null);
      const hit = this.#hit(e);
      const words = hit && this.#words(hit);
      if (e.button || (words && words === a.typed())) return;
      // What's in it moves with it.
      if (hit && this.#el?.contains(hit) && !this.#el.matches(PLACE)) {
        held = true;
        return this.#move(e);
      }
      const part = hit && this.#part(hit);
      if (part?.matches(PLACE)) return;
      // A finger picks as it's let go.
      if (e.pointerType === "touch") return part && words ? this.#long(e, part) : undefined;
      // Words are typed in, unless they're dragged.
      if (part && words) return this.#move(e, () => this.pick(part));
      if (part || this.#el) this.pick(part);
      if (!part) return;
      held = true;
      this.#move(e);
    });
    stage.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse" || e.buttons) return;
      const hit = this.#hit(e);
      this.#hover(hit && !this.#words(hit) ? this.#part(hit) : null);
    });
    stage.addEventListener("pointerleave", () => this.#hover(null));
    // The keyboard stays with what's picked, and the browser drags no picture of its own.
    stage.addEventListener("mousedown", (e) => held && e.preventDefault());
    stage.addEventListener("dragstart", (e) => e.preventDefault());
    stage.addEventListener(
      "keydown",
      (e) => {
        const box = a.typed();
        if (!box || composes(e) || !/^(Escape|Tab)$/.test(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        this.pick(this.#part(box));
      },
      true,
    );
    // By its edge, or one of its handles.
    frame.addEventListener("pointerdown", (e) => {
      const typed = a.typed();
      if (e.button) return;
      this.#went = false;
      if (typed) this.pick(this.#part(typed));
      const { h } = (e.target as HTMLElement).dataset;
      if (h) this.#pull(e, h as Handle);
      else this.#move(e);
    });
    frame.addEventListener("mousedown", (e) => e.preventDefault());
    for (const on of [stage, frame])
      on.addEventListener("contextmenu", (e) => {
        const hit = this.#hit(e);
        // A finger that stays has picked it.
        if (byFinger()) return e.preventDefault();
        if (hit ? a.typed()?.contains(hit) : on === stage) return;
        const part = hit && this.#part(hit);
        if (hit && !this.#el?.contains(hit)) this.pick(part);
        if (!this.#el || this.#el.matches(PLACE)) return;
        e.preventDefault();
        this.bar.more({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY });
      });
  }

  #over(): void {
    this.holds = false;
    this.#a.draw();
  }

  /* ---------- what's picked ---------- */

  get part(): Part | null {
    return this.#el;
  }
  get picked(): Picked | null {
    return this.#pick;
  }
  get plane(): Plane | null {
    const slide = this.#a.slide();
    return slide && new Plane(slide.drawn);
  }
  // What of the slide a press is on. What an icon is drawn with isn't the slide's.
  #hit(e: Event): Element | null {
    const section = this.#a.slide()?.drawn.section;
    const isOn = (x: EventTarget): x is Element => x instanceof Element && !!section?.contains(x);
    return e.composedPath().find(isOn) ?? null;
  }
  #words(hit: Element): HTMLElement | null {
    const slide = this.#a.slide();
    return slide && wordsAt(hit, slide.drawn.section);
  }
  #part(hit: Element): Part | null {
    const slide = this.#a.slide();
    return slide && partAt(hit, slide.drawn.section);
  }
  /** A click on the slide: in words to type in, or on something else to pick. */
  click(e: MouseEvent): void {
    if (this.#went) return;
    const hit = this.#hit(e);
    const words = hit && this.#words(hit);
    if (words && words === this.#a.typed()) return;
    if (words) return this.#type(words, { x: e.clientX, y: e.clientY });
    const part = hit && this.#part(hit);
    if (part ? part !== this.#el : this.#el) this.pick(part);
    if (part?.matches(PLACE)) this.#a.browse();
  }
  // Round what a press would pick.
  #hover(part: Part | null): void {
    const slide = this.#a.slide();
    if (slide) slide.drawn.host.style.cursor = !part ? "" : part.matches(PLACE) ? "pointer" : "move";
    const plane = part && part !== this.#el ? this.plane : null;
    this.over.hover(plane, plane && plane.box(part!));
  }
  #type(words: HTMLElement, at?: { x: number; y: number }): void {
    this.#set(null, null);
    this.#a.type(words, at);
  }
  pick(el: Part | null, focus = true): void {
    this.#stop?.();
    let slide = this.#a.slide();
    const path = slide && el ? pathOf(el, slide.drawn.section) : null;
    if (this.#a.typed()) {
      this.#a.end();
      // As it's drawn without what somebody else changed meanwhile.
      this.#a.draw();
      slide = this.#a.slide();
    }
    this.#set(slide, path);
    this.placed();
    if (this.#el && focus) this.focus();
  }
  /** What's at a place in the slide's file. */
  pickAt(path: number[]): void {
    this.#set(this.#a.slide(), path);
    this.placed();
    this.focus();
  }
  focus(): void {
    (this.#el ? this.over.frame : this.#a.stage).focus({ preventScroll: true });
  }
  #set(slide: Shown | null, path: number[] | null): void {
    const section = slide && path && sectionOf(slide.html);
    const file = section && placed(section, path);
    const el = file && placed(slide!.drawn.section, path!);
    // What the notes are in now, where words were that nothing was typed in, isn't to be picked.
    const isThere = !!el && isShown(el);
    this.#pick = isThere ? { id: slide!.id, path: path!, was: file } : null;
    this.#el = isThere ? el : null;
  }
  // On another slide it's nothing that's at the same place.
  #found({ id }: Shown, section: HTMLElement): Element | null {
    return this.#pick?.id === id ? foundIn(section, this.#pick) : null;
  }
  /** The slide is drawn anew. */
  drawn(): void {
    this.#stop?.();
    const slide = this.#a.slide();
    const section = slide && sectionOf(slide.html);
    const el = section && this.#found(slide, section);
    this.#set(slide, el && pathOf(el, section));
    this.#hover(null);
    this.placed();
    const tree = slide?.drawn.host.shadowRoot;
    if (!tree) return;
    tree.adoptedStyleSheets = [...tree.adoptedStyleSheets, prompts, looks];
    // A picture that comes later than the rest may move it.
    tree.addEventListener("load", () => this.placed(), true);
    // A slide doesn't scroll, though what's typed at its edge would have it.
    const still = (e: Event) => {
      const on = e.target as Element;
      if ((on.scrollLeft || on.scrollTop) && /hidden/.test(getComputedStyle(on).overflow)) on.scrollTo(0, 0);
    };
    tree.addEventListener("scroll", still, true);
    slide.drawn.host.addEventListener("scroll", still);
  }
  /** The frame goes where it is by now, or where the words are that are typed in. */
  placed(): void {
    const [slide, typed] = [this.#a.slide(), this.#a.typed()];
    const el = slide && (typed ? (this.#part(typed) ?? (typed as Part)) : this.#el);
    if (!el) {
      this.over.hide();
      return this.bar.show(null);
    }
    if (this.#seen !== el) {
      if (this.#seen) this.#size.unobserve(this.#seen);
      this.#size.observe((this.#seen = el));
    }
    const plane = new Plane(slide.drawn);
    const box = plane.box(el);
    this.over.show(plane, box, handlesOf(el), !!typed);
    this.over.name(this.#called(el));
    this.bar.show(typed || this.dragging ? null : plane.on(box));
  }
  #beside(el: Part): Part[] {
    let up = el.parentElement!;
    while (up !== this.plane!.section && !partsIn(up).includes(el)) up = up.parentElement!;
    while (up.matches("[data-or-box]")) up = up.parentElement!;
    return partsIn(up);
  }
  #called(el: Part): string {
    const says = isPicture(el) ? el.alt : (el.getAttribute("aria-label") ?? textOf(el));
    const words = says.replace(/\s+/g, " ").trim();
    const all = this.#beside(el);
    return `${nameOf(el)}${words ? `: ${words.slice(0, 60)}` : ""}, ${all.indexOf(el) + 1} of ${all.length}`;
  }

  /* ---------- by hand ---------- */

  #long(e: PointerEvent, part: Part): void {
    const over = () => {
      clearTimeout(wait);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", over);
      removeEventListener("pointercancel", over);
    };
    const move = (m: PointerEvent) => Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > SLIP && over();
    const wait = setTimeout(() => {
      over();
      this.pick(part);
      // It goes with the finger from then on. As it's let go, that's no click.
      this.#move(e);
      this.#went = true;
    }, LONG);
    addEventListener("pointermove", move);
    addEventListener("pointerup", over);
    addEventListener("pointercancel", over);
  }
  // Once the pointer has gone far enough for that. `first`: before all else then. `begin` gives what says what the style of
  // what's picked is with the pointer somewhere, and has it drawn like that. It's written as it's let go.
  #drag(
    e: PointerEvent,
    first: (() => void) | undefined,
    begin: (plane: Plane, el: Part, was: string) => (way: Way, e: PointerEvent) => Style,
  ): void {
    const { frame } = this.over;
    let made: ((way: Way, e: PointerEvent) => Style) | null = null;
    let [plane, el, was]: [Plane, Part, string | null] = [this.plane!, this.#el!, null];
    let [says, last, wait]: [Style | null, PointerEvent, number] = [null, e, 0];
    const go = () => {
      wait = 0;
      says = made!([(last.clientX - e.clientX) / plane.z, (last.clientY - e.clientY) / plane.z], last);
      this.placed();
    };
    const move = (m: PointerEvent) => {
      if (m.pointerId !== e.pointerId) return;
      if (!made) {
        if (Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < SLIP) return;
        this.#stop = null;
        first?.();
        if (!this.#el) return end(false);
        [plane, el, was, this.#stop] = [this.plane!, this.#el, this.#el.getAttribute("style"), () => end(false)];
        this.dragging = true;
        made = begin(plane, el, was ?? "");
        frame.setPointerCapture(e.pointerId);
      }
      last = m;
      wait ||= requestAnimationFrame(go);
    };
    const end = (keeps: boolean) => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", off);
      removeEventListener("keydown", key, true);
      if (wait) cancelAnimationFrame(wait);
      if (wait && keeps) go();
      [this.#stop, this.dragging] = [null, false];
      if (!made) return;
      this.#went = true;
      this.over.lines(null, []);
      if (keeps && says) {
        this.holds = false;
        return this.#styled(says, was);
      }
      back(el, was);
      this.placed();
    };
    const up = (m: PointerEvent) => m.pointerId === e.pointerId && end(true);
    const off = (m: PointerEvent) => m.pointerId === e.pointerId && end(false);
    const key = (k: KeyboardEvent) => {
      if (k.key !== "Escape") return;
      k.preventDefault();
      k.stopPropagation();
      end(false);
    };
    this.#stop = () => end(false);
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", off);
    addEventListener("keydown", key, true);
  }
  #move(e: PointerEvent, first?: () => void): void {
    this.#drag(e, first, (plane, el, was) => {
      const [box, others] = [plane.box(el), plane.others(el)];
      return ([x, y], e) => {
        let [dx, dy] = [Math.round(x), Math.round(y)];
        if (e.shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        let guides: Guide[] = [];
        if (!e.metaKey && !e.ctrlKey) {
          // One that's turned goes by its middle.
          const { x, y, w, h } = box;
          const on = box.turn ? { x: x + w / 2, y: y + h / 2, w: 0, h: 0 } : box;
          const near = lined({ ...on, x: on.x + dx, y: on.y + dy }, others, NEAR / plane.z);
          [dx, dy, guides] = [dx + near.dx, dy + near.dy, near.guides];
        }
        const says = putAt(plane, el, was, { ...box, x: box.x + dx, y: box.y + dy });
        this.over.lines(plane, guides);
        return says;
      };
    });
  }
  #pull(e: PointerEvent, by: Handle): void {
    this.#drag(e, undefined, (plane, el, was) => {
      const [box, others] = [plane.box(el), plane.others(el)];
      return (way, e) => {
        const keeps = keepsShape(el) || (e.shiftKey && by.length === 2);
        let to = pulled(box, by, way, keeps);
        let guides: Guide[] = [];
        if (!e.metaKey && !e.ctrlKey) {
          const near = edged(to, by, others, NEAR / plane.z);
          const [x, y] = near.way;
          if (keeps && (x || y)) {
            // Only one of its sides goes there, and the other with it.
            const [w, h] = [by.includes("w") ? to.w - x : to.w + x, by.includes("n") ? to.h - y : to.h + y];
            const across = !!x && (!y || Math.abs(x) < Math.abs(y));
            const k = across ? w / box.w : h / box.h;
            to = pulled(
              box,
              by,
              across
                ? [(by.includes("w") ? -1 : 1) * box.w * (k - 1), 0]
                : [0, (by.includes("n") ? -1 : 1) * box.h * (k - 1)],
              true,
            );
            guides = near.guides.filter((g) => (g.x !== undefined) === across);
          } else {
            to = pulled(box, by, [way[0] + x, way[1] + y], keeps);
            guides = near.guides;
          }
        }
        const says = this.#sized(plane, el, was, to, by, keeps);
        this.over.lines(plane, guides);
        return says;
      };
    });
  }
  #sized(plane: Plane, el: Part, was: string, to: Box, by: Handle | "", keeps: boolean): Style {
    const sizes = `${keeps || /[ew]/.test(by) ? "w" : ""}${keeps || /[ns]/.test(by) ? "h" : ""}` as Sizes;
    const says = putAt(plane, el, was, to, sizes);
    if (!(el instanceof HTMLElement) || !sizes.includes("h") || keepsShape(el)) return says;
    // As small as what's in it.
    const over = el.scrollHeight - el.clientHeight;
    if (over < 2) return says;
    const h = to.h + over;
    return putAt(plane, el, was, { ...to, h, y: by.includes("n") ? to.y - over : to.y }, sizes);
  }

  /* ---------- what's done with it ---------- */

  /** -> whether it's done, or there was nothing to do. */
  edit(
    make: (html: string, section: HTMLElement, el: Element) => Made,
    how: { join?: string; drawn?: boolean } = {},
  ): boolean {
    this.#stop?.();
    const slide = this.#a.slide();
    const section = slide && sectionOf(slide.html);
    const el = section && this.#found(slide, section);
    if (!slide || !el) return false;
    const { html, pick } = make(slide.html, section, el);
    if (html === slide.html) {
      this.#set(slide, pick && pathOf(pick, section));
      this.placed();
      return true;
    }
    const had = this.#pick;
    this.#pick = pick && { id: slide.id, path: pathOf(pick, section), was: pick };
    if (this.#a.write(slide.id, html, how)) return true;
    this.#pick = had;
    return false;
  }
  // The drawn one, whose style `was` another one, looks like that already.
  #styled(says: Style, was: string | null, join?: string): void {
    const el = this.#el!;
    // A place of its own is the same in every layout.
    const styled = isFree(el) ? withStyle : restyled;
    const looks = (html: string, section: HTMLElement, el: Element) => ({
      html: styled(html, section, el, says),
      pick: el,
    });
    // Words are written as they're drawn, with what's in them: that's drawn anew, as its file has it.
    const isInWords = !!this.#words(el.parentElement!);
    if (!this.edit(looks, { join, drawn: !isInWords })) {
      back(el, was);
      // Somebody else may have changed the slide meanwhile, or taken it out.
      this.#a.draw();
    }
    this.placed();
  }
  /** `on`: the key is held, and it's all one step. */
  nudge(dx: number, dy: number, on = false): void {
    const [plane, el] = [this.plane!, this.#el!];
    const box = plane.box(el);
    if (!on) this.#nudged++;
    const was = el.getAttribute("style");
    const says = putAt(plane, el, was ?? "", { ...box, x: box.x + dx, y: box.y + dy });
    this.#styled(says, was, `nudge ${this.#nudged}`);
  }
  /** Somewhere else, or as large as somebody says in numbers. */
  put(to: Partial<Box>, join: string): void {
    const [plane, el] = [this.plane, this.#el];
    if (!plane || !el) return;
    const box = plane.box(el);
    if (Object.entries(to).every(([k, n]) => Math.abs(box[k as keyof Box] - n) < 1)) return;
    const keeps = keepsShape(el);
    // In both, it's another shape.
    const k = to.w === undefined ? (to.h ?? box.h) / box.h : to.h === undefined ? to.w / box.w : 0;
    const all = keeps && k ? { ...box, ...to, w: box.w * k, h: box.h * k } : { ...box, ...to };
    const by = `${to.h === undefined ? "" : "s"}${to.w === undefined ? "" : "e"}` as Handle | "";
    const was = el.getAttribute("style");
    this.#styled(this.#sized(plane, el, was ?? "", all, by, keeps && !!by), was, join);
  }
  duplicate(): void {
    const [plane, el] = [this.plane!, this.#el!];
    const was = el.getAttribute("style");
    let says: Style | null = null;
    if (isFree(el)) {
      const box = plane.box(el);
      says = putAt(plane, el, was ?? "", { ...box, x: box.x + 40, y: box.y + 40 });
      back(el, was);
    }
    this.edit((html, section, el) => {
      const more = twice(html, section, el);
      const pick = el.nextElementSibling!;
      return { html: says ? withStyle(more, section, pick, says) : more, pick };
    });
    this.focus();
  }
  remove(): void {
    this.edit((html, section, el) => ({ html: without(html, section, el), pick: null }));
    this.focus();
  }
  get moves(): { before: Part | null; after: Part | null } {
    return { before: this.#el && besides(this.#el, -1), after: this.#el && besides(this.#el, 1) };
  }
  /** Past the one before it, or the one after it. */
  move(by: 1 | -1): void {
    const slide = this.#a.slide();
    const other = this.#el && besides(this.#el, by);
    if (!slide || !other) return;
    const path = pathOf(other, slide.drawn.section);
    this.edit((html, section, el) => {
      const to = placed(section, path)!;
      if (to.parentElement === el.parentElement)
        return { html: by < 0 ? traded(html, section, to, el) : traded(html, section, el, to), pick: el };
      // In another column: at its end, or its start.
      const [made, box] = [markupOf(html, section, el), to.parentElement!];
      const less = without(html, section, el);
      const more = withMore(less, section, made, by < 0 ? to : null, box);
      return { html: more, pick: by < 0 ? to.nextElementSibling : box.firstElementChild };
    });
    this.focus();
  }
  /** What it's in. */
  get around(): Part | null {
    const slide = this.#a.slide();
    return this.#el && slide && boxOf(this.#el, slide.drawn.section);
  }
  /** Whether it's somewhere else than its place among the others. */
  get isMoved(): boolean {
    const el = this.#el;
    return !!el && !isFree(el) && !!(el.style.left || el.style.top);
  }
  putBack(): void {
    const says = { position: null, left: null, top: null, right: null, bottom: null };
    this.edit((html, section, el) => ({ html: withStyle(html, section, el, says), pick: el }));
  }
  /** In front of those that it's over or under, or behind them. */
  stack(to: "front" | "back"): void {
    const [plane, el] = [this.plane!, this.#el!];
    const at = (one: Element) => Number(getComputedStyle(one).zIndex) || 0;
    const others = plane.meets(el).map(at);
    if (!others.length) return;
    const z = to === "front" ? Math.max(0, ...others) + 1 : Math.min(0, ...others) - 1;
    if (to === "front" ? at(el) >= z : at(el) <= z) return;
    const isStill = getComputedStyle(el).position === "static";
    const ground = pathOf(this.around ?? plane.section, plane.section);
    const styled = isFree(el) ? withStyle : restyled;
    this.edit((html, section, el) => {
      const more = styled(html, section, el, { ...(isStill ? { position: "relative" } : {}), "z-index": String(z) });
      const box = placed(section, ground)!;
      // Behind the others, and not behind what they're all on.
      const on = z < 0 && (box as HTMLElement).style.isolation !== "isolate";
      return { html: on ? restyled(more, section, box, { isolation: "isolate" }) : more, pick: el };
    });
    this.focus();
  }
  get overlaps(): boolean {
    return !!this.#el && this.plane!.meets(this.#el).length > 0;
  }

  /* ---------- keys and the clipboard ---------- */

  key(e: KeyboardEvent): boolean {
    const [on] = e.composedPath();
    const [k, el] = [keyOf(e), this.#el];
    if (on instanceof HTMLButtonElement && /^(enter| )$/.test(k)) return false;
    if (!el) {
      const slide = this.#a.slide();
      if (k !== "enter" || on !== this.#a.stage || !slide) return false;
      const [first] = partsIn(slide.drawn.section);
      if (first) this.pick(first);
      return !!first;
    }
    if (e.metaKey || e.ctrlKey) {
      if (k !== "d" || e.shiftKey || e.altKey) return false;
      this.duplicate();
      return true;
    }
    if (e.altKey) {
      if (k !== "arrowup" && k !== "arrowdown") return false;
      this.move(k === "arrowup" ? -1 : 1);
      return true;
    }
    const step = e.shiftKey ? 10 : 1;
    const way = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    const isPlace = el.matches(PLACE);
    if (way) !isPlace && this.nudge(way[0] * step, way[1] * step, e.repeat);
    else if (k === "escape") {
      this.pick(null);
      this.#a.stage.focus({ preventScroll: true });
    } else if (k === "delete" || k === "backspace") !isPlace && this.remove();
    else if (k === "enter" || k === "f2") {
      if (!e.shiftKey) this.#enter(el);
      else if (this.around) this.pick(this.around);
    } else if (k === "]" || k === "[") this.stack(k === "]" ? "front" : "back");
    else if (k === "tab" && document.activeElement === this.over.frame) {
      const all = this.#beside(el);
      const next = all[all.indexOf(el) + (e.shiftKey ? -1 : 1)];
      if (next) this.pick(next);
      // On from the slide, or back to it.
      else {
        this.pick(null);
        this.#a.stage.focus({ preventScroll: true });
        return e.shiftKey;
      }
    } else return false;
    return true;
  }
  // Into it: its words, the first one in it, or what can be done with it.
  #enter(el: Part): void {
    if (el.matches(PLACE)) return this.#a.browse();
    const first = el.localName === "table" ? el.querySelector("td,th") : isWords(el) ? el : null;
    const words = first && this.#words(first);
    const [part] = partsIn(el);
    if (words) this.#type(words);
    else if (part) this.pick(part);
    else this.bar.more();
  }
  copy(e: ClipboardEvent, cut: boolean): void {
    const [slide, el] = [this.#a.slide(), this.#el];
    const section = slide && sectionOf(slide.html);
    const there = section && this.#found(slide, section);
    if (!there || !el || !e.clipboardData || el.matches(PLACE)) return;
    const html = markupOf(slide.html, section, there);
    const laid = { by: layoutOf(section), html };
    const text = (isPicture(el) ? el.alt : textOf(el)).trim() || " ";
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    this.#copied = { text, own: ownMarkup(html), laid, had: new Map([[slide.id, cut ? 0 : 1]]) };
    if (cut) this.remove();
  }
  /** -> whether it was copied here. */
  paste(text: string): boolean {
    const [slide, copied] = [this.#a.slide(), this.#copied];
    const section = slide && sectionOf(slide.html);
    if (!section || !copied || copied.text !== text) return false;
    // After what's picked, or last of all that's to be seen.
    const last = [...section.children].filter((el) => !el.matches("aside,style")).at(-1) ?? null;
    const after = this.#found(slide, section) ?? last;
    const { own, laid, had } = copied;
    // In another slide, or another layout, it's as it is without that one.
    const isAlike = had.has(slide.id) && laid.by === layoutOf(section);
    const html = withMore(slide.html, section, anew(isAlike ? laid.html : own, section), after);
    const made = after ? after.nextElementSibling! : section.firstElementChild!;
    this.#pick = { id: slide.id, path: pathOf(made, section), was: made };
    const join = `paste ${++this.#nudged}`;
    if (!this.#a.write(slide.id, html, { join })) return true;
    // Not right over the one it was copied from.
    const by = 40 * (had.get(slide.id) ?? 0);
    had.set(slide.id, by / 40 + 1);
    if (by && this.#el && isFree(this.#el)) {
      const { x, y } = this.plane!.box(this.#el);
      this.put({ x: x + by, y: y + by }, join);
    }
    this.focus();
    return true;
  }
}
