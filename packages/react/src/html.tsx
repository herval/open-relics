import { createElement, Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode, Ref } from "react";
import { createPortal } from "react-dom";
import { DomUtils, parseDocument } from "htmlparser2";
import { faceNames, loadFaces, withFaces, type Face } from "./faces.js";
import { asset, Link, resolvePath } from "./files.js";
import type { Files, Host } from "./registry.js";
import { rootCss } from "./shadow-css.js";
import { safeCss } from "./style.js";

export type Node = ReturnType<typeof parseDocument>["children"][number];
export type Tag = Extract<Node, { attribs: Record<string, string> }>;
export const isTag = (node: Node): node is Tag => "attribs" in node;
export const parseHtml = (html: string) => parseDocument(html).children;
/** The words in it, however deep they are: one that calls itself for each tag stops at some thousands. */
export function contents(tag: Node | Node[]) {
  let words = "";
  const left = [tag].flat().reverse();
  for (let node = left.pop(); node; node = left.pop()) {
    if (node.type === "text") words += node.data;
    else if ("children" in node) for (let i = node.children.length; i--; ) left.push(node.children[i]);
  }
  return words;
}
export const inner = (tag: Tag) => DomUtils.getInnerHTML(tag);
export function tags(nodes: Node[], match: (tag: Tag) => boolean) {
  return DomUtils.findAll(match, nodes);
}
/** Whether it's part of an `<x-embed>`, whose styles and words are for a frame of its own. */
export function embedded(tag: Tag) {
  let at = tag.parent;
  while (at && !(isTag(at) && at.name === "x-embed")) at = at.parent;
  return !!at;
}

const common = new Set(
  "article section main header footer nav div span h1 h2 h3 h4 h5 h6 p b i em strong del s u mark small sub sup br hr wbr pre code kbd samp blockquote time abbr dl dt dd ol ul li table thead tbody tfoot tr th td colgroup col caption details summary figure figcaption address aside bdi bdo q cite".split(
    " ",
  ),
);
const dropped = new Set([
  "script",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "head",
  "base",
  "meta",
  "title",
  "form",
  "audio",
  "video",
  "textarea",
  "select",
  "link",
  "style",
]);
const vectors = new Set("svg g path circle ellipse rect line polyline polygon text tspan".split(" "));
const svgProps = new Set(
  "x y width height r rx ry cx cy x1 y1 x2 y2 points d fill stroke opacity transform".split(" "),
);

type HtmlOptions = {
  files: Files;
  host?: Host;
  from?: string;
  navigate?: (path: string) => void;
  markdown?: boolean;
  css?: string;
  counters?: boolean;
  still?: boolean;
  faces?: Face[];
  transform?: (tag: Tag, children: ReactNode, props: Record<string, unknown>) => ReactNode | undefined;
};
/** What a page says on its <html>: its classes, its styles, the theme it picks. */
export type PageRoot = { className?: string; ref?: Ref<HTMLDivElement>; [name: string]: unknown };

// Parse inert data, then construct React elements from a positive list. No
// package-supplied event handlers, action URLs, raw HTML or executable tags.
const inTable = (parent: Node | null) => !!parent && isTag(parent) && /^(?:table|thead|tbody|tfoot|tr)$/.test(parent.name);

export function project(nodes: Node[], options: HtmlOptions) {
  const { host, files, navigate, from, markdown } = options;
  const faces: Face[] = [];
  options = { ...options, faces };
  let styles = "";
  let serial = 0;
  let page: PageRoot | undefined;
  if (!markdown) {
    styles = safeCss(options.css ?? "", options);
    for (const tag of tags(nodes, (t) => (t.name === "style" || t.name === "link") && !embedded(t))) {
      if (/^\s*print\s*$/i.test(tag.attribs.media ?? "")) continue;
      if (tag.name === "style") styles += safeCss(contents(tag), options);
      else if (tag.attribs.rel === "stylesheet") {
        const path = resolvePath(tag.attribs.href ?? "", from);
        if (path && Object.hasOwn(files, path)) styles += safeCss(files[path], { ...options, from: path });
      }
    }
  }
  function render(node: Node, depth: number, inSvg = false): ReactNode {
    if (depth > 100) return null;
    // Between a table's rows and cells there's no text: HTML has none there, and React says so.
    if (node.type === "text") return node.data.trim() || !inTable(node.parent) ? node.data : null;
    if (!isTag(node)) return null;
    const { name, attribs: a } = node;
    if (dropped.has(name)) return null;
    const svg = !markdown && (inSvg || name === "svg");
    const props: Record<string, unknown> = {};
    if (!markdown) {
      if (a.class) props.className = a.class;
      if (a.id) props.id = a.id;
      if (/^[\w-]{1,64}$/.test(a["data-theme"] ?? "")) props["data-theme"] = a["data-theme"];
      if (a.style) {
        const rules = safeCss(a.style, options, true);
        if (rules) {
          const id = String(serial++);
          props["data-or-node"] = id;
          // The ids only add weight: like the inline style it was, it wins over any rule of the package's.
          styles += ':is([data-or-node="' + id + '"],#_#_#_){' + rules + "}";
        }
      }
    }
    if (a.title) props.title = a.title;
    if (a.alt) props.alt = a.alt;
    if (a["aria-label"]) props["aria-label"] = a["aria-label"];
    if (a.dir && ["ltr", "rtl", "auto"].includes(a.dir)) props.dir = a.dir;
    if (name === "ol" && /^-?\d+$/.test(a.start)) props.start = Number(a.start);
    if (name === "td" || name === "th") {
      if (/^\d{1,3}$/.test(a.colspan)) props.colSpan = Number(a.colspan);
      if (/^\d{1,3}$/.test(a.rowspan)) props.rowSpan = Number(a.rowspan);
    }
    const children = node.children.map((child, i) => <Fragment key={i}>{render(child, depth + 1, svg)}</Fragment>);
    const replacement = options.transform?.(node, children, props);
    if (replacement !== undefined) return replacement;
    if (name === "body")
      return (
        <div {...props} className={"or-body " + (a.class ?? "")}>
          {children}
        </div>
      );
    // A page picks its theme on <html>, which a shadow tree doesn't have. Shadow draws an element in its place.
    if (name === "html") {
      page = props;
      return children;
    }
    if (svg) {
      if (!vectors.has(name)) return null;
      for (const [key, value] of Object.entries(a)) {
        if (svgProps.has(key) && /^[A-Za-z0-9 #.,%+\-()]+$/.test(value) && !/url\s*\(/i.test(value)) props[key] = value;
      }
      if (a.viewbox) props.viewBox = a.viewbox;
      if (/^\s*[\d.]+(?:px)?\s*$/.test(a["stroke-width"] ?? "")) props.strokeWidth = parseFloat(a["stroke-width"]) || 0;
      return createElement(name, props, children);
    }
    if (name === "img") {
      const src = asset(a.src ?? "", files, host, from);
      if (!src) return <span>{a.alt}</span>;
      return <img {...props} src={src} alt={a.alt ?? ""} />;
    }
    if (name === "a")
      return (
        <Link href={a.href ?? ""} navigate={navigate} from={from} files={files} host={host} looks={markdown ? undefined : props}>
          {children}
        </Link>
      );
    if (name === "button" && !markdown)
      return (
        <button type="button" disabled {...props}>
          {children}
        </button>
      );
    if (name === "input" && !markdown) return <input disabled placeholder={a.placeholder} aria-label={a.placeholder} />;
    if (common.has(name))
      return createElement(name, props, ["br", "hr", "wbr", "col"].includes(name) ? undefined : children);
    return children;
  }
  const body = nodes.map((node, i) => <Fragment key={i}>{render(node, 0)}</Fragment>);
  return { body, page, styles, faces };
}

const GROUND = ["image", "position", "size", "repeat", "origin", "clip"] as const;
/**
 * A browser paints a page's ground on all of what shows it, and not only where there's something on it: the one of its
 * <html>, or else of its <body>, which has none of its own then.
 */
function Ground({ root, of }: { root: ShadowRoot; of: readonly unknown[] }) {
  useLayoutEffect(() => {
    const { style } = root.host as HTMLElement;
    const [html, body] = [".or-root", ".or-body"].map((name) => root.querySelector<HTMLElement>(name));
    // As it's written, and at once.
    body?.style.removeProperty("background");
    body?.style.setProperty("transition", "none", "important");
    const looks = [html, body].map((el) => el && getComputedStyle(el));
    const alpha = (color: string) => (color === "transparent" ? 0 : Number(/^rgba\(.*, ([\d.]+)\)$|\/ ([\d.]+)\)$/.exec(color)?.slice(1).find(Boolean) ?? 1));
    const has = looks.find((one) => one && (one.backgroundImage !== "none" || alpha(one.backgroundColor) > 0));
    for (const name of ["color", "attachment", ...GROUND]) style.removeProperty(`background-${name}`);
    if (!has) return;
    for (const name of GROUND) style.setProperty(`background-${name}`, has.getPropertyValue(`background-${name}`));
    // It goes along with the page, unless it's to stay where it is.
    style.backgroundAttachment = has.backgroundAttachment.replace(/scroll/g, "local").replace(/fixed/g, "scroll");
    // What can be seen through is seen on white.
    const [color, k] = [has.backgroundColor, alpha(has.backgroundColor)];
    const over = /^rgba\(/.test(color) ? `rgb(${color.match(/[\d.]+/g)!.slice(0, 3).map((c) => Math.round(Number(c) * k + 255 * (1 - k)))})` : color;
    if (k > 0) style.backgroundColor = over;
    if (has === looks[1]) body!.style.setProperty("background", "none", "important");
  }, [root, ...of]);
  return null;
}

const subscribe = () => () => {};
type ShadowProps = {
  children: ReactNode;
  css: string;
  base?: string;
  faces?: readonly Face[];
  page?: PageRoot;
  isPage?: boolean;
};
/**
 * `css` calls its fonts by the names in `faces`, which the document loads. `base` is what its styles are on top of. `isPage`:
 * with a <body> of its own, and not a part of something.
 */
export function Shadow({ children, css: own, base = rootCss, faces = [], page, isPage = false }: ShadowProps) {
  // Keep SSR markup available for indexing, but mount interactive children only
  // once in the browser, after the shadow root exists.
  const server = useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  );
  const names = faceNames(faces);
  const css = withFaces(own, names);
  const fonts = [...names.values()].join();
  const ref = useRef<HTMLDivElement>(null);
  const [root, setRoot] = useState<ShadowRoot | null>(null);
  useEffect(() => loadFaces(ref.current!.ownerDocument, faces), [fonts]);
  useEffect(() => {
    const element = ref.current!;
    setRoot(element.shadowRoot ?? element.attachShadow({ mode: "open" }));
  }, []);
  return (
    <div className="or-shadow" ref={ref}>
      {root ? (
        createPortal(
          <>
            <style>{":host{display:block;contain:layout paint} " + base + css}</style>
            <div {...page} className={page?.className ? "or-root " + page.className : "or-root"}>
              {children}
            </div>
            {isPage && <Ground root={root} of={[css, page, children]} />}
          </>,
          root,
        )
      ) : server ? (
        <div hidden>{children}</div>
      ) : null}
    </div>
  );
}
