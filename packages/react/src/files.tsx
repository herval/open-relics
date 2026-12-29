import { useMemo, type ReactNode } from "react";
import { color } from "./colors.js";
import { record } from "./data.js";
import { natural, resolvePath } from "./paths.js";
import type { Files, Host, Rows } from "./registry.js";

export { color, natural, resolvePath };

export const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
export const number = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
export function jsonObject(source: string) {
  const data: unknown = JSON.parse(source);
  if (!record(data)) throw new Error("Expected a JSON object.");
  return data;
}

export function useRows(files: Files, host?: Host) {
  const source = files["rows.json"];
  const rows = host?.rows;
  return useMemo((): Rows | null => {
    if (rows !== undefined) return rows;
    try {
      return source === undefined ? {} : jsonObject(source);
    } catch {
      return null;
    }
  }, [source, rows]);
}

export function asset(ref: string, files: Files, host?: Host, from = "") {
  const image = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/i;
  const drawing = /^data:image\/svg\+xml;base64,[a-z0-9+/=]+$/i;
  if (image.test(ref)) return ref;
  // As a picture, an SVG runs no script and loads nothing. One written as text may have quotes, spaces and #.
  if (/^data:image\/svg\+xml[;,]/i.test(ref))
    return ref.replace(/[\s"'()<>#\\]/g, (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0"));
  let path = resolvePath(ref, from);
  if (!path) return;
  if (/^_blob\/[^/.]+$/.test(path)) {
    const prefix = path + ".";
    path = Object.keys(files).find((key) => key.startsWith(prefix)) ?? path;
  }
  const value = files[path];
  if (typeof value === "string" && (image.test(value) || drawing.test(value))) return value;
  return host?.assetUrl?.(path);
}

export function Link({
  href,
  host,
  files,
  from,
  navigate,
  children,
}: {
  href: string;
  host?: Host;
  files: Files;
  from?: string;
  navigate?: (path: string) => void;
  children: ReactNode;
}) {
  if (/^https?:\/\/|^mailto:/i.test(href)) {
    if (!host?.openLink) return <span>{children}</span>;
    return (
      <button type="button" className="or-text-link" onClick={() => host.openLink?.(href)}>
        {children}
      </button>
    );
  }
  const path = resolvePath(href, from);
  if (!path) return <span>{children}</span>;
  if (navigate && Object.hasOwn(files, path) && /\.html?$/i.test(path))
    return (
      <a
        href="#"
        onClick={(e) => {
          e.preventDefault();
          navigate(path);
        }}
      >
        {children}
      </a>
    );
  const local = files[path];
  const url =
    host?.assetUrl?.(path) ??
    (typeof local === "string" ? "data:text/plain;charset=utf-8," + encodeURIComponent(local) : undefined);
  if (!url) return <span>{children}</span>;
  return (
    <a download={path.split("/").pop()} href={url}>
      {children}
    </a>
  );
}
