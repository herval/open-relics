// The calculator as the frame sees it: a worker (../../calc) that has the sheet too, hears of each change to it, and says
// what the formulas come to. The page has its script and its engine, and is asked for them once there's a formula. One
// change goes to it at a time: those that are made meanwhile go together after that.

import type { ToCalculator, Worked } from "../../calc/keeper.js";
import type { Engine } from "../../messages.js";
import { changesIn } from "../../rows.js";
import type { RowChanges, Rows } from "../../rows.js";

export interface Port {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}
export interface Of {
  /** Whether somebody else works it out: the app that has the sheet. */
  off?(): boolean;
  engine(): Promise<Engine>;
  worker(script: string): Port;
  /** The sheet as it is now, with what its formulas were said to come to. */
  rows(): Rows;
  /** `last`: it has heard of everything by then. */
  worked(w: Worked, last: boolean): void;
  /** It can't calculate any more, or can again: `failed`. */
  turned(): void;
}
/** A change to it, and whether it was made here. */
export interface Change {
  patch: RowChanges;
  here: boolean;
}
// One that hasn't answered by then never will.
const STUCK = 30_000; // ms
// One that couldn't be loaded is tried again with a change that's made this long after, and each time twice as long.
const AGAIN = 30_000;
const LONGEST = 16 * 60_000;
const MINUTE = 60_000;

export class Calculator {
  #of: Of;
  #port: Port | null = null;
  #none = false; // the app has nothing to calculate with
  #on = false; // there's a formula, or was
  #loads = false;
  #fails = 0; // how often it has, one after another
  #later = 0; // when to try again
  #n = 0;
  #from = 0; // the first that's about the sheet there is now
  // The sheet as it was when all of it was calculated: as its file has it, at first. Each that starts hears of that, and
  // then of what's changed since. So it knows whose values say nothing any more, however long it took to load.
  #right: Rows = new Map();
  #told = false; // the one there is has heard of that
  #changes: Change[] = []; // and has to hear of these
  #busy: ReturnType<typeof setTimeout> | undefined;
  #clock: ReturnType<typeof setTimeout> | undefined;
  constructor(of: Of) {
    this.#of = of;
  }
  get failed(): boolean {
    return this.#fails > 0 || (this.#none && this.#on);
  }
  get none(): boolean {
    return this.#none;
  }
  /** The app has nothing to calculate with, or has it now. What was started already goes on. */
  set none(none: boolean) {
    if (none === this.#none || this.#port) return;
    this.#none = none;
    if (!this.#on) return;
    this.#of.turned();
    this.#next();
  }
  /** A sheet, from the start. `on`: it has formulas. */
  start(rows: Rows, on: boolean): void {
    clearTimeout(this.#clock);
    this.#right = rows;
    this.#told = false;
    this.#changes = [];
    this.#from = this.#n + 1;
    this.#on = !this.#of.off?.() && (on || !!this.#port);
    if (this.#on) this.#next();
    if (this.#on && this.#none) this.#of.turned();
  }
  /** It's changed, in one go. `formula`: there's one in it. -> whether it's going to say what comes of it. */
  hear(changes: readonly Change[], formula: boolean): boolean {
    const first = formula && !this.#on && !this.#of.off?.();
    this.#on ||= first;
    if (!this.#on) return false;
    if (this.#told) this.#changes.push(...changes);
    this.#next();
    if (first && this.#none) this.#of.turned();
    return !this.failed;
  }
  #next(): void {
    if (this.#busy) return;
    if (!this.#port) return this.#load();
    if (!this.#told) {
      const since = changesIn(this.#right, this.#of.rows());
      this.#changes = Object.keys(since).length ? [{ patch: since, here: false }] : [];
      this.#told = true;
      this.#ask({ n: ++this.#n, rows: [...this.#right] });
    } else if (this.#changes.length) {
      const changes = this.#changes.splice(0);
      this.#ask({ n: ++this.#n, patches: changes.map((c) => c.patch), here: changes.map((c) => c.here) });
    }
  }
  #ask(m: ToCalculator): void {
    clearTimeout(this.#clock);
    this.#busy = setTimeout(() => this.#stuck(), STUCK);
    this.#port!.postMessage(m);
  }
  #load(): void {
    if (this.#none || this.#loads || Date.now() < this.#later) return;
    this.#loads = true;
    this.#of
      .engine()
      .then(({ script, wasm }) => {
        const port = this.#of.worker(script);
        port.onmessage = ({ data }: MessageEvent<Worked | { failed: string }>) => {
          if (this.#port !== port) return;
          clearTimeout(this.#busy);
          this.#busy = undefined;
          if ("failed" in data) return this.#fail();
          if (this.failed) {
            this.#fails = 0;
            this.#of.turned();
          }
          if (data.n >= this.#from) {
            this.#of.worked(data, !this.#changes.length);
            if (!data.slow && !this.#changes.length && !this.#busy) this.#right = this.#of.rows();
          }
          this.#next();
          if (data.clock && !this.#busy) this.#tick();
        };
        port.onerror = () => this.#port === port && this.#fail();
        port.postMessage({ wasm }, [wasm]);
        this.#port = port;
        this.#loads = false;
        this.#next();
      })
      .catch(() => this.#fail());
  }
  // The clock goes on, so what goes by it comes to something else.
  #tick(): void {
    clearTimeout(this.#clock);
    this.#clock = setTimeout(
      () => {
        if (!this.#busy && this.#port) this.#ask({ n: ++this.#n, patches: [] });
      },
      MINUTE - (Date.now() % MINUTE) + 50,
    );
  }
  #fail(): void {
    this.#end();
    this.#loads = false;
    this.#later = Date.now() + Math.min(AGAIN * 2 ** this.#fails++, LONGEST);
    this.#of.turned();
  }
  // Another one starts with the next change.
  #stuck(): void {
    this.#end();
    this.#of.worked({ n: this.#n, cells: [], needs: [], clock: false, slow: true }, true);
  }
  #end(): void {
    clearTimeout(this.#busy);
    clearTimeout(this.#clock);
    this.#busy = undefined;
    this.#port?.terminate();
    this.#port = null;
    this.#told = false;
    this.#changes = [];
  }
}
