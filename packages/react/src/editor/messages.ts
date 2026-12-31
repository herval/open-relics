// What an editor's frame and the page it's in say to each other, over a port that the page makes (session.ts, and page.ts in
// the frame).

import type { RowChanges } from "./rows.js";

export interface Look {
  theme: "light" | "dark";
  // Who's editing: a sticky note's author.
  user: string;
  // Whether anything can be changed. It's only looked at otherwise.
  edit: boolean;
  // The app has an engine for a sheet's formulas.
  formulas?: boolean;
  // Only what's in the package, with nothing round it: for a picture of it.
  bare?: boolean;
  slides?: SlideWays;
  /** What the app does itself for a sheet: it works out what formulas come to, or knows who there is. */
  sheet?: { readonly values?: boolean; readonly people?: boolean };
}
/** For slides that something else drew first, by other rules than a reader's. */
export interface SlideWays {
  /** What each is drawn with under its `deck.css`, in place of what a reader has there. */
  css?: string;
  /**
   * Videos and sounds are there, and live parts (`<x-embed>`) run, each in a sandboxed frame. What they load is up to this
   * page's Content-Security-Policy. Without it a slide has none of the first two, as in a reader, and a live part is a box
   * with its name.
   */
  plays?: boolean;
  /** `data-transition` says how a slide gives way to the next one. In the format it says how it comes in. */
  leaves?: boolean;
  /** The rules in an `<svg>` are for that drawing alone. In HTML they're for the whole slide. */
  apart?: boolean;
}
export type FromPage =
  // `at`: where to open it, as in `go`.
  | { rows: [path: string, row: unknown][]; look: Look; at?: string }
  | { look: Look }
  // To a place in it: a page or an element of a whiteboard, a slide, a tab or a cell of a sheet, by its id. "" is where it
  // opens.
  | { go: string }
  // `both`: something of ours was on its way. What formulas come to with both isn't in either one. It's the last of ours that
  // the app got. `off`: what takes ours out of the rows again that the app doesn't have. What formulas came with is right for
  // those. `lost`: some words of ours went, as others changed the same ones.
  | { patch: RowChanges; has: number; both?: number; off?: RowChanges; lost?: boolean }
  // Why the app didn't take something, for whoever did it.
  | { say: string }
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
  // bytes, or null. `engine`: what a sheet's formulas are calculated with, -> an Engine. `people`: those who have some words
  // in their name, -> each as a sheet's cell has them. `open`: a link. `save`: a file for whoever edits to keep. `full`: it's
  // shown over the whole page, or not any more. `at`: where whoever has it went, as in `go`.
  | { ask: number; op: Asked; value: unknown }
  | { open: string }
  | { save: string; text: string }
  | { full: boolean }
  | { at: string };
export type Asked = "picture" | "file" | "engine" | "people";
export interface Engine {
  // A worker's.
  script: string;
  wasm: ArrayBuffer;
}
