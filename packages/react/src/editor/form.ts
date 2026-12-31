// How a package's files are rows by path while it's edited, and those rows files again. A whiteboard's and a deck's are there
// as they stand. A sheet's aren't (workbook/codec.ts).

import type { Files, Rows as AppRows } from "../registry.js";
import type { JsonFile } from "./json.js";
import { isObj, merged, only } from "./rows.js";
import type { Loose, Row, RowChanges, Rows } from "./rows.js";
import type { Kind } from "./session.js";

export const ROWS = "rows.json";
/** What two people change crosses on its way within this time. */
export const CROSSED = 3000; // ms

/** The package at one time: its files, its rows as they're edited, and those same rows as the format has them. */
export interface State {
  readonly files: Files;
  readonly rows: Rows;
  readonly out: Rows;
}
/** Where rows are written: a file is there as it is, to change some of it. One that there isn't is made. */
export interface Writer {
  json(path: string): JsonFile;
  /** undefined: there's none any more. */
  text(path: string, text: string | undefined): void;
}
/**
 * What an app shows that has the rows itself, as it was meant: `n` of ours are in it, and what others changed made `without`
 * of `had`. `until`: when to look at it again, where that's a guess.
 */
export interface Meant {
  readonly seen: State;
  readonly n: number;
  readonly had: Rows;
  readonly without: Rows;
  readonly until?: number;
}
export interface Form {
  /** Whether these are kept as the ones that it was made for: rows in a file, or by the app itself. */
  fits(files: Files, app: AppRows | undefined): boolean;
  /** Throws an Unreadable. `known`: what the app may have made these of, the likeliest first. */
  read(files: Files, app: AppRows | undefined, known: readonly State[]): Pick<State, "rows" | "out">;
  out(rows: Rows): Rows;
  /** The file that a row is in, or undefined for one that the app keeps. */
  fileOf(path: string): string | undefined;
  /** A file that has rows. */
  holds(file: string): boolean;
  /** One that the editor may change. */
  takes(path: string): boolean;
  /** `was`: the rows that the files have. `paths`: those that are other ones now. */
  write(rows: Rows, was: Rows, paths: readonly string[], to: Writer): void;
  /** What a file says goes by its own rows alone. A sheet's formulas name a cell by which row of another file it's in. */
  readonly byItself?: boolean;
  /** A JSON file as it's written, where its lists have things that go by something else than their id. */
  open?(path: string, text: string, rows: Rows): JsonFile;
  /**
   * What's left to put right where two changed something at once. `had`: each one's. `before`: the same, but from before the
   * change that's put right, where that's in one of those already. `crossed`: the app may have put the second together of
   * what two people changed, and neither has seen that.
   */
  mend?(rows: Rows, had: readonly Rows[], before?: readonly Rows[], crossed?: boolean): Rows;
  /**
   * What somebody else changed, `had` to `now`, without what only comes of it for a formula that's another one here (`ours`):
   * they took the cells out that it named, say, while somebody typed over it.
   */
  fit?(patch: RowChanges, had: Rows, now: Rows, ours: Rows): RowChanges;
  /** For an app that works some of it out by itself: `rows` with that as it's `shown`. */
  worked?(rows: Rows, shown: Rows): Rows;
  /**
   * The rows that somebody made `now` of, where the app has files: the last of ours that's in it, or what it `had`. `sent`:
   * ours since that, whole, the oldest first, each with what the app showed when it was made (`of`).
   */
  madeOf?(now: State, had: State, sent: readonly (State & { readonly of: State })[]): Rows;
  /** A row with lists in it, which the app has as the last to change it wrote them. */
  lump?(path: string): boolean;
  /**
   * What `one` and `other` both made of a row that has lists or texts in it, or undefined for one that hasn't. `lost` hears
   * that some of the words in `one` aren't in it, as `other` has others there.
   */
  both?(path: string, was: Row, one: Row, other: Row, lost?: () => void): Row | undefined;
  /** A field of a row that nobody writes: every editor works it out from the others. */
  follows?(path: string, keys: readonly string[]): boolean;
  /** An object in a row that's there for its fields alone (`leaving`, rows.ts). */
  isLoose?: Loose;
  /** Something was changed here, as the editor's frame `said`: some of that may only follow from the rest (`when`, rows.ts). */
  took?(change: RowChanges, said: RowChanges): void;
  /** Of a change to the rows in `out`, those that the app gets by path. `had`: what it has in `out`. */
  handed(patch: RowChanges, now: State, had: Rows): RowChanges;
  /**
   * For an app that has the rows itself, where one says something of others: what it shows `now`. `sent`: ours since it
   * showed `had`, and `here`: the rows as they are here. `puts`: into which rows it puts one: "the same" that it was made
   * of, or it doesn't, or maybe "any".
   */
  meant?(now: State, had: State, sent: readonly Sent[], here: Rows, puts?: "the same" | "any"): Meant;
}
/**
 * One of ours, what the app showed as it went (`of`), and all the rows with it. `failed`: the app said so, but may have it.
 * The next has all that's in it.
 */
export interface Sent {
  readonly rows: RowChanges;
  readonly of: State;
  readonly to: Rows;
  readonly failed?: boolean;
}

export class Unreadable extends Error {}
// Nobody writes one with this much inside one another. What looks through all of it, again and again as it's edited, would
// run out of room in one that has more.
const DEEP = 500;
function isDeep(value: object, left = DEEP): boolean {
  if (!left) return true;
  for (const key in value) {
    const inner = (value as Row)[key];
    if (inner && typeof inner === "object" && isDeep(inner, left - 1)) return true;
  }
  return false;
}
export function objectIn(files: Files, path: string): Row {
  try {
    const value: unknown = JSON.parse(files[path]);
    if (isObj(value) && !isDeep(value)) return value;
  } catch {}
  throw new Unreadable(path);
}

export class Plain implements Form {
  #kind: Kind;
  #app: boolean;
  constructor(kind: Kind, app: AppRows | undefined) {
    this.#kind = kind;
    this.#app = !!app;
  }
  fits(_files: Files, app: AppRows | undefined): boolean {
    return !!app === this.#app;
  }
  read(files: Files, app: AppRows | undefined): { rows: Rows; out: Rows } {
    const rows = new Map<string, unknown>();
    for (const path of Object.keys(files)) {
      const as = this.#kind.file(path);
      if (as) rows.set(path, as === "json" ? objectIn(files, path) : files[path]);
    }
    const all = app ?? (Object.hasOwn(files, ROWS) ? objectIn(files, ROWS) : {});
    for (const [path, row] of Object.entries(all)) if (this.#kind.row(path)) rows.set(path, row);
    return { rows, out: rows };
  }
  out(rows: Rows): Rows {
    return rows;
  }
  readonly byItself = true;
  fileOf(path: string): string | undefined {
    return this.#kind.file(path) ? path : this.#app ? undefined : ROWS;
  }
  holds(file: string): boolean {
    return this.fileOf(file) === file;
  }
  takes(path: string): boolean {
    const as = this.#kind.file(path);
    return as ? as !== "shown" : this.#kind.row(path);
  }
  handed(patch: RowChanges): RowChanges {
    return only(patch, (path) => !this.#kind.file(path));
  }
  // One that two made at once, before either had heard, has what both put in it.
  mend(rows: Rows, [here]: readonly Rows[], [, there]: readonly Rows[] = []): Rows {
    if (!there) return rows;
    const both = [...here].flatMap(([path, row]): [string, Row][] => {
      const now = rows.get(path);
      return isObj(row) && isObj(now) && now !== row && !there.has(path) ? [[path, merged(row, now)]] : [];
    });
    return both.length ? new Map([...rows, ...both]) : rows;
  }
  write(rows: Rows, _was: Rows, paths: readonly string[], to: Writer): void {
    for (const path of paths) {
      const [row, as] = [rows.get(path), this.#kind.file(path)];
      if (as === "json") to.json(path).all(isObj(row) ? row : {});
      else if (as) to.text(path, typeof row === "string" ? row : undefined);
      else if (!this.#app) to.json(ROWS).set(path, row);
    }
  }
}
