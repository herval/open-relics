// What a click in a slide changes, and new slides.

import { pathOf, placed } from "../../html/source.js";

const WORDS = "h1,h2,h3,h4,h5,h6,p,td,th,ul,ol,pre,blockquote,figcaption";
const NOT = "svg,x-embed,x-icon,x-connector,img,hr,input";
const blank = (el: Element) => ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
// What a click on `at` changes: the line, the cell or the whole list there, or a box with words of its own.
export function wordsAt(at: Element, section: Element): HTMLElement | null {
  if (at === section || !section.contains(at) || at.closest(NOT)) return null;
  const list = at.closest("ul,ol");
  if (list && section.contains(list)) {
    // One in another is changed with it.
    let top = list;
    for (let up = top; (up = up.parentElement?.closest("ul,ol") as Element);) if (section.contains(up)) top = up;
    return top as HTMLElement;
  }
  const line = at.closest(WORDS);
  if (line && section.contains(line)) return line as HTMLElement;
  let box: Element = at;
  while (box !== section && blank(box)) box = box.parentElement!;
  return box === section ? null : (box as HTMLElement);
}
// The same words in a slide that has been drawn again: where they were, or wherever they are now.
export function again(box: HTMLElement, was: Element, section: HTMLElement): HTMLElement | null {
  const same = (x: Element | null) => x?.localName === box.localName && x.textContent === box.textContent;
  const there = placed(section, pathOf(box, was));
  const all = [...section.querySelectorAll<HTMLElement>(box.localName)].filter(same);
  return same(there) ? (there as HTMLElement) : all.length === 1 ? all[0] : null;
}

// A new slide beside another: its look, and a heading and a line to change.
export function newSlide(id: string, beside: HTMLElement | null): string {
  const keep = ["class", "style", "lang", "dir"]
    .filter((name) => beside?.getAttribute(name))
    .map((name) => ` ${name}="${beside!.getAttribute(name)!.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`);
  return `<section id="${id}"${keep.join("")}>\n  <h2>New slide</h2>\n  <p>Text</p>\n</section>\n`;
}
export function freshId(ids: Iterable<string>): string {
  const all = new Set(ids);
  let id = "";
  do id = `s${Math.random().toString(36).slice(2, 8)}`;
  while (all.has(id));
  return id;
}
