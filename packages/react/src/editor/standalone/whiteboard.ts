import { boardFrom, pagesOf, type El } from "../../board.js";
import type { Path, Rect } from "../../board-route.js";
import type { Rows } from "../../registry.js";
import { whiteboard } from "../framed.js";
import { PAD, sceneOf, type Item } from "../frame/board/scene.js";
import { setText } from "../frame/board/text.js";
import { opened } from "./open.js";
import type { OpenEditor, OpenProps } from "./types.js";

export * from "./types.js";
export type { El } from "../../board.js";
export type { Path, Point, Rect } from "../../board-route.js";

/** Opens the whiteboard editor in this page, which is all its own: it needs `…/standalone/whiteboard.css` too. */
export const openEditor = (props: OpenProps): Promise<OpenEditor> =>
  opened(whiteboard, () => import("../frame/board/main.js"), props);

/** Words as they're set in their lines. */
export interface Lines {
  w: number; // the widest line's
  h: number;
  /** A word that's longer than there's room for, and is cut in two: "" when none is. */
  broken: string;
}
/** An element as it's set out: `el` has its fields, with what its row leaves out. */
export interface Placed {
  id: string;
  el: El;
  box: Rect;
  /** Of its words: how they're set, the room they have, and how much taller they are than that. */
  text?: Lines;
  room?: Rect;
  spills?: number;
  /** A table's: where each column and row starts and the last ends, and its cells' words, with the room round them. */
  grid?: { xs: number[]; ys: number[]; pad: { x: number; y: number }; cells: Lines[][] };
  /** An arrow's. */
  path?: Path;
}
/** How a whiteboard with these rows is set out in this browser, page by page, back to front: to check it, say. */
export const layout = (rows: Rows): { id: string; name: string; elements: Placed[] }[] => {
  const board = boardFrom(new Map(Object.entries(rows)));
  const placed = ({ grid, ...item }: Item): Placed => ({ ...item, ...(grid && { grid: { ...grid, pad: PAD } }) });
  return pagesOf(board).map(({ id, name }) => ({ id, name, elements: sceneOf(board, id).items.map(placed) }));
};
/** Words set as an element's are, in lines as wide as `width`, or in one where that's 0. */
export const linesOf = (text: string, size: number, width = 0, { bold = false } = {}): Lines =>
  setText(text, size, width, "left", bold);
