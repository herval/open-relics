// What was changed here and is on its way to the app: each field's values by themselves, for an app that puts them together
// with what others change, or makes something else of them. No React and no DOM.

import { applied, difference, GONE, isGone, isObj, leaving, merged, put, same } from "./rows.js";
import type { Loose, Row, RowChange, RowChanges, Rows } from "./rows.js";

export interface Value {
  readonly n: number; // the change it was in
  readonly value: unknown;
  readonly time: number;
  /** What was in an object that's there for its fields alone (`namesIn`), as ours took it out: it takes out no others. */
  readonly had?: readonly string[];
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

// What's in an object that's there for its fields alone, by the names it's under: a chart whole, and each color.
const namesIn = (value: Row, path: string, keys: readonly string[], isLoose: Loose): string[] =>
  Object.entries(value).flatMap(([key, inner]) => {
    const names = [...keys, key];
    const isMore = isFull(inner) && isLoose(path, names);
    return isMore ? namesIn(inner, path, names, isLoose).map((to) => key + INTO + to) : [key];
  });

/** A field that every editor works out by itself (form.ts). */
export type Follows = (path: string, keys: readonly string[]) => boolean;
/** Whether a change says more than what's worked out. */
export const isMore = (patch: RowChanges, follows: Follows): boolean =>
  Object.entries(patch).some(([path, change]) => {
    if (!change || "put" in change) return true;
    for (const [at] of fieldsOf(change.set, path)) if (!follows(path, at.split(INTO).slice(1))) return true;
    return false;
  });

const at = (row: unknown, keys: readonly string[]): unknown =>
  keys.reduce((now, key) => (isObj(now) && Object.hasOwn(now, key) ? now[key] : GONE), row);
const sameAt = (row: Row, keys: readonly string[], value: unknown): boolean => {
  const is = at(row, keys);
  return isGone(value) ? isGone(is) : same(is, value);
};
// Fields as `fieldsOf` has them, in one row.
function rowOf(fields: Iterable<readonly [to: string, value: unknown]>): Row {
  const out: Row = {};
  for (const [to, value] of fields) {
    const keys = to.split(INTO).slice(1);
    let into = out;
    for (const key of keys.slice(0, -1)) {
      if (!isObj(into[key])) put(into, key, {});
      into = into[key] as Row;
    }
    put(into, keys.at(-1)!, value);
  }
  return out;
}
// How often something of ours goes once more after somebody wrote over it: they may have wanted that.
const AGAINST = 2;
/** A change of ours in a row that goes to the app whole, and how often what's in it went once more. */
export interface Whole {
  readonly was: Row;
  readonly now: Row;
  readonly again: Map<string, number>;
}
interface Field {
  readonly to: string;
  readonly keys: readonly string[];
  /** As ours made it, as it was before that, and as it is here by now. */
  readonly made: unknown;
  readonly was: unknown;
  readonly is: unknown;
  /** What of it is missing there: all of the thing that it's in, or it alone. */
  readonly lacks: readonly string[];
  /** It went once more as often as it may: here it's as somebody else wants it, then. */
  readonly over: boolean;
}
/**
 * What somebody else wrote, of a row that goes to the app whole (form.ts, `lump`): `theirs`. They may not have had all of
 * `ours` then, the oldest first, which the app has shown already. Of the first where everything's as it was before that,
 * and of those since, what they haven't changed themselves is in it again: but for what ours that are still on their way
 * (`since`) change once more, and what somebody wrote over again and again, or has had something else in the place of. It
 * goes in as it is `here` by now: a chart without the rows that are gone since (`isRange`, form.ts). `shown`: the row as the
 * app shows it, which may have ours again by now. -> `theirs` where nothing's missing.
 */
export function withMissing(
  theirs: Row,
  ours: readonly Whole[],
  path: string,
  isLoose?: Loose,
  since: readonly Whole[] = [],
  shown: unknown = theirs,
  here: unknown = (since.at(-1) ?? ours.at(-1))?.now,
  isRange: (value: unknown) => boolean = () => false,
): Row {
  // Something that's only there for what's in it goes with the last of that: what was in it by then.
  const goes = (to: string, was: unknown): string[] =>
    isObj(was) && isLoose?.(path, to.split(INTO).slice(1))
      ? Object.entries(was).flatMap(([key, one]) => goes(to + INTO + key, one))
      : [to];
  const over = since.flatMap(({ was, now }) =>
    [...fieldsOf(difference(was, now), "")].flatMap(([to, its]) =>
      isGone(its) ? goes(to, at(was, to.split(INTO).slice(1))) : [to],
    ),
  );
  const isOver = (to: string): boolean => over.some((one) => one === to || one.startsWith(to + INTO));
  const isOut = (to: string): boolean => over.some((one) => to.startsWith(one + INTO));
  // What was in something that one of ours took out, where a later one puts others in it.
  const inside = (to: string, was: unknown, is: unknown): [string, unknown][] => {
    const [had, has] = [was, is].map((all) => (isObj(all) && !isGone(all) ? Object.keys(all) : []));
    const gone = has.filter((key) => had.includes(key) && !isOver(to + INTO + key));
    return gone.length === has.length ? [[to, GONE]] : gone.map((key) => [to + INTO + key, GONE]);
  };
  const fieldsIn = ({ was, now, again }: Whole, into: Row): Field[] => {
    const rows = new Map([[path, into]]);
    const all = leaving({ [path]: { set: difference(was, now) } }, () => was, rows, isLoose)[path];
    const fields = all && "set" in all ? [...fieldsOf(all.set, "")] : [];
    return fields.flatMap(([from, gives]) => {
      const names = from.split(INTO).slice(1);
      const isIn = isGone(gives) && isOver(from) && isLoose?.(path, names);
      return (isIn ? inside(from, at(was, names), at(into, names)) : [[from, gives] as const]).flatMap(([to, its]) => {
        const keys = to.split(INTO).slice(1);
        // They took out something that it's in, or ours did since.
        const isLeft = keys.some((_, i) => {
          const around = keys.slice(0, i);
          return i > 0 && !isLoose?.(path, around) && isGone(at(into, around)) && !isGone(at(was, around));
        });
        if (isLeft || isOut(to)) return [];
        const n = isGone(its) ? -1 : keys.findIndex((_, i) => isGone(at(into, keys.slice(0, i + 1))));
        // A thing that's put back is all there: with what ours made of it since.
        const isLater = !isIn && isOver(to);
        const made = isLater ? at(since.at(-1)!.now, keys) : its;
        if (isLater && (n < 0 || n === keys.length - 1 || isGone(made))) return [];
        const lacks = n < 0 ? keys : keys.slice(0, n + 1);
        const isMost = (again.get(lacks.join(INTO)) ?? 0) >= AGAINST;
        return [{ to, keys, made, was: at(was, keys), is: at(here, keys), lacks, over: isMost }];
      });
    });
  };
  const isOurs = (row: Row, { keys, made, is, over }: Field): boolean =>
    sameAt(row, keys, made) || (!over && !isGone(is) && sameAt(row, keys, is));
  const isShown = (field: Field): boolean => {
    const { keys, lacks } = field;
    return lacks.length < keys.length ? !isGone(at(shown, lacks)) : isObj(shown) && isOurs(shown, field);
  };
  // Whether what's here by now is what ours made it: where somebody has put something else there since, that's theirs.
  const isNone = (value: unknown): boolean => isObj(value) && !isFull(value);
  const isIt = (value: unknown, other: unknown): boolean => same(value, other) || (isNone(value) && isNone(other));
  const isStill = (one: Whole, { keys, made, is, lacks }: Field): boolean => {
    if (lacks.length < keys.length || isRange(made) || isFull(is)) return true;
    let mine = made;
    for (const next of [...ours.slice(ours.indexOf(one) + 1), ...since]) {
      if (!isIt(at(next.was, keys), mine)) return false;
      mine = at(next.now, keys);
    }
    return isIt(is, mine);
  };
  const lost = ours.map((one) => fieldsIn(one, theirs).filter((field) => field.over && !isShown(field)));
  const goingIn = (one: Whole, into: Row): Field[] => {
    const later = lost.slice(ours.indexOf(one) + 1).flat();
    return fieldsIn(one, into).filter((field) => {
      const { to, made, is, over } = field;
      if (over && !isShown(field)) return false;
      // Somebody took it out here since.
      if (!over && isGone(is) && !isGone(made)) return false;
      if (!over && !isStill(one, field)) return false;
      // Where a later one of ours is lost, this isn't what's there instead.
      return !later.some(({ lacks }) => (to + INTO).startsWith(["", ...lacks, ""].join(INTO)));
    });
  };
  const last = (since.at(-1) ?? ours.at(-1))?.now;
  // What one of ours took out for good is there again.
  const isBack = ({ keys, made, was }: Field): boolean =>
    isGone(made) && isGone(at(last, keys)) && !isGone(at(theirs, keys)) && (isObj(was) || sameAt(theirs, keys, was));
  const isMissing = (one: Whole): boolean => {
    const fields = goingIn(one, theirs);
    if (fields.some(isBack)) return true;
    if (fields.some((field) => isOurs(theirs, field))) return false;
    return fields.some(({ keys, made, was }) => isGone(made) || same(at(theirs, keys), was));
  };
  const first = ours.findIndex(isMissing);
  if (first < 0) return theirs;
  const withFields = (row: Row, fields: readonly (readonly [string, unknown])[]): Row =>
    fields.length ? (applied(new Map([[path, row]]), { [path]: { set: rowOf(fields) } }).get(path) as Row) : row;
  let out = theirs;
  const wentIn = new Map<string, Field>();
  for (const one of ours.slice(first)) {
    const more = new Set<string>();
    const set = goingIn(one, out).flatMap((field): [string, unknown][] => {
      const { to, keys, made, was, lacks } = field;
      if (!isGone(made) && !wentIn.has(to) && !same(at(out, keys), was)) return [];
      wentIn.set(to, field);
      if (sameAt(out, keys, made)) return [];
      if (!isShown(field)) more.add(lacks.join(INTO));
      return [[to, made]];
    });
    for (const what of more) one.again.set(what, (one.again.get(what) ?? 0) + 1);
    out = withFields(out, set);
  }
  // Others may have changed it since, or taken out a row that it names.
  const newer = [...wentIn.values()].filter(({ keys, is, over }) => {
    const put = at(out, keys);
    return !over && !isGone(is) && !same(put, is) && !same(put, at(theirs, keys));
  });
  return withFields(
    out,
    newer.map(({ to, is }) => [to, is]),
  );
}

/**
 * What the app shows that's other than it was, of a row that goes to it whole: without what's as it was before one of
 * `ours` that's still on its way, or before one that `came` where another one changes the same, and without what's in
 * something that one of them took out. Whoever wrote that didn't have ours, and it's no news. `is`: the row as it is here.
 */
export function withoutOld(
  set: Row,
  ours: readonly Whole[],
  is: unknown,
  path: string,
  isLoose?: Loose,
  came: readonly Whole[] = [],
): Row {
  // Whether something that it's in fits: a chart say, but not where what's in there goes by itself.
  const isIn = (keys: readonly string[], fits: (around: readonly string[]) => boolean): boolean =>
    keys.some((_, i) => i > 0 && !isLoose?.(path, keys.slice(0, i)) && fits(keys.slice(0, i)));
  const isOld = (to: string, value: unknown): boolean => {
    const keys = to.split(INTO).slice(1);
    const isBefore = ({ was, now }: Whole): boolean => sameAt(was, keys, value) && !sameAt(now, keys, value);
    if (isGone(value) || !isIn(keys, (around) => isGone(at(is, around)))) {
      if (ours.some(isBefore)) return true;
      if (ours.some(({ was, now }) => !sameAt(was, keys, at(now, keys))) && came.some(isBefore)) return true;
    }
    return ours.some(({ was, now }) =>
      isIn(keys, (around) => !isGone(at(was, around)) && isGone(at(now, around)) && isGone(at(is, around))),
    );
  };
  const fields = [...fieldsOf(set, "")];
  const news = fields.filter(([to, value]) => !isOld(to, value));
  return news.length === fields.length ? set : rowOf(news);
}

export class Waiting {
  /** The latest change of ours that something was seen to come from. */
  came = 0;
  #rows = new Map<string, Map<string, readonly Value[]>>();
  // The last of ours in each field where somebody else's value came first: it may go over that yet.
  #under = new Map<string, Value>();
  #free: (path: string) => boolean;
  #follows: Follows;
  #isLoose: Loose;
  /**
   * `free`: a row that the app has itself, where somebody else's value may come while ours are on their way. `follows`:
   * where ours is there, that doesn't say that a change of ours has come. `isLoose`: an object that's there for its fields
   * alone.
   */
  constructor(free: (path: string) => boolean, follows: Follows, isLoose: Loose = () => false) {
    this.#free = free;
    this.#follows = follows;
    this.#isLoose = isLoose;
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
  /** The app got those up to `went`: what it didn't get before this change, it never will. `rows`: what it was made in. */
  add(patch: RowChanges, n: number, went: number, rows: Rows): void {
    const time = Date.now();
    const add = (to: string, value: unknown) => {
      const [path, ...keys] = to.split(INTO);
      const out = at(rows.get(path), keys);
      const had = isFull(out) ? namesIn(out, path, keys, this.#isLoose) : [];
      const more = isGone(value) && this.#isLoose(path, keys) ? { had } : {};
      this.put(to, [...this.of(to).filter((one) => one.n <= went), { n, value, time, ...more }]);
      for (const one of this.#under.keys())
        if (one === to || one.startsWith(to + INTO) || to.startsWith(one + INTO)) this.#under.delete(one);
    };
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
  /** Nothing is any more. */
  clear(): void {
    this.#rows.clear();
    this.#under.clear();
  }
  /** Only these are on their way still. */
  keep(which: (one: Value, path: string) => boolean): void {
    for (const [path, row] of [...this.#rows])
      for (const [at, all] of [...row]) {
        const left = all.filter((one) => which(one, path));
        if (left.length < all.length) this.put(at, left);
      }
  }
  /**
   * Where somebody else's value came while ours was on its way, and ours went over it: with those up to `came`, which the
   * app shows by now (`seen`), it's as ours again. `rows`: what there is here.
   */
  over(came: number, seen: Rows, rows: Rows): RowChanges {
    const sets = new Map<string, [string, unknown][]>();
    for (const [to, { n, value }] of [...this.#under]) {
      if (n > came) continue;
      this.#under.delete(to);
      const [path, ...keys] = to.split(INTO);
      const [there, here] = [seen, rows].map((all) => (all.has(path) ? all.get(path) : GONE));
      const isOut = keys.some((_, i) => !this.#isLoose(path, keys.slice(0, i)) && isGone(at(here, keys.slice(0, i))));
      if (!keys.length || isOut || !same(at(there, keys), value) || same(at(here, keys), value)) continue;
      sets.set(path, [...(sets.get(path) ?? []), [INTO + keys.join(INTO), value]]);
    }
    return Object.fromEntries([...sets].map(([path, fields]) => [path, { set: rowOf(fields) }]));
  }
  /** What the app shows as ours left it isn't on its way, though it may never have shown what was there in between. */
  settle(seen: Rows): void {
    for (const [path, row] of [...this.#rows]) {
      if (this.#free(path)) continue;
      for (const [to, all] of [...row]) {
        const [, ...keys] = to.split(INTO);
        const now = at(seen.has(path) ? seen.get(path) : GONE, keys);
        const { value, had } = all.at(-1)!;
        const isOut = isFull(now) && !!had?.every((name) => isGone(at(now, name.split(INTO))));
        if (value === HERE && !keys.length ? isObj(now) && !isGone(now) : same(now, value) || isOut) this.put(to, []);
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
    if (i < 0 && free && all.length) this.#under.set(at, all.at(-1)!);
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
    // never was one of ours is somebody else's, and so is what wasn't in one that ours took out.
    for (let to = at.lastIndexOf(INTO); to > 0; to = at.lastIndexOf(INTO, to - 1)) {
      const around = this.of(at.slice(0, to));
      if (!around.length) continue;
      const [{ value }, inner] = [around.at(-1)!, at.slice(to + 1) + INTO];
      const isThere = value === HERE || (isObj(value) && !isGone(value));
      const isNew = around.every(({ had }) => had && !had.some((one) => inner.startsWith(one + INTO)));
      if (i >= 0 || !(isThere || isNew)) return false;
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
