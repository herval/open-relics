// A package while it's edited, on the page's side. The editor is in a frame of its own (frame/), and has the package as rows
// by path. What it changes goes in the package's files here, and out to the app at once. What the app shows that isn't
// that, somebody else changed: it goes to the frame. No React and no DOM.

import { mediaType } from "../decode.js";
import type { Files, Rows as AppRows } from "../registry.js";
import { CROSSED, Plain, ROWS, Unreadable } from "./form.js";
import type { Form, Meant, Sent, State } from "./form.js";
import { JsonFile } from "./json.js";
import { Refused } from "./live.js";
import type { Asked, Engine, FromFrame, FromPage, Look } from "./messages.js";
import { applied, changesIn, difference, isGone, isObj, leaving, mergeRows, only, own, same } from "./rows.js";
import type { Row, RowChange, RowChanges, Rows } from "./rows.js";
import { isMore, Waiting, withMissing, withoutOld } from "./waiting.js";
import type { Whole } from "./waiting.js";
import { apart, weaves } from "./weave.js";

/** What an editor has of a package of its type. */
export interface Kind {
  marker: string;
  /** Throws where the marker isn't one that this version of the type has. */
  read(marker: string): unknown;
  /** Of its files: a row of what its JSON says, one of its text, or one it only looks at. Undefined: not one of its own. */
  file(path: string): "json" | "text" | "shown" | undefined;
  /** What's text in the package is all its own, whatever the file. */
  readonly whole?: boolean;
  /** A picture's file is named with its ending. */
  readonly ends?: boolean;
  /** For one that has its marker as text: throws where that says something else than its type may have. */
  check?(marker: string): unknown;
  /** Of the relic's rows, one of its own. */
  row(path: string): boolean;
  /** How they're in its files, where that isn't as they stand. */
  form?(files: Files, app: AppRows | undefined): Form;
}
/** What's in a change, for an app that doesn't keep the package whole: what's other than in the last that it had. */
export interface RelicChange {
  /** The files to write, or to delete where `files` doesn't have one any more. */
  readonly paths: readonly string[];
  /** The rows in it, for an app that keeps them in a database: those of `rows.json`, by path. */
  readonly rows: RowChanges;
}
export interface Of {
  // A promise is done when the app is done with it: the next one waits for that. It may give what's saved now: the files, or
  // `{ files, rows }` where the app has the rows itself.
  change(files: Files, change: RelicChange): unknown;
  open(url: string): void;
  full(on: boolean): void;
  // A file for whoever edits to keep, by its name.
  save(name: string, text: string): void;
  // What a sheet's formulas are calculated with.
  engine(): Promise<Engine>;
  // Where the browser has a file from, by what names it in the package.
  url(ref: string, files: Files): string | undefined;
  // Keeps a picture that's put in, for an app that doesn't have those in the package's files. -> what names it from then on.
  keep?(picture: Blob): Promise<string> | undefined;
  // The same for any file, in an editor that's drawn in the app's page. `attaches`: whether one can be put in at all.
  file?(file: File): Promise<string> | undefined;
  attaches?(): boolean;
  // Who there is, by some words of their name: each as a sheet's cell has them.
  people?(words: string): Promise<unknown> | undefined;
  // Whoever has it is at another place in it now (messages.ts, `at`).
  at?(place: string): void;
  // What's typed in some files and isn't in the package yet: why, by path.
  held?(held: Readonly<Record<string, string>>): void;
  // Whether the editor is on the page still.
  there(): boolean;
  // Its frame answers.
  ready(): void;
  // The editor is in this same page, and may have a file from where the page does.
  here?: boolean;
}

const PICTURE = 10 * 1024 * 1024; // bytes
const PICTURES = 40 * 1024 * 1024;
const COUNT = 400;
const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
};
// What went to the app and hasn't come back is remembered up to here.
const SENT = 200;
const LETTERS = 60e6;
// That an app and an editor may go with nothing changed here. While others change something it goes on after that, slower
// each time.
const ROUNDS = 20;
// How many of ours are remembered, in case somebody who hasn't seen them writes over them.
const LATELY = 100;
// An app that's done with a change shows what came of it, about now. One that couldn't gets it again, later each time.
const SHOWN = 1000; // ms
const AGAIN = 30_000;
// What an app with rows of its own didn't show of ours in this time, it won't.
const LATE = 10_000;
// One that failed may be in it all the same. This many are remembered.
const TRIED = 20;
// What formulas come to goes to the app with the change that made it so, where that's worked out by then.
const VALUES = 250;
// How long an answer may wait for others to be done.
const CALM = 1000;

interface Handed extends State {
  n: number;
  of: State; // what the app showed then
  paths: readonly string[]; // the files that are other ones in it
  letters: number;
  // The app is done with it, and showed something else: from then on it's only this one when all of it comes back.
  over?: boolean;
}
interface Busy {
  patch: RowChanges;
  from: State; // what the app had before it
  seen: State; // and what it showed
  shown?: boolean; // something new since
  came?: boolean; // and all of the patch was in it
  not?: boolean; // or it said what it has, without that
  done?: boolean; // well, or not
  timer?: ReturnType<typeof setTimeout>;
}
const isPromise = (v: unknown): v is PromiseLike<unknown> => typeof (v as PromiseLike<unknown>)?.then === "function";
// Six letters and digits that say what's in a file: another file has others.
function marked(bytes: Uint8Array): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 2654435761);
    b = Math.imul(b ^ byte, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return ((2097151 & b) * 2 ** 32 + (a >>> 0)).toString(36).padStart(6, "0").slice(-6);
}
const mentions = (value: unknown, name: string): boolean =>
  typeof value === "string"
    ? value.includes(name)
    : !!value && typeof value === "object" && Object.values(value).some((inner) => mentions(inner, name));
const sameFiles = (a: Files, b: Files, alike = (path: string) => a[path] === b[path]): boolean => {
  const paths = Object.keys(a);
  return paths.length === Object.keys(b).length && paths.every((path) => path in b && alike(path));
};
const differing = (a: Files, b: Files): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]);
const isNone = (patch: RowChanges): boolean => !Object.keys(patch).length;
const merging = (rows: AppRows, patch: RowChanges): AppRows =>
  Object.fromEntries(mergeRows(new Map(Object.entries(rows)), patch));
const NONE: Rows = new Map();
// Rows with something else in each place that a patch changes something in: what there is now is a change from it, whatever
// it is. Of a new row that's in them already, only its own fields: others may have put more in it.
const ELSE = Symbol();
function unsure(rows: Rows, patch: RowChanges): Rows {
  const within = (value: unknown, had: unknown): unknown => {
    if (!isObj(value) || isGone(value) || (!isObj(had) && !Object.keys(value).length)) return ELSE;
    const inner = Object.entries(value).map(([key, one]) => [key, within(one, isObj(had) ? own(had, key) : undefined)]);
    return Object.fromEntries(inner);
  };
  const other = Object.entries(patch).map(([path, change]): [string, RowChange] => {
    const had = rows.get(path);
    const set = change && ("set" in change ? change.set : isObj(had) && change.put);
    return [path, isObj(set) ? { set: within(set, had ?? {}) as Row } : { put: ELSE }];
  });
  return applied(rows, Object.fromEntries(other));
}

export class Session {
  /** The file that can't be read, or "". */
  broken = "";
  #kind: Kind;
  #of: Of;
  #form: Form;
  // The package as it is now, and what the frame has of it. `#seen`: the same as the app showed it last. `#app`: its rows,
  // when it has them itself.
  #now: State;
  #seen: State;
  #app: AppRows | undefined;
  // What it showed before it said by a promise what it has: it may show that again until it has caught up.
  #before: { files?: Files; app?: AppRows } = {};
  // Files that were read, or written here, with their rows: most of what the app shows is what it was given.
  #known: { of: State; app: AppRows | undefined }[] = [];
  // The last that was read, and not written here.
  #found: State | undefined;
  // Its JSON files as they're written. `made`: there was none.
  #json = new Map<string, { text: string; file: JsonFile; made: boolean }>();
  // What went to the app and hasn't been seen to come back, in its order: whole, and each field's values by themselves.
  #sent: Handed[] = [];
  #follows = (path: string, keys: readonly string[]) => !!this.#form.follows?.(path, keys);
  #waiting = new Waiting(
    (path) => !this.#form.fileOf(path),
    this.#follows,
    (path, keys) => !!this.#form.isLoose?.(path, keys),
  );
  // Of an app that has the rows itself: what it was handed of them and hasn't shown, and those of them where it may not have
  // put together what two changed at once.
  #into: (Sent & { n: number; time: number; more: boolean; failed?: boolean })[] = [];
  #again = new Set<string>();
  // Ours in rows that go to it whole, for a while after it has shown them (`came`): whoever wrote the next may not have had
  // them yet.
  #lately: (Whole & { n: number; came?: number; path: string })[] = [];
  // Which rows it puts one into (form.ts, `meant`): as was seen, and as it's meant to.
  #puts: "the same" | "any" | undefined;
  #should: "the same" | undefined;
  #guess: ReturnType<typeof setTimeout> | undefined; // what it shows is looked at again
  #odd: ReturnType<typeof setTimeout> | undefined; // and whether that's what there is here
  #n = 0; // the changes made here
  #went = 0; // and those that the app got
  #gave = 0; // when it got the last
  #rounds = 0;
  // An app that says when it's done with a change (`#says`) gets them one at a time: what's changed while it's busy with one
  // goes with the next. `#base`: what it has, where that isn't what it shows. `#unsure`: what was in one that failed, which
  // it may have all the same. `#unseen`: rows of its own in one that it has, where it showed something else since, maybe from
  // before that.
  #says = false;
  #busy: Busy | null = null;
  #base: Pick<State, "files" | "out"> | null = null;
  #unsure: { patch: RowChanges; paths: readonly string[] } | null = null;
  #unseen: RowChanges = {};
  #fails = 0;
  #news = false; // others changed something since the last one went out
  #lost = false; // and some words that were changed here too, just then: theirs are there
  #slow: ReturnType<typeof setTimeout> | undefined;
  // Pictures that were put in while it was open: only these leave the files again, once nothing names them. `#fresh`: those
  // that nothing has named so far.
  #added = new Map<string, string>();
  #fresh = new Set<string>();
  #asked = new Map<string, string | undefined>(); // the files that the frame shows, by what names them
  #look: Look = { theme: "light", user: "", edit: true };
  #at = ""; // where it is, or goes once it's open
  #port: MessagePort | null = null;
  #last = 0; // the frame's last change
  // What the frame was told and hasn't heard yet: the rows with that, and the last of its own in them. `#there`: what it has
  // until then, and `#since`: its own in those.
  #told: { rows: Rows; has: number }[] = [];
  #there: Rows = NONE;
  #since: { n: number; patch: RowChanges }[] = [];
  // An answer to what others changed, while more of that comes in.
  #calms: { since: number; timer: ReturnType<typeof setTimeout> } | null = null;
  // What the app was handed last, while what's changed since waits for what comes of it.
  #held: { was: State; timer: ReturnType<typeof setTimeout> } | null = null;

  constructor(kind: Kind, files: Files, app: AppRows | undefined, of: Of) {
    this.#kind = kind;
    this.#of = of;
    this.#form = new Plain(kind, app);
    this.#now = this.#seen = { files, rows: NONE, out: NONE };
    this.#start(files, app);
  }
  get files(): Files {
    return this.#now.files;
  }
  /** The file that says what type it is. */
  get marker(): string {
    return this.#kind.marker;
  }
  /** What the editor has of a file (`Kind`). */
  kindOf(path: string): ReturnType<Kind["file"]> {
    return this.#kind.file(path);
  }
  /** Throws where a file can't say that, for its type. */
  check(path: string, text: string): void {
    if (path === this.#kind.marker) this.#kind.check?.(text);
  }
  /** What the app showed last, or said that it has. */
  get seen(): { files: Files; rows: AppRows | undefined } {
    return { files: this.#seen.files, rows: this.#app };
  }
  #start(files: Files, app: AppRows | undefined): void {
    this.#now = this.#seen = { files, rows: NONE, out: NONE };
    this.#app = app;
    this.#known = [];
    this.#found = undefined;
    this.#json.clear();
    this.#sent = [];
    this.#waiting.clear();
    this.#into = [];
    this.#lately = [];
    this.#again.clear();
    clearTimeout(this.#busy?.timer);
    clearTimeout(this.#held?.timer);
    clearTimeout(this.#guess);
    clearTimeout(this.#odd);
    clearTimeout(this.#calms?.timer);
    this.#wake();
    this.#busy = this.#base = this.#unsure = this.#held = this.#calms = null;
    this.#before = {};
    this.#unseen = {};
    try {
      this.#form = this.#kind.form?.(files, app) ?? new Plain(this.#kind, app);
      this.#now = this.#seen = this.#read(files, app);
      this.broken = "";
    } catch (e) {
      this.broken = e instanceof Unreadable ? e.message : this.#fault(e);
    }
  }
  // One that's odd in a way that nobody thought of is one that can't be read either: thrown on, that would take the app's own
  // page down. -> what can't be read.
  #fault(e: unknown): string {
    globalThis.reportError?.(e);
    return this.#kind.marker;
  }

  /* ---------- the files as rows, and back ---------- */

  #read(files: Files, app: AppRows | undefined): State {
    const mine = (path: string) => !!this.#kind.file(path) || (!app && path === ROWS);
    const like = ({ files: had }: State) =>
      Object.keys(files).every((path) => files[path] === had[path] || !mine(path)) &&
      Object.keys(had).every((path) => Object.hasOwn(files, path) || !mine(path));
    const known = this.#known.find((k) => k.app === app && like(k.of))?.of ?? (app ? undefined : this.#sent.find(like));
    if (known) return { files, rows: known.rows, out: known.out };
    try {
      this.#kind.read(files[this.#kind.marker]);
    } catch {
      throw new Unreadable(this.#kind.marker);
    }
    const of = { files, ...this.#form.read(files, app, [this.#seen, this.#now, ...this.#sent.slice(-8).reverse()]) };
    this.#found = of;
    this.#know(of, app);
    return of;
  }
  #know(of: State, app: AppRows | undefined): void {
    this.#known.unshift({ of, app });
    if (this.#known.length > 12) this.#known.pop();
  }
  // The files of `from` with these rows, and the pictures that they name. `paths`: the rows that are other ones.
  #written(from: State, rows: Rows, paths: readonly string[]): State {
    const files: Record<string, string> = { ...from.files };
    const changed = new Set<string>();
    this.#form.write(rows, from.rows, paths, {
      json: (path) => {
        const text = files[path] ?? "{}";
        let on = this.#json.get(path);
        if (on?.text !== text) {
          const file = this.#form.open?.(path, text, from.rows) ?? new JsonFile(text);
          this.#json.set(path, (on = { text, file, made: !(path in files) }));
        }
        changed.add(path);
        return on.file;
      },
      text(path, text) {
        if (text === undefined) delete files[path];
        else files[path] = text;
      },
    });
    for (const path of changed) {
      const on = this.#json.get(path)!;
      const found = this.#asFound(path, rows, paths);
      files[path] = on.text = found ?? String(on.file);
      if (found !== undefined) this.#json.delete(path);
      else if (on.made && !on.file.keys.length) delete files[path];
    }
    for (const [path, url] of this.#added) {
      const name = path.startsWith("_blob/") ? path.slice(0, path.lastIndexOf(".")) : path;
      const named = (all: Rows) => [...all.values()].some((row) => mentions(row, name));
      if (!named(rows)) {
        delete files[path];
        continue;
      }
      this.#fresh.delete(path);
      // An app may keep what isn't text somewhere else: it shows what names this one, and has it.
      if (!(path in files) && !(named(this.#seen.rows) && this.#of.url("/" + name, from.files))) files[path] = url;
    }
    const of = { files, rows, out: this.#form.out(rows) };
    if (!this.#app) this.#know(of, undefined);
    return of;
  }
  // A file as it was found, where its rows are the same again: once all that was done in it is undone, say. Written from
  // what changed, it may say the same with more in it.
  #asFound(path: string, rows: Rows, paths: readonly string[]): string | undefined {
    const { files, rows: had } = (this.#form.byItself && this.#found) || {};
    if (!files || !had || !Object.hasOwn(files, path)) return undefined;
    const asItWas = (row: string) => this.#form.fileOf(row) !== path || same(had.get(row), rows.get(row));
    return [paths, rows.keys(), had.keys()].every((some) => [...some].every(asItWas)) ? files[path] : undefined;
  }
  // To the app: what there is now. `patch` (of the rows as it has them) and `paths` are what's other in it than in the last
  // that it had.
  #hand(patch: RowChanges, paths: readonly string[]): void {
    this.#wake();
    clearTimeout(this.#calms?.timer);
    this.#calms = null;
    clearTimeout(this.#held?.timer);
    this.#held = null;
    const to = this.#now;
    const from = this.#unsure ? NONE : this.#into.length ? this.#has : (this.#base ?? this.#seen).out;
    const rows = this.#form.handed(patch, to, from);
    // It was undone before it went, say. Or somebody else did the same: what the app shows are our rows then, whatever they
    // were called as it came.
    if (!paths.length && isNone(rows)) {
      const isSame = !this.#app && !differing(this.#seen.files, to.files).length;
      if (isSame) this.#seen = { ...this.#seen, rows: to.rows, out: to.out };
      return this.#waiting.keep(({ n }) => n <= this.#went);
    }
    this.#news = false;
    this.#unseen = {};
    this.#again.clear();
    this.#went = this.#n;
    this.#gave = Date.now();
    const letters = paths.reduce((sum, path) => sum + (to.files[path]?.length ?? 0), 0);
    const one: Handed = { n: this.#n, of: this.#seen, ...to, paths, letters };
    const had = { from: this.#sent.at(-1) ?? this.#seen, seen: this.#seen };
    this.#sent.push(one);
    if (this.#form.meant && !isNone(rows)) {
      const more = isMore(patch, this.#follows);
      const last = { n: this.#n, rows, to: to.rows, time: this.#gave, of: this.#seen, more };
      this.#into = [...this.#into.slice(-TRIED), last];
    }
    let all = this.#sent.reduce((sum, one) => sum + one.letters, 0);
    while (this.#sent.length > SENT || (all > LETTERS && this.#sent.length > 1)) all -= this.#sent.shift()!.letters;
    const busy: Busy = (this.#busy = { patch, ...had });
    let saved: unknown;
    try {
      saved = this.#of.change(to.files, { paths, rows });
    } catch (e) {
      saved = Promise.reject(e);
    }
    this.#says = isPromise(saved);
    if (!isPromise(saved)) {
      this.#busy = null;
      this.#puts = "any";
      return;
    }
    const done = (well: boolean, now?: unknown) => {
      if (this.#busy !== busy) return;
      this.#fails = well ? 0 : this.#fails + 1;
      this.#unsure = well ? null : { patch, paths };
      const last = this.#into.at(-1);
      if (!well && last?.n === one.n) last.failed = true;
      const says = this.#said(well ? now : undefined);
      // One that says what's saved is meant to, and one that failed may have what others put on top of it.
      if (!well || says?.rows) this.#should = "the same";
      const had = this.#base?.out ?? this.#seen.out;
      const both = () => ({
        files: this.#seen.files,
        out: applied(applied(had, rows), this.#inFiles(had, this.#seen.out)),
      });
      if (says) {
        const [{ files = this.#seen.files, app = this.#app }, { shown }] = [this.#before, busy];
        this.#before = {};
        this.given(says.files ?? this.#seen.files, says.rows ?? this.#app, "saved");
        if (this.#busy !== busy) return;
        this.#before = { ...(says.files && { files }), ...(says.rows && { app }) };
        // Ours are in that, or never will be. What looks like one of them later on is what somebody took back.
        this.#sent = [];
        if (says.rows) this.#into = [];
        // Rows that it has itself aren't in its files.
        busy.shown = shown || !this.#app || !!says.rows;
        if (!busy.shown) this.#base = both();
        // Somebody else was first.
        busy.not = !!says.rows && !busy.came;
        if (busy.not) this.#puts = "the same";
      }
      busy.done = well;
      // It has shown that one already, or is about to show what came of it.
      if (well && (busy.came || busy.not || (says && !this.#app))) return this.#rest();
      const next = () => {
        // It keeps them, then, and shows no more than it did.
        if (well && (!busy.shown || (says && !this.#of.there()))) this.#base = says ? both() : to;
        this.#rest();
      };
      busy.timer = setTimeout(next, well ? SHOWN : Math.min(AGAIN, SHOWN * 2 ** this.#fails));
    };
    saved.then(
      (now) => done(true, now),
      (e: unknown) => {
        if (!Refused.is(e)) {
          globalThis.reportError?.(e);
          done(false);
        } else if (this.#busy === busy) this.#refused(one, rows, busy, e.message);
      },
    );
  }
  // The app won't have this one. It's as if it had it, and somebody took it back at once: what was changed here since goes on
  // top of what's there without it, and out.
  #refused(one: Handed, given: RowChanges, { from, seen }: Busy, why: string): void {
    const has = this.#seen === seen ? from : this.#seen;
    const app = this.#app && this.#into.slice(0, -1).reduce((rows, { rows: ours }) => merging(rows, ours), this.#app);
    const change = changesIn(from.rows, one.rows);
    this.#seen = this.#written(has, applied(has.rows, change), Object.keys(change));
    this.#app = app && merging(app, given);
    this.#busy = this.#base = this.#unsure = null;
    [this.#before, this.#unseen, this.#sent, this.#into, this.#fails] = [{}, {}, [], [], 0];
    this.#waiting.keep(({ n }) => n > one.n);
    this.#lately = this.#lately.filter(({ n, came }) => n > one.n || came !== undefined);
    this.given(has.files, app, "saved");
    this.#say({ say: why });
  }
  // What the app says it has now.
  #said(now: unknown): { files?: Files; rows?: AppRows } | null {
    if (!isObj(now)) return null;
    const isFiles = (v: unknown): v is Files => isObj(v) && typeof own(v, this.#kind.marker) === "string";
    if (isFiles(now)) return { files: now };
    const { files, rows } = now;
    const says = { ...(isFiles(files) && { files }), ...(this.#app && isObj(rows) && { rows }) };
    return Object.keys(says).length ? says : null;
  }
  // The app is done with the last: here's what it doesn't have.
  #rest(waited = false): void {
    const busy = this.#busy;
    clearTimeout(busy?.timer);
    this.#busy = null;
    const [had, not] = [this.#base ?? this.#seen, this.#unsure];
    if (busy?.done && !busy.came && !busy.not && !this.#base)
      this.#unseen = only(busy.patch, (path) => !this.#form.fileOf(path));
    // With nobody there any more it doesn't try again: that one had all there is.
    if (not && this.#sent.at(-1)?.rows === this.#now.rows && !(this.#port && this.#of.there())) return;
    if (busy?.done && busy.shown) for (const one of this.#sent) one.over = true;
    else if (this.#sent.every((one) => one.over)) this.#waiting.settle(this.#seen.rows);
    const patch = changesIn(unsure(had.out, not?.patch ?? this.#unseen), this.#now.out);
    const paths = [...new Set([...differing(had.files, this.#now.files), ...(not?.paths ?? [])])];
    if ((!paths.length && isNone(patch)) || this.#held) return;
    if (not || this.#may(waited)) this.#hand(patch, paths);
  }
  // Whether the app gets another one with nothing changed here since the last.
  #may(waited: boolean): boolean {
    if (waited || ++this.#rounds <= ROUNDS) return true;
    const next = () => {
      this.#slow = undefined;
      if (this.#calms && this.#held) this.#answer();
      else this.#release();
      if (this.#busy || !this.#port) return;
      if (this.#says) this.#rest(true);
      else this.#both(true);
    };
    if (this.#news) this.#slow ??= setTimeout(next, Math.min(AGAIN, SHOWN * 2 ** (this.#rounds - ROUNDS)));
    return false;
  }
  #wake(): void {
    clearTimeout(this.#slow);
    this.#slow = undefined;
  }

  /* ---------- the frame ---------- */

  // The frame's end is `port`'s other one, which goes with the first message. -> that.
  open(port: MessagePort, look: Look): FromPage {
    this.close();
    this.#port = port;
    this.#look = look;
    this.#last = 0;
    this.#told = [];
    this.#since = [];
    port.onmessage = (e: MessageEvent) => this.#hear(e.data as FromFrame, port);
    return { rows: [...this.#now.rows], look, ...(this.#at ? { at: this.#at } : {}) };
  }
  /** To a place in it, once it's open if it isn't yet. */
  go(at: string): void {
    if (at === this.#at) return;
    this.#at = at;
    this.#say({ go: at });
  }
  look(look: Look): void {
    if (same(look, this.#look)) return;
    this.#look = look;
    this.#say({ look });
  }
  close(): void {
    this.#release();
    this.#answer();
    clearTimeout(this.#odd);
    this.#port?.close();
    this.#port = null;
  }
  #say(m: FromPage, port = this.#port): void {
    if (port === this.#port) port?.postMessage(m);
  }
  // What makes `rows` of the ones that the frame has once it has heard all so far, `from`.
  #tell(from: Rows, rows: Rows, m: FromPage): void {
    if (!this.#port) return;
    if (!this.#told.length) this.#there = from;
    this.#told.push({ rows, has: this.#last });
    this.#say(m);
  }
  #heard(): void {
    const next = this.#told.shift();
    if (!next) return;
    this.#since = this.#told.length ? this.#since.filter(({ n }) => n > next.has) : [];
    this.#there = this.#since.reduce((rows, { patch }) => applied(rows, patch), next.rows);
  }
  #hear(m: FromFrame, port: MessagePort): void {
    if ("patch" in m) {
      this.#last = m.n;
      this.#say({ has: m.n });
      this.#take(m.patch, m.first);
      if (!m.more) this.#release();
    } else if ("heard" in m) this.#heard();
    else if ("ready" in m) this.#of.ready();
    else if ("ask" in m) {
      this.#answerTo(m.op, m.value).then(
        (value) => this.#say({ answer: m.ask, value }, port),
        (e: Error) => this.#say({ answer: m.ask, error: e.message }, port),
      );
    } else if ("open" in m) {
      if (/^(https?:\/\/|mailto:)/i.test(m.open)) this.#of.open(m.open);
    } else if ("save" in m) this.#of.save(String(m.save), String(m.text));
    else if ("full" in m) this.#of.full(m.full === true);
    else if ("at" in m) {
      this.#at = String(m.at);
      this.#of.at?.(this.#at);
    }
  }
  async #answerTo(op: Asked, value: unknown): Promise<unknown> {
    if (op === "picture") return this.#picture(value);
    if (op === "engine") return this.#of.engine();
    if (op === "people") return (await this.#of.people?.(String(value))) ?? [];
    return this.#file(String(value));
  }
  // Changed in the frame. `first`: what goes before that, and isn't there by itself.
  #take(patch: RowChanges, first: RowChanges = {}): void {
    if (this.broken) return;
    const was = this.#now;
    this.#lost = false;
    const mine = (all: RowChanges) => only(all, (path) => this.#form.takes(path));
    const start = isNone(first) ? was.rows : applied(was.rows, mine(first));
    // As the frame has it once it has heard all so far, and with what others put into something that it takes out.
    const there = this.#told.length ? this.#there : start;
    const comes = applied(start, mine(patch));
    const fit = leaving(patch, (path) => there.get(path), start, this.#form.isLoose);
    let now: Rows = fit === patch ? comes : applied(start, mine(fit));
    const [had, before] = [[start], [start]];
    // It was made without what's on its way there.
    if (this.#told.length) {
      this.#since.push({ n: this.#last, patch });
      before.push(there);
      had.push((this.#there = applied(there, patch)));
      for (const path of Object.keys(mine(patch))) {
        const row = this.#bothIn(path, there.get(path), this.#there.get(path), start.get(path));
        if (row) now = new Map(now).set(path, row);
      }
    }
    const right = this.#form.mend?.(now, had, before, this.#crosses) ?? now;
    const rows = this.#form.worked?.(right, this.#seen.rows) ?? right;
    const change = changesIn(was.rows, rows);
    // The frame hears of what it takes to put it right.
    const put = rows === comes ? {} : changesIn(comes, rows);
    if (!isNone(put)) this.#tell(comes, rows, { patch: put, has: this.#last, ...(this.#lost ? { lost: true } : {}) });
    if (isNone(change)) return;
    this.#form.took?.(change, patch);
    this.#rounds = 0;
    this.#now = this.#written(was, rows, Object.keys(change));
    this.#waiting.add(change, ++this.#n, this.#went, was.rows);
    for (const path of Object.keys(change)) {
      const [before, after] = [was.rows.get(path), rows.get(path)];
      if (!this.#form.lump?.(path) || this.#form.fileOf(path) || !isObj(before) || !isObj(after)) continue;
      this.#lately = [
        ...this.#lately.slice(1 - LATELY),
        { n: this.#n, again: new Map(), path, was: before, now: after },
      ];
    }
    this.#held ??= { was, timer: setTimeout(() => this.#release(), VALUES) };
  }
  // What's waited goes to the app: with an answer that waits too, where there's one. That may have the columns that what's
  // said of formulas is said by.
  #release(): void {
    if (!this.#held || this.#calms) return;
    const { was, timer } = this.#held;
    clearTimeout(timer);
    this.#held = null;
    if (this.#busy) return;
    if (this.#says) return this.#rest();
    this.#hand({ ...changesIn(was.out, this.#now.out), ...this.#onceMore }, differing(was.files, this.#now.files));
  }
  async #picture(file: unknown): Promise<string> {
    if (!(file instanceof Blob)) throw new Error("That isn't a picture.");
    const ending = Object.hasOwn(TYPES, file.type) && TYPES[file.type];
    if (!ending) throw new Error("Only a PNG, a JPEG, a GIF, a WebP, an AVIF or an SVG can go in here.");
    const kept = this.#of.keep?.(file);
    if (kept) return kept;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
    const path = await this.#add(file, () => `_blob/${id}.${ending}`, file.type);
    return this.#kind.ends ? path : `/_blob/${id}`;
  }
  get attaches(): boolean {
    return this.#of.attaches?.() ?? true;
  }
  /** What's typed in some files and waits: what's wrong in each, by path. */
  holds(held: Readonly<Record<string, string>>): void {
    this.#of.held?.(held);
  }
  /**
   * A file to put in the package, by its own name: it's there once something names it. -> its path. What's in it is part of
   * its name, as two people may each put in an "image.png" before they have the other's.
   */
  attach(file: Blob & { readonly name?: string }): Promise<string> {
    const kept = this.#of.file?.(file as File);
    if (kept) return kept;
    const said = (file.name ?? "").normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[^A-Za-z0-9._-]+/g, "-");
    const safe = said.replace(/^[-.]+|[-.]+$/g, "") || "file";
    const dot = safe.lastIndexOf(".");
    const ending = dot > 0 ? safe.slice(dot) : Object.hasOwn(TYPES, file.type) ? `.${TYPES[file.type]}` : "";
    const name = (dot > 0 ? safe.slice(0, dot) : safe).slice(0, 80).replace(/-+$/, "");
    // An app may have a drawing as text.
    const type = this.#kind.file(`files/a${ending}`) === "text" ? undefined : mediaType(`a${ending}`);
    return this.#add(file, (bytes) => `files/${name}-${marked(bytes)}${ending}`, type);
  }
  // `type`: none for one that's text.
  async #add(file: Blob, pathOf: (bytes: Uint8Array) => string, type?: string): Promise<string> {
    if (file.size > PICTURE) throw new Error("A file can have up to 10 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const at = pathOf(bytes);
    // The same once more: it's there, or was. Whether the app has it isn't asked, as one may have an address for any path.
    if (this.#added.has(at) || at in this.files) return at;
    const mine = (path: string) => /^(?:_blob|files)\//.test(path);
    const others = Object.entries(this.files).flatMap(([path, url]) => (mine(path) ? [url] : []));
    others.push(...Array.from(this.#fresh, (path) => this.#added.get(path)!));
    if (others.length >= COUNT) throw new Error(`There are ${COUNT} files here, the most there can be.`);
    if (others.reduce((sum, url) => sum + url.length * 0.75, bytes.length) > PICTURES)
      throw new Error("That's more than the 40 MB that all files here can have.");
    let said = "";
    if (type) {
      for (let i = 0; i < bytes.length; i += 8192) said += String.fromCharCode(...bytes.subarray(i, i + 8192));
      said = `data:${type};base64,${btoa(said)}`;
    } else
      try {
        said = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
        if (said.includes("\0")) throw new Error();
      } catch {
        throw new Error("A file of that kind can't go in here.");
      }
    this.#added.set(at, said);
    this.#fresh.add(at);
    return at;
  }
  async #file(ref: string): Promise<string | Blob | null> {
    const url = this.#url(ref, this.files);
    this.#asked.set(ref, url);
    if (!url || this.#of.here || /^data:/i.test(url)) return url ?? null;
    // Only this page can open one that's its own.
    const got = await fetch(url);
    return got.ok ? got.blob() : null;
  }
  #url(ref: string, files: Files): string | undefined {
    return this.#of.url(ref, { ...Object.fromEntries(this.#added), ...files });
  }

  /* ---------- the app ---------- */

  // It shows these files now: the ones it was handed, maybe a while ago, or some that others changed something in. `how`:
  // "saved" where it says that they're the newest there are, "anew" to look at the same again, and "new" from an app that
  // only says what's new, so one that looks as it did before our last was saved isn't from before that.
  given(files: Files, app: AppRows | undefined, how?: "saved" | "anew" | "new"): void {
    try {
      this.#given(files, app, how);
    } catch (e) {
      this.#fault(e);
      this.#anew(files, app);
    }
  }
  #given(files: Files, app: AppRows | undefined, how?: "saved" | "anew" | "new"): void {
    const anew = how === "anew";
    if (how === "new") this.#before = {};
    const before = this.#before;
    if (before.files && sameFiles(files, before.files)) files = this.#seen.files;
    else delete before.files;
    if (before.app && same(app, before.app)) app = this.#app;
    else delete before.app;
    if (files === this.#seen.files && app === this.#app && !anew) return;
    if (this.broken || !this.#form.fits(files, app)) return this.#anew(files, app);
    if (!this.#sent.length && app === this.#app && sameFiles(files, this.#seen.files)) {
      this.#seen = { ...this.#seen, files };
      return;
    }
    const late = Date.now() - LATE;
    const isOf = (one: { of: State }) => isNone(changesIn(one.of.out, this.#seen.out));
    // What formulas come to with something else in it isn't ours: somebody else's editor came to the same.
    const mayBe = (one: { of: State; more: boolean }) => this.#puts === "any" || one.more || isOf(one);
    this.#into = this.#into.filter((one) => (this.#busy || one.time > late) && mayBe(one));
    let seen: State;
    let meant: Meant | undefined;
    try {
      seen = this.#read(files, app);
      if (app && (app !== this.#app || anew))
        meant = this.#form.meant?.(
          seen,
          this.#seen,
          anew ? [] : this.#into,
          this.#now.rows,
          this.#puts ?? this.#should,
        );
      if (meant) {
        seen = meant.seen;
        clearTimeout(this.#guess);
        const again = () => this.#port && this.given(this.#seen.files, this.#app, "anew");
        if (meant.until) this.#guess = setTimeout(again, Math.max(0, meant.until - Date.now()));
      }
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      return this.#anew(files, app);
    }
    const was = this.#now;
    // Ours that are in it now. It may have put them into others than they were made of: whatever isn't ours is as it was
    // before that.
    const arrived = meant?.n ? this.#into.splice(0, meant.n) : [];
    const came = arrived.at(-1)?.n ?? -1;
    const all = came >= 0 && !this.#into.length;
    if (this.#puts === "the same")
      this.#into = []; // made of what was there before this
    else if (arrived.some((one) => !one.failed && !isOf(one))) this.#puts = "any";
    const { had, without: shows } = meant ?? { had: this.#seen.rows, without: seen.rows };
    const without = this.#puts === "any" ? this.#withLately(shows, seen.rows, came) : shows;
    const shown = changesIn(had, without);
    // The newest aren't one of ours from before the last, though they may look the same: somebody took something back.
    const back = this.#back(files, seen.rows, shown, how === "saved" ? this.#sent.length - 1 : 0);
    const waiting = this.#waiting;
    const mixed = waiting.some;
    this.#lost = false;
    if (app)
      waiting.keep(({ n, time }, path) => !!this.#form.fileOf(path) || (n > came && (n > this.#went || time > late)));
    waiting.came = 0;
    const others = only(shown, (path) => !back.files.has(this.#form.fileOf(path)));
    const ours = meant || back.last >= 0 ? [] : this.#sent.filter((one) => !one.over).slice(-8);
    const of = ours.length ? (this.#form.madeOf?.(seen, this.#seen, ours) ?? had) : had;
    const fit = this.#form.fit?.(others, of, without, was.rows) ?? others;
    const less = leaving(fit, (path) => had.get(path), was.rows, this.#form.isLoose);
    const newer = this.#puts === "any" ? this.#withoutOld(less, was.rows) : less;
    const theirs = { ...waiting.theirs(newer, was.rows, (path, text) => this.#text(path, text)) };
    for (const path of Object.keys(newer)) {
      const [mine, row] = [was.rows.get(path), this.#row(path, without.get(path))];
      if (row && isObj(mine)) theirs[path] = { set: difference(mine, row) };
    }
    // Only now: what else it shows may be from an older one of ours.
    const heard = waiting.came ? this.#sent.findIndex((one) => one.n >= waiting.came) : -1;
    this.#arrived(Math.max(back.last, heard));
    [this.#seen, this.#app] = [seen, app];
    const news = isNone(theirs) ? was.rows : applied(was.rows, theirs);
    // Where nobody tells ours from theirs, that has them already.
    const over = waiting.over(this.#form.meant ? came : Infinity, seen.rows, news);
    const both = isNone(over) ? news : applied(news, over);
    const crossed = this.#crosses;
    const right = this.#form.mend?.(both, [was.rows, without], undefined, crossed) ?? both;
    const rows = this.#form.worked?.(right, without) ?? right;
    const change = changesIn(was.rows, rows);
    const mine = Object.keys(changesIn(seen.rows, rows));
    if (!isNone(change)) {
      this.#news = true;
      const both = mixed || mine.length || crossed ? { both: this.#went } : {};
      const off = mine.length ? { off: changesIn(rows, seen.rows) } : {};
      const lost = this.#lost ? { lost: true } : {};
      this.#tell(was.rows, rows, { patch: change, has: this.#last, ...both, ...off, ...lost });
    }
    // What it takes to have both goes to the app as one of ours.
    const put = changesIn(both, right);
    if (!isNone(put)) waiting.add(put, ++this.#n, this.#went, both);
    for (const path of [...Object.keys(put), ...Object.keys(theirs).filter((path) => this.#form.lump?.(path))])
      if (!this.#form.fileOf(path)) this.#again.add(path);
    if (!back.same || !isNone(put)) {
      const refs = this.#others(files);
      if (refs.length) this.#say({ files: refs });
      // What one says there may be another formula than it was meant to be.
      const asIs = !mine.length && !this.#added.size && !(meant && this.#puts === "any");
      this.#now = asIs ? seen : this.#written(seen, rows, mine);
    } else if (rows !== was.rows) this.#now = { files: was.files, rows, out: this.#form.out(rows) };
    if (came >= 0)
      for (const path of Object.keys(changesIn(this.#has, this.#now.out)))
        if (!this.#form.fileOf(path)) this.#again.add(path);
    // What waits for its values goes with theirs, once it does.
    if (this.#held) this.#held.was = seen;
    if (this.#says) {
      this.#base = null;
      if (this.#busy) {
        this.#busy.shown = true;
        this.#busy.came ||= all || isNone(changesIn(seen.out, applied(seen.out, this.#busy.patch)));
      }
      if (!this.#busy || this.#busy.done) this.#rest();
      return;
    }
    if (!this.#held) this.#both();
    clearTimeout(this.#odd);
    if (this.#puts === "any" && !isNone(changesIn(seen.out, this.#now.out)))
      this.#odd = setTimeout(() => this.#agree(), CROSSED);
  }
  // Where the app puts one into others than it was made of, whoever made what it shows may not have had our last.
  get #crosses(): boolean {
    return this.#puts === "any" && Date.now() - this.#gave < CROSSED;
  }
  // It's quiet, and it's other than what the app has all the same.
  #agree(): void {
    const [was, { files, rows, out }] = [this.#now, this.#seen];
    if (this.#held || this.#calms || this.#slow || this.#busy || !this.#port || this.broken) return;
    const [other, paths] = [changesIn(out, was.out), differing(files, was.files)];
    if (isNone(other)) return;
    // Ours may be on its way yet. Where it doesn't show for so long, somebody who hadn't seen it wrote over it, and the app
    // went on to that at once: it goes there again.
    if (this.#waiting.some || this.#into.length || paths.length) {
      const wait = this.#gave + LATE - Date.now();
      if (wait > 0) return void (this.#odd = setTimeout(() => this.#agree(), wait));
      if (!this.#may(false)) return;
      this.#sent = [];
      this.#into = [];
      return this.#hand(other, paths);
    }
    // Or else that's what there is, for everybody.
    this.#again.clear();
    this.#now = { files: was.files, rows, out };
    this.#tell(was.rows, rows, { patch: changesIn(was.rows, rows), has: this.#last });
  }
  // What others made of what the app shows (`seen`), with those of ours in it that it showed already and that somebody wrote
  // over who hadn't seen them. Not over and over: they may have wanted that.
  #withLately(shows: Rows, seen: Rows, came: number): Rows {
    const now = Date.now();
    const ours = this.#lately.filter((one) => one.came! > now - CROSSED);
    this.#lately = this.#lately.flatMap((one) => {
      if (one.came === undefined) return [one.n <= came ? { ...one, came: now } : one];
      return ours.includes(one) ? [one] : [];
    });
    const rows = new Map(shows);
    for (const path of new Set(ours.map((one) => one.path))) {
      const [theirs, mine] = [rows.get(path), ours.filter((one) => one.path === path)];
      if (!isObj(theirs)) continue;
      const since = this.#lately.filter((one) => one.path === path && one.n > mine.at(-1)!.n);
      const here = this.#now.rows.get(path);
      const both = withMissing(theirs, mine, path, this.#form.isLoose, since, seen.get(path), here);
      if (both === theirs) continue;
      rows.set(path, both);
      this.#again.add(path);
    }
    return ours.length ? rows : shows;
  }
  // What's other in it, in rows that go to the app whole: not what's as it was before one of ours that it hasn't shown yet.
  #withoutOld(shown: RowChanges, rows: Rows): RowChanges {
    const out: Record<string, RowChange> = { ...shown };
    const since = Date.now() - CROSSED;
    for (const path of new Set(this.#lately.map((one) => one.path))) {
      const change = shown[path];
      if (!change || !("set" in change)) continue;
      const mine = this.#lately.filter((one) => one.path === path);
      const ours = mine.filter((one) => one.came === undefined);
      const came = mine.filter((one) => one.came! > since);
      out[path] = { set: withoutOld(change.set, ours, rows.get(path), path, this.#form.isLoose, came) };
    }
    return out;
  }
  // Those of ours that are on their way were made without theirs, and would take that out: here's both. Rows that the app has
  // itself come by themselves, but for those where that isn't enough.
  #both(waited = false, calm = waited): void {
    const last = this.#sent.at(-1) ?? this.#seen;
    const since = differing(last.files, this.files);
    const again = this.#onceMore;
    if (!since.length && isNone(again)) return;
    if (!since.length && !calm) return this.#calm();
    if (!this.#may(waited)) return;
    const paths = since.length ? new Set([...differing(this.#seen.files, this.files), ...since]) : [];
    this.#hand({ ...this.#inFiles(last.out, this.#now.out), ...again }, [...paths]);
  }
  // More of what was on its way there may come right after one, and an answer to each would go round and round.
  #calm(): void {
    const since = this.#calms?.since ?? Date.now();
    if (Date.now() - since > CALM) return;
    clearTimeout(this.#calms?.timer);
    this.#calms = { since, timer: setTimeout(() => this.#answer(), VALUES) };
  }
  #answer(): void {
    if (!this.#calms) return;
    clearTimeout(this.#calms.timer);
    this.#calms = null;
    if (this.#held) this.#release();
    else this.#both(false, true);
  }
  // What's in the rows that go to it once more.
  get #onceMore(): RowChanges {
    return this.#again.size ? only(changesIn(this.#has, this.#now.out), (path) => this.#again.has(path)) : {};
  }
  // The rows as the app has them once all of ours are in.
  get #has(): Rows {
    return this.#into.reduce((rows, one) => mergeRows(rows, one.rows), this.#seen.out);
  }
  // What's other in the rows that the files say.
  #inFiles(was: Rows, now: Rows): RowChanges {
    return only(changesIn(was, now), (path) => !!this.#form.fileOf(path));
  }
  // Which files the app shows as one of ours has them, however late: nothing in these is anybody else's. `from`: the first
  // that it may be. `last`: the latest of ours that has one. `same`: it shows that one, and all of it as it was written.
  #back(
    files: Files,
    rows: Rows,
    shown: RowChanges,
    from: number,
  ): { same: boolean; files: Set<string | undefined>; last: number } {
    const own = differing(this.#seen.files, files).filter((path) => this.#form.holds(path));
    const find = (is: (one: Handed) => boolean) => this.#sent.findIndex((one, i) => i >= from && is(one));
    let whole = files === this.#seen.files ? -1 : find((one) => one.files === files);
    // Files that are as they were say nothing.
    if (whole < 0 && !own.length) return { same: false, files: new Set(), last: -1 };
    const says = (one: Handed, path: string) => one.files[path] === files[path] || this.#saysSo(one, path, rows, shown);
    if (whole < 0) whole = find((one) => sameFiles(one.files, files, (path) => says(one, path)));
    // One that went again as it was has come with it: the same files later on are somebody else's.
    while (
      whole >= 0 &&
      whole + 1 < this.#sent.length &&
      sameFiles(this.#sent[whole].files, this.#sent[whole + 1].files)
    )
      whole++;
    if (whole >= 0) return { same: sameFiles(this.#sent[whole].files, files), files: new Set(own), last: whole };
    // An app that says when it's done with one doesn't show it in parts.
    if (this.#says) return { same: false, files: new Set(), last: -1 };
    // Where only some are as one has them, that has come if they're what's other in it: a file may also be as it was before.
    const first = own.flatMap((path) => {
      const i = find((one) => says(one, path));
      return i < 0 ? [] : [{ path, i }];
    });
    const last = Math.max(-1, ...first.flatMap(({ path, i }) => (this.#sent[i].paths.includes(path) ? [i] : [])));
    return { same: false, files: new Set(first.flatMap(({ path, i }) => (i <= last ? [path] : []))), last };
  }
  // An app may write JSON its own way: whether one of ours has the same in that file.
  #saysSo(one: Handed, path: string, rows: Rows, shown: RowChanges): boolean {
    if (rows.has(path)) return this.#kind.file(path) === "json" && same(one.rows.get(path), rows.get(path));
    if (!this.#form.holds(path)) return false;
    const its = (row: string) => this.#form.fileOf(row) === path;
    if (!Object.keys(shown).every((row) => !its(row) || same(one.rows.get(row), rows.get(row)))) return false;
    return !Object.keys(changesIn(one.rows, rows)).some(its);
  }
  // The app has come to this one of ours. What's in it isn't on its way any more, nor what's in those before.
  #arrived(i: number): void {
    if (i < 0) return;
    const [{ n }] = this.#sent.splice(0, i + 1).slice(-1);
    this.#waiting.keep((one, path) => one.n > n || !this.#form.fileOf(path));
  }
  #anew(files: Files, app: AppRows | undefined): void {
    this.#release();
    const had = this.#now.rows;
    this.#start(files, app);
    if (!this.broken) this.#tell(had, this.#now.rows, { rows: [...this.#now.rows], look: this.#look });
  }
  // Those that the frame shows and has no row of, a picture or a font, that are other ones now: by what names them.
  #others(files: Files): string[] {
    const other = (path: string) => path !== ROWS && !this.#kind.file(path) && !this.#added.has(path);
    if (!differing(this.files, files).some(other)) return [];
    return [...this.#asked].flatMap(([ref, had]) => (this.#url(ref, files) === had ? [] : [ref]));
  }

  #bothIn(path: string, was: unknown, one: unknown, other: unknown): Row | undefined {
    const lost = () => void (this.#lost = true);
    return isObj(was) && isObj(one) && isObj(other) ? this.#form.both?.(path, was, one, other, lost) : undefined;
  }
  // A row with lists or texts in it that the app shows. -> what it is now, with what both did.
  #row(path: string, theirs: unknown): Row | undefined {
    if (!this.#form.both || !isObj(theirs)) return undefined;
    // They changed one that they were shown, as with a text.
    const sent = this.#sent.flatMap(({ rows, over }) => (over ? [] : [rows.get(path)]));
    const bases = [...new Set([this.#seen.rows.get(path), ...sent])].filter(isObj).reverse();
    const say = (row: Row) => JSON.stringify(row, null, 1);
    const far = (row: Row) => (same(row, theirs) ? 0 : apart(say(row), say(theirs)));
    const [was] = bases.map((row): [Row, number] => [row, far(row)]).sort(([, a], [, b]) => a - b)[0] ?? [];
    return this.#bothIn(path, was, this.#now.rows.get(path), theirs);
  }
  // A file's text that the app shows. -> what it is now, or undefined where ours stays.
  #text(path: string, theirs: string): string | undefined {
    const mine = this.#now.rows.get(path);
    const waiting = this.#waiting.of(path);
    if (waiting.some(({ value }) => value === theirs)) return this.#waiting.heard(path, theirs) ? theirs : undefined;
    // They changed one that they were shown: what the app had, or as much of ours as went to it since. That's the one that's
    // most like theirs, but not where nothing of ours is in theirs: the app never took that one, and others changed what it
    // was made of. Something that ours only moved is hardly any of that, but theirs is nearer to ours then.
    const weave = weaves(path);
    const isIn = (of: string, ours: string, far: number) =>
      of === ours || far < apart(of, theirs) || apart(theirs, weave(of, ours, theirs)) < apart(of, ours);
    const had = this.#seen.rows.get(path);
    const bases = [
      { n: 0, value: had, of: undefined },
      ...this.#sent.flatMap(({ n, rows, over, of }) =>
        over ? [] : [{ n, value: rows.get(path), of: of.rows.get(path) }],
      ),
      ...waiting.filter(({ n }) => n <= this.#went).map(({ n, value }) => ({ n, value, of: had })),
    ].flatMap(({ n, value, of }) => {
      if (typeof value !== "string") return [];
      const far = apart(value, theirs);
      return typeof of !== "string" || isIn(of, value, far) ? [{ n, text: value, far }] : [];
    });
    if (!bases.length) return theirs;
    // One that's gone here stays gone.
    if (typeof mine !== "string") return undefined;
    const base = bases.reduce((best, one) => (one.far <= best.far ? one : best));
    // The rest of ours is on its way, and has theirs in it from now on.
    const both = (value: unknown) => (typeof value === "string" ? weave(base.text, value, theirs) : value);
    const left = waiting.filter(({ n }) => n > base.n).map((one) => ({ ...one, value: both(one.value) }));
    this.#waiting.put(path, left);
    return weave(base.text, mine, theirs, () => (this.#lost = true));
  }
}
