// Find: the rows out of view aren't in the page, so the browser's own find doesn't see them. Words typed here go from one
// cell that has them to the next.

import { el, icon } from "../ui.js";
import type { Place } from "./grid.js";

interface Finds {
  /** The words of each line's cells. */
  lines(): string[][];
  go(line: number, x: number): void;
  at(): Place;
  done(): void;
}
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "");

export class Finder {
  #box = el("div");
  #input = el("input");
  #said = el("span");
  #does: Finds;
  constructor(into: HTMLElement, does: Finds) {
    this.#does = does;
    this.#box.id = "find";
    const button = el("button", "ib");
    button.type = "button";
    button.title = "Find";
    button.setAttribute("aria-label", "Find");
    button.innerHTML = icon("find");
    Object.assign(this.#input, { type: "search", placeholder: "Find", hidden: true });
    this.#input.setAttribute("aria-label", "Find");
    this.#said.setAttribute("role", "status");
    this.#box.append(button, this.#input, this.#said);
    into.append(this.#box);
    button.onclick = () => (this.#input.hidden ? this.open() : this.close());
    this.#input.oninput = () => this.#look(0);
    this.#input.onkeydown = (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") this.#look(e.shiftKey ? -1 : 1);
      else if (e.key === "Escape") this.close();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
  }
  open(): void {
    this.#input.hidden = false;
    this.#box.classList.add("is-open");
    this.#input.focus();
    this.#input.select();
  }
  close(): void {
    this.#input.hidden = true;
    this.#said.textContent = "";
    this.#box.classList.remove("is-open");
    this.#does.done();
  }
  // `by` 0: the first from where you are; 1 or -1: the next, or the one before.
  #look(by: 0 | 1 | -1): void {
    const q = plain(this.#input.value.trim());
    if (!q) return void (this.#said.textContent = "");
    const hits = this.#does
      .lines()
      .flatMap((cells, line) => cells.flatMap((s, x): Place[] => (s && plain(s).includes(q) ? [{ line, x }] : [])));
    const n = hits.length;
    if (!n) return void (this.#said.textContent = "None");
    const at = this.#does.at();
    const far = (h: Place) => h.line - at.line || h.x - at.x;
    let i = hits.findIndex((h) => (by > 0 ? far(h) > 0 : far(h) >= 0));
    if (by < 0) i = (i < 0 ? n : i) - 1;
    if (i < 0 || i >= n) i = by < 0 ? n - 1 : 0;
    this.#does.go(hits[i].line, hits[i].x);
    this.#said.textContent = `${i + 1} of ${n}`;
  }
}
