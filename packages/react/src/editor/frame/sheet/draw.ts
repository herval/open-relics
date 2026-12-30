// What a cell looks like: as the reader has it (../../../sheet.tsx). A tick for true and false, a dropdown's options in
// their colors, people, a number at the end, and words with their bold, italic and links.

import { color, readable } from "../../../colors.js";
import { cellNumber } from "../../../sheet-cells.js";
import { isFormula, isPerson, optionsOf, typeOf, valueOf } from "../../workbook/cells.js";
import type { Cell, Column, Option } from "../../workbook/cells.js";
import { shownIn } from "../../workbook/words.js";
import { el, icon } from "../ui.js";

export function chip(label: string, hue?: string): HTMLElement {
  const c = el("span", "chip", label);
  const of = color(hue, "#e6eeef");
  c.style.setProperty("--of", of);
  c.style.setProperty("--on", readable(of));
  return c;
}
export function chips(options: readonly Option[], labels: readonly string[]): HTMLElement[] {
  return labels.map((label) => chip(label, options.find((o) => o.label === label)?.color));
}
const ADDRESS = /^https?:\/\/\S+$/i;
/** Words that are only an address are a link there. */
function linked(text: string): Text | HTMLAnchorElement {
  if (!ADDRESS.test(text)) return new Text(text);
  const a = el("a", "", text);
  a.href = text;
  return a;
}
/** What a dropdown's cell has picked. */
export const picked = (col: Column | undefined, text: string): string[] =>
  col?.several === true
    ? text
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : text
      ? [text]
      : [];

export function tick(on: boolean): HTMLElement {
  const box = el("span", `tick${on ? " is-on" : ""}`);
  box.setAttribute("role", "img");
  box.setAttribute("aria-label", on ? "Checked" : "Unchecked");
  if (on) box.innerHTML = icon("check", 14);
  return box;
}

/* ---------- words with marks ---------- */

/** Markdown as a cell has it: **bold**, *italic*, ~~struck~~, `code`, <u>, <mark>, and [a link](https://…). */
export function marked(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  text.split("\n").forEach((line, i) => {
    if (i) out.append("\n");
    const item = /^(\s*)[-*] (?:\[([ xX])\] )?/.exec(line);
    if (item) out.append(item[1], item[2] ? (item[2] === " " ? "☐ " : "☑ ") : "• ");
    inline(out, item ? line.slice(item[0].length) : line);
  });
  return out;
}
const MARK =
  /\\([\\*[\]()~<>_#.!`-])|(`+)(.+?)\2(?!`)|(\*\*|__)(?=\S)(.+?)\4(?![*_])|~~(.+?)~~|(?<![\p{L}\p{N}_*])([*_])(?=\S)([^*_]+?)\7(?![\p{L}\p{N}])|<(u|mark|su[bp])>(.+?)<\/\9>|!?\[((?:\\.|[^\]\\])*)\]\(([^)\s]+)\)/u;
function inline(into: ParentNode & Node, text: string): void {
  let rest = text;
  for (let m = MARK.exec(rest); m; m = MARK.exec(rest)) {
    into.append(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
    const [, sign, , code, , bold, struck, , italic, tag, inside, label, url] = m;
    if (sign) {
      into.append(sign);
      continue;
    }
    if (code) {
      into.append(el("code", "", code));
      continue;
    }
    const link = url && !m[0].startsWith("!") && /^(https?:\/\/|mailto:)/i.test(url);
    const e = bold ? el("b") : struck ? el("s") : italic ? el("i") : tag ? el(tag as "u") : link ? el("a") : el("span");
    if (link) (e as HTMLAnchorElement).href = url;
    inline(e, bold || struck || italic || inside || label || "");
    into.append(e);
  }
  into.append(rest);
}

/* ---------- a cell ---------- */

/** A cell, into its box. `col`: none for a header, whose words are only words. */
export function drawCell(box: HTMLElement, c: Cell | undefined, col: Column | undefined, locale: string): void {
  const v = valueOf(c);
  if (isFormula(c) && c.kept) {
    box.classList.add("is-kept");
    box.title = "This formula can't be calculated here. The value is an older one.";
  }
  if (v == null) return;
  if (typeof v === "boolean") return box.append(tick(v));
  if (typeof v === "object" && "markdown" in v) {
    box.append(marked(v.markdown));
    // The keyboard goes to the grid, and from there to what the bar says of the cell, its links among that.
    for (const link of box.querySelectorAll("a")) link.tabIndex = -1;
    return;
  }
  const label = shownIn(c, col, locale);
  if (typeOf(col) === "dropdown") return box.append(...chips(optionsOf(col), picked(col, label)));
  if (typeof v === "object" && "error" in v) box.classList.add("is-bad");
  if (col && cellNumber(v) !== null) box.classList.add("is-end");
  const people = [v].flat().filter(isPerson);
  if (people.length) box.append(...people.map((p) => chip(p.name, "#e7eff1")));
  else box.append(typeof v === "string" ? linked(label) : label);
  for (const link of box.querySelectorAll("a")) link.tabIndex = -1;
  if (label.length > 24) box.title = label;
}
/** All of what a cell holds, for the bar above the grid. A formula is said by main.ts, as its cells go by address there. */
export function drawWhole(box: HTMLElement, c: Cell | undefined, col: Column | undefined, locale: string): void {
  const v = valueOf(c);
  if (v && typeof v === "object" && "markdown" in v) box.replaceChildren(marked(v.markdown));
  else box.replaceChildren(linked(shownIn(c, col, locale)));
}
