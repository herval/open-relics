import { createElement, Fragment, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { faceCss, type Face } from "../faces.js";
import { asset } from "../files.js";
import { inner, project, tags, type Tag } from "../html.js";
import type { Files, Host } from "../registry.js";
import { baseCss, icons, openSlide, type readDeck } from "../slides.js";
import type { Fonts } from "./fonts.js";
import type { Lost } from "./output.js";

type Slide = NonNullable<ReturnType<typeof openSlide>>;
export type Embed = { html: string; title: string };

// What a drawing may say of its lines, letters and arrowheads.
const vectorProps =
  "stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-opacity fill-opacity fill-rule text-anchor dominant-baseline font-size font-weight font-family font-style letter-spacing dx dy".split(
    " ",
  );
const camel = (name: string) => name.replace(/-(.)/g, (_, c: string) => c.toUpperCase());

/**
 * A place in the page, out of sight, where slides are drawn one after another so that they can be measured. `under` is
 * the CSS that goes before the deck's own, of the design system it follows.
 */
export function createPage(
  deck: ReturnType<typeof readDeck>,
  files: Files,
  host: Host,
  faces: Face[],
  under: string,
  fonts: Fonts,
  lose: (kind: Lost["kind"], name: string) => void,
) {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.inert = true;
  box.style.cssText = `all:initial;position:fixed;left:0;top:0;width:${deck.width}px;height:1080px;font:16px/1.45 Arial;opacity:0;pointer-events:none;z-index:-1;contain:strict`;
  // A shadow tree can't bring fonts of its own.
  const loaded = document.createElement("style");
  loaded.textContent = faceCss(faces);
  document.head.append(loaded);
  document.body.append(box);
  const shadow = box.attachShadow({ mode: "open" });
  const root = createRoot(shadow);
  // Counters that a slide itself raises go on from one to the next, as page numbers do.
  const raised = new Map<string, number>();

  async function draw({ section, groups }: Slide, place: number) {
    const clicks = new Map<Tag, Record<string, number>>();
    groups.forEach((group, i) =>
      group.forEach(({ tag, out }) =>
        clicks.set(tag, { ...clicks.get(tag), [out ? "data-or-leave" : "data-or-enter"]: i + 1 }),
      ),
    );
    const embeds: Embed[] = [];
    const blends = new Map(tags([section], (t) => /gradient$/.test(t.name)).map((t) => [t.attribs.id, blend(t)]));
    const vectors = new Set(tags([section], (t) => t.name === "svg").flatMap((svg) => tags([svg], () => true)));
    const slide = project([section], {
      files,
      host,
      css: files["deck.css"],
      counters: true,
      transform(tag, children, props) {
        const { name, attribs: a } = tag;
        const click = clicks.get(tag);
        if (click) Object.assign(props, click, { className: (props.className ?? "") + " visible" });
        if (name === "x-embed") {
          embeds.push({ html: inner(tag), title: a.title || a["aria-label"] || "" });
          return createElement("div", { ...props, "data-or-embed": embeds.length - 1 });
        }
        if (name === "x-icon") {
          const sign = icons.get((a.name ?? "").replace(/([a-z])(?=[A-Z])/g, "$1-").toLowerCase());
          if (!sign && a.name) lose("icon", a.name);
          return createElement("span", props, sign ?? children);
        }
        if (name === "details" && a.open !== undefined) props.open = true;
        if (name === "img" && !asset(a.src ?? "", files, host)) lose("picture", a.src || a.alt || "a picture");
        if (vectors.has(tag)) sayLines(a, props, blends);
        return replace(tag, children, props);
      },
    });
    const styles = under + slide.styles;
    // The fonts that deck.css or the slide itself declares.
    const news = faceCss(slide.faces);
    if (!loaded.textContent!.includes(news)) loaded.append(news);
    const counterReset = [...raised].map(([name, n]) => `${name} ${n}`).join(" ") || "none";
    flushSync(() =>
      root.render(
        createElement(
          Fragment,
          null,
          createElement(
            "style",
            null,
            `:host{display:block} :where(.or-root,.or-body){display:contents} img{max-width:100%} *{box-sizing:border-box} ${baseCss} .or-line{flex:none;border:3px solid transparent} .or-over{position:absolute;inset:0} ${styles} *,*::before,*::after{animation:none!important;transition:none!important} [data-or-before]::before,[data-or-after]::after{content:none!important} [data-or-letter]::first-letter{all:unset!important}`,
          ),
          createElement(
            "div",
            { key: place, style: { height: "100%", counterReset } },
            createElement("div", { className: "or-root" }, createElement("div", { className: "or-body" }, slide.body)),
          ),
        ),
      ),
    );
    const drawn = shadow.querySelector("section")!;
    // Laying it out is what makes the page ask for its fonts.
    drawn.getBoundingClientRect();
    await document.fonts.ready;
    await Promise.all(Array.from(drawn.querySelectorAll("img"), (image) => image.decode().catch(() => {})));
    settle(drawn, fonts, styles, raised, place);
    return { section: drawn, embeds };
  }
  function close() {
    root.unmount();
    box.remove();
    loaded.remove();
  }
  return { draw, close };
}

/** The elements of a deck that aren't HTML's, as ones to measure. */
function replace({ name, attribs: a }: Tag, children: ReactNode, props: Record<string, unknown>) {
  const own = (kind: string) => ({ ...props, className: `${props.className ?? ""} ${kind}` });
  if (name === "aside") return null;
  if (name === "a") return createElement("a", { ...props, "data-or-href": a.href }, children);
  if (name === "x-shape") return createElement("div", { ...own("or-shape"), "data-kind": a.kind }, children);
  if (name === "x-connector")
    return createElement("div", { ...own(a.x1 ? "or-line or-over" : "or-line"), "data-or-line": JSON.stringify(a) });
  return undefined;
}
/** Adds what the reader leaves out of a drawing: dashes, where letters stand, arrowheads, gradients. */
function sayLines(a: Record<string, string>, props: Record<string, unknown>, blends: Map<string, string>) {
  for (const key of vectorProps) if (a[key]) props[camel(key)] = a[key];
  const heads = ["start", "end"].filter((end) => a["marker-" + end]);
  if (heads.length) props["data-or-heads"] = heads.join(" ");
  if (a.preserveaspectratio) props.preserveAspectRatio = a.preserveaspectratio;
  const fill = blends.get(/url\(\s*["']?#([^"')\s]+)/.exec(a.fill ?? a.style ?? "")?.[1] ?? "");
  if (fill) props["data-or-fill"] = fill;
}
/** A gradient that a drawing defines, the way CSS writes one. */
function blend(tag: Tag) {
  const { x1 = "0", y1 = "0", x2 = "1", y2 = "0" } = tag.attribs;
  const at = (value: string) => parseFloat(value) / (value.endsWith("%") ? 100 : 1) || 0;
  const angle = (Math.atan2(at(y2) - at(y1), at(x2) - at(x1)) * 180) / Math.PI + 90;
  const stops = tags(tag.children, (t) => t.name === "stop").map(({ attribs }) => {
    const said = (key: string) =>
      attribs[key] ?? new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*([^;]+)`).exec(attribs.style ?? "")?.[1];
    const clear = 100 - 100 * Number(said("stop-opacity") ?? 1);
    return `color-mix(in srgb,${said("stop-color") ?? "#000"},transparent ${clear}%) ${at(attribs.offset ?? "0") * 100}%`;
  });
  return tag.name === "radialgradient" ? `radial-gradient(${stops})` : `linear-gradient(${angle}deg,${stops})`;
}

/** Gives a drawn slide the fonts it will have, and turns what CSS adds around an element into elements. */
function settle(section: Element, fonts: Fonts, styles: string, raised: Map<string, number>, place: number) {
  // What's folded away has a place in the page all the same.
  for (const folded of section.querySelectorAll("details:not([open])")) {
    const [shown] = folded.getElementsByTagName("summary");
    for (const node of [...folded.childNodes]) if (node !== shown) node.remove();
  }
  const all = [section, ...section.querySelectorAll("*")].filter((el): el is HTMLElement | SVGElement => "style" in el);
  for (const el of all) {
    const list = getComputedStyle(el).fontFamily;
    const name = `"${fonts.choose(list)}"`;
    if (list !== name) el.style.setProperty("font-family", name, "important");
  }
  const added: {
    style: Map<string, string>;
    el: Element;
    side: "before" | "after";
    words: (string | HTMLElement)[];
  }[] = [];
  const counts = new Map([...raised].map(([name, n]) => [name, [n]]));
  const pairs = (value: string) =>
    Array.from(value.matchAll(/([\w-]+) (-?\d+)/g), ([, name, n]): [string, number] => [name, Number(n)]);
  function count(style: CSSStyleDeclaration, own: string[]) {
    for (const [name, n] of pairs(style.counterReset)) {
      counts.set(name, [...(counts.get(name) ?? []), n]);
      own.push(name);
    }
    const last = (name: string, change: (n: number) => number) => {
      const list = counts.get(name) ?? [];
      counts.set(name, [...list.slice(0, -1), change(list.at(-1) ?? 0)]);
    };
    for (const [name, n] of pairs(style.counterIncrement)) last(name, (value) => value + n);
    for (const [name, n] of pairs(style.counterSet)) last(name, () => n);
  }
  function words(content: string) {
    const said: (string | HTMLElement)[] = [];
    for (const [, quoted, kind, list, quote] of content.matchAll(
      /"((?:[^"\\]|\\.)*)"|(counters?)\(([^)]*)\)|(open|close)-quote/g,
    )) {
      if (quoted !== undefined) said.push(quoted.replace(/\\(.)/g, "$1"));
      else if (quote) said.push(quote === "open" ? "“" : "”");
      else {
        const [name, ...more] = list.split(/,\s*/);
        const values = counts.get(name) ?? [0];
        const style = more.at(kind === "counters" ? 1 : 0) ?? "";
        const shown = (kind === "counters" ? values : values.slice(-1)).map((n) => numeral(n, style));
        const one = shown.join(more[0]?.replace(/^"|"$/g, "") ?? "");
        // A slide's own number stays right in PowerPoint when slides move.
        if (Number(one) === place && raised.has(name))
          said.push(Object.assign(document.createElement("or-number"), { textContent: one }));
        else said.push(one);
      }
    }
    return said;
  }
  function visit(el: Element): string[] {
    const own: string[] = [];
    const style = getComputedStyle(el);
    if (style.display === "none") return own;
    count(style, own);
    if (el === section) for (const [name] of pairs(style.counterIncrement)) raised.set(name, counts.get(name)!.at(-1)!);
    const beside = (side: "before" | "after") => {
      const look = getComputedStyle(el, "::" + side);
      if (look.content === "none" || look.content === "normal" || look.display === "none") return;
      count(look, own);
      added.push({ style: read(look), el, side, words: words(look.content) });
    };
    beside("before");
    const below = Array.from(el.children).flatMap((child) => (child instanceof SVGElement ? [] : visit(child)));
    beside("after");
    // A counter goes on through what follows its element, and ends with their parent.
    for (const name of below) counts.set(name, counts.get(name)!.slice(0, -1));
    return own;
  }
  visit(section);
  const letters = /:first-letter/.test(styles) ? all.flatMap((el) => letterOf(el) ?? []) : [];
  if (!added.length && !letters.length) return;
  // One more child is one that rules such as :first-child and + count, so what was there keeps its look.
  const fragile = /:(?:first|last|only|nth|empty)|[+~]/.test(styles);
  const before = fragile ? all.map((el) => read(getComputedStyle(el))) : [];
  const make = (style: Map<string, string>) => {
    const part = document.createElement("or-part");
    for (const [name, value] of style) part.style.setProperty(name, value, "important");
    return part;
  };
  for (const { style, el, side, words } of added) {
    const part = make(style);
    part.append(...words);
    if (side === "before") el.prepend(part);
    else el.append(part);
  }
  for (const { el, side } of added) el.setAttribute("data-or-" + side, "");
  for (const { style, el, letter } of letters) {
    letter.surroundContents(make(style));
    el.setAttribute("data-or-letter", "");
  }
  before.forEach((was, i) => {
    const now = getComputedStyle(all[i]);
    const changed = [...was].filter(([name, value]) => now.getPropertyValue(name) !== value);
    for (const [name, value] of changed) all[i].style.setProperty(name, value, "important");
  });
}
/** The letter that a text starts with, when it has a look of its own. */
function letterOf(el: Element) {
  const style = getComputedStyle(el, "::first-letter");
  const own = getComputedStyle(el);
  if (
    style.float === "none" &&
    (["fontSize", "fontWeight", "color"] as const).every((name) => style[name] === own[name])
  )
    return;
  const node = Array.from(el.childNodes).find((node) => node.textContent?.trim());
  const [all, space] = /^(\s*)\p{P}*[^\s\p{P}]\p{M}*/u.exec(node instanceof Text ? node.data : "") ?? [];
  if (all === undefined) return;
  const letter = document.createRange();
  letter.setStart(node!, space.length);
  letter.setEnd(node!, all.length);
  return { el, style: read(style), letter };
}
const read = (style: CSSStyleDeclaration) =>
  new Map(
    Array.from(style, (name) => [name, style.getPropertyValue(name)] as const).filter(([name]) => name !== "content"),
  );

function numeral(n: number, style: string) {
  if (style === "decimal-leading-zero") return String(n).padStart(2, "0");
  const letters = /^(lower|upper)-(?:alpha|latin)$/.exec(style)?.[1];
  if (letters && n > 0 && n < 27) return String.fromCharCode((letters === "lower" ? 96 : 64) + n);
  if (/-roman$/.test(style) && n > 0 && n < 4000) {
    const signs: [number, string][] = [
      [1000, "M"],
      [900, "CM"],
      [500, "D"],
      [400, "CD"],
      [100, "C"],
      [90, "XC"],
      [50, "L"],
      [40, "XL"],
      [10, "X"],
      [9, "IX"],
      [5, "V"],
      [4, "IV"],
      [1, "I"],
    ];
    let roman = "";
    for (const [value, sign] of signs) for (; n >= value; n -= value) roman += sign;
    return style.startsWith("lower") ? roman.toLowerCase() : roman;
  }
  return String(n);
}
