// What's done with an element of a page, where that isn't typing in it, and what its files may be called.

import { mediaType } from "../../decode.js";
import { resolvePath } from "../../paths.js";
import { ROWS } from "../form.js";
import { asCalled, renamed } from "../html/marks.js";
import { asText, followed, placed, swapped, tagsIn, twice, withAttr, withInner, without, type Reads } from "../html/source.js";
import type { Ways } from "../live.js";
import { only } from "./lines.js";

// Under a strict policy, a browser reports each handler that's read to the app, as if it were one of its own. By another name
// it's none.
const AS = "data-or-on-";
function quiet(html: string): string {
  if (!/on[a-z]{1,40}\s{0,40}=/i.test(html)) return html;
  let [out, at] = ["", 0];
  for (const { from, to, ends } of tagsIn(html)) {
    if (ends) continue;
    const tag = html.slice(from, to).replace(/"[^"]*"|'[^']*'|(?<=[\s"'/])on(?=[a-z]+[\s=/>])/gi, (part) => (/^on$/i.test(part) ? AS : part));
    out += html.slice(at, from) + tag;
    at = to;
  }
  return out + html.slice(at);
}
/** A page's file, as a browser has it. Where a change can't be made in its text, there's none. */
export const PAGE: Reads = {
  read: (html) => renamed(new DOMParser().parseFromString(quiet(html), "text/html")).documentElement,
  text: (html) => asCalled(html.replaceAll(AS, "on")),
};
export const isPage = (path: string): boolean => /\.html?$/i.test(path);

/**
 * What of a page its scripts put there: all of its words, where it has next to none by itself, or some of it, where there's
 * a place in it by a name, or for a dashboard's drawing, and nothing in that.
 */
export function drawnIn(html: string): "all" | "some" | undefined {
  const root = PAGE.read(html)!;
  if (!root.querySelector("script")) return undefined;
  for (const el of root.querySelectorAll("head,script,style,template,noscript,dialog,[hidden]")) el.remove();
  const says = (el: Element) => el.textContent!.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  const own = root.querySelector("img,svg") || [...root.querySelectorAll("h1,h2,h3")].some(says);
  if (!own && says(root) < 20) return "all";
  const places = root.querySelectorAll("canvas,:is(div,section,ul,ol,tbody,svg,p,span,output):is([id],[data-draw])");
  return [...places].some((el) => !el.childElementCount && !el.textContent!.trim()) ? "some" : undefined;
}

/* ---------- an element ---------- */

const ROOT = /^(html|head|body)$/;
/** What that's in, where it's more than it. A table's body may be nowhere in the file. */
export function around(el: Element): Element | null {
  let at = el.parentElement;
  while (at && !ROOT.test(at.localName) && (at.localName === "tbody" || (at.childElementCount === 1 && !at.closest("tr")))) at = at.parentElement;
  return at && !ROOT.test(at.localName) ? at : null;
}
const SHOWS = "img,svg,picture,video,audio,canvas,iframe,object,embed,input,select,textarea,button,hr,script,style,template";
/** Something else may go by it: a script, or a link to there. A cell keeps its row whole. */
const keeps = (el: Element): boolean => /^(td|th)$/.test(el.localName) || [...el.attributes].some(({ name }) => /^(id$|name$|data-)/.test(name));
/** It, or what it's all there is of: a button without its words is a button that says nothing. */
function whole(el: Element): Element {
  let top = el;
  for (let up = el.parentElement; up && !ROOT.test(up.localName) && !keeps(up) && only(top, up); up = up.parentElement) top = up;
  return top;
}

/** One by what it is and where, in the file as it was then: others may have changed that by the time something's done with it. */
export interface Place {
  readonly at: readonly number[];
  readonly is: string;
  readonly of: string;
}
export const beside = (place: Place, by: number): Place => ({ ...place, at: [...place.at.slice(0, -1), place.at.at(-1)! + by] });
const known = new WeakMap<Place, { html: string; now: Place | null }>();
/** Where it is in the file as it is now. Null: it's gone, or nothing says which one it is. */
export function follow(place: Place, html: string): Place | null {
  if (place.of === html) return place;
  const last = known.get(place);
  if (last?.html === html) return last.now;
  // On from where it was last: a little changed since, where much did from the first.
  const { at, of, is } = last?.now ?? place;
  const [was, now] = [PAGE.read(of), PAGE.read(html)];
  const to = was && now && followed(was, at, now);
  const there = to && { is, at: to, of: html };
  known.set(place, { html, now: there });
  return there;
}
type Change = (html: string, root: Element, el: Element) => string | null;
/** The file with some changes, one after another. Null: it can't be changed there. */
function changed({ at, is, of }: Place, ...changes: Change[]): string | null {
  let now: string | null = of;
  for (const change of changes) {
    const root: Element | null = PAGE.read(now);
    const el = root && placed(root, at);
    now = root && el?.localName === is ? change(now, root, el) : null;
    if (now === null) return null;
  }
  return now;
}
const set =
  (name: string, value: string | null): Change =>
  (html, root, el) =>
    (value === null && !el.hasAttribute(name)) || el.getAttribute(name) === value ? html : withAttr(html, root, el, name, value, PAGE);

// Each is the file that a place is in, with that done.
export const removed = (place: Place): string | null => changed(place, (now, root, el) => without(now, root, whole(el), PAGE));
/** Without an element whose words were all taken out. */
export const emptied = (place: Place): string | null =>
  changed(place, (now, root, el) =>
    el.textContent!.trim() || el.querySelector(SHOWS) || keeps(el) ? now : without(now, root, whole(el), PAGE),
  );
export const copied = (place: Place): string | null => changed(place, (now, root, el) => twice(now, root, el, PAGE));
/** `by`: how many of those beside it it goes past, on or back. */
export function moved(place: Place, by: number): string | null {
  const step = Math.sign(by);
  let now: string | null = place.of;
  for (let i = 0; i !== by && now !== null; i += step)
    now = changed({ ...beside(place, i), of: now }, (now, root, el) => {
      const first = step > 0 ? el : el.previousElementSibling;
      return first && swapped(now, root, first, PAGE);
    });
  return now;
}
/**
 * How that's undone, and done again, once others changed the file: it goes back past those that it went past, as far as
 * they're there.
 */
export function movedBack(path: string, was: Place, by: number, now: string): Ways {
  const step = Math.sign(by);
  const past = Array.from({ length: Math.abs(by) }, (_, i) => (i + 1) * step);
  // `others`: from the one that it was beside.
  const goes = (one: Place, others: readonly Place[], back: 1 | -1) => (html: string): string | null => {
    const at = follow(one, html);
    if (!at) return null;
    for (const other of others) {
      const to = follow(other, html);
      if (!to || String(to.at.slice(0, -1)) !== String(at.at.slice(0, -1))) continue;
      const by = to.at.at(-1)! - at.at.at(-1)!;
      return Math.sign(by) === step * back ? moved(at, by) : html;
    }
    return html;
  };
  const after = past.map((n) => ({ ...beside(was, n - step), of: now }));
  return {
    path,
    back: goes({ ...beside(was, by), of: now }, after, -1),
    on: goes(was, past.map((n) => beside(was, n)).reverse(), 1),
  };
}
export const linked = (place: Place, to: string): string | null => changed(place, set("href", to));
export const described = (place: Place, says: string): string | null => changed(place, set("alt", says));
/** What a field of a form, or a button of the kind that's one, says by itself. */
export const saysBy = (el: Element): "value" | "placeholder" =>
  /^(submit|button|reset)$/i.test(el.getAttribute("type") ?? "") ? "value" : "placeholder";
export const hinted = (place: Place, says: string): string | null =>
  changed(place, (now, root, el) => set(saysBy(el), says)(now, root, el));
export const labeled = (place: Place, says: string): string | null =>
  changed(place, (now, root, el) => (el.childElementCount ? null : withInner(now, root, el, asText(says), PAGE)));
/** Another picture in one's place. Those that it had for other sizes of screen go with it. */
export function pictured(place: Place, src: string): string | null {
  const now = changed(place, set("src", src), set("srcset", null), set("sizes", null));
  if (now === null) return null;
  const root = PAGE.read(now)!;
  const [one] = [...(placed(root, place.at)?.closest("picture")?.querySelectorAll("source") ?? [])];
  if (!one) return now;
  const rest = without(now, root, one, PAGE);
  return rest === null ? null : pictured({ ...beside(place, -1), of: rest }, src);
}
/**
 * What an address is that somebody typed for a link: one of a site may be without its https, and one of the package's files
 * has none.
 */
export function address(typed: string, from: string, there: (path: string) => boolean): string | undefined {
  const said = typed.trim();
  if (/^(?:https?:\/\/|mailto:|tel:|#)\S*$/i.test(said)) return said;
  const to = resolvePath(said, from);
  if (to && there(to)) return said;
  if (/^[^\s@/]+@[^\s@/]+\.\w+$/.test(said)) return `mailto:${said}`;
  return /^[\w-]+(?:\.[\w-]+)+(?:[/?#:]\S*)?$/.test(said) ? `https://${said}` : undefined;
}
/** How one of the package's files is named in another. */
export const nameIn = (from: string, to: string): string => "../".repeat(from.split("/").length - 1) + to;

/* ---------- its files ---------- */

/** What's wrong with a name for a new file, by the format's rules for one. */
export function badName(path: string, files: Iterable<string>): string | undefined {
  const parts = path.split("/");
  if (!/^[\p{L}\p{N}_\-.~@+ /]+$/u.test(path) || parts.some((part) => !part.trim() || part.startsWith(".") || part === "node_modules"))
    return "Use letters, digits, spaces and _ - . ~ @ + in it, with / between folders.";
  if (parts.length > 8 || path.length > 200) return "That's too long: 8 folders and 200 letters at most.";
  if (path === ROWS || mediaType(path)) return "Only a file of text can be added here.";
  if (!/\.[\p{L}\p{N}]+$/u.test(path)) return "Say what it is by its ending: .html, .css, .js, .json.";
  const same = path.toLowerCase();
  for (const file of files) {
    if (file.toLowerCase() === same) return `There's ${file} already.`;
    if (file.toLowerCase().startsWith(`${same}/`) || same.startsWith(`${file.toLowerCase()}/`)) return `${file} is in the way of that name.`;
  }
  return undefined;
}
const BLANK = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>New page</title>
</head>
<body>
<h1>New page</h1>
<p>Text</p>
</body>
</html>
`;
export const blank = (path: string): string => (isPage(path) ? BLANK : /\.json$/i.test(path) ? "{}\n" : "");
