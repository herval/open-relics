import type { Face } from "./faces.js";
import { followed } from "./followed.js";
import type { Files, Host } from "./registry.js";
import { safeCss } from "./style.js";

export { followed };

/** What that system says in CSS, to go under the package's own, and the fonts it brings. */
export function designStyles(files: Files, host?: Host) {
  const at = followed(files);
  const faces: Face[] = [];
  const from = at + "/tokens.css";
  return { css: at ? safeCss(files[from], { files, host, from, faces }) : "", faces };
}
