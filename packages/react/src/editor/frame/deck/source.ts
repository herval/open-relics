// A slide's file: its <section>, what its speaker says, and either of them changed with the rest left as it was written.

import { asCalled, renamed } from "../../html/marks.js";
import {
  asText,
  placeOf as place,
  tagsIn,
  withAttr as attr,
  withInner as inner,
  written as change,
  type Place,
  type Reads,
} from "../../html/source.js";

/** Its <section>, in a document where nothing loads and no script runs. */
export function sectionOf(html: string): HTMLElement | null {
  const t = document.createElement("template");
  t.innerHTML = html;
  const all = [...renamed(t.content).childNodes].filter((n) => n.nodeType !== 8 && (n.nodeType !== 3 || n.textContent!.trim()));
  const [section] = all;
  return all.length === 1 && section instanceof HTMLElement && section.localName === "section" ? section : null;
}

/** Where a change can't be made in its text, it's written anew, with the comments round it. */
export const SLIDE: Reads = {
  read: sectionOf,
  text: asCalled,
  anew(html, section) {
    const tags = [...tagsIn(html)].filter((t) => t.name === "section");
    const round = (s: string) => (s.replace(/<!--[\s\S]*?-->/g, "").trim() ? "" : s);
    const end = tags.at(-1);
    return `${round(html.slice(0, tags[0]?.from))}${asCalled(section.outerHTML)}${round(html.slice(end?.ends ? end.to : html.length)) || "\n"}`;
  },
};
type At = Parameters<typeof change>[2];
export const placeOf = (html: string, section: Element, el: Element): Place | null => place(html, section, el, SLIDE);
export const written = (html: string, section: HTMLElement, at: At, now: () => void): string => change(html, section, at, now, SLIDE)!;
export const withInner = (html: string, section: HTMLElement, el: Element, now: string, flows?: boolean): string =>
  inner(html, section, el, now, SLIDE, flows)!;
export function withId(html: string, id: string): string | null {
  const section = sectionOf(html);
  if (!section) return null;
  const place = placeOf(html, section, section);
  const tag = place && html.slice(...place.tag).replace(/(\sid\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i, `$1"${id}"`);
  return written(html, section, place ? [[place.tag, tag!]] : [], () => (section.id = id));
}

/** Out of the show, or in it again (`isHidden` says which). */
export function withHidden(html: string, on: boolean): string | null {
  const section = sectionOf(html);
  return section && attr(html, section, section, "hidden", on ? "" : null, SLIDE);
}

/* ---------- what the speaker says ---------- */

const asides = (section: Element) =>
  [...section.querySelectorAll("aside")].filter((a) => !a.parentElement!.closest("aside,x-embed"));
export const notesOf = (section: Element): string =>
  asides(section)
    .map((a) => {
      const copy = a.cloneNode(true) as Element;
      if (!copy.querySelector("p, li, br, div")) return copy.textContent!.trim();
      // A line for each, whatever the lines of the file are.
      for (const text of textIn(copy)) text.data = text.data.replace(/\s+/g, " ");
      for (const x of copy.querySelectorAll("br, p, li, div")) x.after("\n");
      return copy.textContent!.replace(/ *\n */g, "\n").trim();
    })
    .join("\n");
function textIn(el: Element): Text[] {
  const out: Text[] = [];
  const all = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (all.nextNode()) out.push(all.currentNode as Text);
  return out;
}
export function withNotes(html: string, notes: string): string {
  const section = sectionOf(html);
  if (!section) return html;
  const said = notes.trim();
  const [aside, ...more] = asides(section);
  if (!aside) {
    if (!said) return html;
    const end = placeOf(html, section, section)?.inner[1];
    const line = `<aside>${asText(said)}</aside>\n`;
    return written(html, section, end == null ? [] : [[[end, end], line]], () => {
      section.insertAdjacentHTML("beforeend", line);
    });
  }
  const place = more.length ? null : placeOf(html, section, aside);
  // The line it's alone on goes with it.
  const from = place && html.slice(0, place.tag[0]).replace(/\n[ \t]*$/, "").length;
  const at: [[number, number], string] = place && !said ? [[from!, place.to], ""] : [place?.inner ?? [0, 0], asText(said)];
  return written(html, section, place ? [at] : [], () => {
    for (const x of more) x.remove();
    if (said) return void (aside.textContent = said);
    const before = aside.previousSibling;
    if (before instanceof Text) before.data = before.data.replace(/\n[ \t]*$/, "");
    aside.remove();
  });
}
