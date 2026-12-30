// The words of a line as the browser has them, to type in: a tag for how they look, and one that isn't typed in for each
// thing among them. The browser changes them there itself. What it made of them is read back, and drawn again only where that
// isn't how it would be drawn.

import { highlit, inked } from "../../colors.js";
import { alike, markOf, THING, type Mark, type Thing, type Words } from "./words.js";

/** Letters after one another that look the same, or one thing. */
interface Run {
  text: string;
  how: readonly Mark[];
  thing?: Thing;
  person?: boolean;
}
const TAGS: Record<string, Mark["t"]> = {
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  s: "s",
  strike: "s",
  del: "s",
  code: "code",
  a: "link",
  u: "u",
  mark: "mark",
  sup: "sup",
  sub: "sub",
  span: "span",
};
const things = new WeakMap<Element, Thing>();
/** What an element in a line is, when it's one thing and not words. */
export const thingIn = (el: Element): Thing | undefined => things.get(el);
export const isThing = (node: Node): node is HTMLElement => node instanceof HTMLElement && things.has(node);
export const isFiller = (node: Node): boolean => node instanceof HTMLElement && node.dataset.f !== undefined;

function elementOf(mark: Mark): HTMLElement {
  const el = document.createElement(mark.t === "link" ? "a" : mark.t);
  if (mark.c) {
    el.dataset.c = mark.c;
    if (mark.t === "mark") el.dataset.filled = "";
    for (const [key, value] of Object.entries((mark.t === "span" ? inked(mark.c) : highlit(mark.c)) ?? {}))
      el.style.setProperty(key.replace(/[A-Z]/, "-$&").toLowerCase(), value);
  }
  if (mark.t === "link") {
    // Without an address of its own: whoever presses it is asked first, whatever the browser would do.
    el.dataset.h = mark.href;
    if (mark.title) el.title = mark.title;
    if (mark.auto) el.dataset.auto = "";
  }
  return el;
}
function markIn(el: HTMLElement): Mark | undefined {
  const t = TAGS[el.localName];
  if (!t) return undefined;
  const { c, h, auto } = el.dataset;
  if (t === "link") return h === undefined ? undefined : markOf({ t, href: h, ...(el.title && { title: el.title }), ...(auto !== undefined && { auto: true }) });
  if (t === "span" && !c) return undefined;
  return markOf({ t, ...(c && { c }) });
}
const isPerson = (el: HTMLElement): boolean => el.dataset.p !== undefined;
const sameRun = (a: Run, b: Run): boolean =>
  !a.thing && !b.thing && !!a.person === !!b.person && a.how.length === b.how.length && a.how.every((m, i) => alike(m, b.how[i]));

/** Words that may name people, who are shown as such. */
export type Peopled = Words & { readonly people?: readonly (readonly [number, number])[] };
function runsOf(words: Peopled): Run[] {
  const out: Run[] = [];
  const people = words.people ?? [];
  let p = 0;
  for (let i = 0; i < words.text.length; i++) {
    while (people[p] && people[p][1] <= i) p++;
    const person = !!people[p] && people[p][0] <= i;
    const run: Run = { text: words.text[i], how: words.marks[i], thing: words.things.get(i), person };
    const last = out.at(-1);
    // Two people after one another are two.
    if (last && sameRun(last, run) && !(person && people[p][0] === i)) last.text += run.text;
    else out.push(run);
  }
  return out;
}
/** What's in a line now. `odd`: something in it isn't as it's drawn here. */
function runsIn(el: HTMLElement): { runs: Run[]; odd: boolean } {
  const runs: Run[] = [];
  let odd = false;
  const add = (run: Run) => {
    const last = runs.at(-1);
    if (last && sameRun(last, run)) last.text += run.text;
    else runs.push(run);
  };
  const walk = (node: Node, how: readonly Mark[], person: boolean) => {
    if (node instanceof Text) {
      if (node.data) add({ text: node.data.replace(/\r\n?/g, "\n"), how, person });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const thing = things.get(node);
    if (thing) return add({ text: THING, how, thing });
    if (node.localName === "br") {
      if (isFiller(node)) return;
      odd = true;
      return add({ text: "\n", how, person });
    }
    const mark = markIn(node);
    const is = isPerson(node);
    if ((!mark && !is) || (node.style.length && !node.dataset.c)) odd = true;
    // One that the browser made of a line, for what comes after it.
    if (/^(?:div|p|li|h\d|blockquote|pre)$/.test(node.localName) && runs.length && !runs.at(-1)!.text.endsWith("\n"))
      add({ text: "\n", how, person });
    const own = mark && !how.some((m) => alike(m, mark)) ? [...how, mark] : how;
    for (const child of node.childNodes) walk(child, own, person || is);
  };
  for (const child of el.childNodes) walk(child, [], false);
  // The last break is the browser's own way to have a line with nothing in it.
  const last = runs.at(-1);
  if (odd && el.lastChild instanceof HTMLBRElement && !isFiller(el.lastChild) && last?.text.endsWith("\n")) {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  return { runs, odd };
}
/** What a line says as it is now. */
export function saidIn(el: HTMLElement): Words {
  const marks: (readonly Mark[])[] = [];
  const all = new Map<number, Thing>();
  let text = "";
  for (const run of runsIn(el).runs) {
    if (run.thing) all.set(text.length, run.thing);
    for (let i = 0; i < run.text.length; i++) marks.push(run.how);
    text += run.text;
  }
  return { text, marks, things: all };
}
// The browser shows no line, and has no place to type, where there's nothing after a break or a thing.
const filled = ({ text }: Words): boolean => !text || text.endsWith("\n") || text.endsWith(THING);

/** Draws words in a line, where it doesn't have them. `dress`: what makes an element show a thing. -> whether it did. */
export function draw(el: HTMLElement, words: Peopled, dress: (el: HTMLElement, thing: Thing) => void): boolean {
  const wanted = runsOf(words);
  const { runs, odd } = runsIn(el);
  const same =
    !odd &&
    runs.length === wanted.length &&
    runs.every((run, i) => {
      const other = wanted[i];
      if (run.thing || other.thing) return !!run.thing && !!other.thing && run.thing.source === other.thing.source && sameHow(run, other);
      return run.text === other.text && sameRun(run, other);
    });
  const old = [...el.querySelectorAll<HTMLElement>("[data-t]")];
  if (same && (!filled(words) || (el.lastChild && isFiller(el.lastChild)))) {
    for (const one of old) dress(one, things.get(one)!);
    return false;
  }
  const top = document.createDocumentFragment();
  const open: { mark: Mark | "person"; el: Node }[] = [];
  for (const run of wanted) {
    const how: (Mark | "person")[] = run.person ? [...run.how, "person"] : [...run.how];
    let n = 0;
    while (n < open.length && open[n].mark === how[n] && how[n] !== "person") n++;
    open.length = n;
    for (const mark of how.slice(n)) {
      const made = mark === "person" ? document.createElement("span") : elementOf(mark);
      if (mark === "person") {
        made.dataset.p = "";
        made.className = "or-chip";
      }
      (open.at(-1)?.el ?? top).appendChild(made);
      open.push({ mark, el: made });
    }
    const into = open.at(-1)?.el ?? top;
    if (!run.thing) {
      into.appendChild(document.createTextNode(run.text));
      continue;
    }
    // One that's there already stays, with what it has loaded.
    const { thing } = run;
    const k = old.findIndex((one) => things.get(one)!.source === thing.source);
    const [had] = k < 0 ? [] : old.splice(k, 1);
    const one = had ?? document.createElement("span");
    if (!had) {
      one.contentEditable = "false";
      one.dataset.t = thing.kind;
    }
    things.set(one, thing);
    dress(one, thing);
    into.appendChild(one);
  }
  if (filled(words)) {
    const br = document.createElement("br");
    br.dataset.f = "";
    top.appendChild(br);
  }
  el.replaceChildren(top);
  return true;
}
const sameHow = (a: Run, b: Run): boolean => a.how.length === b.how.length && a.how.every((m, i) => alike(m, b.how[i]));
