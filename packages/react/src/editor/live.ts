// What an editor has of its package while it's open: the rows as they are now, and the ones to undo. Each change shows at
// once and is sent to the page around the frame as it's made, so there's nothing to save, and nothing to lose when the page
// goes on without the editor.

import { applied, changesIn, goingBy, undoing, withMore } from "./rows.js";
import type { Row, RowChange, RowChanges, Rows } from "./rows.js";

const STEPS = 200;
const HAD = 1_000_000; // rows that they keep as they were, all of them together
/** Why a change can't be made, in words for whoever makes it. */
export class Refused extends Error {
  override name = "Refused";
  /** One from another copy of this package, too. */
  static is(e: unknown): e is Refused {
    return e instanceof Error && e.name === "Refused";
  }
}
/** What's said when some of what was typed can't stay. */
export const LOST = "Somebody else changed the same words just then. Theirs are there now.";

export interface Of {
  send(n: number, patch: RowChanges): void;
  changed(): void;
  say(message: string): void;
}
/** How a file's text is without a change, and with it again, whatever others did to it since. Null: there's no place for it. */
export interface Ways {
  readonly path: string;
  back(text: string): string | null;
  on(text: string): string | null;
}
/** What goes back and on again with a step, and isn't in the package: what's typed, and not kept yet, say. */
export interface Aside {
  /** The file that it's about. */
  readonly path: string;
  back(): void;
  on(): void;
}
export interface Made {
  /** For a change that isn't one of words: something was moved, say. */
  readonly by?: Ways;
  /** It's a step back in what was typed with the same `join`, by the browser's own hand. */
  readonly undone?: boolean;
  readonly aside?: Aside;
}
interface Change {
  patch: RowChanges;
  had?: Rows; // what it leads back to
}
interface Step extends Change {
  calm: boolean; // whether all that came of what was made until then was there
  by?: Ways;
  aside?: Aside;
  far?: Step; // all of it, once some was taken back by the browser
}
export class Live<To extends Of = Of> {
  rows: Rows = new Map();
  protected readonly of: To;
  #page: Rows = this.rows; // as the page has them
  #sent: [n: number, patch: RowChanges][] = []; // those that the page hasn't said it has
  #n = 0;
  #undo: Step[] = [];
  #redo: Step[] = [];
  #joined = "";
  #calm = true; // whether all that comes of what was made is here
  constructor(of: To) {
    this.of = of;
  }
  start(rows: Rows): void {
    this.rows = this.#page = rows;
    this.#sent = [];
    this.#undo = [];
    this.#redo = [];
    this.#joined = "";
    this.#calm = true;
    this.of.changed();
  }
  // A patch as the format has it be: a board's order names what's new on it, say. Throws a Refused when it can't be. `back`:
  // it undoes one, or does it again. `had`: the rows as they were then, for one that `wants` them.
  protected fit(_rows: Rows, patch: RowChanges, _back: boolean, _had?: Rows): RowChanges {
    return patch;
  }
  protected wants(_patch: RowChanges): boolean {
    return false;
  }
  // What's left to put right once something came from outside, which was made without ours. `was`: the rows before. `had`:
  // the page's then. `lost` hears where some words that were changed here can't stay.
  protected mend(_was: Rows, _had: Rows, _lost: () => void): RowChanges {
    return {};
  }
  // What undoes a change, as it goes on what there is by now: others may have changed more of the same.
  protected back(_rows: Rows, patch: RowChanges): RowChanges {
    return patch;
  }
  // A change on its way to the page. `was`: the rows before.
  protected send(n: number, patch: RowChanges, _was: Rows): void {
    this.of.send(n, patch);
  }
  // The rows as the page has them, and whether something that was changed here is on its way there.
  protected get page(): Rows {
    return this.#page;
  }
  protected get sends(): boolean {
    return this.#sent.length > 0;
  }
  get undoes(): boolean {
    return this.#undo.length > 0;
  }
  get redoes(): boolean {
    return this.#redo.length > 0;
  }

  // `join`: those after one another with the same one are one step to undo, as the letters typed in one place are. Each says
  // what became of the place as it was before the first.
  edit(patch: RowChanges, join = "", { by, undone, aside }: Made = {}): boolean {
    const step = this.#going(join);
    const far = undone && step ? (step.far ?? { patch: undoing(this.rows, step.patch), calm: this.#calm }) : undefined;
    const back = this.#make(this.before(join), patch, false);
    if (!back) return false;
    if (step) this.#undo.pop();
    if (step?.aside) aside = { ...(aside ?? step.aside), back: step.aside.back };
    const some = Object.keys(back.patch).length > 0 || !!aside;
    if (some) this.#undo.push({ ...back, by, aside, far, calm: step?.calm ?? this.#calm });
    this.#calm &&= !some;
    if (this.#undo.length > STEPS) this.#undo.shift();
    this.#lighten(this.#undo);
    if (some || step) this.#redo = !some && far ? [far] : [];
    this.#joined = some ? join : "";
    this.of.changed();
    return true;
  }
  // The step that one with this `join` goes on with.
  #going(join: string): Step | undefined {
    return join && join === this.#joined ? this.#undo.at(-1) : undefined;
  }
  /** What a patch with this `join` is made to: the rows as they were before the ones that it goes on with. */
  before(join: string): Rows {
    const step = this.#going(join);
    return step ? applied(this.rows, this.back(this.rows, step.patch)) : this.rows;
  }
  /** What's done next is a step by itself. */
  protected apart(): void {
    this.#joined = "";
  }
  /** What comes of a change, and isn't one that somebody made: there's nothing to undo. */
  fix(patch: RowChanges): void {
    this.#go(applied(this.rows, patch), patch);
  }
  /**
   * What comes of something that was made here goes when that's undone: with the step that brought what it's for (`isIn`:
   * whether some rows have that), or else with the first since all was `calm`. And where that was undone, it goes in the same
   * way as those after it are done again. This is before it's there (`fix`).
   */
  protected along(patch: RowChanges, isIn?: (rows: Rows) => boolean): void {
    if (this.#calm && !isIn) return;
    for (const steps of [this.#undo, this.#redo]) this.#goesWith(steps, patch, isIn);
  }
  #goesWith(steps: Step[], patch: RowChanges, isIn?: (rows: Rows) => boolean): void {
    let after = this.rows;
    for (let i = steps.length - 1; i >= 0; i--) {
      const { calm } = steps[i];
      const step = this.#inPlace(after, steps[i]);
      const before = applied(after, step);
      if ((!this.#calm && (calm || !i)) || (isIn && !isIn(before))) {
        const now = applied(after, patch);
        const back = undoing(before, changesIn(before, now));
        // What it put back until now it does still, also where that's what's there once those after it are undone: a chart
        // that made room twice may be where it was by chance. And what somebody else has put there by then stays.
        const more = withMore(step, goingBy(step, now, goingBy(patch, now, back, step)));
        steps[i] = { ...steps[i], had: undefined, ...this.#stepTo(before, more) };
        this.#lighten(steps);
        return;
      }
      after = before;
    }
  }
  // What a step does in `rows`, where more may be other than when it was made.
  #inPlace(rows: Rows, { patch, had }: Step): RowChanges {
    let fit = patch;
    try {
      fit = this.fit(rows, patch, true, had);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
    }
    const out: Record<string, RowChange> = { ...fit };
    for (const [path, change] of Object.entries(fit))
      if (change && "set" in change) out[path] = { ...change, over: rows.get(path) as Row | undefined };
    return out;
  }
  #stepTo(had: Rows, patch: RowChanges): Change {
    return this.wants(patch) ? { patch, had } : { patch };
  }
  // In a long sheet the oldest steps go without the rows that there were. They bring back what they changed still.
  #lighten(steps: Step[]): void {
    let n = 0;
    for (let i = steps.length - 1; i >= 0; i--) {
      const { had } = steps[i];
      if (had && (n += had.size) > HAD) steps[i] = { ...steps[i], had: undefined };
    }
  }
  /** All that comes of what was made here until now is here, too. */
  protected calm(): void {
    this.#calm = true;
  }
  // -> the paths of the rows it changed.
  undo(): string[] {
    return this.#step(this.#undo, this.#redo);
  }
  redo(): string[] {
    return this.#step(this.#redo, this.#undo);
  }
  #step(from: Step[], to: Step[]): string[] {
    this.#joined = "";
    // One that changes nothing any more, as what it changed is gone, isn't a step.
    for (let step = from.pop(); step; step = from.pop()) {
      const back = this.#make(this.rows, this.#byWays(step) ?? this.back(this.rows, step.patch), true, step.had);
      if (!back) {
        from.push(step);
        return [];
      }
      const { by, aside, calm } = step;
      const paths = Object.keys(back.patch);
      if (!paths.length && !aside) {
        this.#calm ||= calm;
        continue;
      }
      const turned = <T extends Ways | Aside>(one: T | undefined) => one && { ...one, back: one.on, on: one.back };
      to.push({ ...back, by: turned(by), aside: turned(aside), calm: this.#calm });
      this.#calm = calm;
      this.#lighten(to);
      aside?.back();
      this.of.changed();
      return aside ? [...paths, aside.path] : paths;
    }
    this.of.changed();
    return [];
  }
  // Where the text isn't as the step left it any more, by its own way back.
  #byWays({ by, patch }: Step): RowChanges | undefined {
    const [text, change] = by ? [this.rows.get(by.path), patch[by.path]] : [];
    if (!by || typeof text !== "string" || !change || !("put" in change) || change.over === text) return undefined;
    const put = by.back(text);
    return put === null ? {} : { ...patch, [by.path]: { put, over: text } };
  }
  // -> what undoes it.
  #make(from: Rows, patch: RowChanges, again: boolean, had?: Rows): Change | null {
    let fit: RowChanges;
    try {
      fit = this.fit(from, patch, again, had);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      this.of.say(e.message);
      return null;
    }
    this.#go(applied(from, fit), fit);
    return this.#stepTo(from, undoing(from, fit));
  }
  // `by`: what that comes of.
  #go(now: Rows, by: RowChanges = {}): void {
    const [was, patch] = [this.rows, goingBy(by, this.rows, changesIn(this.rows, now))];
    this.rows = now;
    if (!Object.keys(patch).length) return;
    this.#sent.push([++this.#n, patch]);
    this.send(this.#n, patch, was);
  }

  /* ---------- what the page says ---------- */

  // It has those up to `n`.
  has(n: number): void {
    for (const [m, patch] of this.#sent) if (m <= n) this.#page = applied(this.#page, patch);
    this.#sent = this.#sent.filter(([m]) => m > n);
  }
  // Changed outside the editor, when the page had those up to `n`. The later ones are on their way to it, and go on top there
  // as they do here.
  take(patch: RowChanges, n: number, _both?: number, _off?: RowChanges): void {
    this.has(n);
    const [was, had] = [this.rows, this.#page];
    let isLost = false;
    const lost = () => void (isLost = true);
    this.#page = applied(had, patch);
    this.rows = this.#sent.reduce((rows, [, mine]) => applied(rows, mine, lost), this.#page);
    const right = this.mend(was, had, lost);
    this.#go(applied(this.rows, right), right);
    this.of.changed();
    if (isLost) this.of.say(LOST);
  }
}
