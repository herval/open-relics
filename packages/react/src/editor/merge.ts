// What somebody changed in a package, put in it as it is by now: by its rows, as an open editor does with what somebody else
// changed. No React and no DOM.

import type { Files } from "../registry.js";
import { Plain, Unreadable, type Form, type State } from "./form.js";
import { JsonFile } from "./json.js";
import { applied, changesIn, isObj, type Rows } from "./rows.js";
import type { Kind } from "./session.js";

/** Throws an Unreadable where one of the three isn't a package of this kind. */
export function mergedAs(kind: Kind, now: Files, was: Files, mine: Files, lost?: () => void): Files {
  const form: Form = kind.form?.(now, undefined) ?? new Plain(kind, undefined);
  const read = (files: Files, known: readonly State[]): State => {
    try {
      kind.read(files[kind.marker]);
    } catch {
      throw new Unreadable(kind.marker);
    }
    if (!form.fits(files, undefined)) throw new Unreadable(kind.marker);
    return { files, ...form.read(files, undefined, known) };
  };
  const before = read(was, []);
  const ours = read(mine, [before]);
  const theirs = read(now, [before, ours]);

  const change = changesIn(before.rows, ours.rows);
  let rows: Rows = applied(theirs.rows, change, lost);
  for (const path of Object.keys(change)) {
    const [had, one, other] = [before, ours, theirs].map((of) => of.rows.get(path));
    const both = isObj(had) && isObj(one) && isObj(other) && form.both?.(path, had, one, other, lost);
    if (both) rows = new Map(rows).set(path, both);
  }
  rows = form.mend?.(rows, [ours.rows, theirs.rows]) ?? rows;

  const files: Record<string, string> = { ...now };
  const open = new Map<string, JsonFile>();
  form.write(rows, theirs.rows, Object.keys(changesIn(theirs.rows, rows)), {
    json(path) {
      const text = files[path] ?? "{}";
      const file = open.get(path) ?? form.open?.(path, text, theirs.rows) ?? new JsonFile(text);
      open.set(path, file);
      return file;
    },
    text(path, text) {
      if (text === undefined) delete files[path];
      else files[path] = text;
    },
  });
  for (const [path, file] of open) if (path in now || file.keys.length) files[path] = String(file);
  // What isn't rows, such as a picture: whole, as whoever changed it last here has it.
  for (const path of new Set([...Object.keys(was), ...Object.keys(mine)])) {
    if (form.holds(path) || was[path] === mine[path]) continue;
    if (path in mine) files[path] = mine[path];
    else delete files[path];
  }
  return files;
}
