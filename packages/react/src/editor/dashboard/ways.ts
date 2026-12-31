// What may be other about a dashboard's panels in an app that draws or keeps some of them in its own way. Only types.

import type { ReactNode } from "react";
import type { Panel } from "../../data.js";
import type { Params } from "../../registry.js";

/** Keep these the same for as long as they say the same: what's drawn is drawn again with each that's another. */
export interface PanelWays {
  /**
   * What a panel shows, where the app draws that itself. `params`: the filters as they are, each by its panel's id, and none
   * for one that's open, where `panel` has what they leave of it. For undefined it's as its reader has it. The package's
   * styles for links, buttons, titles and the like are left off what's drawn here, so it's as on the app's own pages.
   */
  draw?: (panel: Panel, params: Params) => ReactNode;
  /** More under a panel: who keeps its numbers up to date, for one. */
  under?: (panel: Panel) => ReactNode;
  /** The app's own classes for a panel's card. */
  look?: (panel: Panel) => string;
  /** The types that the app fills from somewhere else. Their title and place can be changed, and nothing in them. */
  theirs?: readonly string[];
  /**
   * What the app has no place for, so nobody is asked for it: the dashboard's `name` (it may have a field of its own for
   * that), the `limits` of a number that nobody queries, `boxes` to tick in a list, what a filter `begins` with, a filter
   * of the `time` that queries ask by, the `questions` that a click or a button asks, and the `export` of a table's rows.
   */
  without?: readonly ("name" | "limits" | "boxes" | "begins" | "time" | "questions" | "export")[];
  /**
   * The id of a new panel, for an app that keeps more by it than the package has, such as what was said on one that's gone.
   * `like`: its type, or the id of the one that it's a copy of. One that's taken gets a number behind it.
   */
  id?: (like: string) => string;
  /** How many panels there may be: 200, unless the app has it otherwise. */
  most?: number;
}
