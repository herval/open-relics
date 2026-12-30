// What's over a slide while it's changed: a frame round what's picked or typed in, with the sides and corners that it's pulled
// larger by, and the lines that it lines up along.

import type { Rect } from "../../../board-route.js";
import type { Guide } from "../board/change.js";
import { el } from "../ui.js";
import type { Box, Handle, Plane } from "./parts.js";

const SMALL = 96; // px: too small for a finger to find more than one of its corners
export class Over {
  readonly root = el("div");
  /** It has the keyboard while something is picked. */
  readonly frame = el("div");
  #lines = el("div");
  #hover = el("div");
  #told = el("div", "told");
  #handles = "";
  constructor() {
    this.root.id = "over";
    this.frame.id = "frame";
    this.frame.tabIndex = -1;
    this.frame.hidden = true;
    this.frame.setAttribute("role", "group");
    this.#told.setAttribute("role", "status");
    for (const side of "nesw") this.frame.append(el("i", `edge is-${side}`));
    this.#hover.id = "hover";
    this.#hover.hidden = true;
    this.root.append(this.#hover, this.#lines, this.frame, this.#told);
  }
  /** `typing`: its words are typed in, so only the frame itself takes a press. */
  show(plane: Plane, box: Box, handles: readonly Handle[], typing: boolean): void {
    const { frame } = this;
    const at = this.#round(frame, plane, box);
    frame.classList.toggle("is-typed", typing);
    // Words are as wide as their frame, and the two sides that it's pulled by would hide some of them.
    frame.classList.toggle("is-out", handles.length === 2);
    const isFinger = matchMedia("(pointer: coarse)").matches;
    const few = isFinger && (at.width < SMALL || at.height < SMALL);
    const all = handles.filter((h) => (few ? h === "se" || (h === "e" && handles.length === 2) : !isFinger || !typing));
    if (all.join() === this.#handles) return;
    this.#handles = all.join();
    for (const pull of frame.querySelectorAll(".pull")) pull.remove();
    for (const h of all) {
      const pull = el("i", `pull is-${h}`);
      pull.dataset.h = h;
      frame.append(pull);
    }
  }
  hide(): void {
    this.frame.hidden = true;
  }
  /** Round what a press would pick. */
  hover(plane: Plane | null, box: Box | null): void {
    if (plane && box) this.#round(this.#hover, plane, box);
    else this.#hover.hidden = true;
  }
  #round(what: HTMLElement, plane: Plane, box: Box): { width: number; height: number } {
    const { left, top } = this.root.getBoundingClientRect();
    const at = plane.on(box.turn ? box : onSlide(box, plane.size));
    what.hidden = false;
    Object.assign(what.style, {
      left: `${at.left - left}px`,
      top: `${at.top - top}px`,
      width: `${at.width}px`,
      height: `${at.height}px`,
      rotate: box.turn ? `${box.turn}deg` : "",
    });
    return at;
  }
  /** What's picked, for somebody who can't see it. One that has the keyboard already doesn't say its new name by itself. */
  name(name: string): void {
    if (this.frame.ariaLabel === name) return;
    this.frame.ariaLabel = name;
    this.#told.textContent = document.activeElement === this.frame ? name : "";
  }
  lines(plane: Plane | null, guides: readonly Guide[]): void {
    const { left, top } = this.root.getBoundingClientRect();
    this.#lines.replaceChildren(
      ...guides.map(({ x, y, from, to }) => {
        const line = el("i", "guide");
        const at = plane!.on(
          x === undefined ? { x: from, y: y!, w: to - from, h: 0 } : { x, y: from, w: 0, h: to - from },
        );
        Object.assign(line.style, {
          left: `${at.left - left}px`,
          top: `${at.top - top}px`,
          width: `${Math.max(1, at.width)}px`,
          height: `${Math.max(1, at.height)}px`,
        });
        return line;
      }),
    );
  }
}
// Of one that goes over the slide's edge, what's on the slide.
function onSlide({ x, y, w, h }: Rect, [W, H]: readonly [number, number]): Rect {
  const [left, top] = [Math.min(Math.max(0, x), W - 1), Math.min(Math.max(0, y), H - 1)];
  return { x: left, y: top, w: Math.max(1, Math.min(W, x + w) - left), h: Math.max(1, Math.min(H, y + h) - top) };
}
