import { useMemo, useState } from "react";
import { parseHtml, project, Shadow, tags } from "./html.js";
import { defineReader, type Files, type Host } from "./registry.js";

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
  const { body, page, styles, faces, hasBody } = useMemo(() => {
    const nodes = parseHtml(source ?? "");
    return { ...project(nodes, { files, host, from: path, navigate }), hasBody: tags(nodes, ({ name }) => name === "body").length > 0 };
  }, [source, files, host, path, navigate]);
  if (typeof source !== "string") return <p role="alert">Missing {path}.</p>;
  return (
    <Shadow css={styles} faces={faces} page={page} isPage>
      {/* A page needn't say where its body is: it has one. */}
      {hasBody ? body : <div className="or-body">{body}</div>}
    </Shadow>
  );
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

export const page = defineReader({ marker: "index.html", read: (html) => html, View: Page });
