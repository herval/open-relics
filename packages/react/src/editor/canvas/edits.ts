// What's done to a canvas's screens, notes and pages, as changes to its rows. A screen is its place and its file; a copy or
// a delete is of both. No React and no DOM.

import type { Annotation, CanvasModel, Screen } from "../../canvas.js";
import { text } from "../../data.js";
import type { Box } from "../../viewport.js";
import { around, free, holds } from "../boxes.js";
import { tagsIn } from "../html/source.js";
import { changesIn, GONE, isObj, orderIn, own, same, type Row, type RowChanges, type Rows } from "../rows.js";
import { boardAt, HEAD, idIn, isByName, isNumber, noteAt, ORDER, pageAt, PAGES, readRows, rowIn, STACK, stackOf } from "./codec.js";

/** Between two screens, and between two rows of them. */
export const GAP = 80;
export const ROW = 160;
/** What a screen's name takes, over it. */
export const NAME = 38;
/** How small each can be. */
export const leastOf = ({ screen }: { screen?: unknown }): number => (screen ? 40 : 20);
export const DEVICES: readonly { label: string; w: number; h: number }[] = [
  { label: "Phone", w: 390, h: 844 },
  { label: "Tablet", w: 820, h: 1180 },
  { label: "Laptop", w: 1440, h: 900 },
];

/** A screen or a note, by the path of its row. */
export type Thing = Box & { path: string; page: string; screen?: Screen; note?: Annotation };
/** One that's as large as its letters make it. */
export const byLetters = ({ note }: Thing): boolean => note?.kind === "title1" || note?.kind === "sticky";
export const thingsOf = ({ screens, annotations }: CanvasModel): Thing[] => [
  ...annotations.map((note) => ({ x: note.x, y: note.y, w: note.w, h: note.h, page: note.page, path: noteAt(note.id), note })),
  ...screens.map((screen) => ({ x: screen.x, y: screen.y, w: screen.w, h: screen.h, page: screen.page, path: boardAt(screen.id), screen })),
];

/* ---------- its rows, one change after another ---------- */

type Draft = Map<string, unknown>;
/** undefined takes a field out. */
function set(draft: Draft, path: string, fields: Row): void {
  const now: Row = { ...rowIn(draft, path) };
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) delete now[key];
    else now[key] = value;
  }
  draft.set(path, now);
}
function order(draft: Draft, at: string, change: (order: string[]) => void): void {
  const now = at === STACK ? stackOf(draft) : orderIn(draft, at);
  change(now);
  draft.set(at, { order: now });
}
/**
 * A screen that has no place of its own goes by those before it, and one with no page is on the first: what nobody changed
 * anything of stays where it was.
 */
function drafted(rows: Rows, make: (draft: Draft) => void): RowChanges {
  const draft: Draft = new Map(rows);
  make(draft);
  const was = new Map(thingsOf(readRows(rows)).map((thing) => [thing.path, thing]));
  for (const path of was.keys()) if (draft.get(path) !== rows.get(path)) was.delete(path);
  const off = () => {
    for (const { path, x, page } of thingsOf(readRows(draft))) {
      const had = was.get(path);
      if (had && had.page !== page) return set(draft, path, { page: had.page }), true;
      if (had && had.x !== x) return set(draft, path, { x: had.x }), true;
    }
    return false;
  };
  // Each round has one more of them where it was.
  for (let n = was.size * 2; n > 0 && off(); n--);
  return changesIn(rows, draft);
}

/* ---------- where they are ---------- */

/** Each where it's put now, in whole pixels. */
export const placed = (rows: Rows, boxes: ReadonlyMap<string, Partial<Box>>): RowChanges =>
  drafted(rows, (draft) => {
    const things = new Map(thingsOf(readRows(rows)).map((thing) => [thing.path, thing]));
    for (const [path, box] of boxes) {
      const had = things.get(path);
      if (!had) continue;
      const least = leastOf(had);
      const now: Partial<Box> = {};
      for (const key of ["x", "y", "w", "h"] as const) {
        const to = box[key];
        if (to === undefined) continue;
        const whole = Math.round(key === "w" || key === "h" ? Math.max(least, to) : to) || 0;
        if (whole !== had[key]) now[key] = whole;
      }
      if (Object.keys(now).length) set(draft, path, now);
    }
  });
/** A screen's box with its name over it. */
export const named = ({ x, y, w, h }: Box): Box => ({ x, y: y - NAME, w, h: h + NAME });
export const whole = (thing: Thing): Box => (thing.screen ? named(thing) : thing);
/** What there's no room at, on a page: all that's there, but for the sections that `from` is on, where that goes from. */
const roomFor = (things: readonly Thing[], page: string, from: Box): Box[] =>
  things.filter((thing) => thing.page === page && !(thing.note?.kind === "section" && holds(thing, from))).map(whole);
/** Where a screen goes that nobody has said a place for: after the last one on its page. */
export function nextPlace(model: CanvasModel, page: string, { w, h }: { w: number; h: number }): Box {
  const things = thingsOf(model);
  const last = things.filter((thing) => thing.screen && thing.page === page).at(-1);
  if (!last) {
    const all = around(things.filter((thing) => thing.page === page).map(whole));
    return { x: all ? all.x : 0, y: all ? all.y + all.h + GAP + NAME : 0, w, h };
  }
  const at = free(roomFor(things, page, last), { x: last.x + last.w + GAP, y: last.y - NAME, w, h: h + NAME }, "right", GAP);
  return { x: at.x, y: last.y, w, h };
}
/**
 * Pulled by one of its handles ("se" is a corner, "e" a side). `keep`: it stays in shape, and a side's other two go along
 * from their middle.
 */
export function pulled(box: Box, by: string, dx: number, dy: number, least: number, keep: boolean): Box {
  const [west, east, north, south] = ["w", "e", "n", "s"].map((side) => by.includes(side));
  let w = Math.max(least, box.w + (east ? dx : west ? -dx : 0));
  let h = Math.max(least, box.h + (south ? dy : north ? -dy : 0));
  if (keep) {
    const [across, down] = [w / box.w, h / box.h];
    const k = Math.max(!(north || south) ? across : !(east || west) ? down : Math.max(across, down), least / Math.min(box.w, box.h));
    [w, h] = [box.w * k, box.h * k];
  }
  return {
    x: west ? box.x + box.w - w : east ? box.x : box.x + (box.w - w) / 2,
    y: north ? box.y + box.h - h : south ? box.y : box.y + (box.h - h) / 2,
    w,
    h,
  };
}
/** A title's letters `k` times as large, with its corner there. */
export function scaled(rows: Rows, path: string, k: number, x: number, y: number): RowChanges {
  const note = readRows(rows).annotations.find(({ id }) => noteAt(id) === path);
  if (!note) return {};
  const { w, maxW } = rowIn(rows, path);
  const size = Math.max(6, Math.min(400, Math.round(note.size * k)));
  const by = size / note.size;
  const wide = (width: unknown) => (typeof width === "number" ? Math.ceil(width * by) : undefined);
  return drafted(rows, (draft) => set(draft, path, { x: Math.round(x), y: Math.round(y), size, w: wide(w), maxW: wide(maxW) }));
}
/** In one row, from left to right, as they are now. */
export function inRow(rows: Rows, paths: readonly string[]): RowChanges {
  const some = thingsOf(readRows(rows)).filter(({ path }) => paths.includes(path));
  if (!some.length) return {};
  some.sort((a, b) => a.x - b.x || a.y - b.y);
  let x = some[0].x;
  const y = Math.min(...some.map((one) => one.y));
  const boxes = new Map<string, Partial<Box>>();
  for (const one of some) {
    boxes.set(one.path, { x, y });
    x += one.w + GAP;
  }
  return placed(rows, boxes);
}

/* ---------- what they're like ---------- */

/** Some fields of a screen or a note. undefined takes one out. `also`: of notes of one kind, more of them. */
export const change = (rows: Rows, paths: readonly string[], fields: Row, also: Readonly<Record<string, Row>> = {}): RowChanges =>
  drafted(rows, (draft) => {
    for (const path of paths) if (draft.has(path)) set(draft, path, { ...fields, ...(own(also, text(rowIn(draft, path).kind)) as Row | undefined) });
  });
export const entitled = (title: string): RowChanges => ({ [HEAD]: { set: { title: title || GONE } } });
export const launchOf = (rows: Rows): Row => {
  const { launch } = rowIn(rows, HEAD);
  return isObj(launch) ? launch : {};
};
/** Which screen it opens at. None: it opens with all of them. */
export function opensAt(rows: Rows, file: string | null): RowChanges {
  const { file: _, ...launch } = launchOf(rows);
  return drafted(rows, (draft) => set(draft, HEAD, { launch: file ? { ...launch, view: "focused", file } : { ...launch, view: "canvas" } }));
}

/* ---------- screens ---------- */

const random = (): string => Math.random().toString(36).slice(2, 8).padEnd(6, "0");
const there = (files: Iterable<string>) => {
  const all = new Set(Array.from(files, (path) => path.toLowerCase()));
  return (path: string) => all.has(path.toLowerCase());
};
/** A name that none of these has: "Cart", and then "Cart 2". */
export function freeName(like: string, names: readonly string[]): string {
  const plain = like.replace(/ \d+$/, "");
  for (let n = 1; ; n++) {
    const name = n > 1 ? `${plain} ${n}` : like;
    if (!names.includes(name)) return name;
  }
}
/**
 * A file for one that's called so, beside `by`. Two people may each add a screen before they have the other's, so each has
 * a name of its own.
 */
export function fileFor(name: string, by: string | undefined, files: Iterable<string>): string {
  const taken = there(files);
  const folder = by === undefined ? "screens/" : by.slice(0, by.lastIndexOf("/") + 1);
  const plain = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "screen";
  for (;;) {
    const path = `${folder}${plain}-${random()}.html`;
    if (!taken(path)) return path;
  }
}
const escaped = (words: string): string => words.replace(/[&<>]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign]!);
const styled = (h: number): string => `<style>
body { box-sizing: border-box; min-height: ${h}px; margin: 0; padding: 32px 24px; font: 16px/1.5 system-ui, sans-serif; color: #1c2321; background: #fff; }
h1 { margin: 0 0 16px; font-size: 30px; line-height: 1.15; }
</style>
`;
const HEAD_OF = (title: string, styles: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
${styles}</head>
<body>
`;
/**
 * A new screen's page. It looks as the one beside it does: it has the head of that one, but for its scripts, and starts with a
 * title and a line.
 */
export function blankScreen(name: string, h: number, like?: string): string {
  const title = escaped(name);
  return `${(like && headOf(like, title)) ?? HEAD_OF(title, styled(h))}<h1>${title}</h1>\n<p>Text</p>\n</body>\n</html>\n`;
}
/** All that's before what's in the body. */
function headOf(html: string, title: string): string | undefined {
  const tags = [...tagsIn(html)];
  const body = tags.find(({ name, ends }) => name === "body" && !ends);
  if (!body) return undefined;
  let [out, at] = ["", 0];
  for (const [i, tag] of tags.entries()) {
    if (tag.from >= body.from) break;
    if (tag.ends || !/^(script|title)$/.test(tag.name)) continue;
    const end = tags.slice(i).find(({ name, ends }) => ends && name === tag.name);
    if (!end || end.from > body.from) return undefined;
    out += html.slice(at, tag.name === "title" ? tag.to : tag.from) + (tag.name === "title" ? title : "");
    at = tag.name === "title" ? end.from : end.to + (/^\r?\n/.exec(html.slice(end.to))?.[0].length ?? 0);
  }
  return `${out}${html.slice(at, body.from)}${html.slice(body.from, body.to).replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")}\n`;
}

/** What makes a screen: its file, where that isn't there yet, and its place. `after`: the one that it comes after. */
export const addScreen = (
  rows: Rows,
  { file, html, name, page, box, after }: { file: string; html?: string; name?: string; page: string; box: Box; after?: string },
): RowChanges =>
  drafted(rows, (draft) => {
    if (html !== undefined) draft.set(file, html);
    const { x, y, w, h } = box;
    draft.set(boardAt(file), { x, y, w, h, ...(name !== undefined && { title: name }), ...onPage(rows, page) });
    order(draft, ORDER, (files) => files.splice(after === undefined ? files.length : files.indexOf(after) + 1, 0, file));
  });
/** One that's on the first page needn't say so. */
const onPage = (rows: Rows, page: string): Row => (readRows(rows).pages[0].id === page ? {} : { page });

/** A screen or a note as it is, to put in once more. `launch`: the canvas opened at it. */
export interface Taken {
  readonly box: Box;
  readonly row: Row;
  readonly screen?: { readonly file: string; readonly html: string; readonly name: string; readonly launch?: Row };
}
export const taken = (rows: Rows, paths: readonly string[]): Taken[] => {
  const launch = launchOf(rows);
  return thingsOf(readRows(rows)).flatMap((thing) => {
    if (!paths.includes(thing.path)) return [];
    const { x, y, w, h, screen } = thing;
    const { id: _, file: __, page: ___, ...row } = rowIn(rows, thing.path);
    const its = screen && { file: screen.id, html: text(rows.get(screen.id)), name: screen.name, ...(launch.file === screen.id && { launch }) };
    return [{ box: { x, y, w, h }, row, ...(its && { screen: its }) }];
  });
};
/**
 * These, on a page: where they were, or where there's room for them. A screen goes under what it's another idea for, and a
 * note beside it. One that was cut has the file that it had, which others have links to. `files`: all there are.
 */
export function pasted(rows: Rows, what: readonly Taken[], page: string, files: readonly string[]): { changes: RowChanges; made: string[] } {
  const model = readRows(rows);
  const box = around(what.map(({ box, screen }) => (screen ? named(box) : box)));
  if (!box) return { changes: {}, made: [] };
  const room = roomFor(thingsOf(model), page, box);
  const at = what.some(({ screen }) => screen) ? free(room, box, "down", ROW - NAME) : free(room, box, "right", 24);
  const [dx, dy] = [at.x - box.x, at.y - box.y];
  const made: string[] = [];
  const own = onPage(rows, page);
  const changes = drafted(rows, (draft) => {
    // One that's on the canvas and isn't there has its name too.
    const all = [...files, ...model.screens.map(({ id }) => id)];
    const names = model.screens.map(({ name }) => name);
    const isFree = ({ file, html }: { file: string; html: string }) =>
      !there([...model.screens.map(({ id }) => id), ...made.map((path) => idIn(path, "boards") ?? "")])(file) && (!there(files)(file) || rows.get(file) === html);
    let after = Math.max(...what.map(({ screen }) => (screen ? orderIn(rows, ORDER).indexOf(screen.file) : -1)));
    if (after < 0) after = orderIn(rows, ORDER).length - 1;
    for (const { box, row, screen } of what) {
      const to = { ...row, x: box.x + dx, y: box.y + dy, ...own };
      if (!screen) {
        made.push(noted(draft, to));
        continue;
      }
      const base = screen.file.slice(screen.file.lastIndexOf("/") + 1).replace(/(-\d+|-(?=[a-z]*\d)[a-z\d]{6})?\.html?$/i, "");
      const file = isFree(screen) ? screen.file : fileFor(base, screen.file, all);
      const name = freeName(screen.name, names).slice(0, 120);
      all.push(file);
      names.push(name);
      draft.set(file, screen.html);
      // One that goes by its file's name, and has that again, does so still.
      draft.set(boardAt(file), row.title === undefined && file === screen.file ? to : { ...to, title: name });
      // Where nobody has chosen another one to open it at since.
      if (screen.launch && file === screen.file && launchOf(draft).file === undefined) set(draft, HEAD, { launch: screen.launch });
      order(draft, ORDER, (order) => order.splice(++after, 0, file));
      made.push(boardAt(file));
    }
  });
  return { changes, made };
}
/** Without them. A screen's file goes with it, but for one that's there for apps with no canvas. */
export const removed = (rows: Rows, paths: readonly string[]): RowChanges => drafted(rows, (draft) => remove(draft, paths));
function remove(draft: Draft, paths: readonly string[]): void {
  for (const path of paths) {
    draft.delete(path);
    const file = idIn(path, "boards");
    const id = file ?? idIn(path, "notes")!;
    order(draft, file === undefined ? STACK : ORDER, (ids) => ids.includes(id) && ids.splice(ids.indexOf(id), 1));
    if (file === undefined) continue;
    if (file !== "index.html") draft.delete(file);
    if (launchOf(draft).file === file) {
      const { file: _, ...launch } = launchOf(draft);
      set(draft, HEAD, { launch: { ...launch, view: "canvas" } });
    }
  }
}
/** Earlier or later than another on its page. */
export const nudged = (rows: Rows, file: string, by: 1 | -1): RowChanges =>
  drafted(rows, (draft) => {
    const { screens } = readRows(rows);
    const page = screens.find(({ id }) => id === file)?.page;
    const beside = screens.filter((screen) => screen.page === page).map(({ id }) => id);
    const to = beside[beside.indexOf(file) + by];
    if (to !== undefined)
      order(draft, ORDER, (files) => {
        files.splice(files.indexOf(file), 1);
        files.splice(files.indexOf(to) + (by > 0 ? 1 : 0), 0, file);
      });
  });

/* ---------- notes ---------- */

export type NoteKind = "sticky" | "title1" | "rect" | "oval" | "section" | "image";
export const NEW: Readonly<Record<NoteKind, Row>> = {
  sticky: { w: 240, text: "", fill: "yellow" },
  title1: { kind: "title1", text: "", size: 48 },
  rect: { kind: "rect", w: 320, h: 160, text: "" },
  oval: { kind: "oval", w: 240, h: 160, text: "" },
  section: { kind: "section", w: 960, h: 640, text: "" },
  image: { kind: "image" },
};
/** A new one is on top of the others, but for a section, which they're on. -> its path. */
function noted(draft: Draft, note: Row): string {
  const id = `n-${random()}`;
  draft.set(noteAt(id), note);
  order(draft, STACK, (ids) => (note.kind === "section" ? ids.unshift(id) : ids.push(id)));
  asStacked(draft);
  return noteAt(id);
}
/**
 * Where a file says what's on top by the order of their names, those that are numbers are under all others, by how large they
 * are. One that's to be somewhere else gets another name. -> the paths of those, by what they were.
 */
function asStacked(draft: Draft): Map<string, string> {
  const other = new Map<string, string>();
  if (!isByName(draft)) return other;
  // Sections are under all that isn't one, whatever the order says.
  const last = { section: -1, other: -1 };
  const ids = orderIn(draft, STACK).map((id) => {
    const as = rowIn(draft, noteAt(id)).kind === "section" ? "section" : "other";
    if (isNumber(id) && last[as] < Number(id)) {
      last[as] = Number(id);
      return id;
    }
    last[as] = Infinity;
    if (!isNumber(id)) return id;
    const name = `n-${random()}`;
    draft.set(noteAt(name), draft.get(noteAt(id)));
    draft.delete(noteAt(id));
    other.set(noteAt(id), noteAt(name));
    return name;
  });
  draft.set(STACK, { order: ids });
  // As it's read again.
  draft.set(STACK, { order: stackOf(draft) });
  return other;
}
export function addNote(rows: Rows, page: string, note: Row): { path: string; changes: RowChanges } {
  let path = "";
  const changes = drafted(rows, (draft) => void (path = noted(draft, { ...note, ...onPage(rows, page) })));
  return { path, changes };
}
/** On top of the other notes, or under them all. -> with where each is now, that may have another path. */
export function stacked(rows: Rows, paths: readonly string[], top: boolean): { changes: RowChanges; made: string[] } {
  const notes = thingsOf(readRows(rows)).filter(({ note }) => note);
  const pages = new Set(notes.filter(({ path }) => paths.includes(path)).map(({ page }) => page));
  const here = new Map(notes.flatMap(({ path, page, note }) => (pages.has(page) ? [[path, note!.kind === "section"]] : [])));
  const [some, rest]: string[][] = [[], []];
  for (const path of here.keys()) (paths.includes(path) ? some : rest).push(path);
  const now = top ? [...rest, ...some] : [...some, ...rest];
  // Sections are under what isn't one, whatever the order says: it's another one where one of a kind is over another of it.
  const isOther = [true, false].some((kind) => !same(now.filter((path) => here.get(path) === kind), [...here.keys()].filter((path) => here.get(path) === kind)));
  let made = [...paths];
  if (!isOther) return { changes: {}, made };
  const changes = drafted(rows, (draft) => {
    // Those of other pages stay where they are in it.
    order(draft, STACK, (ids) => ids.forEach((id, i) => here.has(noteAt(id)) && (ids[i] = idIn(now.shift()!, "notes")!)));
    const other = asStacked(draft);
    made = paths.map((path) => other.get(path) ?? path);
  });
  return { changes, made };
}
/** What a section goes round, but for other sections that are as large. */
export const inSection = (things: readonly Thing[], section: Thing): Thing[] =>
  things.filter((thing) => thing !== section && thing.page === section.page && holds(section, thing) && !(thing.note?.kind === "section" && holds(thing, section)));

/* ---------- pages ---------- */

/** One that has none says so once there are more. */
const paged = (draft: Draft): void => {
  if (orderIn(draft, PAGES).length) return;
  for (const page of readRows(draft).pages) {
    draft.set(pageAt(page.id), page);
    order(draft, PAGES, (ids) => ids.push(page.id));
  }
};
export function addPage(rows: Rows): { id: string; changes: RowChanges } {
  const id = `p-${random()}`;
  const names = readRows(rows).pages.map(({ name }) => name);
  const changes = drafted(rows, (draft) => {
    paged(draft);
    draft.set(pageAt(id), { id, name: freeName(`Page ${names.length + 1}`, names) });
    order(draft, PAGES, (ids) => ids.push(id));
  });
  return { id, changes };
}
export const namePage = (rows: Rows, id: string, name: string): RowChanges =>
  drafted(rows, (draft) => {
    paged(draft);
    set(draft, pageAt(id), { name });
  });
export const movePage = (rows: Rows, id: string, by: 1 | -1): RowChanges =>
  drafted(rows, (draft) =>
    order(draft, PAGES, (ids) => {
      const at = ids.indexOf(id);
      if (at < 0 || !ids[at + by]) return;
      ids.splice(at, 1);
      ids.splice(at + by, 0, id);
    }),
  );
/** With all that's on it. */
export const removePage = (rows: Rows, id: string): RowChanges =>
  drafted(rows, (draft) => {
    remove(draft, thingsOf(readRows(rows)).flatMap((thing) => (thing.page === id ? [thing.path] : [])));
    draft.delete(pageAt(id));
    order(draft, PAGES, (ids) => ids.splice(ids.indexOf(id), 1));
    const { page, ...launch } = launchOf(draft);
    if (page === id) set(draft, HEAD, { launch });
  });
/** On another page, where they were on theirs, or beside what's there. */
export const toPage = (rows: Rows, paths: readonly string[], page: string): RowChanges =>
  drafted(rows, (draft) => {
    const things = thingsOf(readRows(rows));
    const some = things.filter((thing) => paths.includes(thing.path) && thing.page !== page);
    const box = around(some.map(whole));
    if (!box) return;
    const at = free(roomFor(things, page, box), box, "right", GAP);
    for (const { path, x, y } of some) set(draft, path, { x: x + at.x - box.x, y, page });
  });
