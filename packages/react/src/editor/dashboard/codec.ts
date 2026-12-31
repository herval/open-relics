// A dashboard's panels as rows while it's edited: each by itself, what order they're in, and the rest of dashboard.json. So
// two people who change it at once both keep what they did, in one panel too (both.ts). A dashboard that draws itself, with a
// page, has its files as they stand.

import { readDashboard, type Panel } from "../../data.js";
import type { Files, Rows as AppRows } from "../../registry.js";
import { objectIn, Plain, type Form, type Writer } from "../form.js";
import { isObj, ordered, orderIn as orderAt, own, type Row, type RowChanges, type Rows } from "../rows.js";
import type { Kind } from "../session.js";
import { both } from "./both.js";

export const MARKER = "dashboard.json";
/** What the file has besides its panels, and the ids of those in their order. */
export const HEAD = "dashboard";
export const ORDER = "order";
const PANEL = "panels/";
export const pathOf = (id: string): string => PANEL + id;
export const idIn = (path: string): string | undefined => (path.startsWith(PANEL) ? path.slice(PANEL.length) : undefined);

export const headIn = (rows: Rows): Row => {
  const head = rows.get(HEAD);
  return isObj(head) ? head : {};
};
export const orderIn = (rows: Rows): string[] => orderAt(rows, ORDER);
export const panelIn = (rows: Rows, id: string): Panel | undefined => {
  const row = rows.get(pathOf(id));
  return isObj(row) ? (row as Panel) : undefined;
};
export const panelsIn = (rows: Rows): Panel[] => orderIn(rows).flatMap((id) => panelIn(rows, id) ?? []);

/** Whether the host draws its panels. Else it has a page of its own. */
export function isGrid(files: Files): boolean {
  try {
    return Array.isArray(readDashboard(files[MARKER]).panels);
  } catch {
    return false;
  }
}

export class Panels implements Form {
  #last: { text: string; grid: boolean } | undefined;

  fits(files: Files): boolean {
    const text = files[MARKER];
    if (this.#last?.text !== text) this.#last = { text, grid: isGrid(files) };
    return this.#last.grid;
  }
  read(files: Files): { rows: Rows; out: Rows } {
    const { panels, ...head } = objectIn(files, MARKER);
    const all = panels as Panel[];
    const rows = new Map<string, unknown>([
      [HEAD, head],
      [ORDER, { order: all.map(({ id }) => id) }],
      ...all.map((panel): [string, unknown] => [pathOf(panel.id), panel]),
    ]);
    return { rows, out: rows };
  }
  out(rows: Rows): Rows {
    return rows;
  }
  readonly byItself = true;
  fileOf(): string {
    return MARKER;
  }
  holds(file: string): boolean {
    return file === MARKER;
  }
  takes(path: string): boolean {
    return path === HEAD || path === ORDER || idIn(path) !== undefined;
  }
  both(path: string, was: Row, one: Row, other: Row): Row | undefined {
    return path === ORDER ? undefined : (both(was, one, other) as Row);
  }
  mend(rows: Rows, had: readonly Rows[]): Rows {
    return ordered(rows, had, ORDER, [...rows.keys()].flatMap((path) => idIn(path) ?? []));
  }
  // None of it is in rows.json.
  handed(): RowChanges {
    return {};
  }
  write(rows: Rows, _was: Rows, paths: readonly string[], to: Writer): void {
    const file = to.json(MARKER);
    if (paths.includes(HEAD)) {
      const head = headIn(rows);
      for (const key of new Set([...file.keys, ...Object.keys(head)])) if (key !== "panels") file.set(key, own(head, key));
    }
    if (paths.some((path) => path !== HEAD)) file.set("panels", panelsIn(rows));
  }
}
/** One that draws itself: its files are a page's, each as it stands. */
class Pages extends Plain {
  constructor(kind: Kind, app: AppRows | undefined) {
    super({ ...kind, file: (path) => (path === MARKER ? "text" : kind.file(path)) }, app);
  }
  override fits(files: Files, app: AppRows | undefined): boolean {
    return super.fits(files, app) && !isGrid(files);
  }
}
export const formOf = (kind: Kind, files: Files, app: AppRows | undefined): Form =>
  isGrid(files) ? new Panels() : new Pages(kind, app);
