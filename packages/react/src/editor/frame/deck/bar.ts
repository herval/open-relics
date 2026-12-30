// What can be done with what's picked on a slide: a bar of buttons beside it, their menu, and its two small panels.

import { el, iconButton, MAC, menu, panel, shortcut, shut } from "../ui.js";
import type { At, Item } from "../ui.js";
import { withAttrs } from "./change.js";
import type { Hands } from "./hands.js";
import { isPicture, keepsShape, PLACE, placeOf } from "./parts.js";
import type { Box, Part } from "./parts.js";

const GAP = 14; // px
export class Bar {
  readonly root = el("div", "bar");
  #hands: Hands;
  #browse: () => void;
  #of = "";
  constructor(hands: Hands, browse: () => void) {
    [this.#hands, this.#browse] = [hands, browse];
    this.root.id = "pick";
    this.root.hidden = true;
    this.root.setAttribute("role", "toolbar");
    this.root.setAttribute("aria-label", "Selected");
  }
  /** Over what's picked, or under it where there's no room. */
  show(at: { left: number; top: number; width: number; height: number } | null): void {
    const { part } = this.#hands;
    this.root.hidden = !at || !part || part.matches(PLACE);
    if (!at || !part || this.root.hidden) return;
    const { before, after } = this.#hands.moves;
    const moves =
      before || after
        ? [wayTo(part, before) ?? against(wayTo(part, after)!), wayTo(part, after) ?? against(wayTo(part, before)!)]
        : [];
    // The same buttons stay, so that one that has the keyboard keeps it.
    const of = `${part.localName === "img" || part.localName === "svg" ? part.localName : ""} ${moves}`;
    if (of !== this.#of) {
      this.#of = of;
      this.root.replaceChildren(
        ...moves.map((way, i) => iconButton(way, `Move ${way}`, () => this.#hands.move(i ? 1 : -1))),
        ...(isPicture(part) ? [iconButton("picture", "Another picture", this.#browse)] : []),
        ...(describes(part) ? [iconButton("says", "Description", () => this.#describe())] : []),
        iconButton("more", "More", () => this.more()),
      );
    }
    if (moves.length) {
      const [first, last] = this.root.querySelectorAll("button");
      [first.disabled, last.disabled] = [!before, !after];
    }
    const { offsetWidth: w, offsetHeight: h } = this.root;
    const plane = this.#hands.plane!;
    const slide = plane.on({ x: 0, y: 0, w: plane.size[0], h: plane.size[1] });
    // On a phone it would hide what's on the slide, so it's under that.
    const isSmall = matchMedia("(max-width: 720px)").matches;
    const [over, under] = [at.top - h - GAP, (isSmall ? slide.top + slide.height : at.top + at.height) + GAP];
    const middle = isSmall ? innerWidth / 2 : at.left + at.width / 2;
    const top = over >= slide.top - GAP && !isSmall ? over : under + h < innerHeight - 8 ? under : at.top + GAP;
    this.root.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, middle - w / 2))}px`;
    this.root.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, top))}px`;
  }
  get #at(): At {
    const { left, right, top, bottom } = this.root.getBoundingClientRect();
    return { left, right, top: top - 6, bottom: bottom + 6 };
  }
  more(at = this.#at): void {
    const h = this.#hands;
    const { part, around, moves } = h;
    if (!part || part.matches(PLACE)) return;
    const past = (by: 1 | -1, other: Part | null): Item[] => {
      const [way, key] = [wayTo(part, other), by < 0 ? "↑" : "↓"];
      return way ? [{ label: `Move ${way}`, says: MAC ? `⌥${key}` : `Alt+${key}`, run: () => h.move(by) }] : [];
    };
    menu(at, [
      ...(isPicture(part) ? [{ label: "Another picture…", run: this.#browse }] : []),
      ...(describes(part) ? [{ label: "Description…", run: () => this.#describe() }] : []),
      null,
      { label: "Duplicate", says: shortcut("D"), run: () => h.duplicate() },
      ...past(-1, moves.before),
      ...past(1, moves.after),
      ...(h.overlaps
        ? [
            { label: "Bring to front", says: "]", run: () => h.stack("front") },
            { label: "Send to back", says: "[", run: () => h.stack("back") },
          ]
        : []),
      ...(h.isMoved ? [{ label: "Put back in its place", run: () => h.putBack() }] : []),
      { label: "Size and place…", run: () => this.#sizes() },
      ...(around
        ? [{ label: "Select the box around it", says: MAC ? "⇧↩" : "Shift+Enter", run: () => h.pick(around) }]
        : []),
      null,
      { label: "Delete", says: MAC ? "⌫" : "Del", bad: true, run: () => h.remove() },
    ]);
  }
  // The words for somebody who can't see it. Escape leaves them as they were.
  #describe(): void {
    const { part } = this.#hands;
    if (!part) return;
    const name = isPicture(part) ? "alt" : "aria-label";
    const was = part.getAttribute(name) ?? "";
    const box = el("div", "form");
    const label = el("label", "", "Description");
    const input = el("input");
    const hint = el("small", "", "For people who can't see the picture");
    hint.id = "hint";
    input.value = was;
    input.maxLength = 500;
    input.setAttribute("aria-describedby", hint.id);
    label.append(input);
    box.append(label, hint);
    let keeps = false;
    input.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      keeps = true;
      shut();
    };
    panel(this.#at, box, (away) => {
      const says = input.value.trim();
      if (!(away || keeps) || says === was) return;
      this.#hands.edit((html, section, el) => ({ html: withAttrs(html, section, el, { [name]: says }), pick: el }));
    });
    input.focus();
    input.select();
  }
  // In numbers: with the keyboard, or to have two alike.
  #sizes(): void {
    const { part, plane } = this.#hands;
    if (!part || !plane) return;
    const box = el("div", "form is-sizes");
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", "Size and place");
    const join = `sizes ${performance.now()}`;
    const words = !keepsShape(part) && part.matches("h1,h2,h3,h4,h5,h6,p,pre,blockquote,figcaption,ul,ol,dl,table");
    const fields: [keyof Box, string][] = [
      ["x", "Left"],
      ["y", "Top"],
      ["w", "Width"],
      ...(words ? [] : ([["h", "Height"]] as [keyof Box, string][])),
    ];
    const inputs = new Map<keyof Box, HTMLInputElement>();
    const fill = () => {
      const at = this.#hands.plane!.box(this.#hands.part!);
      for (const [k, input] of inputs) input.value = String(Math.round(at[k]));
    };
    for (const [k, name] of fields) {
      const label = el("label", "", name);
      const input = el("input");
      Object.assign(input, { type: "number", inputMode: "numeric", step: "1" });
      if (k === "w" || k === "h") input.min = "1";
      input.onchange = () => {
        const n = Number(input.value);
        if (input.value.trim() && Number.isFinite(n) && this.#hands.part)
          this.#hands.put({ [k]: Math.max(k === "w" || k === "h" ? 1 : -9999, Math.min(9999, n)) }, join);
        fill();
      };
      input.onkeydown = (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        input.blur();
        input.focus();
        input.select();
      };
      inputs.set(k, input);
      label.append(input);
      box.append(label);
    }
    fill();
    panel(this.#at, box, () => (document.activeElement as HTMLElement | null)?.blur());
    inputs.get("x")!.focus();
    inputs.get("x")!.select();
  }
}
const describes = (part: Part): boolean => part.matches("img,svg");
const AGAINST = { up: "down", down: "up", left: "right", right: "left" } as const;
type Way = keyof typeof AGAINST;
const against = (way: Way): Way => AGAINST[way];
// Where the one before it or after it is.
function wayTo(part: Part, other: Part | null): Way | null {
  if (!other) return null;
  const [a, b] = [placeOf(part), placeOf(other)];
  const isBeside = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > Math.min(a.h, b.h) / 2;
  if (isBeside) return b.x + b.w / 2 < a.x + a.w / 2 ? "left" : "right";
  return b.y + b.h / 2 < a.y + a.h / 2 ? "up" : "down";
}
