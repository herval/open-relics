// The types that have an editor: what each has of its package, and the page that goes in its frame, or what the app's own page
// shows.

import type { ComponentType } from "react";
import { readBoard } from "../board-model.js";
import { readCanvas } from "../canvas.js";
import { readDashboard } from "../data.js";
import { mediaType } from "../decode.js";
import { readSheet } from "../sheet.js";
import { readDeck } from "../slides.js";
import { CanvasForm } from "./canvas/codec.js";
import { formOf } from "./dashboard/codec.js";
import { ROWS } from "./form.js";
import type { Kind } from "./session.js";
import { isStyle } from "./styles.js";
import type { ViewProps } from "./view/link.js";
import { isPath, SheetForm } from "./workbook/codec.js";

/** Those with a page of their own, in a frame. */
export type FramedName = "whiteboard" | "slides" | "sheet";
export type EditorName = FramedName | "doc" | "dashboard" | "canvas" | "page";
interface Named extends Kind {
  title: string;
}
export interface Framed extends Named {
  name: FramedName;
  page(): Promise<{ default: string }>;
}
/** One whose readers draw what the app gives them: live blocks, formulas, charts. */
export interface Shown extends Named {
  name: Exclude<EditorName, FramedName>;
  view(): Promise<{ default: ComponentType<ViewProps> }>;
}
export type Editor = Framed | Shown;
// What a page is made of, but for its pictures. The rows that people make in one aren't part of it.
const written = (path: string) => (mediaType(path) || path === ROWS ? undefined : "text");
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
  {
    name: "doc",
    title: "Doc",
    marker: "doc.md",
    read: (text) => text,
    file(path) {
      if (path === "doc.json") return "json";
      return path === "doc.md" || /^tabs\/[a-z0-9_-]{1,64}\.md$/i.test(path) ? "text" : undefined;
    },
    row: () => false,
    view: () => import("./doc/editor.js"),
  },
  {
    name: "dashboard",
    title: "Dashboard",
    marker: "dashboard.json",
    read: readDashboard,
    file: (path) => (path === "dashboard.json" ? "json" : written(path)),
    row: () => false,
    form(files, app) {
      return formOf(this, files, app);
    },
    view: () => import("./dashboard/editor.js"),
  },
  {
    name: "canvas",
    title: "Canvas",
    marker: "canvas.json",
    read: readCanvas,
    file: (path) => (path === "canvas.json" ? "json" : written(path)),
    row: () => false,
    form(_files, app) {
      return new CanvasForm(this, app);
    },
    view: () => import("./canvas/editor.js"),
  },
  {
    name: "page",
    title: "Page",
    marker: "index.html",
    read: (html) => html,
    file: written,
    row: () => false,
    view: () => import("./page/editor.js"),
  },
];
