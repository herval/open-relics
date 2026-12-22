import { useMemo, useState } from "react";
import { parseHtml, project, Shadow } from "./html.js";
import { defineReader, type Files, type Host, type Frame } from "./registry.js";

export function StaticHtml({
  files,
  host,
  path,
  navigate,
}: {
  files: Files;
  host?: Host;
  path: string;
  navigate?: (path: string) => void;
}) {
  const source = files[path];
  const { body, styles } = useMemo(
    () => project(parseHtml(source ?? ""), { files, host, from: path, navigate }),
    [source, files, host, path, navigate],
  );
  if (typeof source !== "string") return <p role="alert">Missing {path}.</p>;
  return <Shadow css={styles}>{body}</Shadow>;
}

export function Page({ files, host, kind = "page" }: { files: Files; host?: Host; kind?: "page" | "dashboard" }) {
  const [path, open] = useState("index.html");
  if (!Object.hasOwn(files, "index.html")) return <p role="alert">Missing index.html.</p>;
  const frame = host?.renderFrame?.({ kind, path: "index.html", files, title: kind === "page" ? "Page" : "Dashboard" });
  if (frame !== undefined) return <>{frame}</>;
  if (host?.renderPage) return <>{host.renderPage(files)}</>;
  return (
    <section className="or-page">
      {path !== "index.html" && (
        <button type="button" className="or-button" onClick={() => open("index.html")}>
          Home
        </button>
      )}
      <StaticHtml
        files={files}
        host={host}
        path={path}
        navigate={(next) => {
          if (/\.html?$/i.test(next)) open(next);
        }}
      />
    </section>
  );
}

export function Live({ frame, host }: { frame: Extract<Frame, { kind: "live" | "embed" }>; host?: Host }) {
  const output = host?.renderFrame?.(frame);
  if (output === undefined) return <span role="status">Live block unavailable.</span>;
  return <>{output}</>;
}

export const page = defineReader({ marker: "index.html", read: (html) => html, View: Page });
