// Slides in their frame: they're down the side, and the one you're at is beside them with what its speaker says. Whoever may
// change them changes words where they are (edit.ts), puts what's on a slide where it goes (hands.ts, pictures.ts) or has a
// layout do it (chooser.ts), and adds, copies, moves, hides and takes out slides (store.ts). It presents them (show.ts), and
// prints them, which is how a browser makes a PDF. Where it's narrow, the slides are in a row under the one you're at, or
// they're all there is, for somebody who only looks at them: a tap presents from there.

import { isHidden } from "../../../deck-model.js";
import { arrived, forget } from "../files.js";
import { isImage } from "../board/picture.js";
import type { SlideWays } from "../../messages.js";
import { isAt, openLink, send } from "../page.js";
import type { Hears } from "../page.js";
import { draws, homeBy, iconButton, isOpen, keyOf, menu, say, shut, el } from "../ui.js";
import { pathOf, placed } from "../../html/source.js";
import { editWords, type Words } from "../../html/words.js";
import { LOST } from "../../live.js";
import { withMore, without } from "./change.js";
import { choose, Layouts, newOnes } from "./chooser.js";
import { again, freshId, wordsAt } from "./edit.js";
import { Hands } from "./hands.js";
import { empty, filled, isEmpty, laidOff, NEW, newSlide } from "./layouts.js";
import { apart, lastOf, Pictures } from "./pictures.js";
import { linked, present, presenting } from "./show.js";
import { dress, drawSlide, lookOf } from "./slide.js";
import type { Drawn, Look } from "./slide.js";
import { slideName } from "./rules.js";
import type { Deck, Slide } from "./rules.js";
import { notesOf, sectionOf, SLIDE, withHidden, withId, withNotes } from "./source.js";
import { Store, added, moved, removed, rewritten } from "./store.js";

draws({
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  print:
    '<path d="M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17"/><path d="M7 14h10v6.5H7z"/>',
  present: '<path d="M7 4.5v15l12-7.5z"/>',
  picture:
    '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M4.5 17l4.5-4 3.5 3 3-2.5 4 3.5"/>',
  says: '<path d="M4 6.5h16M4 11h16M4 15.5h9"/>',
  layout: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 9.5h16M12 9.5V19"/>',
  text: '<path d="M5.5 7V5h13v2M12 5v14M9.5 19h5"/>',
  up: '<path d="M7.5 13.5 12 9l4.5 4.5"/>',
  left: '<path d="M13.5 7.5 9 12l4.5 4.5"/>',
  right: '<path d="M10.5 7.5 15 12l-4.5 4.5"/>',
});
document.body.insertAdjacentHTML(
  "beforeend",
  `<div id="app">
  <header id="bar"><span id="back"></span><span id="at"></span><span id="acts"></span></header>
  <nav id="strip" aria-label="Slides"></nav>
  <main id="main"><div id="stage" tabindex="0" role="group"></div></main>
  <textarea id="notes" aria-label="Speaker notes" placeholder="Speaker notes"></textarea>
</div><div id="pages" aria-hidden="true"></div>`,
);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const [app, strip, stage, main, notes] = [$("app"), $("strip"), $("stage"), $("main"), $<HTMLTextAreaElement>("notes")];
const undo = iconButton("undo", "Undo", () => step("undo"));
const redo = iconButton("redo", "Redo", () => step("redo"));
const add = iconButton("plus", "Add slide", () => insert(freshId(ids()), (id) => newSlide(id, beside())));
const like = iconButton("down", "New slide with a layout", () => void chooseNew(like));
const text = iconButton("text", "Text", () => addText());
const picture = iconButton("picture", "Picture", () => pictures.browse(false));
const layout = iconButton("layout", "Layout", () => void chooseLayout());
const more = iconButton("more", "Slide", () => slideMenu(more));
const paper = iconButton("print", "Print or save as PDF", () => void print());
like.classList.add("is-more", "is-wide");
for (const b of [text, paper]) b.classList.add("is-wide");
const show = iconButton("present", "Present", () => start());
show.className = "go";
show.append(el("span", "", "Present"));
$("back").append(undo, redo);
$("acts").append(add, like, text, picture, layout, more, paper, show);

let edits = false; // or it's only looked at
let ways: SlideWays = {};
let here = ""; // the slide you're at
let place = 0; // and where it was
let deck: Deck;
let look: Look;
let looked = "";
let shown: {
  of: Slide;
  n: number;
  look: Look;
  edits: boolean;
  slide: HTMLElement | null;
  drawn: Drawn;
} | null = null;
let words: Words | null = null;
let typed = 0; // each time in a slide's words or notes is one step to undo
let drawnAs = ""; // a slide's file that looks as it's drawn already: only its notes are other ones

const store = new Store({ send, say, changed });
const hands = new Hands({
  stage,
  slide: () => (edits && shown?.slide ? { id: shown.of.id, html: htmlOf(shown.of.id), drawn: shown.drawn } : null),
  write,
  draw,
  type,
  typed: () => words?.box ?? null,
  end: () => words?.end(),
  browse: () => pictures.browse(true),
});
const pictures = new Pictures({
  hands,
  here: () => (edits && shown?.slide ? shown.of.id : ""),
  isBusy: () => !!words || hands.holds || isOpen() || document.activeElement === notes,
  look: () => look,
  html: (id) => htmlOf(id),
  write,
});
app.append(hands.over.root, hands.bar.root);
homeBy(() => (hands.part ? hands.focus() : (document.activeElement as HTMLElement | null)?.blur()));
const ids = (): string[] => deck.slides.map((s) => s.id);
const at = (id: string): number => deck.slides.findIndex((s) => s.id === id);
const htmlOf = (id: string): string => deck.slides[at(id)]?.html ?? "";
const known = new Map<string, { html: string; name: string; off: boolean }>();
function about(s: Slide): { name: string; off: boolean } {
  let is = known.get(s.id);
  if (is?.html !== s.html) known.set(s.id, (is = { html: s.html, name: slideName(s.html, 0), off: isHidden(s.html) }));
  return is;
}
const nameOf = (s: Slide, n: number): string => (about(s).name === "Slide 0" ? `Slide ${n}` : about(s).name);
// Those in the show: one that's hidden has no number.
const inShow = (): Slide[] => deck.slides.filter((s) => !about(s).off);
let numbers = new Map<string, number>();
function count(): void {
  let n = 0;
  numbers = new Map(deck.slides.map((s) => [s.id, about(s).off ? Math.max(1, n) : ++n]));
}
const numberOf = (s: Slide): number => numbers.get(s.id)!;
// As its file has it. One whose section says another name than its file's isn't a slide.
function sectionFor(s: Slide): HTMLElement | null {
  const section = sectionOf(s.html);
  return section?.id === s.id ? section : null;
}

/* ---------- drawn ---------- */

function changed(): void {
  deck = store.now;
  const now = JSON.stringify([deck.size, deck.faces, deck.system, deck.css, ways]);
  if (looked !== now) {
    looked = now;
    look = lookOf(deck, ways);
    const [w, h] = deck.size;
    document.documentElement.style.setProperty("--ratio", `${w} / ${h}`);
    scale();
    page.textContent = `@page{size:${w}px ${h}px;margin:0}`;
  }
  if (at(here) < 0) here = deck.slides[Math.min(place, deck.slides.length - 1)]?.id ?? "";
  place = at(here);
  count();
  undo.disabled = !store.undoes;
  redo.disabled = !store.redoes;
  list();
  drawLater();
}
const page = document.createElement("style");
document.head.append(page);

const thumbs = new WeakMap<HTMLElement, { html: string; n: number; look: Look }>();
const near = new IntersectionObserver((all) => all.forEach((x) => x.isIntersecting && thumb(x.target as HTMLElement)), {
  root: strip,
  rootMargin: "600px",
});
function thumb(row: HTMLElement): void {
  const i = at(row.dataset.id!);
  if (i < 0) return;
  const s = deck.slides[i];
  const n = numberOf(s);
  const was = thumbs.get(row);
  if (was && was.html === s.html && was.n === n && was.look === look) return;
  thumbs.set(row, { html: s.html, n, look });
  row.querySelector(".th-s")!.replaceChildren(drawSlide(look, sectionFor(s), n, { small: true }).host);
}
const wide = strip.appendChild(el("i", "th-w"));
const scale = () => {
  if (looked && wide.offsetWidth) strip.style.setProperty("--z", String(wide.offsetWidth / look.size[0]));
};
new ResizeObserver(scale).observe(wide);

function list(): void {
  const had = new Map([...strip.querySelectorAll<HTMLElement>(".th")].map((x) => [x.dataset.id, x]));
  const rows = deck.slides.map((s, i) => {
    const row = had.get(s.id) ?? newRow(s.id);
    had.delete(s.id);
    const [{ off }, n] = [about(s), numberOf(s)];
    row.classList.toggle("is-on", s.id === here);
    row.classList.toggle("is-off", off);
    row.querySelector(".th-n")!.textContent = off ? "–" : String(n);
    const b = row.querySelector("button")!;
    b.setAttribute("aria-label", `${off ? "Hidden" : n}: ${nameOf(s, off ? i + 1 : n)}`);
    b.toggleAttribute("aria-current", s.id === here);
    if (thumbs.has(row)) thumb(row);
    return row;
  });
  for (const x of had.values()) x.remove();
  // In place, so one that's looked at stays where it is.
  rows.forEach((r, i) => strip.children[i + 1] !== r && strip.insertBefore(r, strip.children[i + 1] || null));
}
function newRow(id: string): HTMLElement {
  const row = el("div", "th");
  row.dataset.id = id;
  row.innerHTML =
    '<span class="th-n"></span><button type="button" class="th-b"><span class="th-s" inert></span></button>';
  row.querySelector("button")!.onclick = () => (getComputedStyle(main).display === "none" ? start(at(id)) : pick(id));
  near.observe(row);
  drag(row);
  return row;
}

const drawLater = () => hands.holds || draw();
function draw(): void {
  const s = deck.slides[place];
  const all = inShow().length;
  const off = !!s && about(s).off;
  $("at").textContent = s ? `${off ? "Hidden" : numberOf(s)} / ${all}` : "";
  more.disabled = !s;
  show.disabled = paper.disabled = !all;
  app.classList.toggle("is-read", !edits);
  for (const b of [undo, redo, add, like, text, picture, layout, more]) b.hidden = !edits;
  // Whoever only looks at them has room for it where it's narrow, and no menu that has it.
  paper.classList.toggle("is-wide", edits);
  // What's typed is drawn as it's typed.
  if (words) return;
  if (!s) {
    shown = null;
    notes.value = "";
    stage.replaceChildren();
    for (const b of [text, picture, layout]) b.disabled = true;
    return hands.drawn();
  }
  if (shown?.of.id === s.id && drawnAs === s.html) shown = { ...shown, of: s, slide: sectionFor(s) };
  const n = numberOf(s);
  const as = shown?.of.id === s.id && shown.of.html === s.html && shown.n === n && shown.look === look;
  if (!as || shown?.edits !== edits) {
    const slide = sectionFor(s);
    const drawn = drawSlide(look, slide, n, { edit: edits && !!slide });
    const said = slide ? notesOf(slide) : "";
    // Those being typed are the same, but for a space at the end.
    if (shown?.of.id !== s.id || said !== notes.value.trim()) notes.value = said;
    notes.readOnly = !edits || !slide;
    notes.hidden = !edits && !said;
    for (const b of [text, picture, layout]) b.disabled = !slide;
    shown = { of: s, n, look, edits, slide, drawn };
    stage.replaceChildren(drawn.host);
    const label = `${off ? "Hidden" : `Slide ${n}`}: ${nameOf(s, off ? place + 1 : n)}`;
    stage.ariaLabel = edits && slide ? `${label}. Enter picks what's there.` : label;
    fit();
    return hands.drawn();
  }
  fit();
  hands.placed();
}
function fit(): void {
  if (!deck) return;
  // As big as there's room for, which leaves some under it for the notes.
  const [w, h] = deck.size;
  const narrow = getComputedStyle(strip).flexDirection === "row";
  const rest = narrow ? strip.offsetHeight + (notes.hidden ? 12 : 72) : notes.hidden ? 24 : 108;
  const z = Math.min((main.clientWidth - (narrow ? 0 : 32)) / w, (app.clientHeight - $("bar").offsetHeight - rest) / h);
  if (z > 0) stage.style.cssText = `width:${w * z}px;height:${h * z}px;--z:${z}`;
}
new ResizeObserver(fit).observe(app);

function pick(id: string): void {
  if (at(id) < 0) return;
  words?.end();
  if (id !== here) hands.pick(null);
  here = id;
  place = at(id);
  list();
  draw();
  strip.querySelector(".is-on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  isAt(id);
}
// To a slide by its id or by its place ("slide-3"); to the first by nothing.
function go(name: string): boolean {
  const to = deck.slides[name ? linked(`#${name}`, ids()) : 0]?.id;
  if (!to || presenting()) return false;
  pick(to);
  return true;
}

/* ---------- presented, and printed ---------- */

function start(from = place): void {
  words?.end();
  const slides = inShow().map((s, i) => ({ id: s.id, name: nameOf(s, i + 1), section: sectionFor(s) }));
  // From one that's hidden: the next that isn't.
  const first = slides.findIndex((s) => at(s.id) >= from);
  present(look, slides, first < 0 ? slides.length - 1 : first, { end: (n) => pick(slides[n].id), open: openLink });
}
async function print(): Promise<void> {
  words?.end();
  const pages = $("pages");
  pages.replaceChildren(...inShow().map((s, i) => drawSlide(look, sectionFor(s), i + 1).host));
  const ready = async () => {
    await arrived();
    // Those that have come are shown now.
    await new Promise((done) => setTimeout(done));
    const pictures = [...pages.children].flatMap((x) => [...x.shadowRoot!.querySelectorAll("img")]);
    await Promise.all([document.fonts.ready, ...pictures.map((x) => x.decode().catch(() => {}))]);
  };
  await Promise.race([ready(), new Promise((late) => setTimeout(late, 8000))]);
  window.print();
}
addEventListener("afterprint", () => $("pages").replaceChildren());

/* ---------- changed ---------- */

function write(id: string, html: string, { join, drawn }: { join?: string; drawn?: boolean } = {}): boolean {
  // Unless somebody else has changed it since it was drawn.
  if (drawn && shown?.of.html === htmlOf(id)) drawnAs = html;
  const kept = store.edit(rewritten(id, html), join);
  drawnAs = "";
  return kept;
}
function step(which: "undo" | "redo"): void {
  words?.end();
  const paths = store[which]();
  // Shown where it was.
  const id = paths.map((path) => /^slides\/(.+)\.html$/.exec(path)?.[1]).find((x) => x && at(x) >= 0);
  if (id) pick(id);
}
function insert(id: string, html: (id: string) => string | null): void {
  words?.end();
  const text = html(id);
  if (text && store.edit(added(deck, id, text, here))) pick(id);
}
function hide(id: string, on: boolean): void {
  const html = withHidden(htmlOf(id), on);
  if (html) store.edit(rewritten(id, html));
}
const under = (b: HTMLElement) => {
  const { left, top, right, bottom } = b.getBoundingClientRect();
  return { left, top, right, bottom: bottom + 4 };
};
function slideMenu(b: HTMLElement): void {
  const id = here;
  const last = deck.slides.length - 1;
  const { off } = about(deck.slides[place]);
  // Those that there's no room for beside it.
  const hidden = (what: HTMLButtonElement, label = what.title) =>
    what.offsetParent || what.disabled ? [] : [{ label, run: () => what.click() }];
  menu(under(b), [
    ...hidden(like, "New slide with a layout…"),
    ...hidden(text, "Add text"),
    null,
    ...(shown?.slide
      ? [{ label: "Duplicate", run: () => insert(freshId(ids()), (to) => withId(htmlOf(id), to)) }]
      : []),
    ...(place > 0 ? [{ label: "Move earlier", run: () => move(id, place - 1) }] : []),
    ...(place < last ? [{ label: "Move later", run: () => move(id, place + 1) }] : []),
    ...(shown?.slide ? [{ label: off ? "Show" : "Hide", run: () => hide(id, !off) }] : []),
    null,
    ...hidden(paper),
    null,
    ...(last > 0 ? [{ label: "Delete", bad: true, run: () => void store.edit(removed(deck, id)) }] : []),
  ]);
}

/* ---------- laid out ---------- */

const layouts = new Layouts();
// What a new slide looks like: the one that's there, without its layout.
const beside = () => (shown?.slide ? sectionOf(laidOff(shown.of.html)) : null);
async function chooseNew(b: HTMLElement): Promise<void> {
  words?.end();
  const id = freshId(ids());
  const n = deck.slides.slice(0, place + 1).filter((s) => !about(s).off).length + 1;
  const all = await newOnes(look, id, beside(), n);
  if (!edits) return;
  choose(under(b.offsetParent ? b : more), "New slide", look, n, { all }, ({ html }) => insert(id, () => html));
}
async function chooseLayout(): Promise<void> {
  words?.end();
  draw();
  if (!shown?.slide) return;
  const { n, of } = shown;
  const { id, html } = of;
  const all = await layouts.of(look, id, html, n);
  if (here !== id || !edits) return;
  choose(under(layout), "Layout", look, n, all, (choice) => {
    // Somebody else may have changed the slide while its layouts were looked at.
    if (htmlOf(id) !== html) return say("Somebody else changed this slide. Look at the layouts again.");
    layouts.chosen(id, html, choice);
    hands.pick(null);
    write(id, choice.html);
  });
}
// Words with a place of their own, which are typed at once. None are left of ones that nothing is typed in.
function addText(): void {
  words?.end();
  draw();
  hands.pick(null);
  if (!shown?.slide) return;
  const { id, html } = shown.of;
  const section = sectionOf(html)!;
  const [w, h] = deck.size;
  const [x, y] = apart(section, (w - 800) / 2, h / 2 - 40);
  const after = lastOf(section);
  const more = withMore(
    html,
    section,
    empty("p", `position: absolute; left: ${x}px; top: ${y}px; width: 800px; `),
    after,
  );
  const made = after ? after.nextElementSibling! : section.firstElementChild!;
  const join = `words ${typed + 1}`;
  if (!write(id, more, { join })) return;
  type(placed(shown!.drawn.section, pathOf(made, section)) as HTMLElement);
}
function move(id: string, to: number): void {
  store.edit(moved(deck, id, to));
  pick(id);
}

// A slide dragged to another place among them.
function drag(row: HTMLElement): void {
  const b = row.querySelector("button")!;
  let moving = false;
  b.addEventListener("pointerdown", (e) => {
    if (!edits || e.button || e.pointerType === "touch") return;
    const side = getComputedStyle(strip).flexDirection === "row";
    const [from, was] = [side ? e.clientX : e.clientY, [...strip.children].indexOf(row)];
    const go = (m: PointerEvent) => {
      const now = side ? m.clientX : m.clientY;
      if (!moving && Math.abs(now - from) < 6) return;
      moving = true;
      row.classList.add("is-moving");
      const middle = (x: Element) => {
        const r = x.getBoundingClientRect();
        return side ? r.left + r.width / 2 : r.top + r.height / 2;
      };
      const next = [...strip.querySelectorAll(".th")].find((x) => x !== row && now < middle(x)) || null;
      if (next !== row.nextElementSibling) strip.insertBefore(row, next);
      const r = strip.getBoundingClientRect();
      const [low, high] = side ? [r.left, r.right] : [r.top, r.bottom];
      const by = now < low + 40 ? -12 : now > high - 40 ? 12 : 0;
      strip.scrollBy(side ? by : 0, side ? 0 : by);
    };
    const end = (m: PointerEvent) => {
      removeEventListener("pointermove", go);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      row.classList.remove("is-moving");
      if (!moving) return;
      // Its click, which follows, isn't one.
      setTimeout(() => (moving = false));
      const to = [...strip.children].indexOf(row);
      if (m.type === "pointerup" && to !== was) move(row.dataset.id!, to - 1);
      else list();
    };
    addEventListener("pointermove", go);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  });
  b.addEventListener("click", (e) => moving && e.stopImmediatePropagation(), true);
}

// Words, where they are, or something to pick.
stage.addEventListener("click", (e) => {
  const path = e.composedPath();
  const link = path.find((x): x is Element => x instanceof Element && x.localName === "a" && x.hasAttribute("href"));
  e.preventDefault();
  if (link && (!edits || e.metaKey || e.ctrlKey)) return follow(link.getAttribute("href")!);
  if (edits && shown?.slide) hands.click(e);
});
// A press anywhere else ends it, a link's too.
stage.addEventListener("auxclick", (e) => e.preventDefault());
function type(on: HTMLElement, to?: { x: number; y: number }): void {
  words?.end();
  let box = on;
  if (shown!.of.html !== htmlOf(shown!.of.id)) {
    // Somebody else changed it while others of its words were typed: these are found in it as it is now.
    const { of, drawn: was } = shown!;
    draw();
    const { slide, drawn } = shown?.of.id === of.id ? shown : {};
    const at = slide && to && drawn!.host.shadowRoot!.elementFromPoint(to.x, to.y);
    const found = slide && (again(on, was.section, drawn!.section) ?? (at && wordsAt(at, drawn!.section)));
    if (!found) return;
    box = found;
  }
  const [{ of, drawn }, join] = [shown!, `words ${++typed}`];
  const mark = box.getAttribute(NEW);
  const path = pathOf(box, drawn.section);
  let latest = of.html;
  let others = false; // somebody else changed something in the slide meanwhile
  words = editWords({ root: drawn.section, tree: drawn.host.shadowRoot!, as: SLIDE }, box, to ?? null, {
    html: () => htmlOf(of.id),
    write(typed, as, section, el) {
      others ||= htmlOf(of.id) !== latest;
      const html = mark === null ? typed : filled(typed, section as HTMLElement, el, mark);
      const kept = store.edit(rewritten(of.id, html), join, { undone: as === "undone" });
      if (kept) latest = html;
      return kept;
    },
    done(lost, now) {
      words = null;
      if (lost) say("Somebody else changed those words.");
      else if (!others && htmlOf(of.id) === latest && shown?.drawn === drawn) {
        // As it's kept, with the rest of the slide as it's drawn already: what ended this may be a press on some of it.
        const copy = now.cloneNode(true) as Element;
        dress(copy, look, {});
        box.replaceChildren(...copy.childNodes);
        const s = deck.slides[place];
        shown = { ...shown, of: s, slide: sectionFor(s) };
      }
      if (mark !== null) unwritten(of.id, path, join);
      hands.placed();
      setTimeout(drawLater, 300);
    },
  });
  // The frame is round them at once. As the browser says how large they are, it would be too late for that.
  hands.placed();
}
// Nothing was typed in words that aren't a layout's.
function unwritten(id: string, path: number[], join: string): void {
  const html = htmlOf(id);
  const section = sectionOf(html);
  const el = section && placed(section, path);
  if (el instanceof HTMLElement && el.hasAttribute(NEW) && isEmpty(el) && el.style.position === "absolute")
    write(id, without(html, section!, el), { join });
}
function follow(href: string): void {
  if (!href.startsWith("#")) return openLink(href);
  pick(deck.slides[linked(href, ids())]?.id ?? "");
}
notes.addEventListener("focus", () => {
  typed++;
  // Under the slide as it is now, whatever was typed in it last.
  if (deck) draw();
});
notes.addEventListener("input", () => {
  if (!edits || !shown?.slide) return;
  const html = withNotes(shown.of.html, notes.value);
  if (html === shown.of.html) return;
  drawnAs = html;
  store.edit(rewritten(shown.of.id, html), `notes ${typed}`);
  drawnAs = "";
});

/* ---------- keys ---------- */

document.addEventListener("keydown", (e) => {
  if (presenting() || isOpen() || e.defaultPrevented) return;
  const on = e.composedPath()[0];
  if (on instanceof HTMLTextAreaElement) return;
  const key = keyOf(e);
  if (edits && (e.metaKey || e.ctrlKey) && (key === "z" || key === "y")) {
    e.preventDefault();
    return step(key === "y" || e.shiftKey ? "redo" : "undo");
  }
  if (!words && hands.key(e)) return e.preventDefault();
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const by = { arrowdown: 1, arrowright: 1, pagedown: 1, arrowup: -1, arrowleft: -1, pageup: -1 }[key];
  const to = key === "home" ? 0 : key === "end" ? Infinity : by ? place + by : null;
  if (to === null) return;
  e.preventDefault();
  pick(ids()[Math.max(0, Math.min(deck.slides.length - 1, to))] ?? "");
});

/* ---------- the clipboard, and what's dropped ---------- */

for (const t of ["copy", "cut", "paste"] as const)
  document.addEventListener(t, (e) => {
    if (!edits || words || isOpen() || presenting() || e.composedPath()[0] instanceof HTMLTextAreaElement) return;
    if (t !== "paste") return hands.copy(e, t === "cut");
    const text = e.clipboardData?.getData("text/plain") ?? "";
    const files = [...(e.clipboardData?.files ?? [])].filter(isImage);
    // A file's name comes with it, and a picture with the words it was drawn from (a spreadsheet's cells).
    if (files.length && (!text.trim() || files.some((f) => text.includes(f.name)))) void pictures.give(files);
    else if (!hands.paste(text)) return;
    e.preventDefault();
  });
// What's dropped on a page would open in its place. A picture goes on the slide, where it's let go.
const given = (e: DragEvent) =>
  edits && !!e.dataTransfer?.types.includes("Files") && !!shown?.slide && !presenting();
addEventListener("dragover", (e) => {
  e.preventDefault();
  if (!given(e)) return;
  e.dataTransfer!.dropEffect = "copy";
  main.classList.add("is-given");
});
addEventListener("dragleave", (e) => e.relatedTarget || main.classList.remove("is-given"));
addEventListener("drop", (e) => {
  e.preventDefault();
  main.classList.remove("is-given");
  if (!given(e)) return;
  words?.end();
  const isOn = stage.contains(e.target as Node) || hands.over.root.contains(e.target as Node);
  void pictures.give(e.dataTransfer!.files, isOn ? hands.plane!.at(e) : undefined);
});

export const hears: Hears = {
  start: (rows) => store.start(rows),
  take(patch, n, _both, _off, lost) {
    store.take(patch, n);
    if (lost) say(LOST);
  },
  has: (n) => store.has(n),
  files(refs) {
    forget(refs);
    looked = "";
    changed();
  },
  look({ edit, slides = {} }) {
    const [was, had] = [edits, ways];
    [edits, ways] = [edit, slides];
    if (was && !edit) {
      words?.end();
      shut();
    }
    if (!deck) return;
    if (JSON.stringify(had) !== JSON.stringify(ways)) changed();
    else if (was !== edit) draw();
  },
  go,
};
