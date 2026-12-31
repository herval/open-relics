// The types whose editor is a page of its own, without that page: what each has of its package.

import { readBoard } from "../board-model.js";
import { readDeck } from "../deck-model.js";
import { readSheet } from "../sheet-cells.js";
import type { Kind } from "./session.js";
import { isStyle } from "./styles.js";
import { isPath, SheetForm } from "./workbook/codec.js";

/** Those with a page of their own, in a frame. */
export type FramedName = "whiteboard" | "slides" | "sheet";
export interface Titled extends Kind {
  title: string;
}
export const whiteboard = {
  name: "whiteboard",
  title: "Whiteboard",
  marker: "board.json",
  read: readBoard,
  file: (path) => (path === "board.json" ? "json" : undefined),
  row: (path) => /^(?:elements\/[^/]+|board\/(?:meta|pages))$/.test(path),
} satisfies Titled & { name: FramedName };
export const slides = {
  name: "slides",
  title: "Slides",
  marker: "deck.json",
  read: readDeck,
  ends: true,
  file(path) {
    if (path === "deck.json") return "json";
    if (isStyle(path)) return "shown";
    return /^slides\/[A-Za-z0-9_-]{1,64}\.html$/.test(path) ? "text" : undefined;
  },
  row: () => false,
} satisfies Titled & { name: FramedName };
export const sheet = {
  name: "sheet",
  title: "Sheet",
  marker: "sheet.json",
  read: readSheet,
  file: (path) => (path === "sheet.json" ? "json" : undefined),
  row: isPath,
  form: (files, app) => new SheetForm(files, app),
} satisfies Titled & { name: FramedName };
