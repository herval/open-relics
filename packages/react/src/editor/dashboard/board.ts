// A dashboard while it's edited: which panel is open, what's over the page, and what's done to the panels.

import type { Panel } from "../../data.js";
import type { Files, PanelData, Params } from "../../registry.js";
import { applied, changesIn, GONE, own, put, same, type Row, type RowChanges, type Rows } from "../rows.js";
import type { Link, Linked } from "../view/link.js";
import { idIn, panelIn, pathOf } from "./codec.js";
import * as edits from "./edits.js";
import type { Store } from "./store.js";
import { perOf, shownOf, wordsOf, type Sort } from "./values.js";

/** What's over the page. */
export type Over = { is: "menu"; id: string; by: HTMLElement } | { is: "add"; by: HTMLElement; after?: string };

export const cardOf = (root: Element | null | undefined, id: string): HTMLElement | undefined =>
  [...(root?.querySelectorAll<HTMLElement>("[data-p]") ?? [])].find((card) => card.dataset.p === id);

// What a field says that has nothing in it, where what's under it has something.
const nothing = (under: unknown): unknown => (Array.isArray(under) ? [] : typeof under === "string" || typeof under === "number" ? "" : null);
/** What `make` makes of all that a panel says, or of what it says for one value of a filter. */
function saying(panel: Panel, params: Params, make: (data: PanelData) => PanelData): PanelData {
  const { data, per } = shownOf(panel, params);
  const now = make(data);
  if (!per || now === data) return now === data ? (panel.data ?? {}) : now;
  const { [per.filter]: _, ...others } = params;
  const under = shownOf(panel, others).data;
  // It goes over that field by field, each of them whole.
  const over: Row = { ...perOf(panel, per.filter, per.value) };
  for (const key of new Set([...Object.keys(data), ...Object.keys(now)])) {
    const [had, has] = [own(data, key), own(now, key)];
    if (same(had, has)) continue;
    if (has !== undefined) put(over, key, has);
    else if (own(under, key) === undefined) delete over[key];
    else put(over, key, nothing(under[key]));
  }
  const all = panel.data!.per as Row;
  return { ...panel.data, per: { ...all, [per.filter]: put({ ...(all[per.filter] as Row) }, per.value, over) } };
}

export class Board {
  readonly link: Link<Store>;
  /** The panel that's typed in. */
  open: string | null = null;
  /** It's typed in as it's written in the file. */
  raw = false;
  over: Over | null = null;
  /** The filters as they're picked. */
  params: Params = {};
  /** One to bring into view: it was just changed, somewhere else than where the person is. */
  seen: string | null = null;
  /** All that's drawn of it. */
  root: HTMLElement | null = null;
  /** What the id of a new one is like: its type, or another's id, unless the app has it otherwise. */
  named: ((like: string) => string) | undefined;
  /** What's typed and isn't in the file: see fields.tsx. */
  readonly waits = new Set<() => boolean>();
  // The panel that has the keyboard, "" for none of them. What's changed may take away what has it.
  #near: string | null = null;
  // One that was just put in, as it was then.
  #made: Panel | null = null;

  constructor(link: Link<Store>) {
    this.link = link;
  }
  get rows(): Rows {
    return this.link.live.rows;
  }
  panel(id: string): Panel | undefined {
    return panelIn(this.rows, id);
  }
  /**
   * `join`: one step to undo with what was done before with the same. `make` has the rows as they were before all of that, and
   * says what's become of them, so that a letter that's typed never goes on from what came of the one before it.
   */
  change(make: (rows: Rows) => RowChanges, join = ""): void {
    const { live } = this.link;
    const from = live.before(join);
    const changes = make(from);
    this.#hold();
    if (from !== live.rows || Object.keys(changes).length) live.edit(changes, join);
  }
  /** What's done to the rows as they are now. */
  do(changes: RowChanges, join = ""): void {
    const { rows } = this;
    this.change((from) => (from === rows ? changes : changesIn(from, applied(rows, changes))), join);
  }
  #hold(): void {
    const on = document.activeElement;
    const none = !on || on === document.body;
    this.#near = none ? "" : this.root?.contains(on) ? (on.closest<HTMLElement>("[data-p]")?.dataset.p ?? "") : null;
  }
  /** Once it's drawn: the keyboard is in it still, or is from now on where nothing else had it. */
  drawn(): void {
    const [near, { root }] = [this.#near, this];
    this.#near = null;
    if (near !== null && root && !root.contains(document.activeElement)) (cardOf(root, near) ?? root).focus({ preventScroll: true });
  }
  show(over: Over | null): void {
    this.over = over;
    this.link.tell();
  }
  /** Another one's typed in, or none is. One that nobody put anything in goes again. */
  edit(id: string | null, raw = false): void {
    if (id === this.open && raw === this.raw) return;
    this.settle();
    const made = this.#made;
    if (made?.id !== id) this.#made = null;
    this.open = id;
    this.raw = raw;
    this.over = null;
    if (made && made.id !== id && same(this.panel(made.id), made)) this.do(edits.remove(this.rows, made.id), `new ${made.id}`);
    else this.link.tell();
  }
  add({ id: own, type, width, data }: Sort, after?: string): void {
    // Another that's new and has nothing in it yet goes first.
    this.edit(null);
    const id = own ?? edits.freeId(this.rows, this.named?.(type) ?? type);
    const panel: Panel = { id, type, ...(width && { width }), data };
    this.over = null;
    this.open = id;
    this.do(edits.add(this.rows, panel, after), `new ${id}`);
    this.#made = this.panel(id) ?? null;
    if (!this.#made) this.open = null;
    this.link.tell();
  }
  duplicate(id: string): void {
    const made = edits.duplicate(this.rows, id, this.named);
    if (!made) return;
    this.seen = made.id;
    this.do(made.changes);
  }
  remove(id: string): void {
    if (this.open === id) this.open = null;
    this.#made = null;
    this.do(edits.remove(this.rows, id));
  }
  undo(): string[] {
    if (this.settle()) return [];
    this.#hold();
    return this.#back(this.link.live.undo());
  }
  redo(): string[] {
    if (this.settle()) return [];
    this.#hold();
    return this.#back(this.link.live.redo());
  }
  /** What's typed and waits goes in, or goes: whether that took something back. Each is asked, whatever another says. */
  settle(): boolean {
    return [...this.waits].map((one) => one()).includes(true);
  }
  #back(paths: string[]): string[] {
    const ids = paths.flatMap((path) => idIn(path) ?? []);
    if (ids.length && !ids.includes(this.open ?? "")) {
      this.open = null;
      this.seen = ids.find((id) => this.panel(id)) ?? null;
    }
    if (this.open && !this.panel(this.open)) this.open = null;
    this.link.tell();
    return paths;
  }

  /* ---------- what a panel says ---------- */

  /** `make`: its data, as it's shown for the filters as they are, with what's changed in it. */
  say(id: string, make: (data: PanelData) => PanelData, join = ""): void {
    const panel = this.panel(id);
    if (!panel) return;
    const { per } = shownOf(panel, this.params);
    this.whole(id, (_, panel) => saying(panel, this.params, make), join && `${join} ${per ? `${per.filter}=${per.value}` : ""}`);
  }
  /** The same, of all that there is, whatever the filters are. */
  whole(id: string, make: (data: PanelData, panel: Panel) => PanelData, join = ""): void {
    this.field(id, "data", (data, panel) => make((data as PanelData) ?? {}, panel), join);
  }
  field(id: string, name: keyof Panel, make: (was: unknown, panel: Panel) => unknown, join = ""): void {
    this.change((rows) => {
      const panel = panelIn(rows, id);
      return panel ? edits.change(rows, id, { [name]: make(panel[name], panel) }) : {};
    }, join && `${id} ${join}`);
  }
  /** It has numbers of its own for this value of a filter, or not any more. */
  follow(id: string, filter: string, value: string, on: boolean): void {
    this.do({ [pathOf(id)]: { set: { data: { per: { [filter]: { [value]: on ? {} : GONE } } } } } });
  }
}

/** A panel's words as a doc of their own, for the doc's editor. */
export class Text implements Linked {
  readonly live: Linked["live"];
  readonly #board: Board;
  readonly #subs = new Set<() => void>();
  n = 0;
  constructor(board: Board, id: string) {
    this.#board = board;
    const { live } = board.link;
    const own = (paths: string[]) => paths.map((path) => (idIn(path) === id ? "doc.md" : path));
    const data = (): PanelData => {
      const panel = board.panel(id);
      return panel ? shownOf(panel, board.params).data : {};
    };
    this.live = {
      get rows() {
        return new Map([["doc.md", wordsOf(data().text)]]);
      },
      get undoes() {
        return live.undoes;
      },
      get redoes() {
        return live.redoes;
      },
      edit(patch, join) {
        const change = patch["doc.md"];
        if (change && "put" in change) board.say(id, (data) => ({ ...data, text: change.put }), join);
        return true;
      },
      undo: () => own(board.undo()),
      redo: () => own(board.redo()),
    };
  }
  get files(): Files {
    return this.#board.link.files;
  }
  attach(file: File): Promise<string> {
    return this.#board.link.attach(file);
  }
  get attaches(): boolean {
    return this.#board.link.attaches;
  }
  say(text: string): void {
    this.#board.link.say(text);
  }
  readonly tell = (): void => {
    this.n++;
    for (const sub of this.#subs) sub();
  };
  readonly subscribe = (sub: () => void): (() => void) => {
    this.#subs.add(sub);
    return () => void this.#subs.delete(sub);
  };
}
