// A component's preview as a picture of itself: its markup and its styles in the app's own page, with none of its scripts.
// project() decides what gets there, as for any HTML of a package. In a page it leaves fields out and lets links go
// nowhere. Here those are what there is to see, so they're drawn as they look, and nothing in the box can be used.

import { createElement, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { loaded } from "./component-page.js";
import { address } from "./design-data.js";
import type { Face } from "./faces.js";
import { asset, resolvePath } from "./files.js";
import { contents, isTag, project, Shadow, tags, type Node, type Tag } from "./html.js";
import { drawingIn, iconFiles, parsePreview, takeIcons } from "./preview-html.js";
import type { Asked } from "./preview-size.js";
import type { Files, Host } from "./registry.js";

export type Look = { css: string; faces: readonly Face[] };
/** How large it came out, what its body has behind it, and whether a script would draw more of it. */
export type Said = Asked & { ground?: string; partly?: boolean };

const fields = /^(?:form|select|textarea)$/;
const boxes = /^(?:form|label|fieldset|legend|optgroup|output|menu|search|hgroup|ins|var|data|dfn|picture|ruby|rt|rp)$/;
const inputs =
  /^(?:search|email|url|tel|password|number|date|time|month|week|datetime-local|checkbox|radio|range|color|file|button|submit|reset)$/;
const marks = /^(?:(?:data|aria)-[\w.-]+|role|lang)$/;
const shapes = /^(?:svg|g|path|circle|ellipse|rect|line|polyline|polygon|text|tspan)$/;
const paints = /^(?:lineargradient|radialgradient|stop|defs|clippath|mask|symbol|use|pattern|marker)$/;
const painted =
  /^(?:x|y|dx|dy|x1|y1|x2|y2|r|cx|cy|fx|fy|width|height|viewbox|offset|fill|stroke|mask|opacity|transform|stop-(?:color|opacity)|stroke-(?:width|linecap|linejoin|miterlimit|dasharray|dashoffset|opacity)|fill-(?:opacity|rule)|clip-(?:path|rule)|text-anchor|dominant-baseline|font-(?:size|weight|family)|letter-spacing|(?:clippath|gradient|mask|pattern|patterncontent|marker)units|(?:gradient|pattern)transform|spreadmethod|preserveaspectratio|marker-(?:start|mid|end)|marker(?:width|height)|ref[xy]|orient)$/;
// HTML's parser gives a drawing's names in small letters.
const capitals: Record<string, string> = {
  viewbox: "viewBox",
  clippath: "clipPath",
  clippathunits: "clipPathUnits",
  maskunits: "maskUnits",
  lineargradient: "linearGradient",
  radialgradient: "radialGradient",
  gradientunits: "gradientUnits",
  gradienttransform: "gradientTransform",
  patternunits: "patternUnits",
  patterncontentunits: "patternContentUnits",
  patterntransform: "patternTransform",
  markerunits: "markerUnits",
  markerwidth: "markerWidth",
  markerheight: "markerHeight",
  refx: "refX",
  refy: "refY",
  spreadmethod: "spreadMethod",
  preserveaspectratio: "preserveAspectRatio",
};
const inReact = (name: string) => capitals[name] ?? name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

function asItLooks(tag: Tag, children: ReactNode, props: Record<string, unknown>): ReactNode | undefined {
  const { attribs: a } = tag;
  const name = tag.name.replace(/^or-/, "");
  const has = (key: string) => Object.hasOwn(a, key);
  for (const [key, value] of Object.entries(a)) if (marks.test(key) && !(key in props)) props[key] = value;
  if (has("hidden")) props.hidden = true;
  if (shapes.test(name) || paints.test(name)) {
    for (const [key, value] of Object.entries(a)) {
      const here = /^url\(\s*["']?#[\w-]+["']?\s*\)$/.test(value);
      if (painted.test(key) && (here || (/^[\w\s#.,%+\-()]+$/.test(value) && !/url\s*\(/i.test(value))))
        props[inReact(key)] = value;
    }
    const ref = a.href ?? a["xlink:href"] ?? "";
    if (name === "use" && /^#[\w-]+$/.test(ref)) props.href = ref;
    return paints.test(name) ? createElement(inReact(name), props, children) : undefined;
  }
  for (const key of ["disabled", "multiple"]) if (has(key)) props[key] = true;
  for (const key of ["placeholder", "min", "max", "step", "size", "rows", "cols"]) if (a[key]) props[key] = a[key];
  if (name === "a") return createElement(name, { ...props, href: has("href") ? "#" : undefined }, children);
  if (name === "button") return createElement(name, { ...props, type: "button" }, children);
  if (name === "input") {
    if (a.type === "hidden") return null;
    const type = inputs.test(a.type ?? "") ? a.type : "text";
    return <input {...props} type={type} defaultValue={type === "file" ? undefined : a.value} defaultChecked={has("checked")} />;
  }
  if (name === "textarea") return <textarea {...props} defaultValue={contents(tag).replace(/^\n/, "")} />;
  if (name === "select") {
    const picked = tags(tag.children, (one) => one.name === "option" && Object.hasOwn(one.attribs, "selected"));
    const values = picked.map((one) => one.attribs.value ?? contents(one).trim());
    return createElement(name, { ...props, defaultValue: props.multiple ? values : values[0] }, children);
  }
  if (name === "option") return createElement(name, { ...props, value: a.value }, contents(tag).trim());
  if (name === "progress" || name === "meter") return createElement(name, { ...props, value: a.value }, children);
  if (name === "details" || name === "dialog") return createElement(name, { ...props, open: has("open") }, children);
  if (name === "img") for (const key of ["width", "height"]) if (/^\d{1,5}$/.test(a[key] ?? "")) props[key] = a[key];
  return boxes.test(name) ? createElement(name, props, children) : undefined;
}

const unseen = /^(?:head|title|script|style|template|noscript|link|meta)$/;
const seen = /^(?:img|svg|hr|input|button|progress|meter|or-select|or-textarea)$/;
function shows(nodes: Node[]) {
  const left = [...nodes];
  for (let node = left.pop(); node; node = left.pop()) {
    if (node.type === "text" ? node.data.trim() : isTag(node) && seen.test(node.name)) return true;
    if (isTag(node) && !unseen.test(node.name)) for (const child of node.children) left.push(child);
  }
  return false;
}

type StillOptions = { files: Files; host?: Host; tokens: Look; bundle: Look };

/** A preview, read. Nothing where only a script could draw it. */
function readStill(path: string, { files, host, tokens, bundle }: StillOptions) {
  const nodes = parsePreview(files[path]);
  // An app that has its files at addresses of its own has none of their words here.
  const icons = iconFiles(nodes, path).map((file) => [file, files[file] ?? drawingIn(asset(address(file), files, host))] as const);
  takeIcons(nodes, path, new Map(icons));
  const all = tags(nodes, () => true);
  // The bundle may draw an element of its own, which has a dash in its name.
  const partly = Object.hasOwn(files, "components/bundle.js") && all.some((tag) => tag.name.includes("-"));
  if (!shows(nodes) && (partly || all.some((tag) => tag.name === "script"))) return;
  for (const tag of all) if (fields.test(tag.name)) tag.name = "or-" + tag.name;
  const loads = new Set(all.map((tag) => resolvePath(loaded(tag) ?? "", path)));
  const under = [...(loads.has("tokens.css") ? [] : [tokens]), ...(loads.has("components/bundle.css") ? [] : [bundle])];
  const { body, page, styles, faces } = project(nodes, { files, host, from: path, transform: asItLooks, still: true });
  return {
    body: all.some((tag) => tag.name === "body") ? body : <div className="or-body">{body}</div>,
    page,
    css: under.map((look) => look.css).join("") + styles,
    faces: [...under.flatMap((look) => look.faces), ...faces],
    partly,
  };
}

/** The names that styles use and may not set. Without a word on them, one is what the app has by the same name. */
export const unset = (css: string) =>
  [...new Set(css.match(/--(?:[\w-]|\\.)+/g))].map((name) => name + ":initial;").join("");

// As a browser has a page before anyone styles it, not as the app has things. Its box is as wide as its window, and a rem of it
// is the size of its own <html>. It's a picture, so what moves is at its end, and stays where it is. The first layer gives way
// to all that the page says, in a layer or not, but for what's important in it, which nothing gets past.
const base =
  ":host{font-size:medium;min-height:100%;container:or-window/inline-size}@layer or-base{" +
  ".or-root{all:initial;visibility:inherit;display:flow-root;--or-rem:16px}.or-root:not([dir]){direction:ltr}" +
  // The ground round it takes the body's color, so that has to be there at once.
  ".or-body{margin:8px;transition:none!important}" +
  "*,::before,::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;" +
  "view-transition-name:none!important}}";

type StillProps = StillOptions & { path: string; theme: string; sized: boolean; tell: (said: Said) => void };

/** `sized`: the box has the height that the preview asks for, rather than the one it comes to. */
export function Still({ path, theme, sized, tell, files, host, tokens, bundle }: StillProps) {
  const still = useMemo(
    () => readStill(path, { files, host, tokens, bundle }),
    [path, files, host?.assetUrl, tokens, bundle],
  );
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!root) return;
    const body = root.querySelector<HTMLElement>(".or-body") ?? root;
    const box = (root.getRootNode() as ShadowRoot).host as HTMLElement;
    // As a frame's page does it: what's out of the flow is only seen where it goes past the box, and is kept in mind.
    let [past, across] = [0, 0];
    function measure() {
      const looks = [root!, body].map((one) => getComputedStyle(one));
      root!.style.setProperty("--or-rem", looks[0].fontSize);
      const clear = /^(?:transparent|rgba\(.*, 0\))$/;
      const ground = looks.find((look) => look.backgroundImage !== "none" || !clear.test(look.backgroundColor));
      const { scrollHeight, clientHeight, scrollWidth, clientWidth } = box;
      if (across !== clientWidth) [past, across] = [0, clientWidth];
      const scale = box.getBoundingClientRect().width / box.offsetWidth || 1;
      const flow = root!.getBoundingClientRect().height / scale;
      if (scrollHeight > Math.max(clientHeight, flow + 1)) past = scrollHeight;
      tell({
        height: body.offsetHeight || past ? Math.ceil(Math.max(flow, past)) : 0,
        wide: scrollWidth > clientWidth + 1 ? scrollWidth : 0,
        window: clientHeight,
        ground: ground?.background,
        partly: still!.partly,
      });
    }
    const watch = new ResizeObserver(measure);
    for (const el of [body, box]) watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, [root, still, theme, tell]);
  if (!still) return <p role="status">Drawn by a script, which doesn’t run here.</p>;
  return (
    <div className="or-ds-still" data-sized={sized || undefined} inert>
      <Shadow
        base={`:host{${unset(still.css)}}` + base}
        css={still.css}
        faces={still.faces}
        page={{ ...still.page, "data-theme": theme, ref: setRoot }}
      >
        {still.body}
      </Shadow>
    </div>
  );
}
