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
  // `first`: what's changed before the patch is, where it takes something out that would stay otherwise. `more`: what comes
  // of it, a formula's value, is on its way, and the two are one change to the app.
  | { n: number; patch: RowChanges; first?: RowChanges; more?: boolean }
  // `picture`: one to put in the package, -> its src. `file`: one of the package's by what names it, -> a data: URL or its
  // bytes, or null. `engine`: what a sheet's formulas are calculated with, -> an Engine. `open`: a link. `save`: a file for
  // whoever edits to keep. `full`: it's shown over the whole page, or not any more.
  | { ask: number; op: Asked; value: unknown }
  | { open: string }
  | { save: string; text: string }
  | { full: boolean };
export type Asked = "picture" | "file" | "engine";
export interface Engine {
  // A worker's.
  script: string;
  wasm: ArrayBuffer;
}
