// The types that have an editor: what each has of its package, and the page that goes in its frame, or what the app's own page
// shows.

import type { ComponentType } from "react";
import { readCanvas } from "../canvas.js";
import { readDashboard } from "../data.js";
import { mediaType } from "../decode.js";
import { CanvasForm } from "./canvas/codec.js";
import { formOf } from "./dashboard/codec.js";
import { ROWS } from "./form.js";
import { sheet, slides, whiteboard, type FramedName, type Titled } from "./framed.js";
import type { ViewProps } from "./view/link.js";

export type { FramedName } from "./framed.js";
export type EditorName = FramedName | "doc" | "dashboard" | "canvas" | "page" | "files";
export interface Framed extends Titled {
  name: FramedName;
  page(): Promise<{ default: string }>;
}
/** One whose readers draw what the app gives them: live blocks, formulas, charts. */
export interface Shown extends Titled {
  name: Exclude<EditorName, FramedName>;
  view(): Promise<{ default: ComponentType<ViewProps> }>;
}
export type Editor = Framed | Shown;
// What a page is made of, but for its pictures. The rows that people make in one aren't part of it.
const written = (path: string) => (mediaType(path) || path === ROWS ? undefined : "text");
export const editors: readonly Editor[] = [
  { ...whiteboard, page: () => import("./whiteboard.js") },
  { ...slides, page: () => import("./slides.js") },
  { ...sheet, page: () => import("./sheet.js") },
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
    whole: true,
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
    whole: true,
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
    whole: true,
    row: () => false,
    view: () => import("./page/editor.js"),
  },
];
const anyOf = new Map<string, Shown>();
/** The one for any package's files, as the text they are. `marker`: what its type goes by. */
export function filesBy(marker: string): Shown {
  let editor = anyOf.get(marker);
  if (!editor) {
    editor = {
      name: "files",
      title: "Files",
      marker,
      // One that's broken is mended here.
      read: (text) => text,
      check: editors.find((one) => one.marker === marker)?.read,
      file: written,
      whole: true,
      row: () => false,
      view: () => import("./page/all.js"),
    };
    anyOf.set(marker, editor);
  }
  return editor;
}
/** One for an app that says by itself which files are text. */
export function reading<E extends Editor>(editor: E, isText: (path: string) => boolean): E {
  if (!editor.whole) return editor;
  const file: Editor["file"] = (path) => (path === ROWS ? undefined : editor.file(path) === "json" ? "json" : isText(path) ? "text" : undefined);
  return { ...editor, file };
}
