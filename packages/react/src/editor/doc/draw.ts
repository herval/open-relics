// The words of a line as the browser has them, to type in: a tag for how they look, and one that isn't typed in for each
// thing among them. The browser changes them there itself. What it made of them is read back, and drawn again only where that
// isn't how it would be drawn.

import { highlit, inked } from "../../colors.js";
import type { Sign } from "./table.js";
import type { DocMark } from "./ways.js";
import { alike, markOf, THING, type Mark, type Thing, type Words } from "./words.js";

/** Letters after one another that look the same, or one thing. */
interface Run {
  text: string;
  how: readonly Mark[];
  thing?: Thing;
  person?: boolean;
  /** Letters that are shown as one thing: one of the app's names, or the sign of an item in a cell. */
  own?: Shown;
  /** What the app marks here, the outermost first. */
  over: readonly DocMark[];
  /** None of the words: what the app has after these. */
  after?: DocMark;
}
export const NOTHING: readonly DocMark[] = [];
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
/** What's in a line and says nothing of it: a break where there would be no line to type in, and what the app has after words. */
export const isFiller = (node: Node): boolean => node instanceof HTMLElement && node.dataset.f !== undefined;
// The app's names, and the signs of a cell's list, by the letters that are written for them.
const owns = new WeakMap<Element, Shown>();
/** The letters that a part of a line is, when nobody types in it: undefined for any other. */
export const lettersIn = (node: Node): string | undefined =>
  isFiller(node) ? "" : isThing(node) ? THING : node instanceof HTMLElement ? owns.get(node)?.source : undefined;
/** One of the app's names in a line, or a sign of a cell's list. */
export const ownIn = (el: Element): Shown | undefined => owns.get(el);
// The marks of the app, and what it has after them.
const overs = new WeakMap<Element, DocMark>();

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
const sameOver = (a: Run, b: Run): boolean => a.over === b.over || (a.over.length === b.over.length && a.over.every(({ key }, i) => key === b.over[i].key));
const sameRun = (a: Run, b: Run): boolean =>
  !a.thing && !b.thing && !a.own && !b.own && !a.after && !b.after && !!a.person === !!b.person && sameHow(a, b) && sameOver(a, b);

/** The attributes that an app's mark has, without those that are the editor's own. */
export const attributesOf = ({ data = {} }: DocMark): [name: string, value: string][] =>
  Object.entries(data).flatMap(([name, value]) => (/^[bfnoptw]$/.test(name) ? [] : [[`data-${name}`, value]]));
const said = ({ className, title, style, data }: DocMark): string => JSON.stringify([className, title, style, data]);
// An element of the app's looks as the app has it.
function wear(el: HTMLElement, over: DocMark): void {
  const was = overs.get(el);
  overs.set(el, over);
  if (was && said(was) === said(over)) return;
  const set = (name: string, value: string | undefined) => (value ? el.setAttribute(name, value) : el.removeAttribute(name));
  if (was) for (const [name] of attributesOf(was)) el.removeAttribute(name);
  for (const [name, value] of attributesOf(over)) el.setAttribute(name, value);
  set("class", over.className);
  set("title", over.title);
  el.removeAttribute("style");
  for (const [name, value] of Object.entries(over.style ?? {})) el.style.setProperty(name, value);
}
// What stands after some words.
function follow(el: HTMLElement, over: DocMark): void {
  const was = overs.get(el);
  overs.set(el, over);
  if (was && was.after === over.after) return;
  const now = over.after!();
  if (el.childNodes.length !== 1 || !el.firstChild!.isEqualNode(now)) el.replaceChildren(now);
}

export type Letters = readonly [from: number, to: number];
/** Words that may name people, who are shown as such, or what the app has names for, and that the app may mark. */
export interface Peopled extends Words {
  readonly people?: readonly Letters[];
  /** The app's names, first to last. */
  readonly names?: readonly Letters[];
  /** Those of a cell's list, first to last. */
  readonly signs?: readonly Sign[];
  readonly over?: readonly DocMark[];
}
function runsOf(words: Peopled): Run[] {
  const out: Run[] = [];
  const people = words.people ?? [];
  // Of two that start together, the longer is around the other.
  const all = [...(words.over ?? [])].sort((a, b) => a.from - b.from || b.to - a.to);
  const starts = new Map([
    ...(words.names ?? []).map(([a, b]) => [a, [b, shownAs(words.text.slice(a, b))]] as const),
    ...(words.signs ?? []).map(({ at: [a, b], depth, shows }) => [a, [b, { kind: "sign", source: words.text.slice(a, b), says: shows, depth }]] as const),
  ] as [number, [to: number, own: Shown]][]);
  let p = 0;
  for (let i = 0, to = 0; i < words.text.length; i = to) {
    const [end, own] = starts.get(i) ?? [i + 1];
    to = end;
    while (people[p] && people[p][1] <= i) p++;
    const person = !own && !!people[p] && people[p][0] <= i;
    // A name is marked whole.
    const over = all.length ? all.filter((mark) => mark.from < to && i < mark.to) : NOTHING;
    const run: Run = { text: words.text.slice(i, to), how: words.marks[i], thing: words.things.get(i), person, own, over };
    const last = out.at(-1);
    // Two people after one another are two.
    if (last && sameRun(last, run) && !(person && people[p][0] === i)) last.text += run.text;
    else out.push(run);
    for (const after of over)
      if (after.after && after.to > i && after.to <= to) out.push({ text: "", how: [], over: NOTHING, after });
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
  const walk = (node: Node, how: readonly Mark[], person: boolean, over: readonly DocMark[]) => {
    if (node instanceof Text) {
      if (node.data) add({ text: node.data.replace(/\r\n?/g, "\n"), how, person, over });
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const thing = things.get(node);
    if (thing) return add({ text: THING, how, thing, over });
    const own = owns.get(node);
    if (own) return add({ text: own.source, how, own, over });
    const app = overs.get(node);
    if (isFiller(node)) {
      if (app) add({ text: "", how: [], over: NOTHING, after: app });
      // The browser's own copy of what the app had there.
      else if (node.localName !== "br") odd = true;
      return;
    }
    if (node.localName === "br") {
      odd = true;
      return add({ text: "\n", how, person, over });
    }
    // An app's may have any attributes.
    const mark = node.dataset.o === undefined ? markIn(node) : undefined;
    const is = isPerson(node);
    if (!app && ((!mark && !is) || (node.style.length && !node.dataset.c))) odd = true;
    // One that the browser made of a line, for what comes after it.
    if (/^(?:div|p|li|h\d|blockquote|pre)$/.test(node.localName) && runs.length && !runs.at(-1)!.text.endsWith("\n"))
      add({ text: "\n", how, person, over });
    const now = mark && !how.some((m) => alike(m, mark)) ? [...how, mark] : how;
    for (const child of node.childNodes) walk(child, now, person || is, app ? [...over, app] : over);
  };
  for (const child of el.childNodes) walk(child, [], false, NOTHING);
  // The last break is the browser's own way to have a line with nothing in it.
  const last = runs.at(-1);
  if (odd && el.lastChild instanceof HTMLBRElement && !isFiller(el.lastChild) && last?.text.endsWith("\n")) {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  return { runs, odd };
}
/** What a line says as it is now, and which of its letters are shown as one: the app's names, and a list's signs. */
export function saidIn(el: HTMLElement): Words & { readonly names: readonly Letters[] } {
  const marks: (readonly Mark[])[] = [];
  const all = new Map<number, Thing>();
  const own: Letters[] = [];
  let text = "";
  for (const run of runsIn(el).runs) {
    if (run.thing) all.set(text.length, run.thing);
    if (run.own) own.push([text.length, text.length + run.text.length]);
    for (let i = 0; i < run.text.length; i++) marks.push(run.how);
    text += run.text;
  }
  return { text, marks, things: all, names: own };
}
// The browser shows no line, and has no place to type, where there's nothing after a break, a thing, a name of the app's, a
// sign or what the app has there.
const filled = ({ text, names, signs, over }: Peopled): boolean =>
  !text ||
  text.endsWith("\n") ||
  text.endsWith(THING) ||
  names?.at(-1)?.[1] === text.length ||
  signs?.at(-1)?.at[1] === text.length ||
  !!over?.some(({ after, to }) => after && to === text.length);
const isBreak = (node: Node | null): boolean => node instanceof HTMLBRElement && isFiller(node);

/** What's shown among a line's words in an element of its own: a thing, a name of the app's, or a sign of a cell's list. */
export type Shown = Omit<Thing, "kind"> & { readonly kind: Thing["kind"] | "name" | "sign"; readonly depth?: number };
const shownAs = (name: string): Shown => ({ kind: "name", source: name, says: name.slice(1) });
/** Draws words in a line, where it doesn't have them. `dress`: what makes an element show a thing. -> whether it did. */
export function draw(el: HTMLElement, words: Peopled, dress: (el: HTMLElement, thing: Shown) => void): boolean {
  const wanted = runsOf(words);
  const { runs, odd } = runsIn(el);
  const same =
    !odd &&
    runs.length === wanted.length &&
    runs.every((run, i) => {
      const other = wanted[i];
      if (run.after || other.after) return run.after?.key === other.after?.key;
      if (run.thing || other.thing)
        return !!run.thing && !!other.thing && run.thing.source === other.thing.source && sameHow(run, other) && sameOver(run, other);
      if (run.own && other.own)
        return run.text === other.text && run.own.says === other.own.says && sameHow(run, other) && sameOver(run, other);
      return run.text === other.text && sameRun(run, other);
    });
  // Not those in what the app has there.
  const old = [...el.querySelectorAll<HTMLElement>("[data-t]")].filter(isThing);
  const called = [...el.querySelectorAll<HTMLElement>("[data-n]")].filter((one) => owns.has(one));
  const marked = [...el.querySelectorAll<HTMLElement>("[data-o]")].filter((one) => overs.has(one));
  if (same && (!filled(words) || isBreak(el.lastChild))) {
    for (const one of old) dress(one, things.get(one)!);
    for (const one of called) dress(one, owns.get(one)!);
    for (const one of marked) {
      const over = words.over?.find(({ key }) => key === overs.get(one)!.key);
      // One that has no letters any more.
      if (!over) continue;
      if (isFiller(one)) follow(one, over);
      else wear(one, over);
    }
    return false;
  }
  const top = document.createDocumentFragment();
  const open: { mark: Mark | DocMark | "person"; el: Node }[] = [];
  for (const run of wanted) {
    if (run.after) {
      const { after } = run;
      const one = marked.find((el) => isFiller(el) && overs.get(el)!.key === after.key) ?? document.createElement("span");
      one.contentEditable = "false";
      Object.assign(one.dataset, { f: "", o: after.key });
      follow(one, after);
      top.appendChild(one);
      open.length = 0;
      continue;
    }
    // The app's are around the letters themselves, so that they're to be seen in code and on a color.
    const how: (Mark | DocMark | "person")[] = [...run.how, ...run.over, ...(run.person ? (["person"] as const) : [])];
    let n = 0;
    while (n < open.length && open[n].mark === how[n] && how[n] !== "person") n++;
    open.length = n;
    for (const mark of how.slice(n)) {
      const made = mark === "person" || "key" in mark ? document.createElement("span") : elementOf(mark);
      if (mark === "person") {
        made.dataset.p = "";
        made.className = "or-chip";
      } else if ("key" in mark) {
        made.dataset.o = mark.key;
        wear(made, mark);
      }
      (open.at(-1)?.el ?? top).appendChild(made);
      open.push({ mark, el: made });
    }
    const into = open.at(-1)?.el ?? top;
    if (run.own) {
      const { own } = run;
      const k = called.findIndex((one) => owns.get(one)!.kind === own.kind && owns.get(one)!.source === own.source);
      const [one = document.createElement("span")] = k < 0 ? [] : called.splice(k, 1);
      one.contentEditable = "false";
      one.dataset.n = own.kind === "sign" ? "sign" : "";
      owns.set(one, own);
      dress(one, own);
      into.appendChild(one);
      continue;
    }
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
