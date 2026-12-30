// A canvas while it's edited: which page of it is shown and from where, what's picked, what's typed in, and what's done to
// that. What the mouse and the keys do is hands.ts's.

import type { CanvasModel } from "../../canvas.js";
import { text as words } from "../../data.js";
import type { Point } from "../../board-route.js";
import type { Box } from "../../viewport.js";
import { around, free, type Guide } from "../boxes.js";
import { View, type Press } from "../plane.js";
import { applied, changesIn, same, type Row, type RowChanges, type Rows } from "../rows.js";
import type { Link } from "../view/link.js";
import { boardAt, idIn, modelOf, rowIn } from "./codec.js";
import * as edits from "./edits.js";
import type { NoteKind, Taken, Thing } from "./edits.js";
import type { Store } from "./store.js";

/** What's over the canvas. `by`: the button that it's about, or where on the screen it was asked for. */
export interface Over {
  is: "add" | "more" | "size" | "exact" | "look" | "letters" | "alt" | "pages" | "page" | "title";
  by: HTMLElement | Point;
}
export interface Typing {
  readonly path: string;
  /** A note's words, or what a screen's called. */
  readonly as: "words" | "name";
  /** All of it is one step to undo, with the note that it's typed in where that's new. */
  readonly join: string;
  /** The note was put in just now. */
  readonly made: boolean;
  /** How many letters are before the place that was pressed. */
  readonly at?: number;
  /** What was said there, and how tall the note was said to be. */
  readonly said: unknown;
  readonly h: unknown;
  /** Something was typed. */
  some?: boolean;
}
interface Size {
  w: number;
  h: number;
}
const NONE: ReadonlySet<string> = new Set();
// Letters are at least this large on the screen while they're typed.
const LEAST = 13;
// What's under the bars at its foot.
const ROOM = { most: 1, top: 24, bottom: 62 };

export class Board {
  readonly link: Link<Store>;
  picked: ReadonlySet<string> = NONE;
  typing: Typing | null = null;
  /** The screen that's alone, by its file. */
  open: string | null = null;
  over: Over | null = null;
  /** What a drag would make of it, and the lines that show what it's lined up with. */
  trial: { readonly rows: Rows; readonly guides: readonly Guide[] } | null = null;
  /** What a drag goes round, to pick it. */
  sweep: Box | null = null;
  /** From where it's seen, once it's drawn. */
  view: View | null = null;
  // What it's drawn in.
  #stage: HTMLElement | null = null;
  #page: string;
  // The one that it's seen of: that may be gone by now, and another there.
  #shown = "";
  // From where each page was seen, but for those that are seen whole.
  #views = new Map<string, { x: number; y: number; z: number }>();
  #fits = false;
  // How large the titles and the sticky notes are, which go by their letters.
  #drawn = new Map<string, Size>();
  #things: { rows: Rows; page: string; drawn: number; all: Thing[] } | null = null;
  #sizes = 0;
  #typed = 0;
  // From where it was seen before a note came closer to be typed in, and then.
  #before: { was: View; now: string } | null = null;
  // The keyboard goes to it once it's drawn.
  #takes = false;
  /** What was copied here, or cut, and the words that the clipboard has of it. */
  copied: { readonly text: string; readonly what: readonly Taken[] } | null = null;

  constructor(link: Link<Store>) {
    this.link = link;
    this.#page = modelOf(link.live.rows).first;
  }
  get rows(): Rows {
    return this.link.live.rows;
  }
  /** As it's shown. */
  get model(): CanvasModel {
    return modelOf(this.trial?.rows ?? this.rows);
  }
  /** One may be gone by somebody else's hand. */
  get page(): string {
    const { pages } = this.model;
    return pages.some(({ id }) => id === this.#page) ? this.#page : pages[0].id;
  }
  /** Those on its page, a title and a sticky note as large as they're drawn. */
  get things(): readonly Thing[] {
    const [rows, page] = [this.trial?.rows ?? this.rows, this.page];
    if (this.#things?.rows !== rows || this.#things.page !== page || this.#things.drawn !== this.#sizes) {
      const all = edits.thingsOf(modelOf(rows)).filter((thing) => thing.page === page);
      this.#things = { rows, page, drawn: this.#sizes, all: all.map((thing) => ({ ...thing, ...(edits.byLetters(thing) && this.#drawn.get(thing.path)) })) };
    }
    return this.#things.all;
  }
  /** Those that are picked, and there still. */
  get picks(): readonly Thing[] {
    return this.picked.size ? this.things.filter(({ path }) => this.picked.has(path)) : [];
  }
  tell(): void {
    this.link.tell();
  }

  /* ---------- where it's seen from ---------- */

  /** It's drawn in `stage`, until `signal` says it isn't any more. */
  show(stage: HTMLElement, press: (e: PointerEvent) => Press | null | undefined, signal: AbortSignal): void {
    this.#stage = stage;
    this.view = new View(stage, { placed: () => this.#placed(), press, signal });
    const seen = new ResizeObserver(() => (this.#views.has(this.page) ? this.tell() : this.fit()));
    seen.observe(stage);
    signal.addEventListener("abort", () => {
      seen.disconnect();
      this.view = this.#stage = null;
    });
    this.#seen();
  }
  #seen(): void {
    this.#shown = this.page;
    const was = this.#views.get(this.page);
    if (!was || !this.view) return this.fit();
    this.view.z = was.z;
    this.view.x = this.view.y = 0;
    this.view.pan(was.x, was.y);
  }
  #placed(): void {
    const { x, y, z } = this.view!;
    if (!this.#fits) this.#views.set(this.page, { x, y, z });
    this.tell();
  }
  fit(): void {
    if (!this.view) return;
    this.#shown = this.page;
    this.#views.delete(this.page);
    this.#fits = true;
    this.view.fit(around(this.things.map(edits.whole)), ROOM);
    this.#fits = false;
  }
  /** These in view: moved no further than that takes. */
  reveal(paths: Iterable<string>): void {
    const [{ view }, stage, all] = [this, this.#stage, new Set(paths)];
    const box = around(this.things.filter(({ path }) => all.has(path)).map(edits.whole));
    if (!view || !stage || !box) return;
    const [w, h, on] = [stage.clientWidth, stage.clientHeight, view.on(box)];
    if (on.w > w - 48 || on.h > h - ROOM.top - ROOM.bottom) {
      const some = on.x + on.w > 48 && on.x < w - 48 && on.y + on.h > 48 && on.y < h - 48;
      return some ? undefined : view.fit(box, { ...ROOM, most: view.z });
    }
    const by = (at: number, long: number, from: number, to: number) => (at < from ? from - at : Math.min(0, to - at - long));
    const [dx, dy] = [by(on.x, on.w, 24, w - 24), by(on.y, on.h, ROOM.top, h - ROOM.bottom)];
    if (dx || dy) view.pan(dx, dy);
  }
  turn(page: string): void {
    this.leave();
    this.view?.stop();
    this.#page = page;
    this.picked = NONE;
    this.over = null;
    this.#seen();
    this.tell();
  }
  /** A title or a sticky note, as it's drawn: with the letters that are there on this screen. */
  drawn(path: string, w: number, h: number): void {
    const had = this.#drawn.get(path);
    if (had?.w === w && had.h === h) return;
    this.#drawn.set(path, { w, h });
    this.#sizes++;
    this.tell();
  }

  /* ---------- what's picked, and typed in ---------- */

  /** `more`: with those that are, or without it where it is one. */
  pick(paths: string | Iterable<string> | null, more = false): void {
    const all = new Set(more ? this.picked : NONE);
    for (const path of typeof paths === "string" ? [paths] : (paths ?? [])) {
      if (more && all.has(path)) all.delete(path);
      else all.add(path);
    }
    this.picked = all;
    this.over = null;
    this.tell();
  }
  /** Into it: a screen's opened alone, and a note is typed in. */
  enter(path: string, at?: number): void {
    const thing = this.things.find((thing) => thing.path === path);
    if (thing?.screen) this.go(thing.screen.id);
    else if (thing) this.type(path, "words", { at });
  }
  type(path: string, as: Typing["as"], { at, made = false }: { at?: number; made?: boolean } = {}): void {
    if (this.typing?.path === path && this.typing.as === as) return;
    this.leave();
    const note = this.things.find((thing) => thing.path === path)?.note;
    if (as === "words" && (!note || note.kind === "image")) return;
    this.picked = new Set([path]);
    this.over = null;
    const { title, text, h } = rowIn(this.rows, path);
    this.typing = { path, as, at, made, join: made ? `new ${path}` : `type ${++this.#typed}`, said: as === "name" ? title : text, h };
    if (as === "words") this.#closer(note!);
    this.tell();
  }
  // Close enough to read what's typed.
  #closer({ x, y, w, h, size }: Box & { size: number }): void {
    const [{ view }, stage] = [this, this.#stage];
    if (!view || !stage || size * view.z >= LEAST) return;
    const { x: wx, y: wy, z } = view;
    const to = Math.min(1.5, (LEAST + 3) / size);
    view.z = to;
    view.x = view.y = 0;
    view.pan(stage.clientWidth / 2 - (x + Math.min(w, stage.clientWidth / to) / 2) * to, stage.clientHeight * 0.4 - (y + Math.min(h, stage.clientHeight / to) / 2) * to);
    this.#before = { was: { x: wx, y: wy, z } as View, now: JSON.stringify(this.#views.get(this.page)) };
  }
  typed(text: string): void {
    const { typing } = this;
    if (!typing) return;
    typing.some = true;
    const to = text === words(typing.said) ? typing.said : typing.as === "name" ? text.slice(0, 120) || undefined : text;
    this.do(edits.change(this.rows, [typing.path], { [typing.as === "name" ? "title" : "text"]: to }), typing.join);
  }
  /** A step back, or on again, is one of what's typed here, which its field has. */
  steps(which: "undo" | "redo", text: string): boolean {
    const { typing } = this;
    return !!typing?.some && (which === "redo" || text !== words(typing.said));
  }
  /** What's typed in a box takes this much room: it's as tall as that, or as it was where that will do. */
  tall(need: number): void {
    const { typing, rows } = this;
    if (!typing?.some || typing.as !== "words") return;
    const bare = modelOf(applied(rows, edits.change(rows, [typing.path], { h: typing.h })));
    const own = bare.annotations.find(({ id }) => id === idIn(typing.path, "notes"));
    const h = own && need > own.h ? need : typing.h;
    if (own && rowIn(rows, typing.path).h !== h) this.do(edits.change(rows, [typing.path], { h }), typing.join);
  }
  /** Out of what's typed in. A title that says nothing isn't seen, and a new note that does is none. */
  leave(): void {
    const { typing } = this;
    if (!typing) return;
    this.typing = null;
    const before = this.#before;
    this.#before = null;
    // Back to where it was seen from, unless somebody went on from there.
    if (before && this.view && JSON.stringify(this.#views.get(this.page)) === before.now) {
      this.view.z = before.was.z;
      this.view.x = this.view.y = 0;
      this.view.pan(before.was.x, before.was.y);
    }
    const { text, kind } = rowIn(this.rows, typing.path);
    const gone = typing.as === "words" && !String(text ?? "").trim() && (kind === "title1" || (typing.made && kind === undefined));
    if (gone && this.rows.has(typing.path)) this.#edit(edits.removed(this.rows, [typing.path]), typing.join);
    this.tell();
  }
  /** A screen alone, to type in it, or all of them again. */
  go(file: string | null): void {
    this.leave();
    this.view?.stop();
    this.over = null;
    if (file !== null) {
      const screen = this.model.screens.find(({ id }) => id === file);
      if (!screen) return;
      if (typeof this.rows.get(file) !== "string") return this.link.say(`${file} isn't in the package.`);
      this.#page = screen.page;
      this.picked = new Set([boardAt(file)]);
    } else if (this.open !== null) this.#takes = true;
    this.open = file;
    this.tell();
  }
  /** The same one twice: it goes. */
  ask(over: Over | null): void {
    this.over = over && this.over?.is === over.is && this.over.by === over.by ? null : over;
    this.tell();
  }

  /* ---------- what's done to them ---------- */

  /** `join`: one step to undo with what was done before with the same. -> whether it's done. */
  do(changes: RowChanges, join = ""): boolean {
    this.trial = null;
    if (Object.keys(changes).length) return this.#edit(changes, join);
    this.tell();
    return true;
  }
  // `changes` are to what's there now, and a step says all that it does.
  #edit(changes: RowChanges, join: string): boolean {
    const { live } = this.link;
    const was = live.before(join);
    return live.edit(was === live.rows ? changes : changesIn(was, applied(live.rows, changes)), join);
  }
  /** What a drag would do, for as long as it goes on. */
  try(changes: RowChanges | null, guides: readonly Guide[] = []): void {
    this.trial = changes && { rows: applied(this.rows, changes), guides };
    this.tell();
  }
  /** Once it's drawn. `had`: the keyboard was in it before, and what had that may have gone. */
  settle(had: boolean): void {
    if (this.#shown !== this.page) this.#seen();
    const [takes, on] = [this.#takes || had, document.activeElement];
    this.#takes = false;
    if (takes && (!on || on === document.body)) this.focus();
  }
  /** On what's picked, or on all of it. */
  focus(): void {
    const [path] = this.picked.size === 1 ? this.picked : [];
    const el = path === undefined ? undefined : this.elementOf(path);
    (el ?? this.#stage)?.focus({ preventScroll: true });
  }
  elementOf(path: string): HTMLElement | undefined {
    return [...(this.#stage?.querySelectorAll<HTMLElement>("[data-path]") ?? [])].find((el) => el.dataset.path === path);
  }
  /** Of those that are picked. */
  set(fields: Row, join = ""): void {
    const paths = this.picks.map(({ path }) => path);
    this.do(edits.change(this.rows, paths, fields), join && `${paths} ${join}`);
  }
  #added(paths: readonly string[]): void {
    this.over = null;
    this.picked = new Set(paths);
    this.reveal(paths);
    this.tell();
  }
  get #middle(): Point {
    const { x, y, w, h } = this.view?.shown ?? { x: 0, y: 0, w: 0, h: 0 };
    return [x + w / 2, y + h / 2];
  }
  // Under the screen that's picked, over it for a title, or in the middle: where there's room.
  #room(kind: NoteKind, { w, h }: Size, others: readonly Box[]): Point {
    const by = around(this.picks.filter(({ screen }) => screen));
    const [mx, my] = this.#middle;
    const [x, y] = !by ? [mx - w / 2, my - h / 2] : kind === "title1" ? [by.x, by.y - 140] : [by.x, by.y + by.h + 40];
    if (kind === "section") return [x, y];
    const at = free(others, { x, y, w, h }, "right", 24);
    return [at.x, at.y];
  }
  // What a new one isn't put on: a section it may be in.
  get #others(): Box[] {
    return this.things.filter(({ note }) => note?.kind !== "section").map(edits.whole);
  }
  /** `at`: where its corner goes, or where there's room for it. */
  note(kind: NoteKind, more: Row = {}, at?: Point): void {
    this.leave();
    const like: Row = { ...edits.NEW[kind], ...more };
    const size = { w: Number(like.w ?? 320), h: Number(like.h ?? (kind === "title1" ? 65 : 120)) };
    let [x, y] = at ?? [0, 0];
    if (kind === "section" && this.picks.length) {
      const box = around(this.picks.map(edits.whole))!;
      [x, y] = [box.x - 40, box.y - 60];
      Object.assign(like, { w: Math.round(box.w + 80), h: Math.round(box.h + 100) });
    } else if (!at) [x, y] = this.#room(kind, size, this.#others);
    const { path, changes } = edits.addNote(this.rows, this.page, { ...like, x: Math.round(x), y: Math.round(y) });
    if (!this.do(changes, `new ${path}`)) return;
    this.#added([path]);
    if (kind !== "image") this.type(path, "words", { made: true });
    if (this.typing && like.text) this.typing.some = true;
  }
  /**
   * Pictures, beside one another. They may have taken a while to read: they go on the page where they were put, and what's
   * typed or dragged by now goes on.
   */
  pictures(all: readonly (Size & { src: string })[], page: string, at?: Point): void {
    if (!all.length) return;
    const on = this.model.pages.some(({ id }) => id === page) ? page : this.page;
    const here = on === this.page && this.view;
    const others = here ? this.#others : edits.thingsOf(modelOf(this.rows)).filter((thing) => thing.page === on).map(edits.whole);
    const [made, boxes]: [string[], Box[]] = [[], [...others]];
    let rows = this.rows;
    let x = at?.[0] ?? 0;
    for (const { src, w, h } of all) {
      const [left, top] = at ? [x, at[1]] : this.#room("image", { w, h }, boxes);
      const { path, changes } = edits.addNote(rows, on, { ...edits.NEW.image, src, w, h, x: Math.round(left), y: Math.round(top) });
      rows = applied(rows, changes);
      boxes.push({ x: left, y: top, w, h });
      made.push(path);
      x += w + 24;
    }
    const { trial, over } = this;
    if (!this.do(changesIn(this.rows, rows))) return;
    if (here && !this.typing && !trial && !over) this.#added(made);
  }
  /** `file`: one that's in the package, and isn't on the canvas yet. */
  screen({ w, h, file }: Size & { file?: string }, at?: Point): void {
    this.leave();
    const { page, rows, picks } = this;
    const model = modelOf(rows);
    const beside = picks.length === 1 && picks[0].screen ? picks[0].screen : model.screens.filter((screen) => screen.page === page).at(-1);
    const name = file === undefined ? edits.freeName(`Screen ${model.screens.length + 1}`, model.screens.map(({ name }) => name)) : undefined;
    const to = file ?? edits.fileFor(name!, beside?.id, [...Object.keys(this.link.files), ...model.screens.map(({ id }) => id)]);
    const like = beside && rows.get(beside.id);
    const path = boardAt(to);
    const changes = edits.addScreen(rows, {
      file: to,
      html: name === undefined ? undefined : edits.blankScreen(name, h, typeof like === "string" ? like : undefined),
      name,
      page,
      box: at ? { x: Math.round(at[0]), y: Math.round(at[1]), w, h } : edits.nextPlace(model, page, { w, h }),
      after: beside?.id,
    });
    if (!this.do(changes, `new ${path}`)) return;
    this.#added([path]);
    if (name !== undefined) this.type(path, "name", { made: true });
  }
  put(what: readonly Taken[]): void {
    this.leave();
    const { changes, made } = edits.pasted(this.rows, what, this.page, Object.keys(this.link.files));
    if (made.length && this.do(changes)) this.#added(made);
  }
  get taken(): Taken[] {
    return edits.taken(this.rows, this.picks.map(({ path }) => path));
  }
  remove(): void {
    const paths = this.picks.map(({ path }) => path);
    if (!paths.length || !this.do(edits.removed(this.rows, paths))) return;
    this.typing = null;
    this.pick(null);
  }
  /** In front of the page's other notes, or behind them. */
  stack(top: boolean): void {
    const { changes, made } = this.#stacked(top);
    if (this.do(changes)) this.pick(made);
  }
  /** Whether it isn't there yet. */
  stacks(top: boolean): boolean {
    return Object.keys(this.#stacked(top).changes).length > 0;
  }
  #stacked(top: boolean): { changes: RowChanges; made: string[] } {
    return edits.stacked(this.rows, this.picks.flatMap(({ note, path }) => (note ? [path] : [])), top);
  }
  /** On another page, with what's shown going along. */
  send(page: string): void {
    const paths = this.picks.map(({ path }) => path);
    if (!this.do(edits.toPage(this.rows, paths, page))) return;
    this.turn(page);
    this.#added(paths);
  }

  /* ---------- back, and on again ---------- */

  /** -> the files that are other ones by it. */
  step(which: "undo" | "redo"): string[] {
    this.view?.stop();
    this.trial = this.over = this.typing = this.#before = null;
    const was = new Map(edits.thingsOf(modelOf(this.rows)).map((thing) => [thing.path, thing]));
    const paths = this.link.live[which]();
    const typed = ({ path, screen }: Thing) => !!screen && was.has(path) && paths.includes(screen.id);
    // Those that are seen at another place, or have something else in them.
    const changed = edits.thingsOf(modelOf(this.rows)).filter((thing) => typed(thing) || !same(was.get(thing.path), thing));
    const alone = changed.find(typed)?.screen;
    if (this.open !== null && alone) this.go(alone.id);
    else {
      if (changed.length || !this.rows.has(boardAt(this.open ?? ""))) this.open = null;
      if (changed.length) {
        if (!changed.some(({ page }) => page === this.page)) this.turn(changed[0].page);
        this.picked = new Set(changed.filter(({ page }) => page === this.page).map(({ path }) => path));
        this.reveal(this.picked);
      }
      this.tell();
    }
    return paths.filter((path) => typeof this.rows.get(path) === "string");
  }
}
