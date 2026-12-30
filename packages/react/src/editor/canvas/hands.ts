// A canvas's hands: what a press, a drag and a key do to it, as on a whiteboard. A drag shows what it would make, and is one
// edit once it's let go.

import type { Point } from "../../board-route.js";
import type { Box } from "../../viewport.js";
import { around, holds, lined, meets, type Guide } from "../boxes.js";
import { keyOf } from "../keys.js";
import type { Press } from "../plane.js";
import type { RowChanges } from "../rows.js";
import { wordsAt } from "../view/words.js";
import type { Board } from "./board.js";
import * as edits from "./edits.js";
import type { Thing } from "./edits.js";

const TWICE = 400;
const SLIP = 4;
const PICTURE = 480;
const PICTURES = 20;

export class Hands {
  readonly #board: Board;
  /** A drag's on, and not only a press. */
  dragging = false;
  /** One that makes it larger or smaller. */
  pulls = false;
  #last = { path: "", at: 0 };
  #nudged = 0;
  constructor(board: Board) {
    this.#board = board;
  }

  /* ---------- a press ---------- */

  press(e: PointerEvent): Press | null | undefined {
    const board = this.#board;
    const on = e.target as Element;
    if (on.closest("input,textarea")) return undefined;
    board.leave();
    if (board.over) board.ask(null);
    const p = board.view!.at(e);
    const handle = on.closest<SVGElement>("[data-h]")?.dataset.h;
    if (handle) return this.#pull(handle, p);
    const el = on.closest<HTMLElement>("[data-path]");
    const path = el?.dataset.path;
    const touch = e.pointerType === "touch";
    const more = e.shiftKey || e.metaKey || e.ctrlKey;
    const had = path !== undefined && board.picked.has(path);
    const tapped = () => {
      const twice = !more && this.#last.path === path && performance.now() - this.#last.at < TWICE;
      this.#last = { path: (!more && path) || "", at: performance.now() };
      if (touch) board.view!.focus();
      if (path === undefined) return more ? undefined : board.pick(null);
      if (more) return touch || had ? board.pick(path, true) : undefined;
      // Pressed again: a note's typed in, as is a screen's name, and a screen is opened.
      const again = had && board.picked.size === 1;
      const note = !!board.picks[0]?.note;
      if (again && on.closest(".or-name") && (touch || twice)) board.type(path, "name");
      else if (again && (touch || twice || note)) board.enter(path, note ? wordsAt(el!, e.clientX, e.clientY)?.at : undefined);
      else {
        board.pick(path);
        board.focus();
      }
    };
    // A finger on nothing it has picked moves the canvas.
    if (touch && !had) return this.#tap(e, tapped);
    if (path === undefined) {
      if (!more) board.pick(null);
      return this.#sweep(p, board.picked, tapped);
    }
    // One that's picked goes out of those only once it's let go: with the key it may be dragged past the guides.
    if (!had) board.pick(path, more);
    board.focus();
    return this.#move(p, tapped);
  }
  // A press, or a drag of the canvas.
  #tap(e: PointerEvent, does: () => void): Press {
    const { view } = this.#board;
    let was = e;
    let far = false;
    return {
      move(m) {
        far ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > SLIP * 2;
        if (far) view!.follow(was, m);
        if (far) was = m;
      },
      up: () => void (far || does()),
    };
  }
  // `go`: to there, and by how much. `made`: what that would change, once it's let go.
  #drag(from: Point, { go, made, still }: { go: (to: Point, e: PointerEvent) => void; made?: () => RowChanges; still?: () => void }): Press {
    const board = this.#board;
    const over = () => {
      this.dragging = this.pulls = false;
      board.sweep = null;
      board.try(null);
    };
    return {
      move: (e) => {
        const to = board.view!.at(e);
        if (!this.dragging && Math.hypot(to[0] - from[0], to[1] - from[1]) * board.view!.z < SLIP) return;
        this.dragging = true;
        go(to, e);
      },
      up: () => {
        const went = this.dragging;
        const changes = (went && made?.()) || {};
        over();
        if (went) board.do(changes);
        else still?.();
      },
      cancel: over,
      along: () => this.dragging,
    };
  }
  // Those that are picked, and what's on a section that is.
  get #some(): Thing[] {
    const { things, picks } = this.#board;
    return [...new Set(picks.flatMap((thing) => (thing.note?.kind === "section" ? [thing, ...edits.inSection(things, thing)] : [thing])))];
  }
  #others(but: ReadonlySet<string>): Thing[] {
    const { things, view } = this.#board;
    const { shown } = view!;
    return things.filter((thing) => !but.has(thing.path) && meets(thing, shown)).slice(0, 800);
  }
  #move(from: Point, still: () => void): Press {
    const board = this.#board;
    const some = this.#some;
    const whole = around(some);
    if (!whole) return {};
    const others = this.#others(new Set(some.map(({ path }) => path)));
    const screens = some.some(({ screen }) => screen) ? others.filter(({ screen }) => screen) : [];
    let changes: RowChanges = {};
    return this.#drag(from, {
      go: ([x, y], e) => {
        let [dx, dy] = [x - from[0], y - from[1]];
        if (e.shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        let guides: Guide[] = [];
        if (!e.metaKey && !e.ctrlKey) {
          const at = { ...whole, x: whole.x + dx, y: whole.y + dy };
          const near = lined(at, others, 6 / board.view!.z, apart(at, screens));
          ({ guides } = near);
          dx += near.dx;
          dy += near.dy;
        }
        changes = edits.placed(board.rows, new Map(some.map((one) => [one.path, { x: one.x + dx, y: one.y + dy }])));
        board.try(changes, guides);
      },
      made: () => changes,
      still,
    });
  }
  #sweep(from: Point, had: ReadonlySet<string>, still: () => void): Press {
    const board = this.#board;
    const { things } = board;
    return this.#drag(from, {
      go: ([x, y]) => {
        const box = { x: Math.min(x, from[0]), y: Math.min(y, from[1]), w: Math.abs(x - from[0]), h: Math.abs(y - from[1]) };
        const some = things.filter((thing) => (thing.note?.kind === "section" ? holds(box, thing) : meets(box, thing)));
        board.sweep = box;
        board.pick([...had, ...some.map(({ path }) => path)]);
      },
      still,
    });
  }
  #pull(handle: string, from: Point): Press {
    const board = this.#board;
    const [thing] = board.picks;
    if (!thing) return {};
    const { path, note } = thing;
    const title = note?.kind === "title1";
    const others = this.#others(new Set([path]));
    let changes: RowChanges = {};
    return this.#drag(from, {
      go: ([x, y], e) => {
        let [dx, dy] = [x - from[0], y - from[1]];
        const keep = title || note?.kind === "image" || e.shiftKey;
        let guides: Guide[] = [];
        if (!keep && !e.metaKey && !e.ctrlKey) {
          // The side that's pulled lines up, and not its middle.
          const now = edits.pulled(thing, handle, dx, dy, edits.leastOf(thing), false);
          const edge = { x: now.x + (handle.includes("e") ? now.w : 0), y: now.y + (handle.includes("s") ? now.h : 0), w: 0, h: 0 };
          const near = lined(edge, others, 6 / board.view!.z);
          if (/[ew]/.test(handle)) dx += near.dx;
          if (/[ns]/.test(handle)) dy += near.dy;
          guides = near.guides.filter(({ x }) => (x === undefined ? /[ns]/ : /[ew]/).test(handle));
        }
        const box = edits.pulled(thing, handle, dx, dy, edits.leastOf(thing), keep);
        this.pulls = true;
        changes = title ? edits.scaled(board.rows, path, box.w / thing.w, box.x, box.y) : edits.placed(board.rows, new Map([[path, box]]));
        board.try(changes, guides);
      },
      made: () => changes,
    });
  }

  /* ---------- keys ---------- */

  /** -> whether it did something. */
  key(e: KeyboardEvent): boolean {
    const board = this.#board;
    const { view, picks } = board;
    const key = keyOf(e);
    this.#last.path = "";
    // What's dragged goes first.
    if (this.dragging && key !== "escape") return true;
    if (e.altKey || !view) return false;
    if (e.metaKey || e.ctrlKey) {
      if (key === "a") board.pick(board.things.map(({ path }) => path));
      else if (key === "d") board.put(board.taken);
      else return false;
      return true;
    }
    const arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (key === "escape") {
      if (view.stop()) return true;
      if (board.over) board.ask(null);
      else if (picks.length) board.pick(null);
      else return false;
    } else if (key === "delete" || key === "backspace") board.remove();
    else if ((key === "enter" || key === "f2") && picks.length === 1) {
      const [{ path, screen }] = picks;
      if (screen && key === "f2") board.type(path, "name");
      else board.enter(path);
    } else if (arrow && picks.length) {
      const [dx, dy] = arrow.map((by) => by * (e.shiftKey ? 10 : 1));
      // Held, it's all one edit.
      if (!e.repeat) this.#nudged++;
      board.do(edits.placed(board.rows, new Map(this.#some.map(({ path, x, y }) => [path, { x: x + dx, y: y + dy }]))), `nudge ${this.#nudged}`);
      board.reveal(board.picked);
    } else if (arrow) view.pan(-80 * arrow[0], -80 * arrow[1]);
    else if ((key === "]" || key === "[") && picks.length) board.stack(key === "]");
    else if (key === "0" || (key === "1" && e.shiftKey)) board.fit();
    else if (key === "+" || key === "=") view.zoom(1.25);
    else if (key === "-" || key === "_") view.zoom(0.8);
    else return false;
    return true;
  }

  /* ---------- the clipboard, and pictures ---------- */

  copy(e: ClipboardEvent, cut: boolean): boolean {
    const board = this.#board;
    const { picks } = board;
    if (!picks.length || !e.clipboardData) return false;
    const text = picks.map(({ screen, note }) => screen?.name ?? String(note!.data.text ?? "")).filter((words) => words.trim()).join("\n") || " ";
    e.clipboardData.setData("text/plain", text);
    board.copied = { text, what: board.taken };
    if (cut) board.remove();
    return true;
  }
  /** What was copied here; or pictures or words from anywhere else, as a note. */
  paste(e: ClipboardEvent): boolean {
    const board = this.#board;
    // Windows may end lines its own way.
    const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    const files = [...(e.clipboardData?.files ?? [])].filter(isPicture);
    if (board.copied && board.copied.text.replace(/\r\n?/g, "\n") === text) board.put(board.copied.what);
    // A picture may come with the words that it was drawn from.
    else if (files.length && !text) void this.give(files);
    else if (text.trim()) board.note("sticky", { text: text.trim().slice(0, 10_000) });
    else return false;
    return true;
  }
  /** Pictures, beside one another: all of them at once, when they're read. */
  async give(files: Iterable<File>, at?: Point): Promise<void> {
    const { link, page, view } = this.#board;
    const { shown } = view ?? { shown: { w: PICTURE, h: PICTURE } };
    const most = Math.max(64, Math.min(PICTURE, shown.w * 0.7, shown.h * 0.7));
    const some = [...files].filter(isPicture);
    if (some.length && !link.attaches) return link.say("No picture can be put in here.");
    const all: { src: string; w: number; h: number }[] = [];
    if (some.length > 3) link.say(`Reading ${Math.min(some.length, PICTURES)} pictures…`);
    for (const file of some.slice(0, PICTURES)) {
      try {
        const [src, { w, h }] = await Promise.all([link.attach(file), sizeOf(file)]);
        const k = Math.min(1, most / Math.max(w, h));
        all.push({ src, w: Math.max(20, Math.round(w * k)), h: Math.max(20, Math.round(h * k)) });
      } catch (e) {
        link.say((e as Error).message);
      }
    }
    this.#board.pictures(all, page, at);
    if (some.length > PICTURES) link.say(`It takes ${PICTURES} pictures at once.`);
  }
}
const isPicture = (file: File): boolean => file.type.startsWith("image/");
function sizeOf(file: File): Promise<{ w: number; h: number }> {
  return new Promise((done, not) => {
    const picture = new Image();
    const url = URL.createObjectURL(file);
    const over = () => URL.revokeObjectURL(url);
    picture.onload = () => {
      over();
      // A drawing may say no size.
      done({ w: picture.naturalWidth || 300, h: picture.naturalHeight || 200 });
    };
    picture.onerror = () => {
      over();
      not(new Error(`${file.name} isn't a picture that can be shown.`));
    };
    picture.src = url;
  });
}
/** How much more it goes to be as far from another screen as they are from one another. */
function apart(box: Box, screens: readonly Thing[]): { x: number[]; y: number[] } {
  const [x, y]: [number[], number[]] = [[], []];
  for (const one of screens) {
    if (one.y < box.y + box.h && one.y + one.h > box.y) x.push(one.x + one.w + edits.GAP - box.x, one.x - edits.GAP - box.w - box.x);
    if (one.x < box.x + box.w && one.x + one.w > box.x) y.push(one.y + one.h + edits.ROW - box.y, one.y - edits.ROW - box.h - box.y);
  }
  return { x, y };
}
