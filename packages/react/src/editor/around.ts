// What an app gives an editor, and what the editor asks of the page it's in. No React.

import { asset } from "../paths.js";
import type { Files, Host } from "../registry.js";
import type { Look } from "./messages.js";
import type { Of, RelicChange } from "./session.js";

export interface EditorProps {
  files: Files;
  host?: Host;
  /**
   * Each change, as it's made. `files` is what you passed with the change in it: keep it, and pass it back as `files`. What
   * you pass that isn't what you were given is taken as somebody else's change, and shows in the editor. Another package
   * needs an editor of its own: give each a `key`.
   *
   * Return a promise when keeping it takes a while: the editor hands you the next change once that's done, with all that
   * was made since. Let it give what's saved now: the files, or `{ files, rows }` when you keep the rows yourself. When
   * somebody else was first, that's theirs, and you get both. When it fails, the editor hands you the change again later,
   * for as long as it's on the page. What was typed last may come just after it's taken off.
   *
   * Throw a `Refused` for one that you won't have, with why: the editor takes that change back, and says so.
   *
   * Without `onChange` nobody can change anything, as with `readOnly`.
   */
  onChange?: (files: Files, change: RelicChange) => unknown;
  /** It's only looked at. */
  readOnly?: boolean;
  /** Who is editing: the author of the sticky notes they add. */
  user?: string;
  theme?: "light" | "dark";
  /**
   * Where to open, and where to go once it's another: a page's or an element's id on a whiteboard, a slide's, a tab's or a
   * cell's in a sheet (`t1/r5/b`), or a file's path for a page, a canvas, whose screens are files, or any package's files.
   */
  at?: string;
  /** On a whiteboard, slides or a sheet, they went to another page, slide or tab. For a link to it, pass it as `at`. */
  onPlace?: (at: string) => void;
  /**
   * Keeps a picture that somebody puts on a whiteboard or a slide, when yours aren't in `files`. -> what it has as `src`
   * there from then on, which your `assetUrl` knows. What it throws is said to them.
   */
  onPicture?: (picture: Blob) => Promise<string>;
  /**
   * Keeps a file that somebody puts in a doc, a dashboard, a page or a canvas, when yours aren't in `files`. -> what names it
   * from then on: a path, or an address. What it throws is said to them. Null: nobody can put one in.
   */
  onFile?: ((file: File) => Promise<string>) | null;
  /**
   * Which of a page's, a canvas's or a dashboard's files are text to change, by path. Without it, all but the pictures, fonts,
   * sounds and the like that `decodeFiles` leaves out of `files`.
   */
  isText?: (path: string) => boolean;
  /**
   * What somebody types in a file that your app goes by, such as `relic.json`, waits until it's right, and isn't in `files`
   * before. -> which those are now, by path, and what's wrong in each: for an app that saves when somebody says so.
   */
  onHeld?: (held: Readonly<Record<string, string>>) => void;
  /** A file for them to keep, such as a sheet's tab as CSV. Without it, the browser downloads it. */
  onSave?: (file: File) => void;
  /**
   * Where what calculates a sheet's formulas is: `engineUrl` of `@open-relics/formulas`, a package of its own. It's loaded
   * once a sheet has a formula. Without it, formulas keep the values they have, and nobody can add one.
   */
  engineUrl?: string;
}

export const lookFrom = ({ theme = "light", user = "", onChange, readOnly, engineUrl }: EditorProps): Look => ({
  theme,
  user,
  edit: !!onChange && !readOnly,
  formulas: !!engineUrl,
});
type Own = Pick<Of, "engine" | "full" | "there" | "ready" | "here">;
/** `now`: what the app gives it by then. */
export const around = (now: () => EditorProps, own: Own): Of => ({
  ...own,
  change: (files, change) => now().onChange?.(files, change),
  open: (url) => now().host?.openLink?.(url),
  url: (ref, files) => asset(ref, files, now().host),
  keep: (picture) => now().onPicture?.(picture),
  file: (file) => now().onFile?.(file),
  attaches: () => now().onFile !== null,
  at: (place) => now().onPlace?.(place),
  held: (held) => now().onHeld?.(held),
  save(name, text) {
    const file = new File([text], name, { type: "text/csv;charset=utf-8" });
    (now().onSave ?? download)(file);
  },
});
function download(file: File): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
