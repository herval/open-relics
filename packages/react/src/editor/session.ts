// A package while it's edited, on the page's side. The editor is in a frame of its own (frame/), and has the package as rows
// by path. What it changes goes in the package's files here, and out to the app at once. What the app shows that isn't
// that, somebody else changed: it goes to the frame. No React and no DOM.

import type { Files, Rows } from "../registry.js";
import { JsonFile } from "./json.js";
import type { FromFrame, FromPage, Look } from "./messages.js";
import { applied, changesIn, isGone, isObj, own, same } from "./rows.js";
import type { Row, RowChange, RowChanges } from "./rows.js";
import { Waiting } from "./waiting.js";
import { apart, woven } from "./weave.js";

/** What an editor has of a package of its type. */
export interface Kind {
  marker: string;
  /** Throws where the marker isn't one that this version of the type has. */
  read(marker: string): unknown;
  /** Of its files: a row of what its JSON says, one of its text, or one it only looks at. Undefined: not one of its own. */
  file(path: string): "json" | "text" | "shown" | undefined;
  /** Of the relic's rows, one of its own. */
  row(path: string): boolean;
}
/** What's in a change, for an app that doesn't keep the package whole: what's other than in the last that it had. */
export interface RelicChange {
  /** The files to write, or to delete where `files` doesn't have one any more. */
  readonly paths: readonly string[];
  /** The rows in it, for an app that keeps them in a database: those of `rows.json`, by path. */
  readonly rows: RowChanges;
}
export interface Of {
  // A promise is done when the app is done with it: the next one waits for that. It may give the files as they're saved now.
  change(files: Files, change: RelicChange): unknown;
  open(url: string): void;
  full(on: boolean): void;
  // Where the browser has a file from, by what names it in the package.
  url(ref: string, files: Files): string | undefined;
  // Whether the editor is on the page still.
  there(): boolean;
}

const ROWS = "rows.json";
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
// An app that's done with a change shows what came of it, about now. One that couldn't gets it again, later each time.
const SHOWN = 1000; // ms
const AGAIN = 30_000;
// What an app with rows of its own didn't show of ours in this time, it won't.
const LATE = 10_000;

type Has = ReadonlyMap<string, unknown>;
interface State {
  files: Files;
  rows: Has;
}
interface Handed extends State {
  n: number;
  paths: readonly string[]; // the files that are other ones in it
  letters: number;
  // The app is done with it, and showed something else: from then on it's only this one when all of it comes back.
  over?: boolean;
}
interface Busy {
  patch: RowChanges;
  shown?: boolean; // something new since
  came?: boolean; // and all of the patch was in it
  done?: boolean; // well, or not
  timer?: ReturnType<typeof setTimeout>;
}
const isPromise = (v: unknown): v is PromiseLike<unknown> => typeof (v as PromiseLike<unknown>)?.then === "function";
class Unreadable extends Error {}
function objectIn(files: Files, path: string): Row {
  try {
    const value: unknown = JSON.parse(files[path]);
    if (isObj(value)) return value;
  } catch {}
  throw new Unreadable(path);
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
const only = (patch: RowChanges, which: (path: string) => boolean): RowChanges =>
  Object.fromEntries(Object.entries(patch).filter(([path]) => which(path)));
// Something else in each place that a patch changes something in: what there is now is a change from it, whatever it is.
const ELSE = Symbol();
function other(patch: RowChanges): RowChanges {
  const within = (value: unknown): unknown =>
    isObj(value) && !isGone(value) && Object.keys(value).length
      ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, within(inner)]))
      : ELSE;
  const rows = Object.entries(patch).map(([path, change]): [string, RowChange] => [
    path,
    change && "set" in change ? { set: within(change.set) as Row } : { put: ELSE },
  ]);
  return Object.fromEntries(rows);
}

export class Session {
  /** The file that can't be read, or "". */
  broken = "";
  #kind: Kind;
  #of: Of;
  // The package as it is now, and what the frame has of it.
  #files: Files;
  #rows: Has = new Map();
  // The same as the app showed it last. `#hosted`: its rows, when it has them itself.
  #shown: Files;
  #hosted: Rows | undefined;
  #seen: Has = this.#rows;
  // What it showed before it said by a promise what it has: it may show that again until it has caught up.
  #before: Files | null = null;
  // Files that were read, or written here, with their rows: most of what the app shows is what it was given.
  #known: { files: Files; hosted: Rows | undefined; rows: Has }[] = [];
  // Its JSON files as they're written. `made`: there was none.
  #json = new Map<string, { text: string; file: JsonFile; made: boolean }>();
  // What went to the app and hasn't been seen to come back, in its order: whole, and each field's values by themselves.
  #sent: Handed[] = [];
  #waiting = new Waiting((path) => !this.#fileOf(path));
  #n = 0; // the changes made here
  #went = 0; // and those that the app got
  #rounds = 0;
  // An app that says when it's done with a change (`#says`) gets them one at a time: what's changed while it's busy with one
  // goes with the next. `#base`: what it has, where that isn't what it shows. `#unsure`: what was in one that failed, which
  // it may have all the same.
  #says = false;
  #busy: Busy | null = null;
  #base: State | null = null;
  #unsure: { patch: RowChanges; paths: readonly string[] } | null = null;
  #fails = 0;
  #news = false; // others changed something since the last one went out
  #slow: ReturnType<typeof setTimeout> | undefined;
  // Pictures that were put in while it was open: only these leave the files again, once nothing names them. `#fresh`: those
  // that nothing has named so far.
  #added = new Map<string, string>();
  #fresh = new Set<string>();
  #asked = new Map<string, string | undefined>(); // the files that the frame shows, by what names them
  #look: Look = { theme: "light", user: "" };
  #port: MessagePort | null = null;
  #last = 0; // the frame's last change

  constructor(kind: Kind, files: Files, hosted: Rows | undefined, of: Of) {
    this.#kind = kind;
    this.#of = of;
    this.#files = this.#shown = files;
    this.#hosted = hosted;
    this.#start(files, hosted);
  }
  get files(): Files {
    return this.#files;
  }
  #start(files: Files, hosted: Rows | undefined): void {
    try {
      this.#rows = this.#seen = this.#read(files, hosted);
      this.broken = "";
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      this.broken = e.message;
    }
    [this.#files, this.#shown, this.#hosted] = [files, files, hosted];
    this.#sent = [];
    this.#waiting.keep(() => false);
    clearTimeout(this.#busy?.timer);
    this.#wake();
    this.#busy = this.#base = this.#unsure = this.#before = null;
  }

  /* ---------- the files as rows, and back ---------- */

  #read(files: Files, hosted: Rows | undefined): Has {
    const mine = Object.keys(files).filter((path) => this.#kind.file(path));
    if (!hosted && Object.hasOwn(files, ROWS)) mine.push(ROWS);
    const known = this.#known.find(
      (k) =>
        k.hosted === hosted &&
        mine.every((path) => files[path] === k.files[path]) &&
        Object.keys(k.files).every((path) => Object.hasOwn(files, path) || !(this.#kind.file(path) || path === ROWS)),
    );
    if (known) return known.rows;
    try {
      this.#kind.read(files[this.#kind.marker]);
    } catch {
      throw new Unreadable(this.#kind.marker);
    }
    const rows = new Map<string, unknown>();
    for (const path of mine)
      if (path !== ROWS) rows.set(path, this.#kind.file(path) === "json" ? objectIn(files, path) : files[path]);
    const all = hosted ?? (Object.hasOwn(files, ROWS) ? objectIn(files, ROWS) : {});
    for (const [path, row] of Object.entries(all)) if (this.#kind.row(path)) rows.set(path, row);
    this.#know(files, hosted, rows);
    return rows;
  }
  #know(files: Files, hosted: Rows | undefined, rows: Has): void {
    this.#known.unshift({ files, hosted, rows });
    if (this.#known.length > 12) this.#known.pop();
  }
  // `files` with these rows as they are now, and the pictures that they name.
  #written(files: Files, paths: Iterable<string>): Files {
    const out: Record<string, string> = { ...files };
    const changed = new Set<string>();
    const json = (path: string): JsonFile => {
      const text = out[path] ?? "{}";
      let on = this.#json.get(path);
      if (on?.text !== text) this.#json.set(path, (on = { text, file: new JsonFile(text), made: !(path in out) }));
      changed.add(path);
      return on.file;
    };
    for (const path of paths) {
      const [row, as] = [this.#rows.get(path), this.#kind.file(path)];
      if (as === "json") {
        const file = json(path);
        const now = isObj(row) ? row : {};
        for (const key of new Set([...file.keys, ...Object.keys(now)])) file.set(key, own(now, key));
      } else if (as) {
        if (typeof row === "string") out[path] = row;
        else delete out[path];
      } else if (!this.#hosted) json(ROWS).set(path, row);
    }
    for (const path of changed) {
      const on = this.#json.get(path)!;
      out[path] = on.text = String(on.file);
      if (on.made && !on.file.keys.length) delete out[path];
    }
    for (const [path, url] of this.#added) {
      const name = path.slice(0, path.lastIndexOf("."));
      const named = (rows: Has) => [...rows.values()].some((row) => mentions(row, name));
      if (!named(this.#rows)) {
        delete out[path];
        continue;
      }
      this.#fresh.delete(path);
      // An app may keep what isn't text somewhere else: it shows what names this one, and has it.
      if (!(path in out) && !(named(this.#seen) && this.#of.url("/" + name, files))) out[path] = url;
    }
    if (!this.#hosted) this.#know(out, undefined, this.#rows);
    return out;
  }
  // To the app: what there is now. `patch` and `paths` are what's other in it than in the last that it had.
  #hand(patch: RowChanges, paths: readonly string[]): void {
    this.#wake();
    this.#news = false;
    this.#went = this.#n;
    const to = { files: this.#files, rows: this.#rows };
    const letters = paths.reduce((sum, path) => sum + (to.files[path]?.length ?? 0), 0);
    const one: Handed = { n: this.#n, ...to, paths, letters };
    this.#sent.push(one);
    let all = this.#sent.reduce((sum, one) => sum + one.letters, 0);
    while (this.#sent.length > SENT || (all > LETTERS && this.#sent.length > 1)) all -= this.#sent.shift()!.letters;
    const rows = only(patch, (path) => !this.#kind.file(path));
    const busy: Busy = (this.#busy = { patch });
    let saved: unknown;
    try {
      saved = this.#of.change(to.files, { paths, rows });
    } catch (e) {
      saved = Promise.reject(e);
    }
    this.#says = isPromise(saved);
    if (!isPromise(saved)) {
      this.#busy = null;
      return;
    }
    const done = (well: boolean, now?: unknown) => {
      if (this.#busy !== busy) return;
      this.#fails = well ? 0 : this.#fails + 1;
      this.#unsure = well ? null : { patch, paths };
      const says = well && isObj(now) && typeof own(now, this.#kind.marker) === "string";
      const had = this.#base?.rows ?? this.#seen;
      if (says) {
        const [before, { shown }] = [this.#before ?? this.#shown, busy];
        this.#before = null;
        this.given(now as Files, this.#hosted);
        if (this.#busy !== busy) return;
        this.#before = before;
        // Rows that it has itself aren't in these.
        busy.shown = shown || !this.#hosted;
      }
      busy.done = well;
      // It has shown that one already, or is about to show what came of it.
      if (well && (busy.came || (says && !this.#hosted))) return this.#rest();
      const next = () => {
        // It keeps them, then, and shows no more than it did.
        if (well && (!busy.shown || (says && !this.#of.there())))
          this.#base = says
            ? { files: this.#shown, rows: applied(applied(had, rows), this.#inFiles(had, this.#seen)) }
            : to;
        this.#rest();
      };
      busy.timer = setTimeout(next, well ? SHOWN : Math.min(AGAIN, SHOWN * 2 ** this.#fails));
    };
    saved.then(
      (now) => done(true, now),
      (e: unknown) => {
        globalThis.reportError?.(e);
        done(false);
      },
    );
  }
  // The app is done with the last: here's what it doesn't have.
  #rest(waited = false): void {
    const busy = this.#busy;
    clearTimeout(busy?.timer);
    this.#busy = null;
    const [had, not] = [this.#base ?? { files: this.#shown, rows: this.#seen }, this.#unsure];
    // With nobody there any more it doesn't try again: that one had all there is.
    if (not && this.#sent.at(-1)?.rows === this.#rows && !(this.#port && this.#of.there())) return;
    if (busy?.done && busy.shown) for (const one of this.#sent) one.over = true;
    else if (this.#sent.every((one) => one.over)) this.#waiting.settle(this.#seen);
    const patch = changesIn(not ? applied(had.rows, other(not.patch)) : had.rows, this.#rows);
    const paths = [...new Set([...differing(had.files, this.#files), ...(not?.paths ?? [])])];
    if (!paths.length && !Object.keys(patch).length) return;
    if (not || this.#may(waited)) this.#hand(patch, paths);
  }
  // Whether the app gets another one with nothing changed here since the last.
  #may(waited: boolean): boolean {
    if (waited || ++this.#rounds <= ROUNDS) return true;
    const next = () => {
      this.#slow = undefined;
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
    port.onmessage = (e: MessageEvent) => this.#hear(e.data as FromFrame, port);
    return { rows: [...this.#rows], look };
  }
  look(look: Look): void {
    if (same(look, this.#look)) return;
    this.#look = look;
    this.#say({ look });
  }
  close(): void {
    this.#port?.close();
    this.#port = null;
  }
  #say(m: FromPage, port = this.#port): void {
    if (port === this.#port) port?.postMessage(m);
  }
  #hear(m: FromFrame, port: MessagePort): void {
    if ("patch" in m) {
      this.#last = m.n;
      this.#say({ has: m.n });
      this.#take(m.patch);
    } else if ("ask" in m) {
      const answer = m.op === "picture" ? this.#picture(m.value) : this.#file(String(m.value));
      answer.then(
        (value) => this.#say({ answer: m.ask, value }, port),
        (e: Error) => this.#say({ answer: m.ask, error: e.message }, port),
      );
    } else if ("open" in m) {
      if (/^(https?:\/\/|mailto:)/i.test(m.open)) this.#of.open(m.open);
    } else if ("full" in m) this.#of.full(m.full === true);
  }
  // Changed in the frame.
  #take(patch: RowChanges): void {
    const may = (path: string) => {
      const as = this.#kind.file(path);
      return as ? as !== "shown" : this.#kind.row(path);
    };
    const was = this.#rows;
    this.#rows = applied(was, only(patch, may));
    const mine = changesIn(was, this.#rows);
    if (!Object.keys(mine).length) return;
    this.#rounds = 0;
    const files = this.#files;
    this.#files = this.#written(files, Object.keys(mine));
    this.#waiting.add(mine, ++this.#n, this.#went);
    if (this.#busy) return;
    if (this.#says) this.#rest();
    else this.#hand(mine, differing(files, this.#files));
  }
  async #picture(file: unknown): Promise<string> {
    if (!(file instanceof Blob)) throw new Error("That isn't a picture.");
    const ending = Object.hasOwn(TYPES, file.type) && TYPES[file.type];
    if (!ending) throw new Error("It has to be a PNG, a JPEG, a GIF, a WebP, an AVIF or an SVG.");
    if (file.size > PICTURE) throw new Error("It's over 10 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const others = Object.entries(this.#files).flatMap(([path, url]) => (path.startsWith("_blob/") ? [url] : []));
    others.push(...Array.from(this.#fresh, (path) => this.#added.get(path)!));
    if (others.length >= COUNT) throw new Error(`There are ${COUNT} pictures here, the most there can be.`);
    if (others.reduce((sum, url) => sum + url.length * 0.75, bytes.length) > PICTURES)
      throw new Error("Its pictures would be over 40 MB in all.");
    let raw = "";
    for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
    this.#added.set(`_blob/${id}.${ending}`, `data:${file.type};base64,${btoa(raw)}`);
    this.#fresh.add(`_blob/${id}.${ending}`);
    return `/_blob/${id}`;
  }
  async #file(ref: string): Promise<string | Blob | null> {
    const url = this.#url(ref, this.#files);
    this.#asked.set(ref, url);
    if (!url || /^data:/i.test(url)) return url ?? null;
    // Only this page can open one that's its own.
    const got = await fetch(url);
    return got.ok ? got.blob() : null;
  }
  #url(ref: string, files: Files): string | undefined {
    return this.#of.url(ref, { ...Object.fromEntries(this.#added), ...files });
  }

  /* ---------- the app ---------- */

  // It shows these files now: the ones it was handed, maybe a while ago, or some that others changed something in.
  given(files: Files, hosted: Rows | undefined): void {
    if (this.#before && sameFiles(files, this.#before)) files = this.#shown;
    else this.#before = null;
    if (files === this.#shown && hosted === this.#hosted) return;
    if (this.broken || !hosted !== !this.#hosted) return this.#anew(files, hosted);
    if (!this.#sent.length && hosted === this.#hosted && sameFiles(files, this.#shown)) {
      this.#shown = files;
      return;
    }
    let rows: Has;
    try {
      rows = this.#read(files, hosted);
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      return this.#anew(files, hosted);
    }
    const was = this.#rows;
    const shown = changesIn(this.#seen, rows);
    const back = this.#back(files, rows, shown);
    const waiting = this.#waiting;
    const late = Date.now() - LATE;
    if (hosted) waiting.keep(({ n, time }, path) => !!this.#fileOf(path) || n > this.#went || time > late);
    waiting.came = 0;
    const others = only(shown, (path) => !back.files.has(this.#fileOf(path)));
    this.#rows = applied(
      was,
      waiting.theirs(others, was, (path, text) => this.#text(path, text)),
    );
    // Only now: what else it shows may be from an older one of ours.
    const heard = waiting.came ? this.#sent.findIndex((one) => one.n >= waiting.came) : -1;
    this.#arrived(Math.max(back.last, heard));
    [this.#shown, this.#hosted, this.#seen] = [files, hosted, rows];
    const theirs = changesIn(was, this.#rows);
    if (Object.keys(theirs).length) {
      this.#news = true;
      this.#say({ patch: theirs, has: this.#last });
    }
    if (!back.same) {
      const refs = this.#others(files);
      if (refs.length) this.#say({ files: refs });
      const mine = Object.keys(changesIn(rows, this.#rows));
      this.#files = mine.length || this.#added.size ? this.#written(files, mine) : files;
    }
    if (this.#says) {
      this.#base = null;
      if (this.#busy) {
        this.#busy.shown = true;
        this.#busy.came ||= !Object.keys(changesIn(rows, applied(rows, this.#busy.patch))).length;
      }
      if (!this.#busy || this.#busy.done) this.#rest();
      return;
    }
    this.#both();
  }
  // Those of ours that are on their way were made without theirs, and would take that out: here's both.
  #both(waited = false): void {
    const last = this.#sent.at(-1) ?? { files: this.#shown, rows: this.#seen };
    const since = differing(last.files, this.#files);
    if (!since.length || !this.#may(waited)) return;
    const paths = new Set([...differing(this.#shown, this.#files), ...since]);
    this.#hand(this.#inFiles(last.rows, this.#rows), [...paths]);
  }
  // What's other in the rows that the files say.
  #inFiles(was: Has, now: Has): RowChanges {
    return only(changesIn(was, now), (path) => !!this.#fileOf(path));
  }
  // The file that says a row. None says those that the app has itself: they come by themselves.
  #fileOf(path: string): string | undefined {
    return this.#kind.file(path) ? path : this.#hosted ? undefined : ROWS;
  }
  // Which files the app shows as one of ours has them, however late: nothing in these is anybody else's. `last`: the latest
  // of ours that has one. `same`: it shows that one, and all of it as it was written.
  #back(files: Files, rows: Has, shown: RowChanges): { same: boolean; files: Set<string | undefined>; last: number } {
    const own = differing(this.#shown, files).filter((path) => this.#fileOf(path) === path);
    let whole = files === this.#shown ? -1 : this.#sent.findIndex((one) => one.files === files);
    // Files that are as they were say nothing.
    if (whole < 0 && !own.length) return { same: false, files: new Set(), last: -1 };
    const says = (one: Handed, path: string) => one.files[path] === files[path] || this.#saysSo(one, path, rows, shown);
    if (whole < 0) whole = this.#sent.findIndex((one) => sameFiles(one.files, files, (path) => says(one, path)));
    if (whole >= 0) return { same: sameFiles(this.#sent[whole].files, files), files: new Set(own), last: whole };
    // Where only some are as one has them, that has come if they're what's other in it: a file may also be as it was before.
    const first = own.flatMap((path) => {
      const i = this.#sent.findIndex((one) => says(one, path));
      return i < 0 || this.#sent[i].over ? [] : [{ path, i }];
    });
    const last = Math.max(-1, ...first.flatMap(({ path, i }) => (this.#sent[i].paths.includes(path) ? [i] : [])));
    return { same: false, files: new Set(first.flatMap(({ path, i }) => (i <= last ? [path] : []))), last };
  }
  // An app may write JSON its own way: whether one of ours has the same in that file.
  #saysSo(one: Handed, path: string, rows: Has, shown: RowChanges): boolean {
    if (path !== ROWS) return this.#kind.file(path) === "json" && same(one.rows.get(path), rows.get(path));
    const its = Object.keys(shown).filter((row) => !this.#kind.file(row));
    if (!its.every((row) => same(one.rows.get(row), rows.get(row)))) return false;
    return Object.keys(changesIn(one.rows, rows)).every((row) => this.#kind.file(row));
  }
  // The app has come to this one of ours. What's in it isn't on its way any more, nor what's in those before.
  #arrived(i: number): void {
    if (i < 0) return;
    const [{ n }] = this.#sent.splice(0, i + 1).slice(-1);
    this.#waiting.keep((one, path) => one.n > n || !this.#fileOf(path));
  }
  #anew(files: Files, hosted: Rows | undefined): void {
    this.#start(files, hosted);
    if (!this.broken) this.#say({ rows: [...this.#rows], look: this.#look });
  }
  // Those that the frame shows and has no row of, a picture or a font, that are other ones now: by what names them.
  #others(files: Files): string[] {
    const other = (path: string) => path !== ROWS && !this.#kind.file(path) && !this.#added.has(path);
    if (!differing(this.#files, files).some(other)) return [];
    return [...this.#asked].flatMap(([ref, had]) => (this.#url(ref, files) === had ? [] : [ref]));
  }

  // A file's text that the app shows. -> what it is now, or undefined where ours stays.
  #text(path: string, theirs: string): string | undefined {
    const mine = this.#rows.get(path);
    const waiting = this.#waiting.of(path);
    if (waiting.some(({ value }) => value === theirs)) return this.#waiting.heard(path, theirs) ? theirs : undefined;
    // They changed one that they were shown: what the app had, or as much of ours as went to it since. That's the one that's
    // most like theirs.
    const bases = [
      { n: 0, value: this.#seen.get(path) },
      ...this.#sent.flatMap(({ n, rows, over }) => (over ? [] : [{ n, value: rows.get(path) }])),
      ...waiting.filter(({ n }) => n <= this.#went),
    ].flatMap(({ n, value }) => (typeof value === "string" ? [{ n, text: value, far: apart(value, theirs) }] : []));
    if (!bases.length) return theirs;
    // One that's gone here stays gone.
    if (typeof mine !== "string") return undefined;
    const base = bases.reduce((best, one) => (one.far <= best.far ? one : best));
    // The rest of ours is on its way, and has theirs in it from now on.
    const both = (value: unknown) => (typeof value === "string" ? woven(base.text, value, theirs) : value);
    const left = waiting.filter(({ n }) => n > base.n).map((one) => ({ ...one, value: both(one.value) }));
    this.#waiting.put(path, left);
    return woven(base.text, mine, theirs);
  }
}
