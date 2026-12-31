// A page as its file has it, still, in a frame: nothing in it runs, and nothing loads but what's in the package. What its
// scripts would do isn't done, and what they'd show as somebody scrolls shows at once. Each of its elements is where the
// file has it, so its words are changed where they are (html/words.ts).
//
// Three things keep it so, and any one would do: the copy has no script or handler in it, its policy lets none run, and
// neither does its frame, but in Safari, where the app's own listeners aren't heard then either.

import { asset } from "../../files.js";
import { resolvePath } from "../../paths.js";
import type { Files, Host } from "../../registry.js";
import type { Look } from "../messages.js";
import { ACTIVE, DRAWN, forCalled, put, putBack } from "../html/marks.js";
import { pathOf, placed } from "../html/source.js";
import { editWords, type Words } from "../html/words.js";
import { composes, keyOf } from "../keys.js";
import { URLS } from "../styles.js";
import { emptied, follow, PAGE, type Place } from "./edits.js";
import { bare, lineAt, nextFrom, saysAt, shownAt } from "./lines.js";

/** What's shown: one of a package's pages. */
export interface Shown {
  path: string;
  files: Files;
  host?: Host;
  theme: Look["theme"];
}
export interface Of {
  /** As it is now: more may have been changed than was drawn. */
  shown(): Shown;
  /** `undone`: the browser took a step back in what was typed. */
  write(html: string, join: string, undone: boolean): boolean;
  /** A press starts, somewhere in it: what's over it goes. */
  down(): void;
  /** What was pressed: words, which are open to type in by then, or another element. Null: nothing that can be changed here. */
  pressed(on: Element | null, typing: boolean): void;
  /** What was typed in is done with. */
  typed(): void;
  /** The caret's somewhere else in it. */
  moved(): void;
  /** The keyboard is at a form about what's typed in. */
  held(): boolean;
  /** With the key that opens a link. */
  follow(href: string): void;
  key(e: KeyboardEvent): void;
  /** With the key for that, as somebody types: what's selected is a link, or another one. */
  links(): void;
  say(text: string): void;
}

// `from`: each file by itself. The rest of a server that has them does what it does for whoever is signed in there.
const policy = (from: Iterable<string>): string => {
  const all = ["data:", "blob:", ...from].join(" ").replace(/&/g, "&amp;");
  return `default-src 'none'; style-src 'unsafe-inline'; img-src ${all}; font-src ${all}; media-src ${all}; base-uri 'none'; form-action 'none'`;
};
// An iPhone takes a tap on plain words for a press only where they have a hand for a pointer.
const CSS = `
@media (pointer:coarse){*{cursor:pointer!important;-webkit-tap-highlight-color:transparent!important}}
*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;animation-timeline:auto!important;transition:none!important;scroll-behavior:auto!important}
*{pointer-events:auto!important}
noscript{display:none!important}
:is(select,video,audio,iframe,object,embed){pointer-events:none!important}
[data-or-seen]{opacity:1!important;visibility:visible!important;transform:none!important;filter:none!important;clip-path:none!important}
img[data-or-gone]{min-width:32px;min-height:32px;background:repeating-conic-gradient(#8883 0 25%,#8881 0 50%) 0 0/24px 24px}
[data-or-over]{outline:2px solid #2f6feb80!important;outline-offset:3px!important;cursor:text!important}
:is([data-or-on],[data-or-was-tabindex]:focus){outline:2px solid #2f6feb!important;outline-offset:3px!important}
:is(img,svg *,input,textarea)[data-or-over]{cursor:pointer!important}
[contenteditable]{outline:2px solid #2f6feb!important;outline-offset:3px!important;cursor:text!important}
[contenteditable],[contenteditable] *{user-select:text!important;-webkit-user-select:text!important;caret-color:auto}
`;

/* ---------- the copy ---------- */

/** What a page's text has no place for that an editor can tell. */
export const IN_FILE = "That can only be changed in the page's file.";
const HREFS = ["href", "xlink:href"];
/** A file's address as a policy names it. */
const addressOf = ({ origin, pathname }: URL): string => origin + pathname.replace(/[;,]/g, encodeURIComponent);
const textIn = ({ files }: Shown, path: string) => (Object.hasOwn(files, path) ? files[path] : undefined);
class Copy {
  readonly root: Element;
  // The files it's made of, as they were, and what each picture and font in it was.
  readonly #used = new Map<string, string | undefined>();
  readonly #urls: { ref: string; from: string; url: string | undefined }[] = [];
  /** Where those are that aren't in it. */
  readonly from = new Set<string>();
  /** Whether some of it may be out of sight until a script has it show. */
  hides = false;
  readonly #of: Shown;

  constructor(of: Shown) {
    this.#of = of;
    this.root = PAGE.read(this.#text(of.path) ?? "")!;
    // As a host has it.
    put(this.root, "data-theme", of.theme);
    for (const el of [this.root, ...this.root.querySelectorAll("*")]) this.#dress(el);
  }
  get path(): string {
    return this.#of.path;
  }
  #text(path: string): string | undefined {
    const text = textIn(this.#of, path);
    this.#used.set(path, text);
    return text;
  }
  /** The file that it's of. */
  get text(): string {
    return this.#used.get(this.path) ?? "";
  }
  /** Whether what there is now makes the same. */
  is(now: Shown): boolean {
    const { path, theme } = this.#of;
    if (now.path !== path || now.theme !== theme) return false;
    for (const [path, text] of this.#used) if (textIn(now, path) !== text) return false;
    for (const { ref, from, url } of this.#urls) if (asset(ref, now.files, now.host, from) !== url) return false;
    return true;
  }
  #url(ref: string, from = this.#of.path): string | undefined {
    const url = asset(ref.trim(), this.#of.files, this.#of.host, from);
    this.#urls.push({ ref: ref.trim(), from, url });
    if (!url) return undefined;
    try {
      const at = new URL(url, location.href);
      if (/^https?:$/.test(at.protocol)) this.from.add(addressOf(at));
      return url;
    } catch {
      return undefined;
    }
  }
  // Rules with what they name in them. `path`: the file they're in, which those names go by.
  #rules(css: string, path: string, into: readonly string[] = []): string {
    if (/opacity\s*:\s*0?\.?0*\s*[;}!]|visibility\s*:\s*hidden/i.test(css)) this.hides = true;
    return forCalled(css, this.root)
      .replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;@]+)["']?\s*\)?([^;@]*);/gi, (_, ref: string, when: string) => {
        const at = resolvePath(ref, path);
        const text = at && !into.includes(at) ? this.#text(at) : undefined;
        if (text === undefined) return "";
        const rules = this.#rules(text, at!, [...into, at!]);
        return when.trim() ? `@media ${when}{${rules}}` : rules;
      })
      .replace(URLS, (all, a?: string, b?: string, c?: string) => {
        const ref = a ?? b ?? c ?? "";
        return /^(#|data:)|^$/i.test(ref) ? all : `url("${this.#url(ref, path) ?? "data:,"}")`;
      });
  }
  // A <style> with other text than the file has, in the place of one that names files.
  #style(for_: Element, css: string): void {
    const style = for_.ownerDocument.createElement("style");
    for (const name of ["media", "id"]) if (for_.hasAttribute(name)) style.setAttribute(name, for_.getAttribute(name)!);
    style.setAttribute("data-or-instead", "");
    style.textContent = css;
    for_.replaceWith(style);
  }
  #dress(el: Element): void {
    const name = el.localName;
    for (const { name } of [...el.attributes]) if (ACTIVE.test(name)) put(el, name, null);
    const style = el.getAttribute("style");
    if (style) {
      const css = this.#rules(`${style};`, this.#of.path);
      if (css !== `${style};`) put(el, "style", css);
    }
    if (name === "style") {
      const css = el.textContent!;
      const rules = this.#rules(css, this.#of.path);
      if (rules !== css) this.#style(el, rules);
    } else if (name === "link") {
      const at = /(^|\s)stylesheet(\s|$)/i.test(el.getAttribute("rel") ?? "") && resolvePath(el.getAttribute("href") ?? "", this.#of.path);
      const text = at ? this.#text(at) : undefined;
      if (text !== undefined) this.#style(el, this.#rules(text, at as string, [at as string]));
      else put(el, "rel", null);
    } else if (name === "script") {
      put(el, "type", "text/plain");
      for (const from of ["src", ...HREFS]) put(el, from, null);
    } else if (/^(iframe|frame|object|embed)$/.test(name)) for (const from of ["src", "srcdoc", "data"]) put(el, from, null);
    else if (name === "meta") put(el, "http-equiv", null);
    else if (name === "base") put(el, "href", null);
    else if (name === "details") put(el, "open", "");
    else if (/^(img|source|video|audio|track|input)$/.test(name)) {
      put(el, "autoplay", null);
      for (const from of ["src", "poster"]) {
        const ref = el.getAttribute(from);
        if (ref) put(el, from, this.#url(ref) ?? null);
      }
      if (name === "img" && !el.hasAttribute("src")) el.setAttribute("data-or-gone", "");
    } else if (name === "a" || name === "area") {
      put(el, "ping", null);
      for (const to of HREFS) if (/^[\s\0-\x1f]*(?!https?:|mailto:|tel:)[a-z][^/?#]*:/i.test(el.getAttribute(to) ?? "")) put(el, to, null);
    } else if (el.namespaceURI?.endsWith("/svg"))
      for (const to of HREFS) {
        const ref = el.getAttribute(to);
        if (ref && !ref.startsWith("#")) put(el, to, (name === "image" && this.#url(ref)) || null);
      }
  }
}

// What's other in `now` goes in `was`: what's the same stays, and the page stays where it was scrolled to. -> the first
// element with something other in it.
function patch(was: Element, now: Element): Element | null {
  let first: Element | null = null;
  for (const { name } of [...was.attributes])
    if (!now.hasAttribute(name)) {
      was.removeAttribute(name);
      first = was;
    }
  for (const { name, value } of now.attributes)
    if (was.getAttribute(name) !== value) {
      was.setAttribute(name, value);
      first = was;
    }
  const [a, b] = [[...was.childNodes], [...now.childNodes]];
  let from = 0;
  while (from < a.length && from < b.length && a[from].isEqualNode(b[from])) from++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - from && a[a.length - 1 - end].isEqualNode(b[b.length - 1 - end])) end++;
  const [old, fresh] = [a.slice(from, a.length - end), b.slice(from, b.length - end)];
  const isEl = (n: Node | undefined): n is Element => n?.nodeType === 1;
  if (old.length === fresh.length && old.every((x, i) => x.nodeName === fresh[i].nodeName)) {
    old.forEach((x, i) => {
      const to = fresh[i];
      if (x.isEqualNode(to)) return;
      const at = isEl(x) && isEl(to) ? patch(x, to) : was;
      if (at === was) x.nodeValue = to.nodeValue;
      first ??= at;
    });
    return first;
  }
  const next = a[a.length - end] ?? null;
  for (const x of old) was.removeChild(x);
  for (const x of fresh) was.insertBefore(was.ownerDocument.adoptNode(x), next);
  return first ?? fresh.find(isEl) ?? was;
}

/* ---------- in its frame ---------- */

// What's pressed with ⌘ or Ctrl to do something with words that are typed in.
const TYPES = /^(?:[abciuvxyz]|Arrow\w+|Backspace|Delete|Enter|Home|End)$/i;
const HOLDS = /^(?:Alt|Control|Meta|Shift)$/;
// Whether the app's listeners are heard in a frame that lets no script run: in Safari they aren't, and it says so in its
// console each time.
let hears = true;
let steps = 0; // to undo, in what's typed

export class Still {
  readonly #of: Of;
  readonly #frame: HTMLIFrameElement;
  #from: readonly string[] = []; // what its policy lets in
  #doc: Document | null = null;
  #left: { path: string; x: number; y: number } | null = null; // where it was scrolled to, before it's opened again
  #next: Place | null = null; // and what's pressed, out of the words that are typed in: that may have it opened again
  #drawn: Copy | null = null;
  #words: Words | null = null;
  #pressed: EventTarget | null = null; // where a press started
  #key = ""; // or it's by the keyboard
  #over: Element | null = null;
  #here: Element | null = null; // what the arrow keys came to
  #picked: Place | null = null;
  #turned = false;
  #keeps = false;

  constructor(box: HTMLElement, of: Of) {
    this.#of = of;
    this.#frame = box.ownerDocument.createElement("iframe");
    this.#frame.setAttribute("aria-description", "The arrow keys go from line to line, and Enter opens one to type in.");
    this.#frame.setAttribute("sandbox", hears ? "allow-same-origin" : "allow-same-origin allow-scripts");
    this.#frame.addEventListener("load", () => this.#opened());
    this.#frame.addEventListener("mouseleave", () => this.#mark(null));
    this.#load();
    box.append(this.#frame);
  }
  close(): void {
    this.end();
    this.#frame.remove();
  }
  set title(title: string) {
    this.#frame.title = title;
  }
  /** What there is to show may be something else now. While somebody types in it, it's drawn when they're done. */
  draw(): void {
    if (this.#doc && !this.#words) this.#draw();
    this.#turned = false;
  }
  /** What's drawn next is a step back, or on again: it's shown where that is. */
  turned(): void {
    this.end();
    this.#turned = true;
  }
  /** Out of the words that are typed in. */
  end(): void {
    this.#words?.end();
  }
  /** Has the keyboard here, or at one of its elements. */
  take(place?: Place): void {
    this.#frame.focus({ preventScroll: true });
    if (place) this.#go(this.at(place));
  }
  get typing(): HTMLElement | null {
    return this.#words?.box ?? null;
  }
  get root(): Element | null {
    return this.#doc?.documentElement ?? null;
  }
  /** Null: it's gone. */
  at(place: Place): Element | null {
    const now = this.#drawn && follow(place, this.#drawn.text);
    return now && this.root && placed(this.root, now.at);
  }
  /** Where one of its elements is in the file. What's typed in is another there by now than it was as it was drawn. */
  place(el: Element): Place {
    const [is, box] = [el.localName, this.typing];
    const typed = box?.contains(el) ? this.#words!.at(el) : box && el.contains(box) ? this.#words!.at(box) : null;
    if (!typed) return { is, at: pathOf(el, this.root!), of: this.#drawn!.text };
    return { is, of: typed.of, at: box!.contains(el) ? typed.at : typed.at.slice(0, -pathOf(box!, el).length) };
  }
  /** What the caret's in. */
  get caret(): Element | null {
    const on = this.typing && this.#doc?.getSelection()?.focusNode;
    return on && this.typing!.contains(on) ? (on.nodeType === 1 ? (on as Element) : on.parentElement) : null;
  }
  /** Whether some of the words that are typed in are selected. */
  get selects(): boolean {
    return !!this.typing && !this.#doc!.getSelection()?.isCollapsed;
  }
  /** Back to what's typed in, with the same words selected. */
  focus(): void {
    const [doc, box] = [this.#doc, this.typing];
    if (!doc || !box) return;
    const sel = doc.getSelection()!;
    const at = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    // What has the keyboard in it loses that for a moment when the frame gets it.
    this.#keeps = true;
    this.#frame.focus();
    box.focus({ preventScroll: true });
    this.#keeps = false;
    if (!at) return;
    sel.removeAllRanges();
    sel.addRange(at);
  }
  /** Has the words that are selected look another way, or go somewhere. */
  look(as: "bold" | "italic" | "createLink", to?: string): void {
    if (!this.#doc?.hasFocus()) this.focus();
    this.#doc?.execCommand(as, false, to);
  }
  looks(as: "bold" | "italic"): boolean {
    return !!this.typing && this.#doc!.queryCommandState(as);
  }
  /** Has a link in what's typed in go somewhere else, or nowhere. */
  link(a: Element, to: string | null): void {
    this.apart(() => (to === null ? a.replaceWith(...a.childNodes) : a.setAttribute("href", to)));
    this.focus();
  }
  /** Something that's changed by another hand than the keyboard's: a step by itself, whatever's typed before it and after. */
  apart(make: () => void): void {
    if (this.#words) this.#words.change(make);
    else make();
  }
  /** With a line around it. */
  pick(place: Place | null): void {
    this.#picked = place;
    for (const el of this.#doc?.querySelectorAll("[data-or-on]") ?? []) el.removeAttribute("data-or-on");
    const el = place && this.at(place);
    el?.setAttribute("data-or-on", "");
    el?.scrollIntoView({ block: "nearest" });
  }
  /** Where an element of it is on the app's page. */
  box(el: Element): { left: number; top: number; right: number; bottom: number } | undefined {
    if (!el.isConnected) return undefined;
    const [at, by] = [el.getBoundingClientRect(), this.#frame.getBoundingClientRect()];
    // It may be drawn smaller than it is.
    const k = by.width / (this.#frame.offsetWidth || 1);
    // A frame's own border is around what's in it.
    const across = (v: number) => by.left + (this.#frame.clientLeft + v) * k;
    const down = (v: number) => Math.max(by.top, Math.min(by.bottom, by.top + (this.#frame.clientTop + v) * k));
    return { left: across(at.left), right: across(at.right), top: down(at.top), bottom: down(at.bottom) };
  }

  #load(): void {
    const view = this.#doc?.defaultView;
    if (view && this.#drawn) this.#left = { path: this.#drawn.path, x: view.scrollX, y: view.scrollY };
    this.#doc = null;
    this.#frame.srcdoc = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy(this.#from)}">`;
  }
  #opened(): void {
    const doc = this.#frame.contentDocument;
    if (!doc) return;
    if (!this.#frame.sandbox.contains("allow-scripts")) {
      hears = false;
      doc.addEventListener("or-heard", () => (hears = true), { once: true });
      doc.dispatchEvent(new Event("or-heard"));
      if (!hears) {
        this.#frame.sandbox.add("allow-scripts");
        return this.#load();
      }
    }
    this.#doc = doc;
    this.#drawn = this.#words = this.#over = this.#here = null;
    const sheet = new (doc.defaultView as unknown as typeof globalThis).CSSStyleSheet();
    sheet.replaceSync(CSS);
    doc.adoptedStyleSheets = [sheet];
    doc.addEventListener("click", (e) => this.#click(e));
    for (const type of ["auxclick", "submit", "dragstart", "dragover", "drop"]) doc.addEventListener(type, (e) => e.preventDefault());
    doc.addEventListener("mousemove", (e) => this.#hover(e));
    doc.addEventListener("mousedown", (e) => {
      this.#pressed = e.target;
      this.#next = e.button ? null : this.#beside(e);
      if ((e.target as Element).matches?.("input,textarea")) e.preventDefault();
    });
    doc.addEventListener("pointerdown", () => {
      this.#key = "";
      this.#go(null);
      this.#of.down();
    });
    doc.addEventListener("keydown", (e) => {
      if (this.#moves(e)) return;
      this.#of.key(e);
      this.#pass(e);
    });
    // There's nothing to save, and nothing of it is: that isn't for the browser, whatever has the keyboard.
    const first = (e: KeyboardEvent) => {
      this.#key = e.key;
      if ((e.metaKey || e.ctrlKey) && keyOf(e) === "s") e.preventDefault();
    };
    doc.addEventListener("keydown", first, true);
    doc.addEventListener("selectionchange", () => this.#words && this.#of.moved());
    // What's beside something in it goes along.
    doc.addEventListener("scroll", () => this.#frame.dispatchEvent(new Event("scroll")), true);
    this.#draw();
    if (!this.#doc) return;
    // The press that had it opened again goes on here.
    const next = this.#next && this.at(this.#next);
    this.#next = null;
    if (next) this.#open(next, null);
  }
  // A shortcut that nothing here is for is the app's, such as one that saves: it hears nothing that's pressed in a frame.
  #pass(e: KeyboardEvent): void {
    if (!(e.metaKey || e.ctrlKey) || HOLDS.test(e.key) || composes(e) || (this.typing && TYPES.test(e.key))) return;
    if (e.defaultPrevented && keyOf(e) !== "s") return;
    const { key, code, location, repeat, metaKey, ctrlKey, altKey, shiftKey } = e;
    const said = { key, code, location, repeat, metaKey, ctrlKey, altKey, shiftKey, bubbles: true, cancelable: true };
    if (!this.#frame.dispatchEvent(new KeyboardEvent("keydown", said))) e.preventDefault();
  }
  // `again`: something in it isn't as the file has it.
  #draw(again = false): void {
    const [now, doc, had] = [this.#of.shown(), this.#doc!, this.#drawn];
    if (!again && had?.is(now)) return;
    const copy = new Copy(now);
    if ([...copy.from].some((from) => !this.#from.includes(from))) {
      this.#from = [...new Set([...this.#from, ...copy.from])];
      return this.#load();
    }
    this.#mark(null);
    const here = this.#here && this.place(this.#here);
    this.#go(null);
    for (const name of DRAWN) if (name !== "data-or-gone") for (const el of doc.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
    if (had?.path === now.path) {
      const at = patch(doc.documentElement, copy.root);
      if (this.#turned) at?.scrollIntoView({ block: "nearest" });
    } else {
      doc.replaceChild(doc.adoptNode(copy.root), doc.documentElement);
      const { x, y } = this.#left?.path === now.path ? this.#left : { x: 0, y: 0 };
      doc.defaultView!.scrollTo(x, y);
    }
    this.#left = null;
    this.#drawn = copy;
    if (copy.hides) this.#reveal();
    if (this.#picked) this.pick(this.#picked);
    if (here) this.#go(this.at(here));
  }
  // What's out of sight in the run of the page, where a script would have it come in. What's laid over the page, as a menu
  // is, stays so.
  #reveal(): void {
    const [doc, view] = [this.#doc!, this.#doc!.defaultView!];
    const walk = doc.createTreeWalker(doc.body, 1, (el) => {
      const { opacity, visibility, position } = view.getComputedStyle(el as Element);
      if (opacity !== "0" && visibility !== "hidden") return 3;
      return /^(static|relative)$/.test(position) && !/^(input|select)$/.test((el as Element).localName) ? 1 : 2;
    });
    while (walk.nextNode()) (walk.currentNode as Element).setAttribute("data-or-seen", "");
  }

  /* ---------- pressed ---------- */

  // What a press at a place is about: words, a picture, or words in a drawing.
  #at(x: number, y: number): Element | null {
    const doc = this.#doc!;
    const all = shownAt(doc, x, y);
    const on = all.find((el) => el.matches("input,textarea") || saysAt(el, x, y));
    if (on) return on.matches("svg *,input,textarea") ? on : lineAt(on, doc.body);
    const picture = all.find((el) => el.localName === "img");
    const [top] = all;
    return picture ?? (top && doc.body?.contains(top) && top !== doc.body ? lineAt(top, doc.body) : null);
  }
  // What a press is about that leaves the words which are typed in.
  #beside({ target, clientX, clientY }: MouseEvent): Place | null {
    const on = this.typing && !this.typing.contains(target as Node) && this.#at(clientX, clientY);
    return on ? this.place(on) : null;
  }
  #hover(e: MouseEvent): void {
    if (e.buttons) return;
    const at = this.#at(e.clientX, e.clientY);
    this.#mark(at === this.typing ? null : at);
  }
  // With the arrow keys from line to line, and picture to picture. What it's at has the keyboard, so that it's read out.
  #go(el: Element | null): void {
    if (el === this.#here) return;
    const had = this.#here;
    this.#here = el;
    if (had) putBack(had, "tabindex");
    if (!el) return;
    put(el, "tabindex", "-1");
    // What has the keyboard in the app keeps it.
    if (!this.#doc!.hasFocus()) return;
    (el as HTMLElement).focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest" });
  }
  // -> whether it's done with.
  #moves(e: KeyboardEvent): boolean {
    if (this.typing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
    const doc = this.#doc!;
    // Tab may have gone on from there.
    if (doc.activeElement !== this.#here) this.#go(null);
    const on = this.#here;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const from = on ?? (doc.body.contains(doc.activeElement) ? doc.activeElement! : doc.body);
      const next = nextFrom(from, doc.body, e.key === "ArrowDown" ? 1 : -1);
      if (!next) return false;
      this.#of.down();
      this.#go(next);
    } else if (e.key === "Enter" && on) {
      this.#go(null);
      this.#open(on, null);
    } else return false;
    e.preventDefault();
    return true;
  }
  #mark(el: Element | null): void {
    if (el === this.#over) return;
    this.#over?.removeAttribute("data-or-over");
    this.#over = el;
    el?.setAttribute("data-or-over", "");
  }
  #click(e: MouseEvent): void {
    e.preventDefault();
    // It's being opened again, and this press goes on there.
    if (!this.#doc) return;
    const pressed = this.#pressed;
    this.#pressed = null;
    // By the keyboard, on a link or a button.
    if (/^(Enter| )$/.test(this.#key)) {
      this.#key = "";
      const on = e.target as Element;
      const says = this.typing ? undefined : [on, ...on.querySelectorAll("*")].find((x) => !bare(x));
      const words = says && lineAt(says, this.#doc!.body);
      return words ? this.#type(words, null) : undefined;
    }
    const on = e.composedPath().find((x) => (x as Element).localName === "a") as Element | undefined;
    const href = on && HREFS.map((name) => on.getAttribute(name)).find(Boolean);
    if (href && (e.metaKey || e.ctrlKey)) return this.#of.follow(href);
    const [x, y] = [e.clientX, e.clientY];
    // Some of its words selected, out to beside them, is no press there.
    if (this.typing?.contains(pressed as Node | null)) return;
    if (this.typing) this.#next = this.#beside(e);
    // Done with what was typed in first, which may draw some of it again: from the start, in a frame that's opened again,
    // where a picture is at another address by now.
    this.end();
    if (!this.#doc) return;
    this.#next = null;
    this.#mark(null);
    this.#open(this.#at(x, y), { x, y });
  }
  #open(on: Element | null, at: { x: number; y: number } | null): void {
    if (!on || on.matches("img,svg *,input,textarea")) this.#of.pressed(on, false);
    else this.#type(on as HTMLElement, at);
  }
  #type(box: HTMLElement, at: { x: number; y: number } | null): void {
    let join = `words ${++steps}`;
    const file = () => {
      const { path, files } = this.#of.shown();
      return files[path] ?? "";
    };
    const had = !!box.textContent!.trim();
    this.#words = editWords({ root: this.#doc!.documentElement, tree: this.#doc!, as: PAGE }, box, at, {
      html: file,
      write: (html, as) => {
        if (as === "apart") join = `words ${++steps}`;
        const kept = this.#of.write(html, join, as === "undone");
        if (as === "apart") join = `words ${++steps}`;
        return kept;
      },
      held: () => this.#keeps || this.#of.held(),
      key: (e) => {
        if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || keyOf(e) !== "k") return this.#pass(e);
        e.preventDefault();
        this.#of.links();
      },
      done: (lost, _, at) => {
        this.#words = null;
        if (lost) this.#of.say(lost === "others" ? "Somebody else changed those words." : IN_FILE);
        else if (had) {
          const html = file();
          const place = follow({ is: box.localName, ...at }, html);
          const rest = place && emptied(place);
          if (rest !== null && rest !== html) this.#of.write(rest, join, false);
        }
        this.#draw(true);
        this.#of.typed();
        // On from there, by the arrow keys.
        if (/^(Escape|Tab)$/.test(this.#key)) this.#go(this.at({ is: box.localName, ...at }));
      },
    });
    if (!this.#words) this.#of.say(IN_FILE);
    this.#of.pressed(this.#words ? box : null, !!this.#words);
  }
}
