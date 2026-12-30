// Typing on a whiteboard: a box over the words being changed, as large and as wide as they are, with their marks as they're
// written (**bold**). What's typed is kept as it's typed, and the box goes by Escape, or a press anywhere else.

import { LABEL_MAX, LINE, WORDS_MAX, linesIn, weightOf } from "../../../board.js";
import type { Align } from "../../../board.js";
import { composes, el } from "../ui.js";
import type { Rect } from "../../../board-route.js";
import { FACE, setText } from "./text.js";
import type { View } from "../../plane.js";

export interface Typed {
  id: string;
  text: string;
  // Where its words are, on the board. `wrap` false: as wide as what's typed, from its place.
  box(): Rect;
  wrap: boolean;
  middle: boolean; // from top to bottom
  size: number;
  align: Align;
  color: string;
  one: boolean; // one line: a section's title, an arrow's label
  hint?: string;
  typed(text: string): void;
  ended?(text: string, how: "" | "next" | "back"): void;
  // Tab goes on to another one (a table's cells).
  steps?: boolean;
  ground?: string; // what's behind it
}
export class Typing {
  on: Typed | null = null;
  #box: HTMLTextAreaElement;
  #view: View;
  #shown: () => void;
  #said = "";
  #changed = false;
  constructor(host: HTMLElement, view: View, shown: () => void) {
    this.#view = view;
    this.#shown = shown;
    this.#box = el("textarea");
    this.#box.id = "words";
    this.#box.hidden = true;
    this.#box.spellcheck = false;
    this.#box.setAttribute("aria-label", "Text");
    this.#box.oninput = () => this.#typed();
    this.#box.onblur = () => this.end();
    this.#box.onpointerdown = (e) => e.stopPropagation();
    this.#box.onkeydown = (e) => {
      e.stopPropagation();
      const far = e.metaKey || e.ctrlKey;
      if (composes(e)) return;
      if (e.key === "Escape" || (e.key === "Enter" && (far || (this.on?.one && !e.shiftKey)))) this.end();
      else if (e.key === "Tab" && this.on?.steps) this.end(e.shiftKey ? "back" : "next");
      else if (far && (e.key === "b" || e.key === "i")) this.#mark(e.key === "b" ? "**" : "*");
      else return;
      e.preventDefault();
    };
    host.append(this.#box);
  }
  start(t: Typed): void {
    this.end();
    this.on = t;
    this.#changed = false;
    const b = this.#box;
    b.value = this.#said = t.text;
    b.maxLength = t.one ? LABEL_MAX : WORDS_MAX;
    b.placeholder = t.hint || "";
    b.hidden = false;
    Object.assign(b.style, {
      textAlign: t.align,
      color: t.color,
      fontWeight: String(weightOf(t.size)),
      fontFamily: FACE,
      background: t.ground || "none",
      whiteSpace: t.wrap ? "pre-wrap" : "pre",
    });
    this.place();
    b.focus({ preventScroll: true });
    b.select();
    this.#shown();
  }
  #typed(): void {
    this.#changed = true;
    if (this.on) this.#keep(this.on, this.#text);
    this.place();
  }
  get #text(): string {
    const { value } = this.#box;
    return this.on?.one ? value.replace(/\s*\n\s*/g, " ") : value;
  }
  #keep(t: Typed, text: string): void {
    if (text !== this.#said) t.typed((this.#said = text));
  }
  // The box away.
  end(how: "" | "next" | "back" = ""): void {
    const t = this.on;
    if (!t) return;
    // As they were, when nothing was typed.
    const text = this.#changed ? this.#text.trimEnd() : t.text;
    this.on = null;
    this.#box.hidden = true;
    if (this.#changed) this.#keep(t, text);
    t.ended?.(text, how);
    this.#shown();
  }
  place(): void {
    const t = this.on;
    if (!t) return;
    const b = this.#box;
    const box = t.box();
    const { z } = this.#view;
    const typed = setText(b.value || t.hint || " ", t.size, 0, "left");
    const w = t.wrap ? box.w : Math.max(t.size, typed.w + t.size * 0.4);
    const x = t.wrap || t.align === "left" ? box.x : t.align === "center" ? box.x + (box.w - w) / 2 : box.x + box.w - w;
    Object.assign(b.style, {
      fontSize: `${t.size * z}px`,
      lineHeight: String(LINE),
      width: `${w * z + 2}px`,
      height: "0px",
    });
    const h = t.one ? t.size * LINE * z : Math.max(b.scrollHeight, linesIn(b.value).length * t.size * LINE * z);
    const on = this.#view.on({ ...box, x });
    Object.assign(b.style, {
      height: `${h}px`,
      left: `${on.x - 1}px`,
      top: `${t.middle ? on.y + Math.max(0, (on.h - h) / 2) : on.y}px`,
    });
  }
  // Marks round what's selected, or taken off.
  #mark(m: string): void {
    const b = this.#box;
    const [from, to] = [b.selectionStart, b.selectionEnd];
    const on = b.value.slice(from - m.length, from) === m && b.value.slice(to, to + m.length) === m;
    if (!on && b.value.length + 2 * m.length > b.maxLength) return;
    if (on) b.setRangeText(b.value.slice(from, to), from - m.length, to + m.length, "select");
    else {
      b.setRangeText(m + b.value.slice(from, to) + m, from, to, "select");
      b.setSelectionRange(from + m.length, to + m.length);
    }
    this.#typed();
  }
}
