import { record } from "../data.js";
import { decodeFiles } from "../decode.js";
import { jsonObject, text } from "../files.js";
import type { Files } from "../registry.js";
import { docToDocx, type DocxOptions } from "./docx.js";
import type { OfficeFile } from "./output.js";
import { deckToPptx } from "./pptx.js";

// The page that the command opens in Chrome: it takes the package from the command and gives the Office file back.

/** Letters that a deck takes from Google Fonts, so that its lines are as wide here as where it's shown. */
async function loadFaces(files: Files) {
  const { faces } = jsonObject(files["deck.json"]);
  const links = (record(faces) ? Object.values(faces) : [])
    .map((face) => text(record(face) && face.href))
    .filter((href) => /^https:\/\/fonts\.googleapis\.com\/css2\?[^\s"'<>]+$/.test(href));
  const load = (href: string) =>
    new Promise((done) => {
      const link = Object.assign(document.createElement("link"), {
        rel: "stylesheet",
        href,
        onload: done,
        onerror: done,
      });
      document.head.append(link);
      setTimeout(done, 10_000);
    });
  await Promise.all(links.map(load));
}

async function make(): Promise<OfficeFile> {
  const { input, page } = (await (await fetch("package")).json()) as {
    input: Record<string, string>;
    page: DocxOptions["page"];
  };
  const { files, assetUrl } = decodeFiles(input);
  if (files["deck.json"] === undefined) return docToDocx(files, { assetUrl, page });
  await loadFaces(files);
  return deckToPptx(files, { assetUrl });
}

const send = (about: object, bytes: Uint8Array = new Uint8Array()) =>
  fetch("done", { method: "POST", body: new Blob([JSON.stringify(about) + "\n", bytes as BlobPart]) });
make().then(
  ({ bytes, ...about }) => send(about, bytes),
  (error: unknown) => send({ error: error instanceof Error ? error.message : String(error) }),
);
