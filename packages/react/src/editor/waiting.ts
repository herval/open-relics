// What was changed here and is on its way to the app: each field's values by themselves, for an app that puts them together
// with what others change, or makes something else of them. No React and no DOM.

import { GONE, isGone, isObj, merged, same } from "./rows.js";
import type { Row, RowChange, RowChanges, Rows } from "./rows.js";

export interface Value {
  readonly n: number; // the change it was in
  readonly value: unknown;
  readonly time: number;
}
const MOST = 200; // of one field's
const HERE = "here"; // a row's being there

// A field, by its row's path and the names it's under.
const INTO = "\u0000";
const pathOf = (at: string): string => at.split(INTO, 1)[0];
const isFull = (value: unknown): value is Row => isObj(value) && !isGone(value) && Object.keys(value).length > 0;
// Each field that says something: the ones of an object one by one, anything else whole.
function* fieldsOf(value: unknown, at: string): Generator<[at: string, value: unknown]> {
  if (!isFull(value)) yield [at, value];
  else for (const [key, inner] of Object.entries(value)) yield* fieldsOf(inner, at + INTO + key);
}

/** A field that every editor works out by itself (form.ts). */
export type Follows = (path: string, keys: readonly string[]) => boolean;
/** Whether a change says more than what's worked out. */
export const isMore = (patch: RowChanges, follows: Follows): boolean =>
  Object.entries(patch).some(([path, change]) => {
    if (!change || "put" in change) return true;
    for (const [at] of fieldsOf(change.set, path)) if (!follows(path, at.split(INTO).slice(1))) return true;
    return false;
  });

export class Waiting {
  /** The latest change of ours that something was seen to come from. */
  came = 0;
  #rows = new Map<string, Map<string, readonly Value[]>>();
  #free: (path: string) => boolean;
  #follows: Follows;
  /**
   * `free`: a row that the app has itself, where somebody else's value may come while ours are on their way. `follows`:
   * where ours is there, that doesn't say that a change of ours has come.
   */
  constructor(free: (path: string) => boolean, follows: Follows) {
    this.#free = free;
    this.#follows = follows;
  }

  /** Whether something is on its way. */
  get some(): boolean {
    return this.#rows.size > 0;
  }
  of(at: string): readonly Value[] {
    return this.#rows.get(pathOf(at))?.get(at) ?? [];
  }
  put(at: string, values: readonly Value[]): void {
    const path = pathOf(at);
    const row = this.#rows.get(path) ?? new Map<string, readonly Value[]>();
    if (values.length) row.set(at, values.slice(-MOST));
    else row.delete(at);
    if (row.size) this.#rows.set(path, row);
    else this.#rows.delete(path);
  }
  /** The app got those up to `went`: what it didn't get before this change, it never will. */
  add(patch: RowChanges, n: number, went: number): void {
    const time = Date.now();
    const add = (at: string, value: unknown) =>
      this.put(at, [...this.of(at).filter((one) => one.n <= went), { n, value, time }]);
    for (const [path, change] of Object.entries(patch)) {
      if (!change) add(path, GONE);
      else if ("set" in change) for (const [at, value] of fieldsOf(change.set, path)) add(at, value);
      else if (!isObj(change.put)) add(path, change.put);
      else {
        add(path, HERE);
        for (const [at, value] of fieldsOf(change.put, path)) if (at !== path) add(at, value);
      }
    }
  }
  /** Only these are on their way still. */
  keep(which: (one: Value, path: string) => boolean): void {
    for (const [path, row] of [...this.#rows])
      for (const [at, all] of [...row]) {
        const left = all.filter((one) => which(one, path));
        if (left.length < all.length) this.put(at, left);
      }
  }
  /** What the app shows as ours left it isn't on its way, though it may never have shown what was there in between. */
  settle(seen: Rows): void {
    for (const [path, row] of [...this.#rows]) {
      if (this.#free(path)) continue;
      for (const [at, all] of [...row]) {
        const [, ...keys] = at.split(INTO);
        let now = seen.has(path) ? seen.get(path) : GONE;
        for (const key of keys) now = isObj(now) && Object.hasOwn(now, key) ? now[key] : GONE;
        const last = all.at(-1)!.value;
        if (last === HERE && !keys.length ? isObj(now) && !isGone(now) : same(now, last)) this.put(at, []);
      }
    }
  }

  /** The app shows this value there. -> whether that's what there is now: not where a later one of ours is on its way. */
  heard(at: string, value: unknown): boolean {
    const free = this.#free(pathOf(at));
    const all = this.of(at);
    // The first with that value: it may have been the same again since.
    const i = all.findIndex((one) => same(one.value, value));
    const n = i < 0 ? Infinity : all[i].n;
    const [path, ...keys] = at.split(INTO);
    if (i >= 0 && !free && !this.#follows(path, keys)) this.came = Math.max(this.came, n);
    this.put(at, i < 0 ? [] : all.slice(i + 1));
    let later = this.of(at).length > 0;
    if (isGone(value))
      for (const [inner, its] of [...(this.#rows.get(pathOf(at)) ?? [])]) {
        if (!inner.startsWith(at + INTO)) continue;
        const left = its.filter((one) => one.n > n);
        this.put(inner, left);
        later ||= left.length > 0;
      }
    if (later) return false;
    if (free && i < 0) return true;
    // In what ours takes out, or puts another one in the place of. In a row or an object that ours only puts there, what
    // never was one of ours is somebody else's.
    for (let to = at.lastIndexOf(INTO); to > 0; to = at.lastIndexOf(INTO, to - 1)) {
      const last = this.of(at.slice(0, to)).at(-1)?.value;
      if (last !== undefined && !(i < 0 && (last === HERE || (isObj(last) && !isGone(last))))) return false;
    }
    return true;
  }
  #within(set: Row, at: string): Row {
    const kept: [string, unknown][] = [];
    for (const [key, value] of Object.entries(set)) {
      const to = at + INTO + key;
      if (isFull(value)) {
        const inner = this.#within(value, to);
        if (Object.keys(inner).length) kept.push([key, inner]);
      } else if (this.heard(to, value)) kept.push([key, value]);
    }
    return Object.fromEntries(kept);
  }
  /**
   * What the app shows that's other than it was, without what's only ours coming back. `rows`: what there is here. `text`:
   * what a file's text is now, or undefined where ours stays.
   */
  theirs(shown: RowChanges, rows: Rows, text: (path: string, theirs: string) => string | undefined): RowChanges {
    const out: Record<string, RowChange> = {};
    for (const [path, change] of Object.entries(shown)) {
      if (!change) {
        if (this.heard(path, GONE)) out[path] = null;
      } else if ("set" in change) out[path] = { set: this.#within(change.set, path) };
      else if (typeof change.put === "string") {
        const now = text(path, change.put);
        if (now !== undefined) out[path] = { put: now };
      } else if (!isObj(change.put)) {
        if (this.heard(path, change.put)) out[path] = change;
      } else {
        const heard = this.heard(path, HERE);
        const set = this.#within(change.put, path);
        // One of ours that comes back, with what others put in it since, or one of theirs.
        if (isObj(rows.get(path))) out[path] = { set };
        else if (heard) out[path] = { put: merged({}, change.put) };
      }
    }
    return out;
  }
}
