// What an editor's frame and the page it's in say to each other, over a port that the page makes (session.ts, and page.ts in
// the frame).

import type { RowChanges } from "./rows.js";

export interface Look {
  theme: "light" | "dark";
  // Who's editing: a sticky note's author.
  user: string;
  // The app has an engine for a sheet's formulas.
  formulas?: boolean;
}
export type FromPage =
  | { rows: [path: string, row: unknown][]; look: Look }
  | { look: Look }
  // `both`: something of ours was on its way. What formulas come to with both isn't in either one. It's the last of ours that
  // the app got. `off`: what takes ours out of the rows again that the app doesn't have. What formulas came with is right for
  // those. `lost`: some words of ours went, as others changed the same ones.
  | { patch: RowChanges; has: number; both?: number; off?: RowChanges; lost?: boolean }
  | { has: number }
  // Files that aren't rows are other ones now: a picture, a font. By what names them.
  | { files: readonly string[] }
  | { answer: number; value?: unknown; error?: string };
export type FromFrame =
  // `first`: what's changed before the patch is, where it takes something out that would stay otherwise. `more`: what comes
  // of it, a formula's value, is on its way, and the two are one change to the app.
  | { n: number; patch: RowChanges; first?: RowChanges; more?: boolean }
  // It's there, and has been told what to show.
  | { ready: true }
  // It has the next of the rows or the patches that it was told: what it changes from here on goes by those.
  | { heard: true }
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
