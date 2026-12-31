// The types that have an editor: what each has of its package, and the page that goes in its frame.

import { readBoard } from "../board-model.js";
import { readSheet } from "../sheet.js";
import { readDeck } from "../slides.js";
import type { Kind } from "./session.js";
import { isStyle } from "./styles.js";
import { isPath, SheetForm } from "./workbook/codec.js";

export type EditorName = "whiteboard" | "slides" | "sheet";
export interface Editor extends Kind {
  name: EditorName;
  title: string;
  page(): Promise<{ default: string }>;
}
export const editors: readonly Editor[] = [
  {
    name: "whiteboard",
    title: "Whiteboard",
    marker: "board.json",
    read: readBoard,
    file: (path) => (path === "board.json" ? "json" : undefined),
    row: (path) => /^(?:elements\/[^/]+|board\/(?:meta|pages))$/.test(path),
    page: () => import("./whiteboard.js"),
  },
  {
    name: "slides",
    title: "Slides",
    marker: "deck.json",
    read: readDeck,
    file(path) {
      if (path === "deck.json") return "json";
      if (isStyle(path)) return "shown";
      return /^slides\/[A-Za-z0-9_-]{1,64}\.html$/.test(path) ? "text" : undefined;
    },
    row: () => false,
    page: () => import("./slides.js"),
  },
  {
    name: "sheet",
    title: "Sheet",
    marker: "sheet.json",
    read: readSheet,
    file: (path) => (path === "sheet.json" ? "json" : undefined),
    row: isPath,
    form: (files, app) => new SheetForm(files, app),
    page: () => import("./sheet.js"),
  },
];
