// A part of a slide changed in the slide's file: what its tag says, its looks, and where it is among the others. The rest of
// the file stays as it's written (source.ts). Each of these takes the file, its <section> and an element of that, and changes
// those two as well, so that they can go one after another.

import { asCalled, CALLED_AS, renamed as called } from "../../html/marks.js";
import { tagsIn, type Place, type Range } from "../../html/source.js";
import { placeOf, written } from "./source.js";

/* ---------- what a tag says ---------- */

// Something that it says, with the space before it. What it says may be in quotes, or not, or there's only the name.
const SAYS = /[\t\n\f\r /]+([^\s"'<>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>]*))?/y;
// Each of them, by its name, where it says something.
const SAID = /(?<=[\t\n\f\r /])([^\s"'<>/=]+)(\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))/g;
const SIGNS: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const quoted = (value: string, by = '"'): string =>
  `${by}${value.replace(by === '"' ? /[&<>"]/g : /[&<>']/g, (sign) => SIGNS[sign])}${by}`;
/** A start tag that says `value` by a name, or (null) nothing by it. */
export function tagWith(tag: string, name: string, value: string | null): string {
  SAYS.lastIndex = /^<[^\s/>]+/.exec(tag)![0].length;
  let [end, isOpen] = [SAYS.lastIndex, false];
  for (let said = SAYS.exec(tag); said; said = SAYS.exec(tag)) {
    const from = end;
    [end, isOpen] = [SAYS.lastIndex, said[2] === ""];
    if (said[1].toLowerCase() !== name) continue;
    // Only the first counts, where there's more than one: they all go.
    if (value === null) return tagWith(tag.slice(0, from) + tag.slice(end), name, null);
    const by = said[2]?.[0] === "'" && !value.includes("'") ? "'" : '"';
    const upTo = said[0].slice(0, said[0].length - (said[2]?.length ?? 0));
    return `${tag.slice(0, from)}${upTo}${said[2] === undefined ? "=" : ""}${quoted(value, by)}${tag.slice(end)}`;
  }
  // What comes after "alt=" would be what that says.
  return value === null ? tag : `${tag.slice(0, end)}${isOpen ? '""' : ""} ${name}=${quoted(value)}${tag.slice(end)}`;
}
// Or only the name.
const tagNamed = (tag: string, name: string): string => tagWith(tag, name, "").replace(` ${name}=""`, ` ${name}`);
type Says = Readonly<Record<string, string | null>>;
export function withAttrs(html: string, section: HTMLElement, el: Element, to: Says): string {
  const place = placeOf(html, section, el);
  const all = Object.entries(to);
  const tag = place && all.reduce((tag, [name, value]) => tagWith(tag, name, value), html.slice(...place.tag));
  return written(html, section, place ? [[place.tag, tag!]] : [], () => {
    for (const [name, value] of all)
      if (value === null) el.removeAttribute(name);
      else el.setAttribute(name, value);
  });
}

/* ---------- its looks ---------- */

/** By name, as css has them. Null: nothing by that name. */
export type Style = Record<string, string | null>;
// "a: b; c: url(;)" says two things.
function sayings(style: string): string[] {
  const out: string[] = [];
  let [from, quote, deep] = [0, "", 0];
  for (let i = 0; i < style.length; i++) {
    const c = style[i];
    if (c === "\\") i++;
    else if (quote) quote = c === quote ? "" : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(") deep++;
    else if (c === ")") deep = Math.max(0, deep - 1);
    else if (c === ";" && !deep) {
      out.push(style.slice(from, i));
      from = i + 1;
    }
  }
  return [...out, style.slice(from)];
}
const named = (saying: string): string => /^\s*([\w-]+)\s*:/.exec(saying)?.[1].toLowerCase() ?? "";
/** A style that says these, after what else it says. Null: it says nothing. */
export function styleWith(style: string, to: Style): string | null {
  const had = sayings(style);
  const kept = had.filter((saying) => saying.trim() && !Object.hasOwn(to, named(saying)));
  // The first one has no gap before it, unless it had one.
  if (kept.length && kept[0] !== had[0]) kept[0] = kept[0].trimStart();
  const gap = !style.trim() || /:\s/.test(style) ? " " : "";
  const more = Object.entries(to).flatMap(([name, value]) => (value === null ? [] : [`${name}:${gap}${value}`]));
  const [first, ...rest] = more;
  const all = [...kept, ...(first ? [`${kept.length ? gap : ""}${first}`, ...rest.map((x) => gap + x)] : [])];
  if (!all.length) return null;
  return all.join(";") + (had.length > 1 && !had.at(-1)!.trim() ? ";" : "");
}
export const withStyle = (html: string, section: HTMLElement, el: Element, to: Style): string =>
  withAttrs(html, section, el, { style: styleWith(el.getAttribute("style") ?? "", to) });

/** Its style for as long as it's laid out another way. The one that it had goes by another name meanwhile, as it's written. */
export const WAS = "data-or-was";
const renamed = (tag: string, from: string, to: string): string => {
  SAYS.lastIndex = /^<[^\s/>]+/.exec(tag)![0].length;
  for (let said = SAYS.exec(tag); said; said = SAYS.exec(tag)) {
    if (said[1].toLowerCase() !== from) continue;
    const at = said.index + said[0].indexOf(said[1]);
    return tag.slice(0, at) + to + tag.slice(at + said[1].length);
  }
  return tag;
};
export function setAside(html: string, section: HTMLElement, el: Element, style: string | null): string {
  const place = placeOf(html, section, el);
  const was = el.getAttribute("style");
  const tag = place && html.slice(...place.tag);
  const kept = tag && (was === null ? tagNamed(tag, WAS) : renamed(tag, "style", WAS));
  return written(html, section, place ? [[place.tag, tagWith(kept!, "style", style)]] : [], () => {
    el.setAttribute(WAS, was ?? "");
    if (style === null) el.removeAttribute("style");
    else el.setAttribute("style", style);
  });
}
export function takenBack(html: string, section: HTMLElement, el: Element): string {
  const place = placeOf(html, section, el);
  const was = el.getAttribute(WAS);
  const tag = place && tagWith(html.slice(...place.tag), "style", null);
  // It had none, where there's only the name.
  const had = !!was || !!tag?.includes(`${WAS}=`);
  const back = tag && (had ? renamed(tag, WAS, "style") : tagWith(tag, WAS, null));
  return written(html, section, place ? [[place.tag, back!]] : [], () => {
    el.removeAttribute(WAS);
    if (had) el.setAttribute("style", was!);
    else el.removeAttribute("style");
  });
}

/* ---------- where it is ---------- */

// The line break before something, and how far in it is.
const LINE = /\n[ \t]*$/;
const lineIn = (html: string, from: number): number => html.slice(0, from).replace(/\r?\n[ \t]*$/, "").length;
const lineOf = (el: Element): string =>
  (el.previousSibling instanceof Text && LINE.exec(el.previousSibling.data)?.[0]) || "";
function unlined(el: Element): void {
  const { previousSibling: before } = el;
  if (before instanceof Text) before.data = before.data.replace(LINE, "");
}
/** It has its line to itself, which goes where it goes. */
const isAlone = (el: Element): boolean => {
  const { nextSibling: after } = el;
  return !!lineOf(el) && (!after || (after instanceof Text && /^[ \t]*(\n|$)/.test(after.data)));
};
const nodesIn = (html: string): ChildNode[] => {
  const t = document.createElement("template");
  t.innerHTML = html;
  return [...called(t.content).childNodes];
};
type At = Iterable<[Range, string]>;
// An element's text, from its start tag to where it ends: after its end tag, or before some other one if it's left open.
const endsOf = (place: Place): number[] => [place.to, ...(place.may ?? [])];
/** `at` gives what's to be written for an element, for each place where it may end. */
function* each(place: Place | null, at: (from: number, to: number) => [Range, string]): At {
  if (place) for (const to of endsOf(place)) if (to >= place.inner[0]) yield at(place.tag[0], to);
}
/** The same for two of them, the first of which ends before the other one starts. */
function* both(
  [one, other]: (Place | null)[],
  at: (from: number, to: number, next: number, end: number) => [Range, string],
): At {
  if (one && other)
    for (const to of new Set(endsOf(one)))
      if (to >= one.inner[0] && to <= other.tag[0]) yield* each(other, (next, end) => at(one.tag[0], to, next, end));
}
/** An element as it's written. */
export function markupOf(html: string, section: HTMLElement, el: Element): string {
  for (const [[from, to]] of each(placeOf(html, section, el), (from, to) => [[from, to], ""])) {
    const text = html.slice(from, to);
    const [made, ...more] = nodesIn(text);
    if (made?.isEqualNode(el) && !more.some((n) => n.textContent!.trim() || n instanceof Element))
      return text.trimEnd();
  }
  return asCalled(el.outerHTML);
}

/** `made` in the place of an element. */
export const instead = (html: string, section: HTMLElement, el: Element, made: string): string =>
  written(
    html,
    section,
    each(placeOf(html, section, el), (from, to) => [[from, to], made]),
    () => el.replaceWith(...nodesIn(made)),
  );
export function without(html: string, section: HTMLElement, el: Element): string {
  const alone = isAlone(el);
  const at = each(placeOf(html, section, el), (from, to) => [[alone ? lineIn(html, from) : from, to], ""]);
  return written(html, section, at, () => {
    if (alone) unlined(el);
    el.remove();
  });
}
// What names others by their ids: by one, by some of them, or within what it says.
const NAMES = /^(id|for|headers|aria-(labelledby|describedby|details|controls|owns|flowto|activedescendant))$/;
const IN_URL = /(url\(\s*(?:["']|&(?:quot|apos|#0*3[49]);)?#)([^\s"'()&]+)/gi;
/**
 * Some of a slide's file as something new in that slide. An id is one element's: where that's taken it has another one, and
 * so does all that names it, as a drawing names its colors.
 */
export function anew(html: string, section: Element): string {
  const idsIn = (box: ParentNode) =>
    ["id", `${CALLED_AS}id`].flatMap((by) => [...box.querySelectorAll(`[${by}]`)].map((el) => el.getAttribute(by)!));
  const taken = new Set([section.id, ...idsIn(section)]);
  const t = document.createElement("template");
  t.innerHTML = html;
  const all = idsIn(called(t.content));
  const others = new Map<string, string>();
  for (const id of all) {
    if (!id || !taken.has(id) || others.has(id)) continue;
    let n = 2;
    const other = () => `${id.replace(/-\d+$/, "")}-${n}`;
    while (taken.has(other()) || all.includes(other())) n++;
    others.set(id, other());
    taken.add(other());
  }
  if (!others.size) return html;
  const now = (id: string) => others.get(id) ?? id;
  const inUrls = (says: string) => says.replace(IN_URL, (_, start: string, id: string) => start + now(id));
  let out = html;
  for (const { name, from, to, ends } of [...tagsIn(html)].reverse()) {
    if (ends) continue;
    // Its rules, up to where it ends.
    if (name === "style") {
      const end = out.toLowerCase().indexOf("</style", to);
      const rules = out.slice(to, end < 0 ? undefined : end);
      const named = rules.replace(/[^{}]+(?=\{)/g, (what) => what.replace(/#([\w-]+)/g, (_, id) => `#${now(id)}`));
      out = out.slice(0, to) + inUrls(named) + (end < 0 ? "" : out.slice(end));
    }
    const tag = html.slice(from, to).replace(SAID, (all, says: string, value: string) => {
      const what = says.toLowerCase();
      if (NAMES.test(what)) return says + value.replace(/[^\s"'=]+/g, now);
      if (/^(xlink:)?href$/.test(what)) return says + value.replace(/(?<=^[\s="']*#)[^\s"']+/, now);
      return inUrls(all);
    });
    out = out.slice(0, from) + tag + out.slice(to);
  }
  return out;
}
/** With one more like it after it. */
export function twice(html: string, section: HTMLElement, el: Element): string {
  const line = isAlone(el) ? lineOf(el) : "";
  const made = anew(markupOf(html, section, el), section);
  const at = each(placeOf(html, section, el), (from, to) => [
    [to, to],
    (line && html.slice(lineIn(html, from), from)) + made,
  ]);
  return written(html, section, at, () => el.after(line, ...nodesIn(made)));
}
/** Each in the other's place: `a` comes first, and they're in the same box. */
export function traded(html: string, section: HTMLElement, a: Element, b: Element): string {
  const at = both(
    [a, b].map((el) => placeOf(html, section, el)),
    (from, to, next, end) => [[from, end], html.slice(next, end) + html.slice(to, next) + html.slice(from, to)],
  );
  return written(html, section, at, () => {
    const hole = document.createComment("");
    a.replaceWith(hole);
    b.replaceWith(a);
    hole.replaceWith(b);
  });
}
/** `made` put in after an element, or first of all in `box`. */
export function withMore(
  html: string,
  section: HTMLElement,
  made: string,
  after: Element | null,
  box: Element = section,
): string {
  const place = placeOf(html, section, after ?? box);
  // On a line of its own, but not among others that have none: it's gone with its line, and nothing else, once it's taken out.
  const next = after ? after.nextSibling : box.firstChild;
  const isLast = !next || (next instanceof Text && /^[ \t]*(\n|$)/.test(next.data));
  const line = isLast ? (after && lineOf(after)) || lineOf(box.firstElementChild ?? box) || "\n  " : "";
  const at: At = after
    ? each(place, (_, to) => [[to, to], line + made])
    : place
      ? [[[place.inner[0], place.inner[0]], line + made]]
      : [];
  return written(html, section, at, () => {
    if (after) after.after(line, ...nodesIn(made));
    else box.prepend(line, ...nodesIn(made));
  });
}
/** Those from `first` to `last`, which are in one box, in a box of their own: `open` is its start tag. */
export function boxed(html: string, section: HTMLElement, first: Element, last: Element, open: string): string {
  const line = lineOf(first);
  const [one, other] = [first, last].map((el) => placeOf(html, section, el));
  const at = each(one && other, (_, to) => {
    const from = line ? lineIn(html, one!.tag[0]) : one!.tag[0];
    const gap = html.slice(from, one!.tag[0]);
    return [[from, to], `${gap}${open}${html.slice(from, to)}${gap}</div>`];
  });
  return written(html, section, at, () => {
    unlined(first);
    const [box] = nodesIn(`${open}</div>`) as Element[];
    const { parentNode: around } = first;
    const all: ChildNode[] = [];
    for (let on: ChildNode | null = first; on; on = on === last ? null : on.nextSibling) all.push(on);
    around!.insertBefore(box, first);
    box.before(line);
    box.append(line, ...all, line);
  });
}
/** Without the box: what's in it is there in its place. */
export function unboxed(html: string, section: HTMLElement, box: Element): string {
  const place = placeOf(html, section, box);
  const at: [Range, string][] = [];
  if (place) {
    const [from, to] = [lineIn(html, place.tag[0]), lineIn(html, place.inner[1])];
    at.push([[from, place.to], html.slice(place.inner[0], Math.max(place.inner[0], to))]);
  }
  return written(html, section, at, () => {
    unlined(box);
    const { lastChild: last } = box;
    if (last instanceof Text) last.data = last.data.replace(LINE, "");
    box.replaceWith(...box.childNodes);
  });
}
