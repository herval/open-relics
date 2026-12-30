// A component's preview as a picture of itself: its markup and its styles in the app's own page, with none of its scripts.
// project() decides what gets there, as for any HTML of a package. In a page it leaves fields out and lets links go
// nowhere. Here those are what there is to see, so they're drawn as they look, and nothing in the box can be used.

import { createElement, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { loaded } from "./component-page.js";
import type { Face } from "./faces.js";
import { resolvePath } from "./files.js";
import { contents, isTag, parseHtml, project, Shadow, tags, type Node, type Tag } from "./html.js";
import type { Files, Host } from "./registry.js";

export type Look = { css: string; faces: readonly Face[] };
/** How large it came out. `wide` only where it doesn't fit, and `ground` is what its body has behind it. */
export type Said = { height: number; wide: number; ground?: string };

const fields = /^(?:form|select|textarea)$/;
const boxes = /^(?:form|label|fieldset|legend|optgroup|output|menu|search|hgroup)$/;
const inputs =
  /^(?:search|email|url|tel|password|number|date|time|month|week|datetime-local|checkbox|radio|range|color|file|button|submit|reset)$/;
const marks = /^(?:(?:data|aria)-[\w.-]+|role|lang)$/;
const shapes = /^(?:svg|g|path|circle|ellipse|rect|line|polyline|polygon|text|tspan)$/;
const paints = /^(?:lineargradient|radialgradient|stop|defs|clippath|mask|symbol|use)$/;
const painted =
  /^(?:x|y|x1|y1|x2|y2|r|cx|cy|fx|fy|width|height|viewbox|offset|fill|stroke|mask|opacity|transform|stop-(?:color|opacity)|stroke-(?:width|linecap|linejoin|miterlimit|dasharray|dashoffset|opacity)|fill-(?:opacity|rule)|clip-(?:path|rule)|text-anchor|dominant-baseline|font-(?:size|weight|family)|letter-spacing|(?:clippath|gradient|mask)units|gradienttransform|spreadmethod|preserveaspectratio)$/;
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

// A window's measures are the box's own: it's a container for its size.
const inBox = (css: string) =>
  css.replace(/url\([^)]*\)|"[^"]*"|'[^']*'|(\d)[sld]?v(w|h|i|b|min|max)\b/gi, (all, digit?: string, side?: string) =>
    digit ? `${digit}cq${side}` : all,
  );
export const filesInBox = (files: Files): Files =>
  Object.fromEntries(Object.entries(files).map(([path, source]) => [path, /\.css$/i.test(path) ? inBox(source) : source]));

const unseen = /^(?:head|title|script|style|template|noscript|link|meta)$/;
const seen = /^(?:img|svg|hr|input|button|progress|meter|or-select|or-textarea)$/;
const shows = (nodes: Node[]): boolean =>
  nodes.some((node) => {
    if (node.type === "text") return !!node.data.trim();
    return isTag(node) && !unseen.test(node.name) && (seen.test(node.name) || shows(node.children));
  });

type StillOptions = { files: Files; host?: Host; tokens: Look; bundle: Look };

/** A preview, read. Nothing where only a script could draw it. */
function readStill(path: string, { files, host, tokens, bundle }: StillOptions) {
  const nodes = parseHtml(files[path]);
  const all = tags(nodes, () => true);
  for (const tag of all) {
    if (fields.test(tag.name)) tag.name = "or-" + tag.name;
    if (tag.attribs.style) tag.attribs.style = inBox(tag.attribs.style);
    if (tag.name === "style") for (const child of tag.children) if (child.type === "text") child.data = inBox(child.data);
  }
  // The bundle may draw an element of its own, which has a dash in its name.
  const own = Object.hasOwn(files, "components/bundle.js") ? /^script$|^(?!or-).+-/ : /^script$/;
  if (!shows(nodes) && all.some((tag) => own.test(tag.name))) return;
  const loads = new Set(all.map((tag) => resolvePath(loaded(tag) ?? "", path)));
  const under = [...(loads.has("tokens.css") ? [] : [tokens]), ...(loads.has("components/bundle.css") ? [] : [bundle])];
  const { body, page, styles, faces } = project(nodes, { files, host, from: path, transform: asItLooks });
  return {
    body: all.some((tag) => tag.name === "body") ? body : <div className="or-body">{body}</div>,
    page,
    css: under.map((look) => look.css).join("") + styles,
    faces: [...under.flatMap((look) => look.faces), ...faces],
  };
}

// As a browser has a page before anyone styles it, not as Shadow or the app has things.
const base =
  "*{box-sizing:revert}img,video{max-width:revert}" +
  ".or-body{margin:8px;font:16px/normal serif;color:#000;text-align:start;transition:none!important}";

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
    const body = root.querySelector(".or-body")!;
    const { host: box } = root.getRootNode() as ShadowRoot;
    function measure() {
      const looks = [root!, body].map((one) => getComputedStyle(one));
      const clear = /^(?:transparent|rgba\(.*, 0\))$/;
      const ground = looks.find((look) => look.backgroundImage !== "none" || !clear.test(look.backgroundColor));
      const { scrollHeight: height, scrollWidth, clientWidth } = box;
      tell({ height, wide: scrollWidth > clientWidth + 1 ? scrollWidth : 0, ground: ground?.background });
    }
    const watch = new ResizeObserver(measure);
    watch.observe(body);
    measure();
    return () => watch.disconnect();
  }, [root, still, theme, tell]);
  if (!still) return <p role="status">Drawn by a script, which doesn’t run here.</p>;
  return (
    <div className="or-ds-still" data-sized={sized || undefined} inert>
      <Shadow css={base + still.css} faces={still.faces} page={{ ...still.page, "data-theme": theme, ref: setRoot }}>
        {still.body}
      </Shadow>
    </div>
  );
}
