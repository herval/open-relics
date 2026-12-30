import type { Files } from "./registry.js";

const media = new Map(
  Object.entries({
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    svg: "image/svg+xml",
    mp4: "video/mp4",
    webm: "video/webm",
    mov: "video/quicktime",
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    m4a: "audio/mp4",
    woff: "font/woff",
    woff2: "font/woff2",
    ttf: "font/ttf",
    otf: "font/otf",
    pdf: "application/pdf",
    zip: "application/zip",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  }),
);
/** What a file is that isn't text, by its name. */
export const mediaType = (path: string): string | undefined => media.get(path.split(".").at(-1)!.toLowerCase());
const toBytes = (input: string) => Uint8Array.from(atob(input), (c) => c.charCodeAt(0));
function toBase64(bytes: Uint8Array) {
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}

/**
 * The files' bytes, to write or to zip: what decodeFiles took, with the pictures and files that an editor added, which are in
 * `files` as `data:` URLs. `paths`: only these, such as the ones that a change names.
 */
export function encodeFiles(files: Files, paths: readonly string[] = Object.keys(files)): Record<string, Uint8Array> {
  const encoder = new TextEncoder();
  const out: Record<string, Uint8Array> = Object.create(null);
  for (const path of paths) {
    if (!Object.hasOwn(files, path)) continue;
    const data = mediaType(path) && /^data:[^;,]+;base64,/.exec(files[path]);
    out[path] = data ? toBytes(files[path].slice(data[0].length)) : encoder.encode(files[path]);
  }
  return out;
}

type Decoded = { files: Files; assetUrl: (path: string) => string | undefined };
/** Convert an already authorized and size-checked directory. Strings are always base64. */
export function decodeFiles(input: Readonly<Record<string, string | Uint8Array>>): Decoded & { paths: string[] } {
  const files: Record<string, string> = Object.create(null);
  const assets = new Map<string, string>();
  const decoder = new TextDecoder();
  for (const [path, value] of Object.entries(input)) {
    if (
      !path ||
      /[\\\u0000-\u001f]/.test(path) ||
      path.split("/").some((s) => !s || s.startsWith(".") || s === "node_modules")
    )
      throw Error("Invalid package path.");
    const mime = mediaType(path);
    if (!mime) {
      files[path] = decoder.decode(typeof value === "string" ? toBytes(value) : value);
      continue;
    }
    const base64 = typeof value === "string" ? value : toBase64(value);
    if (!/^[a-z0-9+/]*={0,2}$/i.test(base64)) throw Error("Invalid base64 asset.");
    const url = "data:" + mime + ";base64," + base64;
    assets.set(path, url);
    if (path.startsWith("_blob/")) assets.set(path.slice(0, path.lastIndexOf(".")), url);
  }
  return { files, assetUrl: (path) => assets.get(path), paths: Object.keys(input) };
}
