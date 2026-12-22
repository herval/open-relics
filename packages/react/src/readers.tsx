import { RegisteredView, type Files, type Reader, type Host } from "./registry.js";
import { canvas } from "./canvas.js";
import { slides } from "./slides.js";
import { sheet } from "./sheet.js";
import { whiteboard } from "./whiteboard.js";
import { dashboard } from "./dashboard.js";
import { doc } from "./doc.js";
import { page } from "./page.js";

export const officialReaders: readonly Reader[] = Object.freeze([
  canvas,
  slides,
  sheet,
  whiteboard,
  dashboard,
  doc,
  page,
]);

export function RelicView({
  files,
  host,
  readers = officialReaders,
}: {
  files: Files;
  host?: Host;
  readers?: readonly Reader[];
}) {
  return <RegisteredView files={files} readers={readers} host={host} />;
}
