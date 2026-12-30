import { slides } from "../framed.js";
import { opened } from "./open.js";
import type { OpenEditor, OpenProps } from "./types.js";

export * from "./types.js";

/** Opens the slide editor in this page, which is all its own: it needs `…/standalone/slides.css` too. */
export const openEditor = (props: OpenProps): Promise<OpenEditor> =>
  opened(slides, () => import("../frame/deck/main.js"), props);
