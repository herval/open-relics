// A canvas as rows while it's edited: each screen's place, each note and each page by itself, what order they're in, and
// the rest of canvas.json. So two people who move two screens both keep what they did. What's in a screen is a file, as a
// page's is.

import { canvasOf, type CanvasModel } from "../../canvas.js";
import type { Files, Rows as AppRows } from "../../registry.js";
import { objectIn, Plain, Unreadable, type State, type Writer } from "../form.js";
import { JsonFile } from "../json.js";
import { isObj, ordered, orderIn, own, put, same, type Row, type RowChanges, type Rows } from "../rows.js";
import type { Kind } from "../session.js";
import { woven } from "../weave.js";

export const MARKER = "canvas.json";
// It's a file, so no file is in a folder of that name.
const IN = `${MARKER}/`;
/** What the file has besides. */
export const HEAD = `${IN}head`;
/** The screens in their order, by their files; the notes, by their ids, of which the last is on top; and the pages. */
export const ORDER = `${IN}order`;
export const STACK = `${IN}stack`;
export const PAGES = `${IN}pages`;
const SHAPE = `${IN}shape`;

export type Part = "boards" | "notes" | "pages";
export const pathOf = (part: Part, id: string): string => `${IN}${part}/${id}`;
export const boardAt = (file: string): string => pathOf("boards", file);
export const noteAt = (id: string): string => pathOf("notes", id);
export const pageAt = (id: string): string => pathOf("pages", id);
export const idIn = (path: string, part: Part): string | undefined =>
  path.startsWith(pathOf(part, "")) ? path.slice(pathOf(part, "").length) : undefined;
export const idsIn = (rows: Rows, part: Part): string[] => [...rows.keys()].flatMap((path) => idIn(path, part) ?? []);
export const rowIn = (rows: Rows, path: string): Row => {
  const row = rows.get(path);
  return isObj(row) ? row : {};
};
const partIn = (rows: Rows, part: Part, ids: readonly string[]): [string, unknown][] =>
  ids.flatMap((id) => (rows.has(pathOf(part, id)) ? [[id, rows.get(pathOf(part, id))]] : []));

/** The files that are text. */
export const textsIn = (rows: Rows): string[] => [...rows].flatMap(([path, row]) => (typeof row === "string" && !path.startsWith(IN) ? [path] : []));

/** What says the order of what. */
export const ORDERS: readonly (readonly [at: string, part: Part])[] = [
  [ORDER, "boards"],
  [STACK, "notes"],
  [PAGES, "pages"],
];

/** A name that's a number: whoever reads a JSON file has those first, and by how large they are. */
export const isNumber = (name: string): boolean => /^(0|[1-9]\d{0,9})$/.test(name) && Number(name) < 2 ** 32 - 1;
/** The notes, the lowest first. Where the file has them by name, it says that by their order there. */
export function stackOf(rows: Rows): string[] {
  const all = orderIn(rows, STACK);
  if (!isByName(rows) || !all.some(isNumber)) return all;
  return [...all.filter(isNumber).sort((a, b) => Number(a) - Number(b)), ...all.filter((id) => !isNumber(id))];
}
/** What its reader makes of them. */
export function readRows(rows: Rows): CanvasModel {
  const raw: Row = {
    ...rowIn(rows, HEAD),
    pages: partIn(rows, "pages", orderIn(rows, PAGES)).map(([, page]) => page),
    boards: Object.fromEntries(partIn(rows, "boards", orderIn(rows, ORDER))),
    // Also where the file has none, as its screens are a list, or one that says nothing there.
    order: orderIn(rows, ORDER),
  };
  return canvasOf(raw, partIn(rows, "notes", stackOf(rows)));
}
const models = new WeakMap<Rows, CanvasModel>();
/** The same, for rows that nothing changes in any more. */
export function modelOf(rows: Rows): CanvasModel {
  const model = models.get(rows) ?? readRows(rows);
  models.set(rows, model);
  return model;
}

/* ---------- its two shapes ---------- */

// By name, or as lists: what the screens and the notes are under.
interface Shape {
  boards: "boards" | "artboards";
  notes: "notes" | "annotations";
}
function shapeOf(raw: Row): Shape {
  const boards = isObj(raw.boards) ? "boards" : "artboards";
  if (isObj(raw.notes) || Array.isArray(raw.annotations)) return { boards, notes: isObj(raw.notes) ? "notes" : "annotations" };
  // Its reader sees none. A first one goes where nothing else is, though that means nothing to anybody.
  const [like, other] = boards === "boards" ? (["notes", "annotations"] as const) : (["annotations", "notes"] as const);
  return { boards, notes: raw[like] == null || raw[other] != null ? like : other };
}
/** Whether a file says which note is on top by the order of their names, and not by that of a list. */
export const isByName = (rows: Rows): boolean => (rows.get(SHAPE) as Shape | undefined)?.notes === "notes";
const taken = ({ boards, notes }: Shape): string[] => [boards, notes, "pages", ...(boards === "boards" ? ["order"] : [])];
/** What the things in its lists go by. */
const nameOf = (thing: unknown): string | undefined =>
  isObj(thing) ? [thing.file, thing.id].find((name) => typeof name === "string") : undefined;

// The notes of a list may have no ids. One that was there goes by what it did: it's as it was, or where it was, or says what
// it did.
const SAYS: readonly ((note: unknown) => string | undefined)[] = [
  (note) => JSON.stringify(note),
  (note) => (isObj(note) ? `${String(note.x)} ${String(note.y)}` : undefined),
  (note) => (isObj(note) && typeof note.text === "string" && note.text ? note.text : undefined),
];
function named(list: readonly unknown[], had: readonly Rows[], fresh: () => string): [string, unknown][] {
  const names: (string | undefined)[] = list.map(() => undefined);
  const taken = new Set<string>();
  const call = (i: number, name: string) => {
    names[i] = name;
    taken.add(name);
  };
  list.forEach((note, i) => isObj(note) && typeof note.id === "string" && !taken.has(note.id) && call(i, note.id));
  const before = new Map(had.flatMap((rows) => partIn(rows, "notes", idsIn(rows, "notes"))).reverse());
  for (const says of SAYS) {
    // Of some that say the same, the first is the last here.
    const left = new Map<string, string[]>();
    for (const [name, note] of before) {
      const said = taken.has(name) ? undefined : says(note);
      if (said === undefined) continue;
      const all = left.get(said);
      if (all) all.push(name);
      else left.set(said, [name]);
    }
    list.forEach((note, i) => {
      const said = names[i] === undefined ? says(note) : undefined;
      const name = said === undefined ? undefined : left.get(said)?.pop();
      if (name !== undefined) call(i, name);
    });
  }
  return list.map((note, i) => {
    while (names[i] === undefined) {
      const name = fresh();
      if (!taken.has(name)) call(i, name);
    }
    return [names[i]!, note];
  });
}

/* ---------- two people at once ---------- */

// What's words in a row, which two may type in at once. Where there are none, it's as if they were empty.
const WORDS = new Set(["text", "alt", "title", "name"]);
const isSaid = (value: unknown): value is string | undefined => value === undefined || typeof value === "string";
/** Whether it's one of a screen, a note or a page, or what the canvas has besides. */
export const isShared = (path: string): boolean => path === HEAD || ORDERS.some(([, part]) => idIn(path, part) !== undefined);
/** What `one` and `other` both made of `was`: the words of both, and else `one`'s where they made something else of the same. */
export function both(was: Row, one: Row, other: Row, lost?: () => void): Row {
  const out: Row = {};
  for (const key of new Set([...Object.keys(other), ...Object.keys(one)])) {
    const [had, mine, theirs] = [was, one, other].map((row) => own(row, key));
    const alone = same(had, mine) || same(had, theirs);
    let value = same(had, mine) ? theirs : mine;
    if (!alone && WORDS.has(key) && isSaid(mine) && isSaid(theirs)) value = woven(isSaid(had) ? (had ?? "") : "", mine ?? "", theirs ?? "", lost) || mine;
    else if (!alone && isObj(mine) && isObj(theirs)) value = both(isObj(had) ? had : {}, mine, theirs);
    if (value !== undefined) put(out, key, value);
  }
  return out;
}

// Its reader refuses some, such as one with a screen of no size.
function modelIn(raw: Row): CanvasModel {
  try {
    return canvasOf(raw);
  } catch {
    throw new Unreadable(MARKER);
  }
}
export class CanvasForm extends Plain {
  // How many notes that have no ids it has seen. One that's gone may be put back, so nobody else's goes by its name.
  #notes = 0;
  constructor(kind: Kind, app: AppRows | undefined) {
    super({ ...kind, file: (path) => (path === MARKER ? undefined : kind.file(path)) }, app);
  }
  override read(files: Files, app: AppRows | undefined, known: readonly State[] = []): { rows: Rows; out: Rows } {
    const raw = objectIn(files, MARKER);
    const shape = shapeOf(raw);
    const model = modelIn(raw);
    const boards = shape.boards === "boards" ? Object.entries(raw.boards as Row) : (raw.artboards as Row[]).map((board): [string, unknown] => [String(board.file), board]);
    const all = raw[shape.notes];
    const listed = Array.isArray(all) ? named(all, known.map(({ rows }) => rows), () => `#${this.#notes++}`) : [];
    const notes = isObj(all) ? Object.entries(all) : listed;
    const pages = Array.isArray(raw.pages) ? raw.pages.filter(isObj) : [];
    const head: Row = {};
    for (const [key, value] of Object.entries(raw)) if (!taken(shape).includes(key)) put(head, key, value);
    const rows = new Map<string, unknown>([
      ...super.read(files, app).rows,
      [SHAPE, shape],
      [HEAD, head],
      [PAGES, { order: pages.map(({ id }) => id) }],
      ...pages.map((page): [string, unknown] => [pageAt(String(page.id)), page]),
      [ORDER, { order: model.screens.map(({ id }) => id) }],
      ...boards.map(([file, board]): [string, unknown] => [boardAt(file), board]),
      [STACK, { order: notes.map(([id]) => id) }],
      ...notes.map(([id, note]): [string, unknown] => [noteAt(id), note]),
    ]);
    return { rows, out: rows };
  }
  override fileOf(path: string): string | undefined {
    return path.startsWith(IN) ? MARKER : super.fileOf(path);
  }
  override holds(file: string): boolean {
    return file === MARKER || super.holds(file);
  }
  override takes(path: string): boolean {
    return path.startsWith(IN) ? path !== SHAPE : super.takes(path);
  }
  both(path: string, was: Row, one: Row, other: Row, lost?: () => void): Row | undefined {
    return isShared(path) ? both(was, one, other, lost) : undefined;
  }
  mend(rows: Rows, had: readonly Rows[]): Rows {
    let all = rows;
    for (const [at, part] of ORDERS) all = ordered(all, had, at, idsIn(rows, part));
    return all;
  }
  // It's all in its files.
  override handed(): RowChanges {
    return {};
  }
  open(path: string, text: string): JsonFile {
    return path === MARKER ? new JsonFile(text, undefined, nameOf) : new JsonFile(text);
  }
  override write(rows: Rows, was: Rows, paths: readonly string[], to: Writer): void {
    super.write(rows, was, paths.filter((path) => !path.startsWith(IN)), to);
    const some = (part: Part, order?: string) => paths.some((path) => path === order || idIn(path, part) !== undefined);
    const mine = paths.filter((path) => path.startsWith(IN));
    if (!mine.length) return;
    const file = to.json(MARKER);
    const shape = was.get(SHAPE) as Shape;
    if (mine.includes(HEAD)) {
      const head = rowIn(rows, HEAD);
      for (const key of new Set([...file.keys, ...Object.keys(head)])) if (!taken(shape).includes(key)) file.set(key, own(head, key));
    }
    if (some("pages", PAGES)) {
      const pages = partIn(rows, "pages", orderIn(rows, PAGES)).map(([, page]) => page);
      file.set("pages", pages.length ? pages : undefined);
    }
    if (some("boards", ORDER)) {
      const order = orderIn(rows, ORDER);
      const boards = partIn(rows, "boards", order);
      if (shape.boards === "artboards") file.set("artboards", boards.map(([file, board]) => ({ file, ...(board as Row) })));
      else {
        file.set("boards", Object.fromEntries(boards));
        // Where the file has no order, that's the one they're in.
        if (!file.keys.includes("order")) file.sort("boards", order);
        else if (!same(orderIn(was, ORDER), order)) file.set("order", order);
      }
    }
    if (some("notes", STACK)) {
      const stack = stackOf(rows);
      const notes = partIn(rows, "notes", stack);
      if (shape.notes === "annotations") file.set("annotations", notes.map(([, note]) => note));
      else {
        file.set("notes", Object.fromEntries(notes));
        // Those whose names are numbers come first, wherever they are in the file.
        file.sort("notes", stack.filter((id) => !isNumber(id)));
      }
    }
  }
}
