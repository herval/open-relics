import type { Files, Host } from "./registry.js";

// Names in order, with the numbers in them as numbers: e9 before e10.
export const natural = new Intl.Collator("en", { numeric: true }).compare;

// Paths passed to host code are always package relative. ../ is allowed in a
// link only while resolving from a nested file and cannot escape the package.
export function resolvePath(ref: string, from = ""): string | undefined {
  let path;
  try {
    path = decodeURIComponent(ref.split(/[?#]/, 1)[0]);
  } catch {
    return;
  }
  if (!path || /[\\:\u0000-\u001f]/.test(path) || path.startsWith("//")) return;
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const name of path.split("/")) {
    if (!name || name === ".") continue;
    if (name === "..") {
      if (!parts.length) return;
      parts.pop();
      continue;
    }
    if (name.startsWith(".") || name === "node_modules") return;
    parts.push(name);
  }
  return parts.join("/") || undefined;
}

/** What plays, by its name. */
export const VIDEO = /\.(?:mp4|m4v|webm|mov)$/i;
export const SOUND = /\.(?:mp3|m4a|aac|wav|ogg)$/i;

const quoted = (url: string) => url.replace(/[\s"'()<>#\\]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"));
// The last few drawings that are there as text, by that: a page may ask for each at every letter that's typed in it.
const drawings = new Map<string, string>();
function drawing(text: string): string {
  let url = drawings.get(text);
  if (url) return url;
  url = "data:image/svg+xml;charset=utf-8," + quoted(encodeURIComponent(text));
  if (drawings.size >= 60) drawings.delete(drawings.keys().next().value!);
  drawings.set(text, url);
  return url;
}
/** Where a browser has one of a package's files from, by what names it there. */
export function asset(ref: string, files: Files, host?: Pick<Host, "assetUrl" | "pictureUrl">, from = "") {
  const image = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/i;
  const other = /^data:(?:image\/svg\+xml|(?:audio|video)\/[\w.+-]+);base64,[a-z0-9+/=]+$/i;
  if (image.test(ref)) return ref;
  // As a picture, an SVG runs no script and loads nothing. One written as text may have quotes, spaces and #.
  if (/^data:image\/svg\+xml[;,]/i.test(ref)) return quoted(ref);
  if (/^https?:\/\//i.test(ref)) return host?.pictureUrl?.(ref);
  let path = resolvePath(ref, from);
  if (!path) return;
  if (/^_blob\/[^/.]+$/.test(path)) {
    const prefix = path + ".";
    path = Object.keys(files).find((key) => key.startsWith(prefix)) ?? path;
  }
  const value = files[path];
  if (typeof value === "string" && (image.test(value) || other.test(value))) return value;
  // An app may have its drawings as text, for somebody to change.
  if (typeof value === "string" && /\.svg$/i.test(path) && /<svg[\s>]/i.test(value)) return drawing(value);
  return host?.assetUrl?.(path);
}
