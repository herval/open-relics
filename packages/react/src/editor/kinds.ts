// The types that have an editor: what each has of its package, and the page that goes in its frame.

import { readBoard } from "../board-model.js";
import { readDeck } from "../slides.js";
import type { Kind } from "./session.js";

export type EditorName = "whiteboard" | "slides";
export interface Editor extends Kind {
  name: EditorName;
  page(): Promise<{ default: string }>;
}
export const editors: readonly Editor[] = [
  {
    name: "whiteboard",
    marker: "board.json",
    read: readBoard,
    file: (path) => (path === "board.json" ? "json" : undefined),
    row: (path) => /^(?:elements\/[^/]+|board\/(?:meta|pages))$/.test(path),
    page: () => import("./whiteboard.js"),
  },
  {
    name: "slides",
    marker: "deck.json",
    read: readDeck,
    file(path) {
      if (path === "deck.json") return "json";
      if (path === "deck.css") return "shown";
      return /^slides\/[A-Za-z0-9_-]{1,64}\.html$/.test(path) ? "text" : undefined;
    },
    row: () => false,
    page: () => import("./slides.js"),
  },
];
