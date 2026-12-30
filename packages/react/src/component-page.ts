// One component's preview as a page of its own with all that draws it inside, for a sandboxed frame. A frame with no origin
// loads nothing from the package, and nothing from the app either, not even by a blob: address.

import { DomUtils } from "htmlparser2";
import { address } from "./design-data.js";
import { asset, resolvePath } from "./files.js";
import { parseHtml, tags, type Tag } from "./html.js";
import { drawingIn, iconFiles, parsePreview, takeIcons } from "./preview-html.js";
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
// nobody outside can see. A link leads nowhere: this is a picture of one. A page's policy has no word against WebRTC that a
// browser goes by, so that goes.
const runtime = (theme: string) => `<script>(() => {
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;
  const set = (name) => { if (/^[\\w-]{1,64}$/.test(name)) document.documentElement.dataset.theme = name; };
  set("${/^[\w-]{1,64}$/.test(theme) ? theme : ""}");
  addEventListener("message", (e) => { if (e.source === parent && e.data?.relic === 1 && e.data.type === "theme") set(e.data.theme); });
  addEventListener("click", (e) => { if (e.composedPath().some((el) => /^a(?:rea)?$/.test(el.localName))) e.preventDefault(); }, true);
  // What's out of the flow, such as an open menu, is only seen where it goes past the window. It's kept in mind, or the
  // window would close on it again once it fits.
  let [past, across, soon] = [0, 0];
  const tell = () => {
    const { body, documentElement: page } = document;
    if (!body) return;
    if (across !== innerWidth) [past, across] = [0, innerWidth];
    const { bottom, height: own } = body.getBoundingClientRect();
    const ends = bottom + scrollY + (parseFloat(getComputedStyle(body).marginBottom) || 0);
    const flow = Math.max(ends, page.getBoundingClientRect().height);
    if (page.scrollHeight > Math.max(innerHeight, flow + 1)) past = page.scrollHeight;
    const wide = page.scrollWidth > innerWidth + 1 ? page.scrollWidth : 0;
    parent.postMessage({ relic: 1, type: "size", height: own || past ? Math.ceil(Math.max(flow, past)) : 0, wide, window: innerHeight }, "*");
  };
  const later = () => { clearTimeout(soon); soon = setTimeout(tell, 60); };
  // Not before its styles are in: a picture that's 2,400 px wide until then would be told of as that.
  addEventListener("DOMContentLoaded", () => {
    new ResizeObserver(tell).observe(document.body);
    new MutationObserver(later).observe(document.body, { attributes: true, childList: true, subtree: true });
  });
  addEventListener("resize", tell);
  addEventListener("load", later);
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
  // The pictures that couldn't be brought in, each by its whole address: a script can ask for that one and no other.
  const outside = new Set<string>();
  // Stylesheets can take each other in over and over. Each thing counts for its length and a little more.
  let room = 64e6;
  function counted(url: string) {
    if ((room -= url.length + 2e4) < 0) throw Error("Too much for one page.");
    return url;
  }

  /** A file of the package as an address with the file in it. `above`: the stylesheets it's in. */
  async function packed(ref: string, from: string, above: readonly string[] = []): Promise<string | undefined> {
    const file = resolvePath(ref, from);
    if (!file) return;
    const type = media[/\.(\w+)$/.exec(file)?.[1].toLowerCase() ?? ""];
    if (type && Object.hasOwn(files, file) && !files[file].startsWith("data:")) {
      if (type === media.css)
        return counted(inline(type, above.includes(file) ? "" : await styles(files[file], file, [...above, file])));
      // A drawing may have several views, and its address says which.
      const view = type === media.svg ? /#[\w-]+$/.exec(ref)?.[0] : "";
      return counted(inline(type, files[file]) + (view ?? ""));
    }
    const url = asset(ref, files, host, from);
    if (!url || url.startsWith("data:")) return url && counted(url);
    const bytes = kept.get(url) ?? fetched(url, file);
    kept.set(url, bytes);
    const taken = await bytes.catch(() => "");
    if (taken) return counted(taken);
    const { origin, pathname } = new URL(url, document.baseURI);
    // In a policy a path that ends in a slash is everything under it, and these signs end an address.
    if (/^https?:/.test(origin) && !pathname.endsWith("/"))
      outside.add(origin + pathname.replace(/[;,'&]/g, (sign) => "%" + sign.charCodeAt(0).toString(16)));
    return url;
  }

  // Strings and comments are matched first, so that nothing in one is taken for an address.
  const addresses =
    /\/\*[^]*?\*\/|(@import\s*)(?:"([^"\n]*)"|'([^'\n]*)')|url\(\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^"'()\s]+))\s*\)|"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'/gi;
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

  const nodes = parsePreview(files[path]);
  const icons = iconFiles(nodes, path).map(async (file) => [file, drawingIn(await packed("/" + address(file), ""))] as const);
  takeIcons(nodes, path, new Map(await Promise.all(icons)));
  const all = tags(nodes, () => true);
  const loads = new Set(all.map((tag) => resolvePath(loaded(tag) ?? "", path)));
  // The bundle needs its libraries first. Where the preview loads one itself, the bundle comes after that.
  const needs = all.filter((tag) => tag.name === "script" && libraries.includes(resolvePath(tag.attribs.src ?? "", path) ?? "")).at(-1);
  for (const tag of all) {
    const { attribs: a, name } = tag;
    for (const key of ["src", "poster", "href", "xlink:href"]) {
      if (!a[key] || (key === "href" && /^(?:a|area|base)$/.test(name))) continue;
      a[key] = (await packed(a[key], path)) ?? a[key];
    }
    if (name === "meta" && /^refresh$/i.test(a["http-equiv"] ?? "")) delete a["http-equiv"];
    if (a.srcset) {
      const each = a.srcset.split(/,\s+|(?<=\s[\d.]+[wx]),/).map(async (one) => {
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
    return Promise.all(missing.map((file) => packed("/" + address(file), "")));
  };
  const scripts = (urls: (string | undefined)[]) => urls.map((url) => `<script src="${url}"></script>`).join("");
  const sheets = await given(["tokens.css", "components/bundle.css"]);
  const first = scripts(await given(libraries));
  const bundle = scripts(await given(["components/bundle.js"]));
  if (needs) for (const node of parseHtml(bundle)) DomUtils.append(needs, node);
  const from = ["data:", ...outside].join(" ");
  const policy = [
    "default-src 'none'",
    "script-src 'unsafe-inline' data:",
    "style-src 'unsafe-inline' data:",
    "font-src data:",
    `img-src ${from}`,
    `media-src ${from}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
  // The policy comes before anything of the file's: what a file has ahead of its <head> would run without one. A browser
  // takes in an <html> or a <head> that comes later all the same.
  return (
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">` +
    runtime(theme) +
    sheets.map((url) => `<link rel="stylesheet" href="${url}">`).join("") +
    first +
    (needs ? "" : bundle) +
    DomUtils.getOuterHTML(nodes, { encodeEntities: "utf8" })
  );
}
