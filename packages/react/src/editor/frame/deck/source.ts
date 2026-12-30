// A slide's file, and one place of it changed: an editor leaves what it didn't change as it was written, byte for byte. The
// browser says what a file holds, and this finds where in the text that is. Where the two don't agree, as with a tag that's
// left open, the slide is written anew.

type Tag = { name: string; from: number; to: number; ends: boolean };
export type Range = [from: number, to: number];

// What the browser reads as text, tags and all.
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes"]);
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

export function* tagsIn(html: string): Generator<Tag> {
  const starts = /<(\/?)([a-z][^\s/>]*)/iy;
  let kept = 0; // templates it's in: what's in one isn't in the slide
  for (let at = html.indexOf("<"); at >= 0; at = html.indexOf("<", at)) {
    if (html.startsWith("<!--", at)) {
      const end = html.indexOf("-->", at + 4);
      if (end < 0) return;
      at = end + 3;
      continue;
    }
    starts.lastIndex = at;
    const open = starts.exec(html);
    if (!open) {
      // To the browser "<?php … >" and "<!doctype>" are comments too.
      const end = /[!?/]/.test(html[at + 1] ?? "") ? html.indexOf(">", at) : at;
      if (end < 0) return;
      at = end + 1;
      continue;
    }
    const [name, ends] = [open[2].toLowerCase(), !!open[1]];
    // Its end, past a > in quotes.
    let [to, quote] = [at + open[0].length, ""];
    for (; to < html.length && (quote || html[to] !== ">"); to++)
      if (quote ? html[to] === quote : html[to] === '"' || html[to] === "'") quote = quote ? "" : html[to];
    to++;
    if (name === "template" && ends && kept) kept--;
    if (!kept) yield { name, from: at, to, ends };
    if (name === "template" && !ends) kept++;
    at = to;
    if (ends || !RAW.has(name)) continue;
    const close = new RegExp(`</${name}`, "gi");
    close.lastIndex = to;
    const end = close.exec(html);
    if (!end) return;
    at = end.index;
  }
}

// Its <section>, in a document where nothing loads and no script runs.
export function sectionOf(html: string): HTMLElement | null {
  const t = document.createElement("template");
  t.innerHTML = html;
  const all = [...t.content.childNodes].filter((n) => n.nodeType !== 8 && (n.nodeType !== 3 || n.textContent!.trim()));
  const [section] = all;
  return all.length === 1 && section instanceof HTMLElement && section.localName === "section" ? section : null;
}

// Where an element of the slide is in its text: its start tag, what's in it, and where its end tag ends. One that's left
// open ends before some tag or other: `may` has the first of those.
export interface Place {
  tag: Range;
  inner: Range;
  to: number;
  may?: number[];
}
const OPEN = 60; // tags to look at
export function placeOf(html: string, section: Element, el: Element): Place | null {
  const name = el.localName.toLowerCase();
  const like = [section, ...section.querySelectorAll("*")].filter((x) => x.localName.toLowerCase() === name);
  let before = like.indexOf(el);
  let tag: Tag | null = null;
  let deep = 0;
  const may: number[] = [];
  const open = (): Place | null =>
    tag && { tag: [tag.from, tag.to], inner: [tag.to, may[0] ?? html.length], to: may[0] ?? html.length, may };
  for (const t of tagsIn(html)) {
    if (tag && may.length < OPEN) may.push(t.from);
    if (t.name !== name) continue;
    if (!tag) {
      if (t.ends || before--) continue;
      tag = t;
      if (VOID.has(name)) return { tag: [t.from, t.to], inner: [t.to, t.to], to: t.to };
    } else if (!t.ends) deep++;
    else if (deep) deep--;
    else return { tag: [tag.from, tag.to], inner: [tag.to, t.from], to: t.to, may };
  }
  return open();
}
// `section`, whose text was `html`, as `change` leaves it. `at` says where in the text that is, and what's there then: the
// first that makes the same slide.
export function written(html: string, section: HTMLElement, at: Iterable<[Range, string]>, change: () => void): string {
  change();
  section.normalize();
  for (const [[from, to], words] of at) {
    const text = html.slice(0, from) + words + html.slice(to);
    if (sectionOf(text)?.isEqualNode(section)) return text;
  }
  // With the comments round it.
  const tags = [...tagsIn(html)].filter((t) => t.name === "section");
  const round = (s: string) => (s.replace(/<!--[\s\S]*?-->/g, "").trim() ? "" : s);
  const end = tags.at(-1);
  return `${round(html.slice(0, tags[0]?.from))}${section.outerHTML}${round(html.slice(end?.ends ? end.to : html.length)) || "\n"}`;
}
const asText = (words: string) => words.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/* ---------- the words of an element ---------- */

// A tag, a comment or one letter of a text, and what the browser reads it as: a tag by its name, "&rsquo;" as the ’ it is.
interface Bit {
  text: string;
  is: string;
  from: number;
  to: number;
}
const BITS =
  /<!--[\s\S]*?-->|<\/?[a-z][^\s/>]*(?:"[^"]*"|'[^']*'|[^"'>])*>|&(?:#x[\da-f]+|#\d+|[a-z][\da-z]*);?|\r\n?|[\s\S]/giu;
const letter = document.createElement("textarea");
const read = new Map<string, string>();
function reads(sign: string): string {
  if (!read.has(sign)) read.set(sign, ((letter.innerHTML = sign), letter.value));
  return read.get(sign)!;
}
const isTag = (b: Bit | undefined): boolean => !!b && b.is.length > 1 && b.is[0] === "<";
const bitsOf = (html: string): Bit[] =>
  [...html.matchAll(BITS)].map(({ 0: text, index: from }) => ({
    text,
    is: /^<[^!]./.test(text)
      ? /^<\/?[^\s/>]*/.exec(text)![0].toLowerCase()
      : /^&./.test(text)
        ? reads(text)
        : text[0] === "\r"
          ? "\n"
          : text,
    from,
    to: from + text.length,
  }));
// A tag as the browser writes it, whatever the order of what it says.
const sorted = (tag: string): string => (tag.match(/[^\s"=<>]+(?:="[^"]*")?/g) ?? []).sort().join(" ");
const alike = (was: Bit, now: Bit): boolean =>
  was.text === now.text ||
  // A space that the browser keeps from closing up while its line is typed in.
  (was.text === " " && now.text === "&nbsp;") ||
  (isTag(was) && was.is === now.is && sorted(was.text) === sorted(now.text));

const LINES =
  /^<\/?(address|article|aside|blockquote|br|d[dlt]|div|fig\w+|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|t[dhr]|table|tbody|tfoot|thead|ul)$/;
const isSpace = (b: Bit): boolean => /^[ \t\n]$/.test(b.text);
// Whether a line starts or ends there, going on by `step`: a space or a line break beside it in the text isn't one on the
// slide.
function isEdge(bits: readonly Bit[], i: number, step: 1 | -1): boolean {
  while (bits[i] && (isSpace(bits[i]) || bits[i].is.startsWith("<!"))) i += step;
  return !bits[i] || LINES.test(bits[i].is);
}

// What an element says, now that somebody typed in it, and the one place of it that's other than it `was`. Both are as the
// browser writes them. The spaces that it kept from closing up are spaces, but for one between two words. `flows`: line
// breaks in its text are spaces.
function changedIn(
  was: string,
  now: string,
  flows: boolean,
): { inner: string; from: number; to: number; words: string; bits: Bit[] } {
  const [a, b] = [bitsOf(was), bitsOf(now)];
  let from = 0;
  while (from < a.length && from < b.length && alike(a[from], b[from])) from++;
  let end = 0;
  while (end < a.length - from && end < b.length - from && alike(a[a.length - 1 - end], b[b.length - 1 - end])) end++;
  let to = a.length - end;
  const typed = b.slice(from, b.length - end);
  // A line break that's only there in the text, at the start or the end of a line: the browser takes it out when somebody
  // types beside it.
  const pre = a.slice(0, from).reduce((n, { is }) => n + (is === "<pre" ? 1 : is === "</pre" ? -1 : 0), 0);
  if (flows && !pre) {
    let [first, last] = [from, to];
    if (isEdge(a, to, 1)) while (last > from && isSpace(a[last - 1])) last--;
    if (a.slice(last, to).some(({ text }) => text === "\n")) to = last;
    if (isEdge(a, from - 1, -1)) while (first < to && isSpace(a[first])) first++;
    if (a.slice(from, first).some(({ text }) => text === "\n")) from = first;
  }
  const [head, tail] = [was.slice(0, a[from]?.from), to < a.length ? was.slice(a[to].from) : ""];
  const words = typed
    .map(({ text }, i) => {
      if (text !== "&nbsp;") return text;
      const [before, after] = [typed[i - 1] ?? a[from - 1], typed[i + 1] ?? a[to]];
      return /^[^\s<&]$/u.test(before?.text ?? "") && /^[^\s<&]$/u.test(after?.text ?? "") ? text : " ";
    })
    .join("");
  return { inner: head + words + tail, from, to, words, bits: a };
}
// Where each bit of what the browser writes for an element, `was`, is in the text it was read from. An end tag that the text
// leaves out is nowhere, between two others. Null when they don't go together.
function matched(html: string, was: readonly Bit[], name: string): Range[] | null {
  const text = bitsOf(html);
  const out: Range[] = [];
  // The first line of these may be the next one.
  let i = /^(pre|textarea|listing)$/.test(name) && text[0]?.is === "\n" && was[0]?.is !== "\n" ? 1 : 0;
  for (const bit of was) {
    // One that does nothing, which the browser doesn't write.
    while (isTag(text[i]) && !isTag(bit)) i++;
    const there = text[i]?.is === bit.is;
    if (!there && !isTag(bit)) return null;
    const at = text[there ? i : i - 1]?.to ?? 0;
    out.push([there ? text[i++].from : at, at]);
  }
  return out;
}
// `now`: what's in it, as the browser writes it. Only what's other than before is written.
export function withInner(html: string, section: HTMLElement, el: Element, now: string, flows = true): string {
  const place = placeOf(html, section, el);
  const { inner, from, to, words, bits } = changedIn(el.innerHTML, now, flows);
  const at: [Range, string][] = [];
  const ends = place ? [place.inner[1], ...(place.may ?? [])] : [];
  const start = place?.inner[0] ?? 0;
  for (const end of ends) {
    const text = html.slice(start, end);
    const where = matched(text, bits, el.localName);
    if (!where) continue;
    const [first, last] = [where[from]?.[0] ?? text.length, where[to - 1]?.[1] ?? 0];
    if (to > from) at.push([[start + first, start + last], words]);
    else for (const i of new Set([last, first])) at.push([[start + i, start + i], words]);
    break;
  }
  for (const end of ends) at.push([[start, end], inner]);
  return written(html, section, at, () => (el.innerHTML = inner));
}
export function withId(html: string, id: string): string | null {
  const section = sectionOf(html);
  if (!section) return null;
  const place = placeOf(html, section, section);
  const tag = place && html.slice(...place.tag).replace(/(\sid\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+)/i, `$1"${id}"`);
  return written(html, section, place ? [[place.tag, tag!]] : [], () => (section.id = id));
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
  const at: [Range, string] = place && !said ? [[from!, place.to], ""] : [place?.inner ?? [0, 0], asText(said)];
  return written(html, section, place ? [at] : [], () => {
    for (const x of more) x.remove();
    if (said) return void (aside.textContent = said);
    const before = aside.previousSibling;
    if (before instanceof Text) before.data = before.data.replace(/\n[ \t]*$/, "");
    aside.remove();
  });
}
