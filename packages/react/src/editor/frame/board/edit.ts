// A whiteboard's hands: what a press, a drag and a key do to it. A drag shows what it would make (`show`) and is one edit
// once it's let go. Words are kept as they're typed, all those typed in one place one edit.

import { FIRST, LARGEST, WORDS_MAX, idOf, isElement, pageOf, plain } from "../../../board.js";
import type { Board, Data } from "../../../board.js";
import { pageDone } from "./pages.js";
import { nextId, restacked } from "./rules.js";
import { GONE } from "../../rows.js";
import type { RowChanges } from "../../rows.js";
import {
  added,
  along,
  blankTable,
  cellAt,
  cellBox,
  changed,
  columnPulled,
  copied,
  drawnLine,
  grouped,
  moved,
  pasted,
  resized,
  sized,
  spot,
  titleBox,
  together,
  ungrouped,
  whole,
  without,
} from "./change.js";
import { around, holds, lined, meets } from "../../boxes.js";
import type { Guide } from "../../boxes.js";
import { cellLook, on as inkOn, ink } from "./colors.js";
import { isImage, taken } from "./picture.js";
import type { Point, Rect, Side } from "../../../board-route.js";
import type { Kind } from "../../../board-shape.js";
import { about, hit, itemOf, joins } from "./scene.js";
import type { Item, Scene } from "./scene.js";
import type { Store } from "./store.js";
import type { Typed, Typing } from "./type.js";
import type { Press, View } from "../../plane.js";
import { keyOf, say, unsaid } from "../ui.js";

export type Tool = "select" | "shape" | "note" | "text" | "container" | "arrow" | "table" | "pen";
export const WIDTHS = { Thin: 3, Medium: 6, Thick: 12 } as const;
const PICTURE = 480; // px: how large one lies on the board as it's given, at most
const SIZE: Record<string, [w: number, h: number]> = { shape: [180, 100], note: [180, 180], container: [480, 320] };
const SLIP = 4; // a press that moves less than this is a click
const TWICE = 400;

export interface Around {
  store: Store;
  view: View;
  typing: () => Typing;
  scene: () => Scene;
  page: () => string;
  goes: (page: string) => void;
  user: () => string; // who's editing
  edits: () => boolean; // or only looking, where it's false
  show: (patch: RowChanges, now?: boolean) => void; // what a drag would make
  drawn: () => void; // what's picked changed, or the tool
  open: (link: string) => void;
  browse: () => void; // the pictures on your machine
}
export class Hands {
  picked = new Set<string>();
  tool: Tool = "select";
  kind: Kind = "rounded";
  pen: { color: string; width: number } = { color: "ink", width: WIDTHS.Medium };
  cell: { row: number; col: number } | null = null; // the one you're at, of the table that's picked
  dragging = false;
  guides: Guide[] = [];
  sweep: Rect | null = null;
  target: Item | null = null;
  #a: Around;
  #last = { id: "", at: 0 };
  #typed = 0;
  #nudged = 0;
  #colors: Record<string, string> = { shape: "blue", note: "yellow", container: "white" };
  #copied: { text: string; what: [string, Data][]; times: number } | null = null;
  constructor(a: Around) {
    this.#a = a;
  }
  get items(): Item[] {
    const { by } = this.#a.scene();
    return [...this.picked].flatMap((id) =>
      by.get(id) && (by.get(id)!.el.type !== "arrow" || by.get(id)!.path) ? [by.get(id)!] : [],
    );
  }
  get board(): Board {
    return this.#a.store.now;
  }
  pick(ids: Iterable<string>): void {
    this.picked = new Set(ids);
    this.#a.drawn();
  }
  // The table that's picked may have fewer rows or columns than it had, whoever took them off: the cell you're at is then the
  // last there is.
  settle(): void {
    const { items, cell } = this;
    const el = items.length === 1 ? items[0].el : null;
    if (cell && el?.type === "table")
      this.cell = { row: Math.min(cell.row, el.rows.length - 1), col: Math.min(cell.col, el.cols.length - 1) };
  }
  use(tool: Tool, kind?: Kind): void {
    this.tool = tool;
    if (kind) this.kind = kind;
    if (tool !== "select") this.picked = new Set();
    this.#a.drawn();
  }
  // Made, and what it made picked.
  do(patch: RowChanges, pick?: Iterable<string>, join = ""): boolean {
    const done = this.#a.store.edit(patch, join);
    if (done && pick) this.pick(pick);
    return done;
  }
  recolored(color: string): void {
    for (const i of this.items) if (this.#colors[i.el.type]) this.#colors[i.el.type] = color;
  }

  /* ---------- a press ---------- */

  press(e: PointerEvent): Press | null {
    const { view } = this.#a;
    const p = view.at(e);
    const touch = e.pointerType === "touch";
    const scene = this.#a.scene();
    const item = hit(scene, p, (touch ? 14 : 6) / view.z);
    const link = (e.target as Element).closest<SVGElement>("[data-link]")?.dataset.link;
    if (!this.#a.edits()) return link ? this.#click(e, () => this.#a.open(link), true) : null;
    const handle = (e.target as Element).closest<SVGElement>("[data-h]")?.dataset.h;
    if (this.tool === "pen") return this.#pen(p);
    if (handle) return this.#pull(handle, p);
    if (this.tool === "arrow") return this.#arrow(p, joins(scene, p));
    if (this.tool !== "select") return this.#make(this.tool, p);
    if (link && (e.metaKey || e.ctrlKey)) return this.#click(e, () => this.#a.open(link));
    const more = e.shiftKey || e.metaKey || e.ctrlKey;
    const ids = item ? together(scene, [item.id]) : new Set<string>();
    const had = !!item && this.picked.has(item.id);
    const tapped = () => {
      const twice = !!item && !more && this.#last.id === item.id && performance.now() - this.#last.at < TWICE;
      this.#last = { id: (!more && item?.id) || "", at: performance.now() };
      if (touch) view.focus();
      if (twice) return this.type(item!.id, p);
      if (item && !more && had && this.picked.size > 1 && !touch) this.pick(ids);
      else if (touch || (!item && !more)) this.pick(ids);
      this.cell = item ? cellAt(item, p) : null;
      this.#a.drawn();
    };
    // A finger on nothing it has picked moves the board.
    if (touch && !had) return this.#click(e, tapped, true);
    if (!item || item.el.locked) {
      if (item) {
        if (!had) this.pick(more ? [...this.picked, ...ids] : ids);
      } else if (!more) this.pick([]);
      return this.#sweep(p, more ? new Set(this.picked) : new Set(), tapped);
    }
    if (more) {
      this.pick(had ? [...this.picked].filter((id) => !ids.has(id)) : [...this.picked, ...ids]);
      if (had) return {};
    } else if (!had) this.pick(ids);
    return this.#move(p, tapped);
  }
  // A click, or a drag of the board.
  #click(e: PointerEvent, does: () => void, pans = false): Press {
    let was = e;
    let far = false;
    return {
      move: (m) => {
        far ||= Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) > SLIP * 2;
        if (far && pans) this.#a.view.pan(m.clientX - was.clientX, m.clientY - was.clientY);
        if (far) was = m;
      },
      up: () => void (far || does()),
    };
  }
  // A drag: `made` gives what it would change from there, shown as it goes and made as it's let go.
  #drag(
    from: Point,
    made: (to: Point, e: PointerEvent) => RowChanges,
    { still, after }: { still?: () => void; after?: (done: boolean) => void } = {},
  ): Press {
    let patch: RowChanges = {};
    const { view } = this.#a;
    const over = () => {
      this.dragging = false;
      this.guides = [];
      this.sweep = this.target = null;
      this.#a.show({});
    };
    return {
      move: (e) => {
        const to = view.at(e);
        if (!this.dragging && Math.hypot(to[0] - from[0], to[1] - from[1]) * view.z < SLIP) return;
        this.dragging = true;
        patch = made(to, e);
        this.#a.show(patch);
      },
      up: () => {
        const went = this.dragging;
        over();
        if (!went) return still?.();
        const done = Object.keys(patch).length > 0 && this.do(patch);
        after?.(done);
      },
      cancel: over,
    };
  }
  #move(from: Point, still: () => void): Press {
    const scene = this.#a.scene();
    const all = along(scene, this.picked);
    const boxes = [...all].map((id) => scene.by.get(id)!).filter((i) => i.el.type !== "arrow");
    const whole = around((boxes.length ? boxes : [...all].map((id) => scene.by.get(id)!)).map((i) => i.box));
    const shown = this.#a.view.shown;
    const others = scene.items
      .filter((i) => i.el.type !== "arrow" && !all.has(i.id) && meets(i.box, shown))
      .map((i) => i.box);
    return this.#drag(
      from,
      ([x, y], e) => {
        let [dx, dy] = [x - from[0], y - from[1]];
        if (e.shiftKey) [dx, dy] = Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy];
        this.guides = [];
        if (whole && !e.metaKey && !e.ctrlKey && others.length < 800) {
          const near = lined({ ...whole, x: whole.x + dx, y: whole.y + dy }, others, 6 / this.#a.view.z);
          this.guides = near.guides;
          dx += near.dx;
          dy += near.dy;
        }
        return moved(scene, all, dx, dy);
      },
      { still },
    );
  }
  #sweep(from: Point, had: Set<string>, still: () => void): Press {
    const scene = this.#a.scene();
    return this.#drag(
      from,
      ([x, y]) => {
        const r = {
          x: Math.min(x, from[0]),
          y: Math.min(y, from[1]),
          w: Math.abs(x - from[0]),
          h: Math.abs(y - from[1]),
        };
        this.sweep = r;
        const ids = scene.items
          .filter((i) => (i.el.type === "container" || i.el.type === "arrow" ? holds(r, i.box) : meets(r, i.box)))
          .map((i) => i.id);
        this.picked = new Set([...had, ...together(scene, ids)]);
        return {};
      },
      { still, after: () => this.#a.drawn() },
    );
  }
  #pull(name: string, from: Point): Press {
    const [item] = this.items;
    if (!item) return {};
    if (name.startsWith("out:")) return this.#arrow(from, item, name.slice(4) as Side);
    if (name === "from" || name === "to") {
      const other = item.el.type === "arrow" ? item.el[name === "from" ? "to" : "from"] : "";
      return this.#drag(from, (to) => {
        this.target = joins(this.#a.scene(), to, typeof other === "string" ? [other, item.id] : [item.id]);
        const end = this.target?.id || spot(to);
        // Not to where its other end is.
        if (String(end) === String(other)) return {};
        return changed([[item.id, { [name]: end, [`${name}Side`]: GONE, bends: GONE }]]);
      });
    }
    if (name.startsWith("col:"))
      return this.#drag(from, (to) => columnPulled(item, Number(name.slice(4)), to[0] - from[0]));
    return this.#drag(from, (to, e) => {
      // Of one that's turned, along its own sides.
      const [dx, dy] = about([0, 0], [to[0] - from[0], to[1] - from[1]], -item.el.turn);
      return resized(item, name, dx, dy, e.shiftKey || item.el.type === "note" || item.el.type === "image");
    });
  }

  /* ---------- new ones ---------- */

  #new(): string {
    return nextId(this.board.elements.keys());
  }
  #on(data: Data): Data {
    return this.#a.page() === FIRST ? data : { ...data, page: this.#a.page() };
  }
  #arrow(from: Point, start: Item | null, side?: Side): Press {
    const id = this.#new();
    return this.#drag(
      from,
      (to) => {
        this.target = joins(this.#a.scene(), to, start ? [start.id, id] : [id]);
        // Let go over what it came out of: none is made.
        if (!this.target && start && joins(this.#a.scene(), to, [id])?.id === start.id) return {};
        const ends = { from: start?.id || spot(from), to: this.target?.id || spot(to) };
        if (String(ends.from) === String(ends.to)) return {};
        return added([[id, this.#on({ type: "arrow", ...ends, ...(side ? { fromSide: side } : {}) })]]);
      },
      { after: (done) => done && this.#made(id) },
    );
  }
  #made(id: string): void {
    this.tool = "select";
    this.pick([id]);
  }
  // A line as it's drawn, straight with Shift. The pen stays in hand for the next one.
  #pen(from: Point): Press {
    const { view } = this.#a;
    const id = this.#new();
    const points: Point[] = [from];
    const made = () => added([[id, this.#on({ type: "stroke", ...drawnLine(points, 2.5 / view.z), ...this.pen })]]);
    const over = () => {
      this.dragging = false;
      this.#a.show({});
    };
    return {
      move: (e) => {
        this.dragging = true;
        const all = e.getCoalescedEvents?.() || [];
        if (e.shiftKey) points.splice(1);
        points.push(...(e.shiftKey || !all.length ? [e] : all).map((m) => view.at(m)));
        this.#a.show(made());
      },
      up: () => {
        over();
        this.do(made());
      },
      cancel: over,
    };
  }
  #make(tool: Exclude<Tool, "select" | "arrow" | "pen">, from: Point): Press {
    const id = this.#new();
    const at = ([x, y]: Point) => ({ x: whole(x), y: whole(y) });
    const author = this.#a.user().slice(0, 80);
    const as = (r: Partial<Rect>): Data =>
      this.#on(
        tool === "shape"
          ? { type: "shape", kind: this.kind, ...r, color: this.#colors.shape, text: "" }
          : tool === "note"
            ? { type: "note", ...r, color: this.#colors.note, text: "", ...(author ? { author } : {}) }
            : tool === "container"
              ? { type: "container", ...r, text: "Section", color: this.#colors.container }
              : tool === "table"
                ? { ...blankTable(), ...r }
                : { type: "text", ...r, text: "" },
      );
    // Words are made once there are some.
    const words = (data: Data) => {
      this.#a.show(added([[id, data]]), true);
      this.#made(id);
      this.type(id, from, data);
    };
    const ready = (done: boolean) => {
      if (!done) return;
      this.#made(id);
      if (tool === "shape" || tool === "note") this.type(id, from);
    };
    if (tool === "table") return { up: () => ready(this.do(added([[id, as(at(from))]]))) };
    if (tool === "text") {
      let to = from;
      return {
        move: (e) => void (to = this.#a.view.at(e)),
        up: () =>
          words({
            ...as(at([Math.min(from[0], to[0]), from[1] - 11])),
            ...(Math.abs(to[0] - from[0]) > 40 ? { wrap: sized(Math.abs(to[0] - from[0])) } : {}),
          }),
      };
    }
    const [w, h] = SIZE[tool];
    return this.#drag(
      from,
      ([x, y], e) => {
        let [dx, dy] = [x - from[0], y - from[1]].map((d) => Math.max(-LARGEST, Math.min(LARGEST, d)));
        if (e.shiftKey || tool === "note")
          [dx, dy] = [
            Math.sign(dx || 1) * Math.max(Math.abs(dx), Math.abs(dy)),
            Math.sign(dy || 1) * Math.max(Math.abs(dx), Math.abs(dy)),
          ];
        const corner = at([Math.min(from[0], from[0] + dx), Math.min(from[1], from[1] + dy)]);
        return added([[id, as({ ...corner, w: sized(Math.abs(dx), 24), h: sized(Math.abs(dy), 24) })]]);
      },
      {
        still: () => ready(this.do(added([[id, as({ ...at([from[0] - w / 2, from[1] - h / 2]), w, h })]]))),
        after: ready,
      },
    );
  }

  /* ---------- pictures ---------- */

  browse(): void {
    this.#a.browse();
  }

  // Put beside one another about a place, or the middle of what's in view.
  async give(files: Iterable<File>, at?: Point): Promise<void> {
    const { view } = this.#a;
    const list = [...files].filter(isImage).slice(0, 20);
    if (!list.length || !this.#a.edits()) return;
    const page = this.#a.page();
    const { shown } = view;
    const most = Math.max(64, Math.min(PICTURE, shown.w * 0.7, shown.h * 0.7));
    const slow = setTimeout(
      () => say(list.length > 1 ? `Adding ${list.length} pictures…` : "Adding the picture…"),
      600,
    );
    const why: string[] = [];
    const failed = (f: File, { message }: Error) =>
      void why.push(f.name && message.startsWith(f.name) ? message : message[0].toLowerCase() + message.slice(1));
    const got = await Promise.all(list.map((f) => taken(f).catch((e: Error) => failed(f, e))));
    clearTimeout(slow);
    const here = got.filter((x) => !!x).map((x) => ({ ...x, k: Math.min(1, most / Math.max(x.w, x.h)) }));
    const gap = 24;
    const wide = here.reduce((n, x) => n + x.w * x.k + gap, -gap);
    let [x, y] = at || [shown.x + shown.w / 2, shown.y + shown.h / 2];
    // Not right over one that was just given.
    const there = (l: number, t: number) =>
      [...this.board.elements.values()].some((d) => d.type === "image" && d.x === whole(l) && d.y === whole(t));
    while (here.length && there(x - wide / 2, y - (here[0].h * here[0].k) / 2)) [x, y] = [x + gap, y + gap];
    x -= wide / 2;
    const taking = new Set(this.board.elements.keys());
    const made: [string, Data][] = [];
    for (const p of here) {
      const [w, h] = [sized(p.w * p.k, 24), sized(p.h * p.k, 24)];
      const id = nextId(taking);
      taking.add(id);
      const on = page === FIRST ? {} : { page };
      made.push([id, { type: "image", x: whole(x), y: whole(y - h / 2), w, h, src: p.src, ...on }]);
      x += w + gap;
    }
    if (why.length) say(`Couldn't add ${why.length > 1 ? `${why.length} pictures` : "the picture"}: ${why[0]}`);
    else unsaid();
    if (!made.length) return;
    this.tool = "select";
    this.do(added(made), page === this.#a.page() ? made.map(([id]) => id) : undefined);
  }

  /* ---------- typing ---------- */

  // `draft`: one that isn't on the board yet.
  type(id: string, p?: Point, draft?: Data): void {
    const i = this.#a.scene().by.get(id);
    if (!i || i.el.locked || !this.#a.edits() || (i.el.type === "arrow" && !i.path)) return;
    const { el } = i;
    const join = `type ${++this.#typed}`;
    // As it is by now, as it may grow with its words, and go where somebody else puts it.
    const now = () => this.#a.scene().by.get(id) || i;
    const set = (fields: Data) => void this.do(changed([[id, fields]]), undefined, join);
    const base = {
      id,
      text: "text" in el ? el.text : "",
      box: () => now().box,
      size: "size" in el ? el.size : 14,
      align: "align" in el ? el.align : "left",
      color: "var(--ink)",
      wrap: true,
      middle: false,
      one: false,
      typed: (text) => set({ text }),
    } satisfies Typed;
    const start = (t: Partial<Typed>) => this.#a.typing().start({ ...base, ...t });
    if (el.type === "shape" || el.type === "note")
      start({
        box: () => now().room!,
        middle: el.type === "shape",
        size: i.text!.size,
        color: el.ink ? ink(el.ink) : inkOn(el.type === "shape" && el.hollow ? "white" : el.color),
        typed: (text) => {
          // As tall as what's in it needs.
          const spills = itemOf(id, { ...i.data, text })?.spills || 0;
          const h = sized(el.h + spills * (el.h / Math.max(1, i.room!.h)) + 2);
          set(spills ? { text, h } : { text });
        },
      });
    else if (el.type === "text")
      start({
        wrap: !!el.wrap,
        color: ink(el.color),
        hint: el.hint,
        typed: (text) => {
          if (!draft) return set({ text });
          if (!text) this.#a.show(added([[id, draft]]), true);
          this.do(text ? added([[id, { ...draft, text }]]) : {}, undefined, join);
          if (text) this.#a.show({}, true);
        },
        // Words that are all taken out go.
        ended: (text) => {
          if (draft) this.#a.show({}, true);
          else if (!text && el.text) this.do(without([id]), [], join);
        },
      });
    else if (el.type === "container") start({ box: () => titleBox(now().box), one: true });
    else if (el.type === "arrow")
      start({
        text: el.label,
        box: () => {
          const [x, y] = (now().path || i.path)!.label;
          return { x: x - 1, y: y - 9.5, w: 2, h: 19 };
        },
        wrap: false,
        align: "center",
        one: true,
        ground: "var(--bg)",
        typed: (label) => set({ label }),
      });
    else if (el.type === "table") {
      const at = (p && cellAt(i, p)) || this.cell || { row: 0, col: 0 };
      this.cell = at;
      const [row, col] = [el.rows[at.row], el.cols[at.col]];
      if (!row || !col) return;
      const look = cellLook(el, at.row, at.col);
      start({
        text: row.cells[col.id],
        box: () => {
          const t = now();
          const { rows, cols } = t.el as typeof el;
          const [r, c] = [rows.findIndex((x) => x.id === row.id), cols.findIndex((x) => x.id === col.id)];
          return r < 0 || c < 0 ? cellBox(i, at.row, at.col) : cellBox(t, r, c);
        },
        align: el.aligns[col.id] || el.align,
        color: look.ink,
        ground: look.fill,
        steps: true,
        typed: (text) => set({ rows: { [row.id]: { [col.id]: text } } }),
        ended: (_, how) => {
          const next = at.row * el.cols.length + at.col + (how === "next" ? 1 : how === "back" ? -1 : NaN);
          if (!(next >= 0 && next < el.rows.length * el.cols.length)) return;
          this.cell = { row: Math.floor(next / el.cols.length), col: next % el.cols.length };
          setTimeout(() => this.type(id));
        },
      });
    }
  }

  /* ---------- what's done to those picked ---------- */

  remove(): void {
    this.do(without(this.picked), []);
  }
  // Put on the page you're on, and picked.
  #paste(what: [string, Data][], by: number): void {
    const made = pasted(this.board, what, by, by, this.#a.page());
    this.do(
      added(made),
      made.map(([id]) => id),
    );
  }
  duplicate(): void {
    this.#paste(copied(this.board, this.picked), 24);
  }
  // Those picked that aren't locked.
  get #loose(): Item[] {
    return this.items.filter((i) => !i.el.locked);
  }
  group(): void {
    if (this.#loose.length > 1) this.do(grouped(this.#loose));
  }
  ungroup(): void {
    this.do(ungrouped(this.#loose));
  }
  lock(on: boolean): void {
    this.do(changed([...this.picked].map((id) => [id, { locked: on || GONE }])));
  }
  stack(to: "front" | "back"): void {
    this.do(restacked(this.board, new Set(this.#loose.map((i) => i.id)), to));
  }
  // `on`: the key is held, and it's all one edit.
  nudge(dx: number, dy: number, on = false): void {
    const s = this.#a.scene();
    if (!on) this.#nudged++;
    this.do(moved(s, along(s, this.picked), dx, dy), undefined, `nudge ${this.#nudged}`);
  }
  back(which: "undo" | "redo"): void {
    const was = this.board;
    const paths = this.#a.store[which]();
    if (!paths.length) return;
    const ids = paths
      .filter(isElement)
      .map(idOf)
      .filter((id) => this.board.elements.has(id));
    const page = pageDone(was, this.board, this.#a.page()) ?? ids.map((id) => pageOf(this.board, id)).find((p) => !!p);
    if (page && !ids.some((id) => this.#a.scene().by.has(id))) this.#a.goes(page);
    this.pick(this.tool === "pen" ? [] : ids);
    const box = around(this.items.map((i) => i.box));
    if (box) this.#a.view.show(box);
  }

  /* ---------- keys and the clipboard ---------- */

  key(e: KeyboardEvent): boolean {
    const far = e.metaKey || e.ctrlKey;
    const k = keyOf(e);
    this.#last.id = "";
    if (e.altKey || !this.#a.edits()) return false;
    if (far) {
      if (k === "z") this.back(e.shiftKey ? "redo" : "undo");
      else if (k === "y") this.back("redo");
      else if (k === "a") this.pick(this.#a.scene().items.map((i) => i.id));
      else if (k === "d") this.picked.size && this.duplicate();
      else if (k === "g") e.shiftKey ? this.ungroup() : this.group();
      else return false;
      return true;
    }
    const step = e.shiftKey ? 24 : 1;
    if (k === "escape") {
      if (this.tool !== "select") this.use("select");
      else if (this.picked.size) this.pick([]);
      else return false;
    } else if (k === "delete" || k === "backspace") this.picked.size && this.remove();
    else if (k === "enter" || k === "f2") {
      if (this.picked.size !== 1) return false;
      this.type([...this.picked][0]);
    } else if (k.startsWith("arrow") && this.picked.size)
      this.nudge(
        k === "arrowleft" ? -step : k === "arrowright" ? step : 0,
        k === "arrowup" ? -step : k === "arrowdown" ? step : 0,
        e.repeat,
      );
    else if (k === "]" && this.picked.size) this.stack("front");
    else if (k === "[" && this.picked.size) this.stack("back");
    else if (KEYS[k] && !e.shiftKey) this.use(KEYS[k]);
    else if (k === "i" && !e.shiftKey) this.browse();
    else return false;
    return true;
  }
  copy(e: ClipboardEvent, cut: boolean): void {
    if (!this.picked.size || !e.clipboardData) return;
    const what = copied(this.board, this.picked);
    const text =
      what
        .map(([, d]) => plain(String(d.text ?? d.label ?? "")))
        .filter((t) => t.trim())
        .join("\n") || " ";
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    this.#copied = { text, what, times: 0 };
    if (cut) this.remove();
  }
  // What was copied here, beside where that was; or a picture or words from anywhere else, where you're looking.
  paste(e: ClipboardEvent): void {
    const text = e.clipboardData?.getData("text/plain") || "";
    const files = [...(e.clipboardData?.files || [])].filter(isImage);
    if (!this.#a.edits() || (!text && !files.length)) return;
    e.preventDefault();
    // A file's name comes with it, and a picture with the words it was drawn from (a spreadsheet's cells).
    if (files.length && (!text.trim() || files.some((f) => text.includes(f.name)))) return void this.give(files);
    const c = this.#copied;
    if (c?.text === text) return this.#paste(c.what, 24 * ++c.times);
    const id = this.#new();
    const { shown } = this.#a.view;
    const long = text.length > 60;
    const [x, y] = spot([shown.x + shown.w / 2 - (long ? 180 : 60), shown.y + shown.h / 2 - 40]);
    const words = { type: "text", x, y, text: text.slice(0, WORDS_MAX), ...(long ? { wrap: 360 } : {}) };
    this.do(added([[id, this.#on(words)]]), [id]);
  }
}
export const KEYS: Record<string, Tool> = {
  v: "select",
  s: "shape",
  n: "note",
  t: "text",
  f: "container",
  a: "arrow",
  b: "table",
  p: "pen",
};
