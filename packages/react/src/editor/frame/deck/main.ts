// Slides in their frame: they're down the side, and the one you're at is beside them with what its speaker says. Words are
// changed where they are (edit.ts), and slides added, copied, moved and taken out (store.ts). It presents them (show.ts), and
// prints them, which is how a browser makes a PDF. Where it's narrow, the slides are in a row under the one you're at.

import { arrived, forget } from "../files.js";
import { listen, openLink, send } from "../page.js";
import { draws, homeBy, iconButton, isOpen, keyOf, menu, say, el } from "../ui.js";
import { editWords, type Words } from "../../html/words.js";
import { LOST } from "../../live.js";
import { again, freshId, newSlide, wordsAt } from "./edit.js";
import { linked, present, presenting } from "./show.js";
import { dress, drawSlide, lookOf } from "./slide.js";
import type { Drawn, Look } from "./slide.js";
import { slideName } from "./rules.js";
import type { Deck, Slide } from "./rules.js";
import { notesOf, sectionOf, SLIDE, withId, withNotes } from "./source.js";
import { Store, added, moved, removed, rewritten } from "./store.js";

draws({
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  print:
    '<path d="M7 9V3.5h10V9M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-5A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17"/><path d="M7 14h10v6.5H7z"/>',
  present: '<path d="M7 4.5v15l12-7.5z"/>',
});
document.body.insertAdjacentHTML(
  "beforeend",
  `<div id="app">
  <header id="bar"><span id="back"></span><span id="at"></span><span id="acts"></span></header>
  <nav id="strip" aria-label="Slides"></nav>
  <main id="main"><div id="stage"></div></main>
  <textarea id="notes" aria-label="Speaker notes" placeholder="Speaker notes"></textarea>
</div><div id="pages" aria-hidden="true"></div>`,
);
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const [app, strip, stage, main, notes] = [$("app"), $("strip"), $("stage"), $("main"), $<HTMLTextAreaElement>("notes")];
const undo = iconButton("undo", "Undo", () => step("undo"));
const redo = iconButton("redo", "Redo", () => step("redo"));
const add = iconButton("plus", "Add slide", () => insert(freshId(ids()), (id) => newSlide(id, shown?.slide ?? null)));
const more = iconButton("more", "Slide", () => about(more));
const show = iconButton("present", "Present", () => start());
show.className = "go";
show.append("Present");
$("back").append(undo, redo);
$("acts").append(
  add,
  more,
  iconButton("print", "Print or save as PDF", () => void print()),
  show,
);

let here = ""; // the slide you're at
let place = 0; // and where it was
let deck: Deck;
let look: Look;
let looked = "";
let shown: { of: Slide; n: number; look: Look; slide: HTMLElement | null; drawn: Drawn } | null = null;
let words: Words | null = null;
let typed = 0; // each time in a slide's words or notes is one step to undo
let drawnAs = ""; // a slide's file that looks as it's drawn already: only its notes are other ones

const store = new Store({ send, say, changed });
homeBy(() => (document.activeElement as HTMLElement | null)?.blur());
const ids = (): string[] => deck.slides.map((s) => s.id);
const at = (id: string): number => deck.slides.findIndex((s) => s.id === id);
const htmlOf = (id: string): string => deck.slides[at(id)]?.html ?? "";
const names = new Map<string, { html: string; name: string }>();
function nameOf(s: Slide, n: number): string {
  if (names.get(s.id)?.html !== s.html) names.set(s.id, { html: s.html, name: slideName(s.html, 0) });
  const { name } = names.get(s.id)!;
  return name === "Slide 0" ? `Slide ${n}` : name;
}
// As its file has it. One whose section says another name than its file's isn't a slide.
function sectionFor(s: Slide): HTMLElement | null {
  const section = sectionOf(s.html);
  return section?.id === s.id ? section : null;
}

/* ---------- drawn ---------- */

function changed(): void {
  deck = store.now;
  const now = JSON.stringify([deck.size, deck.faces, deck.css]);
  if (looked !== now) {
    looked = now;
    look = lookOf(deck);
    const [w, h] = deck.size;
    document.documentElement.style.setProperty("--ratio", `${w} / ${h}`);
    scale();
    page.textContent = `@page{size:${w}px ${h}px;margin:0}`;
  }
  if (at(here) < 0) here = deck.slides[Math.min(place, deck.slides.length - 1)]?.id ?? "";
  place = at(here);
  undo.disabled = !store.undoes;
  redo.disabled = !store.redoes;
  list();
  draw();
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
  const was = thumbs.get(row);
  if (was && was.html === s.html && was.n === i + 1 && was.look === look) return;
  thumbs.set(row, { html: s.html, n: i + 1, look });
  row.querySelector(".th-s")!.replaceChildren(drawSlide(look, sectionFor(s), i + 1).host);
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
    row.classList.toggle("is-on", s.id === here);
    row.querySelector(".th-n")!.textContent = String(i + 1);
    const b = row.querySelector("button")!;
    b.setAttribute("aria-label", `${i + 1}: ${nameOf(s, i + 1)}`);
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
  row.querySelector("button")!.onclick = () => pick(id);
  near.observe(row);
  drag(row);
  return row;
}

function draw(): void {
  const s = deck.slides[place];
  $("at").textContent = s ? `${place + 1} / ${deck.slides.length}` : "";
  more.disabled = !s;
  show.disabled = !s;
  // What's typed is drawn as it's typed.
  if (words) return;
  if (!s) {
    shown = null;
    notes.value = "";
    return stage.replaceChildren();
  }
  if (shown?.of.id === s.id && drawnAs === s.html) shown = { ...shown, of: s, slide: sectionFor(s) };
  if (shown?.of.id !== s.id || shown.of.html !== s.html || shown.n !== place + 1 || shown.look !== look) {
    const slide = sectionFor(s);
    const drawn = drawSlide(look, slide, place + 1, { edit: !!slide });
    const said = slide ? notesOf(slide) : "";
    // Those being typed are the same, but for a space at the end.
    if (shown?.of.id !== s.id || said !== notes.value.trim()) notes.value = said;
    notes.readOnly = !slide;
    shown = { of: s, n: place + 1, look, slide, drawn };
    stage.replaceChildren(drawn.host);
  }
  fit();
}
function fit(): void {
  if (!deck) return;
  // As big as there's room for, which leaves some under it for the notes.
  const [w, h] = deck.size;
  const narrow = getComputedStyle(strip).flexDirection === "row";
  const rest = narrow ? strip.offsetHeight + 72 : 108;
  const z = Math.min((main.clientWidth - (narrow ? 0 : 32)) / w, (app.clientHeight - $("bar").offsetHeight - rest) / h);
  if (z > 0) stage.style.cssText = `width:${w * z}px;height:${h * z}px;--z:${z}`;
}
new ResizeObserver(fit).observe(app);

function pick(id: string): void {
  if (at(id) < 0) return;
  words?.end();
  here = id;
  place = at(id);
  list();
  draw();
  strip.querySelector(".is-on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

/* ---------- presented, and printed ---------- */

function start(): void {
  words?.end();
  const slides = deck.slides.map((s, i) => ({ id: s.id, name: nameOf(s, i + 1), section: sectionFor(s) }));
  present(look, slides, place, { end: (n) => pick(slides[n].id), open: openLink });
}
async function print(): Promise<void> {
  words?.end();
  const pages = $("pages");
  pages.replaceChildren(...deck.slides.map((s, i) => drawSlide(look, sectionFor(s), i + 1).host));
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
function about(b: HTMLElement): void {
  const { left, top, right, bottom } = b.getBoundingClientRect();
  const id = here;
  const last = deck.slides.length - 1;
  menu({ left, top, right, bottom: bottom + 4 }, [
    ...(shown?.slide
      ? [{ label: "Duplicate", run: () => insert(freshId(ids()), (to) => withId(htmlOf(id), to)) }]
      : []),
    ...(place > 0 ? [{ label: "Move earlier", run: () => move(id, place - 1) }] : []),
    ...(place < last ? [{ label: "Move later", run: () => move(id, place + 1) }] : []),
    null,
    ...(last > 0 ? [{ label: "Delete", bad: true, run: () => void store.edit(removed(deck, id)) }] : []),
  ]);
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
    if (e.button || e.pointerType === "touch") return;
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

// Words, where they are.
stage.addEventListener("click", (e) => {
  const path = e.composedPath();
  const link = path.find((x): x is Element => x instanceof Element && x.localName === "a" && x.hasAttribute("href"));
  e.preventDefault();
  if (link && (e.metaKey || e.ctrlKey)) return follow(link.getAttribute("href")!);
  const [hit] = path;
  if (!shown?.slide || !(hit instanceof Element)) return;
  const box = wordsAt(hit, shown.drawn.section);
  if (box && box !== words?.box) type(box, e.clientX, e.clientY);
});
// A press anywhere else ends it, a link's too.
stage.addEventListener("auxclick", (e) => e.preventDefault());
function type(on: HTMLElement, x: number, y: number): void {
  words?.end();
  let box = on;
  if (shown!.of.html !== htmlOf(shown!.of.id)) {
    // Somebody else changed it while others of its words were typed: these are found in it as it is now.
    const { of, drawn: was } = shown!;
    draw();
    const { slide, drawn } = shown?.of.id === of.id ? shown : {};
    const at = slide && drawn!.host.shadowRoot!.elementFromPoint(x, y);
    const found = slide && (again(on, was.section, drawn!.section) ?? (at && wordsAt(at, drawn!.section)));
    if (!found) return;
    box = found;
  }
  const [{ of, drawn }, join] = [shown!, `words ${++typed}`];
  let latest = of.html;
  let others = false; // somebody else changed something in the slide meanwhile
  words = editWords(
    { root: drawn.section, tree: drawn.host.shadowRoot!, as: SLIDE },
    box,
    { x, y },
    {
      html: () => htmlOf(of.id),
      write(html, as) {
        others ||= htmlOf(of.id) !== latest;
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
          dress(copy, look, false);
          box.replaceChildren(...copy.childNodes);
          const s = deck.slides[place];
          shown = { ...shown, of: s, slide: sectionFor(s) };
        }
        setTimeout(draw, 300);
      },
    },
  );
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
  if (!shown?.slide) return;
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
  if ((e.metaKey || e.ctrlKey) && (key === "z" || key === "y")) {
    e.preventDefault();
    return step(key === "y" || e.shiftKey ? "redo" : "undo");
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const by = { arrowdown: 1, arrowright: 1, pagedown: 1, arrowup: -1, arrowleft: -1, pageup: -1 }[key];
  const to = key === "home" ? 0 : key === "end" ? Infinity : by ? place + by : null;
  if (to === null) return;
  e.preventDefault();
  pick(ids()[Math.max(0, Math.min(deck.slides.length - 1, to))] ?? "");
});
// What's dropped on a page would open in its place.
for (const t of ["dragover", "drop"] as const) addEventListener(t, (e) => e.preventDefault());

listen({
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
  look: () => {},
});
