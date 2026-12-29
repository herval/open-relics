// What an editor's frame and the page it's in say to each other, over a port that the page makes (session.ts, and page.ts in
// the frame).

import type { RowChanges } from "./rows.js";

export interface Look {
  theme: "light" | "dark";
  // Who's editing: a sticky note's author.
  user: string;
}
export type FromPage =
  | { rows: [path: string, row: unknown][]; look: Look }
  | { look: Look }
  | { patch: RowChanges; has: number }
  | { has: number }
  // Files that aren't rows are other ones now: a picture, a font. By what names them.
  | { files: readonly string[] }
  | { answer: number; value?: unknown; error?: string };
export type FromFrame =
  // `first`: what's changed before the patch is, where it takes something out that would stay otherwise.
  | { n: number; patch: RowChanges; first?: RowChanges }
  // `picture`: one to put in the package, -> its src. `file`: one of the package's by what names it, -> a data: URL or its
  // bytes, or null. `open`: a link. `full`: it's shown over the whole page, or not any more.
  | { ask: number; op: "picture" | "file"; value: unknown }
  | { open: string }
  | { full: boolean };
