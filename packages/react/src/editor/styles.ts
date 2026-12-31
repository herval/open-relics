// The stylesheets that a deck is drawn with, as the reader has them (style.ts, design.ts): its own, under those the ones of
// the design system that it follows, and what any of them imports. The frame gets them with the slides: it has no files to
// load them from. No DOM here.

import { followed } from "../followed.js";
import { resolvePath } from "../paths.js";
import type { Files } from "../registry.js";

export const DECK_CSS = "deck.css";
/** Whether it may be one of them, or say which they are. */
export const isStyle = (path: string): boolean => path === "relic.json" || /\.css$/i.test(path);

const NAMED = `"([^"]*)"|'([^']*)'`;
/** What a stylesheet names in it: one of the three has it. */
export const URLS = new RegExp(`url\\(\\s*(?:${NAMED}|([^"'()\\s]+))\\s*\\)`, "gi");
// The first of those that it imports, after what may come before that, and what else is said of it.
const IMPORT = new RegExp(
  `^(?:\\s|/\\*[^]*?\\*/|@charset[^;]*;)*@import\\s*(?:url\\(\\s*(?:${NAMED}|([^"')\\s]+))\\s*\\)|${NAMED})([^;]*);`,
  "i",
);

// One, after those that it imports: each file once, none from the web, and none with a condition.
function* sheets(files: Files, path: string, taken = new Set<string>()): Generator<string> {
  taken.add(path);
  let css = files[path];
  for (let found = IMPORT.exec(css); found; found = IMPORT.exec(css)) {
    css = css.slice(found[0].length);
    const [said, when] = [found.slice(1, 6), found[6]];
    const at = resolvePath(said.find((ref) => ref) ?? "", path);
    if (at && !when.trim() && Object.hasOwn(files, at) && !taken.has(at)) yield* sheets(files, at, taken);
  }
  // What it names is by its own folder, and a slide's by the deck's.
  if (path.includes("/"))
    css = css.replace(URLS, (all, a?: string, b?: string, c?: string) => {
      const ref = a ?? b ?? c ?? "";
      return !ref || /^(data:|#)/i.test(ref) ? all : `url("${encodeURI(resolvePath(ref, path) ?? "")}")`;
    });
  yield css;
}
/** In the order in which they're drawn: `system` goes under all of `css`. */
export function stylesOf(files: Files): { system: string[]; css: string[] } {
  const at = followed(files);
  return {
    system: at ? [...sheets(files, `${at}/tokens.css`)] : [],
    css: Object.hasOwn(files, DECK_CSS) ? [...sheets(files, DECK_CSS)] : [],
  };
}
