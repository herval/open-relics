// One component's preview as a page of its own with all that draws it inside, for a sandboxed frame. A frame with no origin
// loads nothing from the package, and nothing from the app either, not even by a blob: address.

import { DomUtils } from "htmlparser2";
import { asset, resolvePath } from "./files.js";
import { parseHtml, tags, type Tag } from "./html.js";
import type { Files, Host } from "./registry.js";

const media: Record<string, string> = {
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  svg: "image/svg+xml",
};
const inline = (type: string, source: string) => `data:${type};charset=utf-8,${encodeURIComponent(source)}`;

async function fetched(url: string, path: string) {
  const answer = await fetch(url);
  if (!answer.ok) throw Error("Missing file.");
  const blob = await answer.blob();
  const type = blob.type || (/\.svg$/i.test(path) ? media.svg : "");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([blob], { type }));
  });
}

// First in the page: the theme that's picked, by whatever name the system gives it, and how large the component is, which
// nobody outside can see. A link leads nowhere: this is a picture of one.
const runtime = (theme: string) => `<script>(() => {
  const set = (name) => { if (/^[\\w-]{1,64}$/.test(name)) document.documentElement.dataset.theme = name; };
  set("${/^[\w-]{1,64}$/.test(theme) ? theme : ""}");
  addEventListener("message", (e) => { if (e.source === parent && e.data?.relic === 1 && e.data.type === "theme") set(e.data.theme); });
  addEventListener("click", (e) => { if (e.target.closest?.("a[href], area[href]")) e.preventDefault(); });
  const tell = () => {
    const { body, documentElement: page } = document;
    const ends = body.getBoundingClientRect().bottom + scrollY + (parseFloat(getComputedStyle(body).marginBottom) || 0);
    const height = Math.ceil(Math.max(ends, page.getBoundingClientRect().height));
    parent.postMessage({ relic: 1, type: "size", height, wide: page.scrollWidth > innerWidth + 1 ? page.scrollWidth : 0 }, "*");
  };
  addEventListener("DOMContentLoaded", () => { new ResizeObserver(tell).observe(document.body); tell(); });
  addEventListener("load", () => setTimeout(tell, 60));
})()</script>`;

/** What a tag loads: a stylesheet, or a script. */
export const loaded = ({ name, attribs: a }: Tag) =>
  name === "script" ? a.src : name === "link" && /(?:^|\s)stylesheet(?:\s|$)/i.test(a.rel ?? "") ? a.href : undefined;

export type PageOptions = {
  files: Files;
  host?: Pick<Host, "assetUrl">;
  /** What the package's bundle needs first, in this order. */
  libraries?: readonly string[];
  theme: string;
  /** What has been fetched, for the next component. */
  kept?: Map<string, Promise<string>>;
};

/**
 * `path` is a component's preview.html. The page has the package's tokens.css, bundle and libraries where the preview
 * doesn't load them itself, and a policy that lets it ask the web for nothing.
 */
export async function componentPage(path: string, { files, host, libraries = [], theme, kept = new Map() }: PageOptions) {
  // Where a picture can only be had from, when it couldn't be brought in.
  const origins = new Set<string>();

  /** A file of the package as an address with the file in it. `above`: the stylesheets it's in. */
  async function packed(ref: string, from: string, above: readonly string[] = []): Promise<string | undefined> {
    const file = resolvePath(ref, from);
    if (!file) return;
    const type = media[/\.(\w+)$/.exec(file)?.[1].toLowerCase() ?? ""];
    if (type && Object.hasOwn(files, file) && !files[file].startsWith("data:")) {
      if (type !== media.css) return inline(type, files[file]);
      return inline(type, above.includes(file) ? "" : await styles(files[file], file, [...above, file]));
    }
    const url = asset(ref, files, host, from);
    if (!url || url.startsWith("data:")) return url;
    const bytes = kept.get(url) ?? fetched(url, file);
    kept.set(url, bytes);
    try {
      return await bytes;
    } catch {
      const { origin } = new URL(url, document.baseURI);
      if (/^https?:/.test(origin)) origins.add(origin);
      return url;
    }
  }

  // Strings and comments are matched first, so that nothing in one is taken for an address.
  const addresses =
    /\/\*[^]*?\*\/|(@import\s+)(?:"([^"\n]*)"|'([^'\n]*)')|url\(\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^"'()\s]+))\s*\)|"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'/gi;
  async function styles(css: string, from: string, above: readonly string[] = []) {
    let out = "";
    let at = 0;
    for (const found of css.matchAll(addresses)) {
      const [all, start = "", ...refs] = found;
      const ref = refs.find((one) => one !== undefined);
      const url = ref && (await packed(ref, from, above));
      if (!url) continue;
      out += css.slice(at, found.index) + start + `url("${url.replace(/["\\\n]/g, encodeURIComponent)}")`;
      at = found.index + all.length;
    }
    return out + css.slice(at);
  }

  const nodes = parseHtml(files[path]);
  const all = tags(nodes, () => true);
  const loads = new Set(all.map((tag) => resolvePath(loaded(tag) ?? "", path)));
  for (const tag of all) {
    const { attribs: a, name } = tag;
    for (const key of ["src", "poster", "href", "xlink:href"]) {
      if (!a[key] || (key === "href" && /^(?:a|area|base)$/.test(name))) continue;
      a[key] = (await packed(a[key], path)) ?? a[key];
    }
    if (a.srcset) {
      const each = a.srcset.split(/,\s+/).map(async (one) => {
        const [ref, ...size] = one.trim().split(/\s+/);
        return [(await packed(ref, path)) ?? ref, ...size].join(" ");
      });
      a.srcset = (await Promise.all(each)).join(", ");
    }
    if (a.style) a.style = await styles(a.style, path);
    if (name === "style") for (const child of tag.children) if (child.type === "text") child.data = await styles(child.data, path);
  }

  const given = async (list: readonly string[]) => {
    const missing = list.filter((file) => Object.hasOwn(files, file) && !loads.has(file));
    return Promise.all(missing.map((file) => packed("/" + file.split("/").map(encodeURIComponent).join("/"), "")));
  };
  const sheets = await given(["tokens.css", "components/bundle.css"]);
  const scripts = await given([...libraries, "components/bundle.js"]);
  const from = ["data:", ...origins].join(" ");
  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline' data:",
    "style-src 'unsafe-inline' data:",
    `img-src ${from}`,
    `font-src ${from}`,
    `media-src ${from}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  const head = parseHtml(
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
      runtime(theme) +
      sheets.map((url) => `<link rel="stylesheet" href="${url}">`).join("") +
      scripts.map((url) => `<script src="${url}"></script>`).join(""),
  );
  const top = tags(nodes, (tag) => tag.name === "head")[0] ?? tags(nodes, (tag) => tag.name === "html")[0];
  const doctype = nodes.findIndex((node) => node.type === "directive" && /^!doctype$/i.test(node.name));
  if (top) top.children.unshift(...head);
  else nodes.splice(doctype + 1, 0, ...head);
  return (doctype < 0 ? "<!doctype html>" : "") + DomUtils.getOuterHTML(nodes, { encodeEntities: "utf8" });
}
