import { useMemo, type ReactNode } from "react";
import { record } from "./data.js";
import type { Files, Host, Rows } from "./registry.js";

export const text = (value: unknown, fallback = "") => (typeof value === "string" ? value : fallback);
export const number = (value: unknown, fallback = 0) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;
export const natural = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });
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

export function asset(ref: string, files: Files, host?: Host, from = "") {
  const image = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/=]+$/i;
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
  if (typeof value === "string" && image.test(value)) return value;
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

const hues: Record<string, string> = {
  white: "#ffffff",
  gray: "#e4e8ea",
  red: "#ffd5ce",
  orange: "#ffdcbb",
  yellow: "#fff0a3",
  peach: "#ffdccb",
  pink: "#ffdaec",
  green: "#c6efd7",
  teal: "#c6efef",
  blue: "#cfdefd",
  purple: "#e3d7fb",
};
const inks: Record<string, string> = {
  ink: "#243336",
  blue: "#2358a7",
  green: "#186245",
  purple: "#7444ab",
  terracotta: "#a74932",
  red: "#a43836",
};
export function color(value: unknown, fallback: string, ink = false) {
  const map = ink ? inks : hues;
  return typeof value === "string"
    ? /^#[a-f0-9]{3,8}$/i.test(value)
      ? value
      : Object.hasOwn(map, value)
        ? map[value]
        : fallback
    : fallback;
}
