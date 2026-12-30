// @open-relics/react as a host: its readers in a page, and each component in a sandboxed frame as its README has it.

import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { decodeFiles, designData, readDesignSystem } from "@open-relics/react";
import { filesOf } from "../check.mjs";

const at = new URL("../../packages/react/", import.meta.url);
const app = await build({
  stdin: {
    resolveDir: at.pathname,
    loader: "jsx",
    contents: `
      import { createRoot } from "react-dom/client";
      import { RelicView, decodeFiles, designSystem, officialReaders } from "@open-relics/react";
      import "@open-relics/react/styles.css";
      const { given, theme, frames } = window.asked;
      const renderFrame = ({ kind, title, html }) =>
        kind === "component" ? <iframe title={title} sandbox="allow-scripts" srcDoc={html} /> : undefined;
      const { files, assetUrl, paths } = decodeFiles(given);
      const host = { assetUrl, paths, theme: theme === "dark" ? "dark" : "light", openLink() {}, renderFrame: frames ? renderFrame : undefined };
      const readers = [...officialReaders, designSystem];
      createRoot(document.querySelector("main")).render(<RelicView files={files} host={host} readers={readers} />);
      // A theme that isn't the app's own is one that somebody picks.
      if (!/^(?:light|dark)$/.test(theme)) setTimeout(() => {
        const named = [...document.querySelectorAll("button")].find((one) => one.textContent.toLowerCase() === theme);
        named?.click();
      }, 100);
    `,
  },
  bundle: true,
  minify: true,
  write: false,
  outdir: "out",
  jsx: "automatic",
});
const [js, css] = [".js", ".css"].map((end) => app.outputFiles.find(({ path }) => path.endsWith(end)).text);

const { version } = JSON.parse(readFileSync(new URL("package.json", at), "utf8"));
const followers = ["slides", "page", "canvas", "doc", "sheet", "whiteboard", "dashboard"];
const noPath = "the page in the frame has no address of its own. An app with a server opens frame.path there instead";
export const react = (frames) => ({
  name: `@open-relics/react ${version}${frames ? "" : ", with no frames"}`,
  levels: { "design-system": frames ? ["Reader", "Host"] : ["Reader"], ...Object.fromEntries(followers.map((type) => [type, ["Reader"]])) },
  misses: { "previews: own-fetch": noPath, "previews: own-import": noPath },
  read(folder) {
    const { files, ...host } = decodeFiles(filesOf(folder));
    const { components, pictures, ...said } = designData(readDesignSystem(files["design-system.json"]), files, host);
    return {
      ...said,
      components: components.map(({ about, ...part }) => ({ ...part, subtitle: about })),
      pictures: pictures.map((group) => ({ ...group, files: group.files.map(({ name }) => name) })),
    };
  },
  open(folder, theme) {
    const given = Object.fromEntries(Object.entries(filesOf(folder)).map(([path, body]) => [path, body.toString("base64")]));
    const asked = JSON.stringify({ given, theme, frames }).replace(/</g, "\\u003c");
    const html = `<!doctype html><meta charset="utf-8"><title>App</title>
      <meta http-equiv="Content-Security-Policy" content="frame-src 'none'">
      <style>${css}</style><main></main>
      <script>window.asked = ${asked}</script><script>${js.replace(/<\/script/g, "<\\/script")}</script>`;
    return { html };
  },
});
export default react(true);
