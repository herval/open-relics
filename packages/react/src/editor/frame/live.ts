// What an editor has of its package while it's open: the rows as they are now, and the ones to undo. Each change shows at
// once and is sent to the page around the frame as it's made, so there's nothing to save, and nothing to lose when the page
// goes on without the editor.

import { applied, changesIn, goingBy, undoing, withMore } from "../rows.js";
import type { RowChanges, Rows } from "../rows.js";

const STEPS = 200;
const HAD = 1_000_000; // rows that they keep as they were, all of them together
// Why a change can't be made, in words for whoever makes it.
export class Refused extends Error {}

export interface Of {
  send(n: number, patch: RowChanges): void;
  changed(): void;
  say(message: string): void;
}
interface Step {
  patch: RowChanges;
  had?: Rows; // what it leads back to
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
  #calm = 0; // how many there were to undo when all that comes of them was known
  constructor(of: To) {
    this.of = of;
  }
  start(rows: Rows): void {
    this.rows = this.#page = rows;
    this.#sent = [];
    this.#undo = [];
    this.#redo = [];
    this.#joined = "";
    this.#calm = 0;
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
  // What's left to put right once something came from outside, which was made without ours. `was`: the rows before.
  protected mend(_was: Rows): RowChanges {
    return {};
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
  edit(patch: RowChanges, join = ""): boolean {
    const step = join && join === this.#joined ? this.#undo.at(-1) : undefined;
    const back = this.#make(step ? applied(this.rows, step.patch) : this.rows, patch, false);
    if (!back) return false;
    if (step) this.#undo.pop();
    const some = Object.keys(back.patch).length > 0;
    if (some) this.#undo.push(back);
    if (this.#undo.length > STEPS) {
      this.#undo.shift();
      this.#calm = Math.max(0, this.#calm - 1);
    }
    this.#lighten(this.#undo);
    if (some || step) this.#redo = [];
    this.#joined = some ? join : "";
    this.of.changed();
    return true;
  }
  /** What comes of a change, and isn't one that somebody made: there's nothing to undo. */
  fix(patch: RowChanges): void {
    this.#go(applied(this.rows, patch), patch);
  }
  /**
   * What comes of something that was made here goes when that's undone: with the step that brought what it's for (`isIn`:
   * whether some rows have that), or else with the first since all was `calm`. This is before it's there (`fix`).
   */
  protected along(patch: RowChanges, isIn?: (rows: Rows) => boolean): void {
    const some = this.#calm < this.#undo.length;
    if (!some && !isIn) return;
    let after = this.rows;
    for (let i = this.#undo.length - 1; i >= (some ? this.#calm : 0); i--) {
      const step = this.#undo[i].patch;
      const before = applied(after, step);
      if ((some && i === this.#calm) || (isIn && !isIn(before))) {
        const now = applied(after, patch);
        const back = undoing(before, changesIn(before, now));
        // What it put back until now it does still, whatever those after it lead back to.
        this.#undo[i] = this.#stepTo(before, withMore(step, goingBy(step, now, goingBy(patch, now, back, step))));
        this.#lighten(this.#undo);
        return;
      }
      after = before;
    }
  }
  #stepTo(had: Rows, patch: RowChanges): Step {
    return this.wants(patch) ? { patch, had } : { patch };
  }
  // In a long sheet the oldest steps go without the rows that there were. They bring back what they changed still.
  #lighten(steps: Step[]): void {
    let n = 0;
    for (let i = steps.length - 1; i >= 0; i--) {
      const { patch, had } = steps[i];
      if (had && (n += had.size) > HAD) steps[i] = { patch };
    }
  }
  /** All that comes of what was made here until now is here, too. */
  protected calm(): void {
    this.#calm = this.#undo.length;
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
      this.#calm = Math.min(this.#calm, this.#undo.length);
      const back = this.#make(this.rows, step.patch, true, step.had);
      if (!back) {
        from.push(step);
        return [];
      }
      const paths = Object.keys(back.patch);
      if (!paths.length) continue;
      to.push(back);
      this.#lighten(to);
      this.of.changed();
      return paths;
    }
    this.of.changed();
    return [];
  }
  // -> what undoes it.
  #make(from: Rows, patch: RowChanges, again: boolean, had?: Rows): Step | null {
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
  take(patch: RowChanges, n: number, _both?: number): void {
    this.has(n);
    const was = this.rows;
    this.#page = applied(this.#page, patch);
    this.rows = this.#sent.reduce((rows, [, mine]) => applied(rows, mine), this.#page);
    const right = this.mend(was);
    this.#go(applied(this.rows, right), right);
    this.of.changed();
  }
}
