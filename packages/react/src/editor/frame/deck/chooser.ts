// The layouts to choose from, each drawn with what's on the slide and the deck's own rules, so that it's seen before it's
// chosen. For the slide that's there, or for a new one.

import { el, panel, shut } from "../ui.js";
import type { At } from "../ui.js";
import { isLayout, laidOff, laidOut, LAYOUTS, layoutOf, NEW, NEWS, newSlide, ownOf, prompts, seen } from "./layouts.js";
import type { Layout, New } from "./layouts.js";
import { drawSlide } from "./slide.js";
import type { Look } from "./slide.js";
import { sectionOf } from "./source.js";

// They're small there.
const plainer = new CSSStyleSheet();
plainer.replaceSync(`[${NEW}]:empty::before{opacity:.8}`);
export interface Choice {
  name: string;
  label: string;
  html: string;
  /** It's the one that the slide has. */
  on?: boolean;
}

export class Layouts {
  // What each slide was like in the others that it had, for as long as nothing else in it is changed: with what was moved by
  // hand in one of them.
  #had = new Map<string, { now: string; was: Map<string, string> }>();
  /** `says`: why there are no others. */
  async of(look: Look, id: string, html: string, n: number): Promise<{ all: Choice[]; says: string }> {
    const had = this.#had.get(id)?.now === html ? this.#had.get(id)!.was : null;
    const on = layoutOf(sectionOf(html)!);
    const own = on ? (had?.get("") ?? laidOff(html)) : html;
    const { name, isFree } = await seen(look, own, n, ownOf);
    const all: Choice[] = [{ name: "", label: name, html: own, on: !on }];
    if (isFree) return { all, says: "Everything on this slide has a place of its own. Drag things to where you want them." };
    for (const [name, label] of Object.entries(LAYOUTS) as [Layout, string][]) {
      const like = name === on ? html : (had?.get(name) ?? (await laidOut(look, own, n, name)));
      if (like) all.push({ name, label, html: like, on: name === on });
    }
    return { all, says: "" };
  }
  /** The slide, which was `html`, has another one now. */
  chosen(id: string, html: string, { html: now }: Choice): void {
    const had = this.#had.get(id);
    const was = new Map(had?.now === html ? had.was : []);
    was.set(layoutOf(sectionOf(html)!), html);
    this.#had.set(id, { now, was });
  }
}
/** `beside`: a new slide looks like that one. */
export function newOnes(look: Look, id: string, beside: HTMLElement | null, n: number): Promise<Choice[]> {
  const own = beside && sectionOf(laidOff(beside.outerHTML));
  return Promise.all(
    (Object.entries(NEWS) as [New, string][]).map(async ([name, label]) => {
      const html = newSlide(id, own, name);
      return { name, label, html: (isLayout(name) && (await laidOut(look, html, n, name))) || html };
    }),
  );
}

/** Escape leaves things as they are. */
export function choose(
  at: At,
  title: string,
  look: Look,
  n: number,
  { all, says = "" }: { all: Choice[]; says?: string },
  chosen: (choice: Choice) => void,
): void {
  const box = el("div", "layouts");
  box.setAttribute("role", "group");
  box.ariaLabel = title;
  const buttons = all.map((choice) => {
    const b = el("button", "lay");
    b.type = "button";
    if (choice.on !== undefined) b.ariaPressed = String(choice.on);
    const picture = el("span", "lay-s");
    picture.inert = true;
    picture.ariaHidden = "true";
    const { host } = drawSlide(look, sectionOf(choice.html), n, { small: true });
    host.shadowRoot!.adoptedStyleSheets = [...host.shadowRoot!.adoptedStyleSheets, prompts, plainer];
    picture.append(host);
    b.append(picture, el("span", "", choice.label));
    b.onclick = () => {
      shut();
      if (!choice.on) chosen(choice);
    };
    return b;
  });
  box.append(...buttons, ...(says ? [el("p", "", says)] : []));
  box.addEventListener("keydown", (e) => {
    const on = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const across = buttons.filter((b) => b.offsetTop === buttons[0].offsetTop).length;
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -across, ArrowDown: across }[e.key];
    const to = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : by ? on + by : null;
    if (to === null) return;
    e.preventDefault();
    e.stopPropagation();
    buttons[to]?.focus();
  });
  panel(at, box);
  box.style.setProperty("--z", String((buttons[0].firstElementChild as HTMLElement).offsetWidth / look.size[0]));
  (buttons[all.findIndex((choice) => choice.on)] ?? buttons[0]).focus({ preventScroll: true });
}
