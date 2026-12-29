// The calculator as the frame sees it: a worker (../../calc) that has the sheet too, hears of each change to it, and says
// what the formulas come to. The page has its script and its engine, and is asked for them once there's a formula. One
// change goes to it at a time: those that are made meanwhile go together after that.

import type { ToCalculator, Worked } from "../../calc/keeper.js";
import type { Engine } from "../../messages.js";
import type { RowChanges, Rows } from "../../rows.js";

export interface Port {
  postMessage(m: unknown, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  terminate(): void;
}
export interface Of {
  engine(): Promise<Engine>;
  worker(script: string): Port;
  /** `last`: it has heard of everything by then. */
  worked(w: Worked, last: boolean): void;
  /** Nothing is calculated from here on. */
  failed(): void;
}
// One that hasn't answered by then never will.
const STUCK = 30_000; // ms
const MINUTE = 60_000;

export class Calculator {
  #of: Of;
  #port: Port | null = null;
  // `off`: there's no formula. `on` may still be loading.
  #state: "off" | "on" | "failed" = "off";
  #asked = false;
  #n = 0;
  #from = 0; // the first that's about the sheet there is now
  #again = false; // it's to start with the next change, whatever that is
  // What it has to hear: all of the sheet, or what's changed since it did.
  #rows: Rows | null = null;
  #patches: RowChanges[] = [];
  #busy: ReturnType<typeof setTimeout> | undefined;
  #clock: ReturnType<typeof setTimeout> | undefined;
  constructor(of: Of) {
    this.#of = of;
  }
  get failed(): boolean {
    return this.#state === "failed";
  }
  /** A sheet, from the start. `on`: it has formulas. */
  start(rows: Rows, on: boolean): void {
    clearTimeout(this.#clock);
    this.#patches = [];
    this.#rows = null;
    this.#from = this.#n + 1;
    this.#again = false;
    if (this.#state === "failed") return;
    this.#state = on || this.#port ? "on" : "off";
    if (this.#state === "off") return;
    this.#rows = rows;
    this.#next();
  }
  /** It's changed. `rows`: as they are now. `formula`: there's one in it. -> whether it's going to say what comes of it. */
  hear(patch: RowChanges, rows: Rows, formula: boolean): boolean {
    if (this.#state === "off" && (formula || this.#again)) this.start(rows, true);
    else if (this.#state === "on") {
      if (!this.#rows) this.#patches.push(patch);
      else this.#rows = rows;
      this.#next();
    }
    return this.#state === "on";
  }
  #next(): void {
    if (this.#busy) return;
    if (!this.#port) return this.#load();
    let m: ToCalculator;
    if (this.#rows) m = { n: ++this.#n, rows: [...this.#rows] };
    else if (this.#patches.length) m = { n: ++this.#n, patches: this.#patches };
    else return;
    this.#rows = null;
    this.#patches = [];
    this.#ask(m);
  }
  #ask(m: ToCalculator): void {
    clearTimeout(this.#clock);
    this.#busy = setTimeout(() => this.#stuck(), STUCK);
    this.#port!.postMessage(m);
  }
  #load(): void {
    if (this.#asked) return;
    this.#asked = true;
    this.#of
      .engine()
      .then(({ script, wasm }) => {
        const port = this.#of.worker(script);
        port.onmessage = ({ data }: MessageEvent<Worked | { failed: string }>) => {
          if (this.#port !== port) return;
          clearTimeout(this.#busy);
          this.#busy = undefined;
          if ("failed" in data) return this.#fail();
          if (data.n >= this.#from) this.#of.worked(data, !this.#rows && !this.#patches.length);
          this.#next();
          if (data.clock && !this.#busy) this.#tick();
        };
        port.onerror = () => this.#port === port && this.#fail();
        port.postMessage({ wasm }, [wasm]);
        this.#port = port;
        this.#asked = false;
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
    this.#state = "failed";
    this.#end();
    this.#of.failed();
  }
  #end(): void {
    clearTimeout(this.#busy);
    clearTimeout(this.#clock);
    this.#busy = undefined;
    this.#port?.terminate();
    this.#port = null;
    this.#rows = null;
    this.#patches = [];
  }
  // Another one starts with the next change.
  #stuck(): void {
    this.#end();
    this.#state = "off";
    this.#again = true;
    this.#of.worked({ n: this.#n, cells: [], needs: [], clock: false, slow: true }, true);
  }
}
