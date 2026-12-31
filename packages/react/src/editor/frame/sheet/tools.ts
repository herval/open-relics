// What's done with the cells that are selected, but for what's in them: their colors, whether they're one cell, and a chart
// of them. By buttons in the bar, and from the menus.

import { paint } from "../../../sheet-looks.js";
import type { Area } from "../../workbook/cells.js";
import { colorAt } from "../../workbook/style.js";
import { draws, iconButton, say } from "../ui.js";
import type { At, Item } from "../ui.js";
import type { Change } from "./change.js";
import type { Grid } from "./grid.js";
import { pickColor } from "./hues.js";

draws({
  fill: '<path d="M10.6 2.6l7.2 7.2-5.8 5.8a2 2 0 0 1-2.8 0l-4.4-4.4a2 2 0 0 1 0-2.8zM4.3 9.8h13.5"/><path d="M20.2 12.6c.9 1.2 1.3 1.9 1.3 2.4a1.3 1.3 0 0 1-2.6 0c0-.5.4-1.2 1.3-2.4z"/><path class="dye" d="M4.5 21h15"/>',
  ink: '<path d="M6.6 16.4 12 3l5.4 13.4M8.5 11.8h7"/><path class="dye" d="M4.5 21h15"/>',
  merge:
    '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M6.3 12h3.4M8.1 9.9l2 2.1-2 2.1M17.7 12h-3.4M15.9 9.9l-2 2.1 2 2.1"/>',
  chart: '<path d="M4.5 4.5v15h15"/><path stroke-width="2.6" d="M8.8 16v-3.5M12.8 16V8M16.8 16v-5.5"/>',
});
const LOOKS = { fill: "Cell color", color: "Text color" } as const;
type Key = keyof typeof LOOKS;

interface Does {
  grid: Grid;
  change: Change;
  /** Whether a conditional format gives some of these cells a color. */
  covers(a: Area, key: Key): boolean;
  /** There's a new chart. */
  made(name: string): void;
  toGrid(): void;
}
const placeOf = (e: Element): At => e.getBoundingClientRect();

export class Tools {
  #d: Does;
  #colors: Record<Key, HTMLButtonElement>;
  #merge: HTMLButtonElement;
  readonly all: readonly HTMLButtonElement[];
  constructor(bar: HTMLElement, d: Does) {
    this.#d = d;
    // They're for the cells, which have the keyboard then: a chart that's picked isn't any more.
    const button = (name: string, label: string, run: () => void): HTMLButtonElement =>
      iconButton(name, label, () => {
        d.toGrid();
        run();
      });
    const color = (name: string, key: Key): HTMLButtonElement => {
      const b = button(name, LOOKS[key], () => this.#pick(placeOf(b), key));
      return b;
    };
    this.#colors = { fill: color("fill", "fill"), color: color("ink", "color") };
    this.#merge = button("merge", "Merge cells", () => {
      const { area } = d.grid;
      if (d.change.splits(area)) d.change.split(area);
      else d.change.merge(area);
    });
    this.all = [
      this.#colors.fill,
      this.#colors.color,
      this.#merge,
      button("chart", "Insert chart", () => this.#chart()),
    ];
    for (const b of this.all) b.classList.add("of-cells");
    bar.append(...this.all);
  }
  /** As the cell you're at has it, and what's selected. */
  draw(): void {
    const { grid, change } = this.#d;
    for (const key of ["fill", "color"] as const) {
      const look = paint({ [key]: this.#now(key) });
      const shown = key === "fill" ? look?.background : look?.color;
      if (shown) this.#colors[key].style.setProperty("--dye", String(shown));
      else this.#colors[key].style.removeProperty("--dye");
    }
    const isOne = change.splits(grid.area);
    this.#merge.setAttribute("aria-pressed", String(isOne));
    this.#merge.disabled = !isOne && !change.merges(grid.area);
  }
  /** The same, for a menu that's at `at`. */
  items(at: At): Item[] {
    const { grid, change } = this.#d;
    const { area } = grid;
    return [
      { label: LOOKS.fill, run: () => this.#pick(at, "fill") },
      { label: LOOKS.color, run: () => this.#pick(at, "color") },
      ...(change.merges(area) ? [{ label: "Merge cells", run: () => change.merge(area) }] : []),
      ...(change.splits(area) ? [{ label: "Split cells", run: () => change.split(area) }] : []),
      { label: "Insert chart", run: () => this.#chart() },
    ];
  }
  // The color of the cell you're at, but for conditional formats.
  #now(key: Key): string | undefined {
    const { grid } = this.#d;
    const { line, x } = grid.home(grid.at.line, grid.at.x);
    const column = grid.view.columns[x];
    return line?.row && column ? colorAt(line.row, column, key) : undefined;
  }
  #pick(at: At, key: Key): void {
    const { grid, change, covers } = this.#d;
    pickColor(at, LOOKS[key], key, this.#now(key), (to) => {
      if (change.dye(grid.area, { [key]: to }) && covers(grid.area, key))
        say("A conditional format still colors some of these cells.");
    });
  }
  #chart(): void {
    const { grid, change, made, toGrid } = this.#d;
    const { name, why } = change.chart(grid.area, grid.host.clientWidth);
    if (why) say(why);
    if (name === null) toGrid();
    else made(name);
  }
}
