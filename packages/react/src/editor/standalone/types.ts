// What the editors that have a page of their own have alike, for whoever opens one.

import type { EditorProps } from "../around.js";
import type { SlideWays } from "../messages.js";
import type { Person } from "../workbook/cells.js";

export { Refused } from "../live.js";
export { mergeRow } from "../rows.js";
export type { EditorProps } from "../around.js";
export type { Files, Host, Rows } from "../../registry.js";
export type { RowChange, RowChanges } from "../rows.js";
export type { RelicChange } from "../session.js";
export type { SlideWays } from "../messages.js";
export type { Person } from "../workbook/cells.js";

/** For an app that has a sheet's rows itself, and more of what's in them than a reader does. */
export interface SheetWays {
  /**
   * In its rows, a formula names cells by the ids of their columns and rows, as the editor does while a sheet is open:
   * `=SUM(«b.r2:b.r9»)`. So one says the same wherever its cells go.
   */
  ids?: boolean;
  /**
   * It works out what formulas come to, and its rows say that. The editor loads nothing to calculate with, and a formula
   * that's typed comes to nothing until the rows say what.
   */
  values?: boolean;
  /** Who there is to pick from for a person's cell, by what's typed. Without it, it's those who are in the sheet already. */
  people?: (words: string) => Promise<readonly Person[]>;
}

export interface OpenProps extends EditorProps {
  /** Only what's in the package, with no tools round it: for a picture of it. */
  bare?: boolean;
  /**
   * Slides are presented over the whole page where the browser gives this one no full screen, or not any more: make its
   * frame as large as yours.
   */
  onFull?: (on: boolean) => void;
  /**
   * Where a file is, by what names it, as it's written there (`src="../a.png"`). Undefined: as in any package, by its path
   * from the top, in `files` or from your `host`.
   */
  url?: (ref: string) => string | undefined;
  slides?: SlideWays;
  /** For as long as it's open. */
  sheet?: SheetWays;
}
export interface OpenEditor {
  /** Any of what it was opened with that's another one now: `files` with what others changed, say. */
  update(props: Partial<OpenProps>): void;
  /** A line for whoever has it, for a few seconds. */
  say(text: string): void;
  /** The file that can't be read, or "". */
  readonly broken: string;
  /** What was typed last goes to `onChange`, and nothing after that. */
  close(): void;
}
