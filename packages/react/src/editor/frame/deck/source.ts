// A slide's file, and one place of it changed: an editor leaves what it didn't change as it was written, byte for byte. The
// browser says what a file holds, and this finds where in the text that is. Where the two don't agree, as with a tag that's
// left open, the slide is written anew.

type Tag = { name: string; from: number; to: number; ends: boolean };
type Range = [from: number, to: number];

// What the browser reads as text, tags and all.
const RAW = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes"]);
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

function* tagsIn(html: string): Generator<Tag> {
  const starts = /<(\/?)([a-z][^\s/>]*)/iy;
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
      at++;
      continue;
    }
    const [name, ends] = [open[2].toLowerCase(), !!open[1]];
    // Its end, past a > in quotes.
    let [to, quote] = [at + open[0].length, ""];
    for (; to < html.length && (quote || html[to] !== ">"); to++)
      if (quote ? html[to] === quote : html[to] === '"' || html[to] === "'") quote = quote ? "" : html[to];
    to++;
    yield { name, from: at, to, ends };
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
interface Place {
  tag: Range;
  inner: Range;
  to: number;
  may?: number[];
}
const OPEN = 60; // tags to look at
function placeOf(html: string, section: Element, el: Element): Place | null {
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
function written(html: string, section: HTMLElement, at: Iterable<[Range, string]>, change: () => void): string {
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

export function withInner(html: string, section: HTMLElement, el: Element, inner: string): string {
  const place = placeOf(html, section, el);
  const from = place?.inner[0] ?? 0;
  const ends = place ? [place.inner[1], ...(place.may ?? [])] : [];
  return written(
    html,
    section,
    ends.map((to) => [[from, to], inner]),
    () => (el.innerHTML = inner),
  );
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
