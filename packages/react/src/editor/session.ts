// A package while it's edited, on the page's side. The editor is in a frame of its own (frame/), and has the package as rows
// by path. What it changes goes in the package's files here, and out to the app at once. What the app shows that isn't
// that, somebody else changed: it goes to the frame. No React and no DOM.

import type { Files, Rows } from "../registry.js";
import { JsonFile } from "./json.js";
import type { FromFrame, FromPage, Look } from "./messages.js";
import { applied, changesIn, GONE, isGone, isObj, merged, put, same, woven } from "./rows.js";
import type { Row, RowChange, RowChanges } from "./rows.js";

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
  // A promise is done when the app is done with it: the next one waits for that.
  change(files: Files, change: RelicChange): unknown;
  open(url: string): void;
  full(on: boolean): void;
  // Where the browser has a file from, by what names it in the package.
  url(ref: string, files: Files): string | undefined;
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
const ROUNDS = 20; // that an app and an editor may go without anybody changing anything
// An app that's done with a change shows what came of it, about now. One that couldn't gets it again, later each time.
const SHOWN = 1000; // ms
const AGAIN = 30_000;

type Has = ReadonlyMap<string, unknown>;
interface State {
  files: Files;
  rows: Has;
}
interface Handed extends State {
  n: number;
  letters: number;
}
interface Busy {
  shown: boolean; // something new since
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
// Each field that says something, by its place: the ones of an object one by one, anything else whole.
const INTO = "\u0000";
function* fieldsOf(value: unknown, at: string): Generator<[at: string, value: unknown]> {
  if (!isObj(value) || isGone(value) || !Object.keys(value).length) yield [at, value];
  else for (const [key, inner] of Object.entries(value)) yield* fieldsOf(inner, at + INTO + key);
}
const HERE = "here"; // a row's being there
const mentions = (value: unknown, name: string): boolean =>
  typeof value === "string"
    ? value.includes(name)
    : !!value && typeof value === "object" && Object.values(value).some((inner) => mentions(inner, name));
const sameFiles = (a: Files, b: Files): boolean => {
  const paths = Object.keys(a);
  return paths.length === Object.keys(b).length && paths.every((path) => a[path] === b[path]);
};
const differing = (a: Files, b: Files): string[] =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((path) => a[path] !== b[path]);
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
// How much of `was` isn't in `now`, and the other way.
function apart(was: string, now: string): number {
  const most = Math.min(was.length, now.length);
  let same = 0;
  while (same < most && was[same] === now[same]) same++;
  let end = 0;
  while (end < most - same && was[was.length - 1 - end] === now[now.length - 1 - end]) end++;
  return Math.max(was.length, now.length) - same - end;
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
  // Files that were read, or written here, with their rows: most of what the app shows is what it was given.
  #known: { files: Files; hosted: Rows | undefined; rows: Has }[] = [];
  // Its JSON files as they're written. `made`: there was none.
  #json = new Map<string, { text: string; file: JsonFile; made: boolean }>();
  // What went to the app and hasn't been seen to come back, in its order: whole, and each field's values by themselves, for
  // an app that puts them together with what others change, or makes something else of them.
  #sent: Handed[] = [];
  #waiting = new Map<string, { n: number; value: unknown }[]>();
  #n = 0; // the changes made here
  #heardOf = 0;
  #rounds = 0;
  // An app that says when it's done with a change (`#says`) gets them one at a time: what's changed while it's busy with one
  // goes with the next. `#base`: what it has, where that isn't what it shows. `#unsure`: what was in one that failed, which
  // it may have all the same.
  #says = false;
  #busy: Busy | null = null;
  #base: State | null = null;
  #unsure: { patch: RowChanges; paths: readonly string[] } | null = null;
  #fails = 0;
  // Pictures that were put in while it was open: only these leave the files again, once nothing names them. `#fresh`: those
  // that nothing has named so far.
  #added = new Map<string, string>();
  #fresh = new Set<string>();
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
    this.#waiting.clear();
    clearTimeout(this.#busy?.timer);
    this.#busy = this.#base = this.#unsure = null;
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
        for (const key of new Set([...file.keys, ...Object.keys(now)])) file.set(key, now[key]);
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
      if ([...this.#rows.values()].some((row) => mentions(row, name))) {
        out[path] ??= url;
        this.#fresh.delete(path);
      } else delete out[path];
    }
    if (!this.#hosted) this.#know(out, undefined, this.#rows);
    return out;
  }
  // To the app: what there is now. `patch` and `paths` are what's other in it than in the last that it had.
  #hand(patch: RowChanges, paths: readonly string[]): void {
    const to = { files: this.#files, rows: this.#rows };
    const letters = paths.reduce((sum, path) => sum + (to.files[path]?.length ?? 0), 0);
    const one = { n: this.#n, ...to, letters };
    this.#sent.push(one);
    let all = this.#sent.reduce((sum, one) => sum + one.letters, 0);
    while (this.#sent.length > SENT || (all > LETTERS && this.#sent.length > 1)) all -= this.#sent.shift()!.letters;
    const rows = Object.fromEntries(Object.entries(patch).filter(([path]) => !this.#kind.file(path)));
    const busy: Busy = (this.#busy = { shown: false });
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
    const done = (well: boolean) => {
      if (this.#busy !== busy) return;
      this.#fails = well ? 0 : this.#fails + 1;
      this.#unsure = well ? null : { patch, paths };
      busy.done = well;
      // It has shown that one already, or is about to show what came of it.
      if (well && !this.#sent.includes(one)) return this.#rest();
      const next = () => {
        if (well && !busy.shown) this.#base = to;
        this.#rest();
      };
      busy.timer = setTimeout(next, well ? SHOWN : Math.min(AGAIN, SHOWN * 2 ** this.#fails));
    };
    saved.then(
      () => done(true),
      (e: unknown) => {
        globalThis.reportError?.(e);
        done(false);
      },
    );
  }
  // The app is done with the last: here's what it doesn't have.
  #rest(): void {
    clearTimeout(this.#busy?.timer);
    this.#busy = null;
    if (!this.#sent.length) this.#settled(() => true);
    const [had, not] = [this.#base ?? { files: this.#shown, rows: this.#seen }, this.#unsure];
    const patch = changesIn(not ? applied(had.rows, other(not.patch)) : had.rows, this.#rows);
    const paths = [...new Set([...differing(had.files, this.#files), ...(not?.paths ?? [])])];
    if (!paths.length && !Object.keys(patch).length) return;
    if (not || ++this.#rounds <= ROUNDS) this.#hand(patch, paths);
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
    this.#rows = applied(was, Object.fromEntries(Object.entries(patch).filter(([path]) => may(path))));
    const mine = changesIn(was, this.#rows);
    if (!Object.keys(mine).length) return;
    this.#rounds = 0;
    const files = this.#files;
    this.#files = this.#written(files, Object.keys(mine));
    this.#wait(mine);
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
    const url = this.#of.url(ref, { ...Object.fromEntries(this.#added), ...this.#files });
    if (!url || /^data:/i.test(url)) return url ?? null;
    // Only this page can open one that's its own.
    const got = await fetch(url);
    return got.ok ? got.blob() : null;
  }

  /* ---------- the app ---------- */

  // It shows these files now: the ones it was handed, maybe a while ago, or some that others changed something in.
  given(files: Files, hosted: Rows | undefined): void {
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
    // Rows that the app has itself come by themselves.
    const fileOf = (path: string) => (this.#kind.file(path) ? path : hosted ? undefined : ROWS);
    const only = (patch: RowChanges, which: (path: string) => boolean): RowChanges =>
      Object.fromEntries(Object.entries(patch).filter(([path]) => which(path)));
    const was = this.#rows;
    const shown = changesIn(this.#seen, rows);
    const handed = [...this.#sent];
    const back = this.#back(files, (path) => fileOf(path) === path);
    this.#heardOf = 0;
    this.#rows = applied(
      was,
      this.#theirs(
        only(shown, (path) => !back.files.has(fileOf(path))),
        handed,
      ),
    );
    if (this.#heardOf) this.#arrived(this.#sent.findIndex((one) => one.n >= this.#heardOf));
    [this.#shown, this.#hosted, this.#seen] = [files, hosted, rows];
    this.#settled((path) => !fileOf(path));
    const theirs = changesIn(was, this.#rows);
    if (Object.keys(theirs).length) this.#say({ patch: theirs, has: this.#last });
    if (!back.whole) {
      if (this.#others(files)) this.#say({ files: true });
      const mine = Object.keys(changesIn(rows, this.#rows));
      this.#files = mine.length || this.#added.size ? this.#written(files, mine) : files;
    }
    if (this.#says) {
      this.#base = null;
      if (this.#busy) this.#busy.shown = true;
      if (!this.#busy || this.#busy.done) this.#rest();
      return;
    }
    // Those of ours that are on their way were made without theirs, and would take that out: here's both.
    const last = this.#sent.at(-1) ?? { files, rows };
    const since = differing(last.files, this.#files);
    if (!since.length || ++this.#rounds > ROUNDS) return;
    const paths = new Set([...differing(files, this.#files), ...since]);
    this.#hand(
      only(changesIn(last.rows, this.#rows), (path) => !!fileOf(path)),
      [...paths],
    );
  }
  // Which files the app shows as one of ours has them, however late: nothing in these is anybody else's.
  #back(files: Files, own: (path: string) => boolean): { whole: boolean; files: Set<string | undefined> } {
    const at = this.#sent.findIndex((one) => one.files === files);
    const whole = at < 0 ? this.#sent.findIndex((one) => sameFiles(one.files, files)) : at;
    const ours = new Set<string | undefined>();
    let last = whole;
    for (const path of differing(this.#shown, files)) {
      const i = own(path) ? this.#sent.findIndex((one) => one.files[path] === files[path]) : -1;
      if (i < 0) continue;
      ours.add(path);
      last = Math.max(last, i);
    }
    this.#arrived(last);
    return { whole: whole >= 0, files: ours };
  }
  // The app has come to this one of ours. What's in it isn't on its way any more, nor what's in those before.
  #arrived(i: number): void {
    if (i < 0) return;
    const [{ n }] = this.#sent.splice(0, i + 1).slice(-1);
    for (const [at, all] of this.#waiting) {
      if (this.#hosted && !this.#kind.file(at.split(INTO, 1)[0])) continue;
      const left = all.filter((one) => one.n > n);
      if (left.length) this.#waiting.set(at, left);
      else this.#waiting.delete(at);
    }
  }
  #anew(files: Files, hosted: Rows | undefined): void {
    this.#start(files, hosted);
    if (!this.broken) this.#say({ rows: [...this.#rows], look: this.#look });
  }
  // Whether one changed that the frame has no row of: a picture, a font.
  #others(files: Files): boolean {
    const [now, had] = [new Set(Object.keys(files)), Object.keys(this.#files)];
    const other = (path: string) => path !== ROWS && !this.#kind.file(path) && !this.#added.has(path);
    return (
      had.some((path) => other(path) && !now.has(path)) ||
      [...now].some((path) => other(path) && files[path] !== this.#files[path])
    );
  }

  // Ours are on their way to the app.
  #wait(patch: RowChanges): void {
    const n = ++this.#n;
    const add = (at: string, value: unknown) => {
      const all = this.#waiting.get(at) ?? [];
      all.push({ n, value });
      if (all.length > SENT) all.shift();
      this.#waiting.set(at, all);
    };
    for (const [path, change] of Object.entries(patch)) {
      if (!change) add(path, GONE);
      else if ("set" in change) for (const [at, value] of fieldsOf(change.set, path)) add(at, value);
      else if (!isObj(change.put)) add(path, change.put);
      else {
        add(path, HERE);
        for (const [at, value] of fieldsOf(change.put, path)) add(at, value);
      }
    }
  }
  // The app shows this value there. -> whether that's what there is now: not where a later one of ours is on its way.
  #heard(at: string, value: unknown): boolean {
    const all = this.#waiting.get(at) ?? [];
    let i = all.length - 1;
    while (i >= 0 && !same(all[i].value, value)) i--;
    const hosted = !!this.#hosted && !this.#kind.file(at.split(INTO, 1)[0]);
    // It may be the first with that value that has come.
    if (i >= 0 && !hosted) this.#heardOf = Math.max(this.#heardOf, all.find((one) => same(one.value, value))!.n);
    if (i >= 0 && i < all.length - 1) all.splice(0, i + 1);
    else this.#waiting.delete(at);
    if (isGone(value))
      for (const other of this.#waiting.keys()) if (other.startsWith(at + INTO)) this.#waiting.delete(other);
    if (this.#waiting.has(at)) return false;
    // In what ours takes out, or puts another one in the place of. Of the app's own rows that may have been before theirs.
    if (hosted) return true;
    for (let to = at.lastIndexOf(INTO); to > 0; to = at.lastIndexOf(INTO, to - 1))
      if (this.#waiting.has(at.slice(0, to))) return false;
    return true;
  }
  // What the app shows as ours left it isn't on its way, though it may never have shown what was there in between.
  #settled(which: (path: string) => boolean): void {
    for (const [at, all] of this.#waiting) {
      const [path, ...keys] = at.split(INTO);
      if (!which(path)) continue;
      const last = all.at(-1)!.value;
      let now = this.#seen.has(path) ? this.#seen.get(path) : GONE;
      if (last === HERE && !keys.length) now = isObj(now) && !isGone(now) ? HERE : now;
      for (const key of keys) now = isObj(now) && Object.hasOwn(now, key) ? now[key] : GONE;
      if (same(now, last)) this.#waiting.delete(at);
    }
  }
  // What the app shows that's other than it was, without what's only ours coming back. `handed`: what it may have been made
  // from.
  #theirs(shown: RowChanges, handed: readonly Handed[]): RowChanges {
    const out: Record<string, RowChange> = {};
    const within = (set: Row, at: string): Row => {
      const kept: Row = {};
      for (const [key, value] of Object.entries(set)) {
        const to = at + INTO + key;
        if (isObj(value) && !isGone(value) && Object.keys(value).length) {
          const inner = within(value, to);
          if (Object.keys(inner).length) put(kept, key, inner);
        } else if (this.#heard(to, value)) put(kept, key, value);
      }
      return kept;
    };
    for (const [path, change] of Object.entries(shown)) {
      if (!change) {
        if (this.#heard(path, GONE)) out[path] = null;
      } else if ("set" in change) out[path] = { set: within(change.set, path) };
      else if (typeof change.put === "string") {
        const text = this.#text(path, change.put, handed);
        if (text !== undefined) out[path] = { put: text };
      } else if (!isObj(change.put)) {
        if (this.#heard(path, change.put)) out[path] = change;
      } else {
        const has = this.#rows.get(path);
        const heard = this.#heard(path, HERE);
        const set = within(change.put, path);
        // One of ours that comes back, or one of theirs.
        if (heard) out[path] = isObj(has) ? { set } : { put: merged({}, change.put) };
      }
    }
    return out;
  }
  // A file's text that the app shows. -> what it is now, or undefined where ours stays.
  #text(path: string, theirs: string, handed: readonly Handed[]): string | undefined {
    const mine = this.#rows.get(path);
    const sent = this.#waiting.get(path) ?? [];
    if (sent.some(({ value }) => same(value, theirs))) return this.#heard(path, theirs) ? theirs : undefined;
    const bases = [
      { n: 0, value: this.#seen.get(path) },
      ...handed.map(({ n, rows }) => ({ n, value: rows.get(path) })),
      ...sent,
    ].flatMap(({ n, value }) => (typeof value === "string" ? [{ n, text: value, far: apart(value, theirs) }] : []));
    if (!bases.length) return theirs;
    // One that's gone here stays gone.
    if (typeof mine !== "string") return undefined;
    // They changed one of those that they were shown: the one that's most like theirs. Those after it are on their way.
    const base = bases.reduce((best, one) => (one.far <= best.far ? one : best));
    const left = sent.filter(({ n }) => n > base.n);
    if (left.length) this.#waiting.set(path, left);
    else this.#waiting.delete(path);
    return woven(base.text, mine, theirs) ?? theirs;
  }
}
