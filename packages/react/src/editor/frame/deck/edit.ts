// Changing a slide's words where they are: a click in a heading, a line, a list or a cell puts the cursor there, and what's
// typed is written to the same element of the slide's file as it's typed (source.ts). Enter makes a new line, or a new item
// in a list, and what's pasted comes as plain words.

import { apart, woven } from "../../weave.js";
import { composes, keyOf } from "../ui.js";
import { unmark } from "./slide.js";
import type { Drawn } from "./slide.js";
import { sectionOf, withInner } from "./source.js";

const WORDS = "h1,h2,h3,h4,h5,h6,p,td,th,ul,ol,pre,blockquote,figcaption";
const NOT = "svg,x-embed,x-icon,x-connector,img,hr,input";
// Where what a slide's file has can be put together, and nothing in it does anything.
const inert = document.implementation.createHTMLDocument("");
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
// An element by its place in the slide, which is the same in the file as it's drawn.
const placeOf = (el: Element, section: Element): number[] => {
  const out: number[] = [];
  for (let e = el; e !== section && e.parentElement; e = e.parentElement)
    out.unshift([...e.parentElement.children].indexOf(e));
  return out;
};
const placed = (section: Element, place: number[]): Element | null =>
  place.reduce<Element | null>((e, i) => e?.children[i] || null, section);
// The same words in a slide that has been drawn again: where they were, or wherever they are now.
export function again(box: HTMLElement, was: Element, section: HTMLElement): HTMLElement | null {
  const same = (x: Element | null) => x?.localName === box.localName && x.textContent === box.textContent;
  const there = placed(section, placeOf(box, was));
  const all = [...section.querySelectorAll<HTMLElement>(box.localName)].filter(same);
  return same(there) ? (there as HTMLElement) : all.length === 1 ? all[0] : null;
}

function textAfter(el: Element, inside: Element): boolean {
  const rest = document.createRange();
  rest.selectNodeContents(inside);
  rest.setStartAfter(el);
  return !!rest.toString().trim() || !!rest.cloneContents().querySelector("img,svg,li,td");
}

export interface Words {
  box: HTMLElement;
  end(): void;
}
export interface Typed {
  html(): string; // the slide's file as it is
  write(html: string): boolean;
  // `now`: what's in the file. `lost`: somebody else changed the same words, or took them out.
  done(lost: boolean, now: Element): void;
}
export function editWords(s: Drawn, box: HTMLElement, at: { x: number; y: number } | null, to: Typed): Words | null {
  const place = placeOf(box, s.section);
  const first = sectionOf(to.html());
  const theirs = first && placed(first, place);
  if (!theirs || theirs.localName !== box.localName) return null;
  // The words in the file as they were last seen: the element that has them is the one, wherever others moved it.
  let had = theirs.innerHTML;
  let file = theirs;
  // And as they were written from here, which others may have changed since.
  let mine = had;
  const holds = /<br>\s*$/.test(had);
  const styled = new Set([...box.querySelectorAll("span,font")].map((x) => x.getAttribute("style") || ""));
  const list = box.matches("ul,ol");
  const line = box.matches("p,h1,h2,h3,h4,h5,h6,pre");
  const { display, whiteSpace } = getComputedStyle(box);
  // A line break in its text is a space, and none at its start or its end.
  const flows = /^(normal|nowrap)$/.test(whiteSpace) && display !== "inline";

  function kept(): string {
    const copy = inert.importNode(box, true);
    unmark(copy);
    // What a browser writes as it joins two lines: the size and font that the line already has.
    for (const x of copy.querySelectorAll("span,font"))
      if (!x.className && !styled.has(x.getAttribute("style") || "")) x.replaceWith(...x.childNodes);
    // A line in a line, which isn't HTML.
    if (line)
      for (const x of copy.querySelectorAll("div,p"))
        x.replaceWith(...(x.previousSibling ? [document.createElement("br")] : []), ...x.childNodes);
    // The last one is only there to hold a line that has nothing on it yet, unless it was there before.
    const breaks = [...copy.querySelectorAll("br")];
    if (!holds && breaks.at(-1) && !textAfter(breaks.at(-1)!, copy)) breaks.pop()!.remove();
    if (box.localName === "pre") for (const x of breaks) x.replaceWith("\n");
    return copy.innerHTML;
  }
  // Its element as it is in the file, though somebody else changed some of it: not one that was next to it.
  function isIt(el: Element): boolean {
    const now = el.innerHTML;
    if (el.localName !== box.localName || now === had) return el.localName === box.localName;
    const beside = [...(file.closest("section")?.querySelectorAll(box.localName) ?? [])];
    return !beside.some((x) => x !== file && x.innerHTML === now) && apart(had, now) * 2 <= had.length + now.length;
  }
  const started = box.innerHTML;
  let last = started;
  let typed = false;
  function write(): void {
    if (box.innerHTML === last) return;
    last = box.innerHTML;
    typed = true;
    const html = to.html();
    const section = sectionOf(html);
    const there = section && placed(section, place);
    const same = (x: Element) => x.innerHTML === had;
    const all = section ? [...section.querySelectorAll(box.localName)].filter(same) : [];
    const el = there && isIt(there) ? there : all.length === 1 ? all[0] : null;
    if (!section || !el) return end(true);
    const [was, words] = [el.innerHTML, kept()];
    // What somebody else wrote in it meanwhile stays, and what's typed goes with it, unless it's the same words.
    const both = was === mine ? words : woven(mine, words, was);
    if (was !== mine && both === was) return end(true);
    const now = withInner(html, section, el, both, flows);
    if (now !== html && !to.write(now)) return;
    [had, file, mine] = [el.innerHTML, el, was === mine ? el.innerHTML : words];
  }

  const go = (what: string, text = "") => document.execCommand(what, false, text);
  const keys = (e: KeyboardEvent) => {
    const key = (e.metaKey || e.ctrlKey) && !e.altKey ? keyOf(e) : "";
    // A step back is the browser's for as long as something's typed here, and then one of what was done before.
    if (key === "y" || (key === "z" && e.shiftKey) ? !typed : key === "z" && box.innerHTML === started) return;
    e.stopPropagation();
    if (composes(e)) return;
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      end();
    } else if (e.key === "Enter" && (!list || e.shiftKey)) {
      e.preventDefault();
      go("insertLineBreak");
    }
  };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const lines = (e.clipboardData?.getData("text/plain") || "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n+$/, "")
      .split("\n");
    lines.forEach((words, i) => {
      if (i) go(list ? "insertParagraph" : "insertLineBreak");
      if (words) go("insertText", words);
    });
  };
  const drop = (e: DragEvent) => e.preventDefault();
  const leave = () => end();
  let on = true;
  function end(lost = false): void {
    if (!on) return;
    if (!lost) write();
    if (!on) return;
    on = false;
    box.removeEventListener("keydown", keys);
    box.removeEventListener("input", write);
    box.removeEventListener("paste", paste);
    box.removeEventListener("drop", drop);
    box.removeEventListener("blur", leave);
    box.removeAttribute("contenteditable");
    box.removeAttribute("spellcheck");
    box.blur();
    getSelection()?.removeAllRanges();
    to.done(lost, file);
  }
  box.contentEditable = "true";
  box.spellcheck = true;
  box.focus({ preventScroll: true });
  if (at) caretAt(s.host.shadowRoot!, at.x, at.y);
  box.addEventListener("keydown", keys);
  box.addEventListener("input", write);
  box.addEventListener("paste", paste);
  box.addEventListener("drop", drop);
  box.addEventListener("blur", leave);
  return { box, end };
}
function caretAt(root: ShadowRoot, x: number, y: number): void {
  const d = document as Document & {
    caretPositionFromPoint?(x: number, y: number, o?: object): { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?(x: number, y: number): Range | null;
  };
  const p = d.caretPositionFromPoint?.(x, y, { shadowRoots: [root] });
  const r = !p || !root.contains(p.offsetNode) ? d.caretRangeFromPoint?.(x, y) : null;
  const [node, n] =
    p && root.contains(p.offsetNode)
      ? [p.offsetNode, p.offset]
      : r && root.contains(r.startContainer)
        ? [r.startContainer, r.startOffset]
        : [null, 0];
  if (node) getSelection()?.setBaseAndExtent(node, n, node, n);
}

/* ---------- the slides themselves ---------- */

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
