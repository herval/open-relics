import { useMemo, type ReactNode } from "react";
import { color } from "./colors.js";
import { jsonObject, number, text } from "./data.js";
import { mediaType } from "./decode.js";
import { asset, natural, resolvePath } from "./paths.js";
import type { Files, Host, Rows } from "./registry.js";

export { asset, color, jsonObject, natural, number, resolvePath, text };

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

export function Link({
  href,
  host,
  files,
  from,
  navigate,
  looks,
  children,
}: {
  href: string;
  host?: Host;
  files: Files;
  from?: string;
  navigate?: (path: string) => void;
  /** What a package's own HTML has on it. Its rules are for an `a`, so it's one wherever it goes. */
  looks?: Record<string, unknown>;
  children: ReactNode;
}) {
  const nowhere = () => (looks ? <a {...looks}>{children}</a> : <span>{children}</span>);
  const to = (go: () => void) => (
    <a
      {...looks}
      href="#"
      onClick={(e) => {
        e.preventDefault();
        go();
      }}
    >
      {children}
    </a>
  );
  if (/^https?:\/\/|^mailto:/i.test(href)) {
    if (!host?.openLink) return nowhere();
    if (looks) return to(() => host.openLink?.(href));
    return (
      <button type="button" className="or-text-link" onClick={() => host.openLink?.(href)}>
        {children}
      </button>
    );
  }
  const path = resolvePath(href, from);
  if (!path) return nowhere();
  if (navigate && Object.hasOwn(files, path) && /\.html?$/i.test(path)) return to(() => navigate(path));
  const local = files[path];
  const written = (text: string) =>
    mediaType(path) && text.startsWith("data:") ? text : "data:text/plain;charset=utf-8," + encodeURIComponent(text);
  const url = host?.assetUrl?.(path) ?? (typeof local === "string" ? written(local) : undefined);
  if (!url) return nowhere();
  return (
    <a {...looks} download={path.split("/").pop()} href={url}>
      {children}
    </a>
  );
}
