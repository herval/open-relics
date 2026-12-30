// An editor that's drawn in the app's own page, and not in a frame, has the package's rows here. The session gets each change
// as it's made, before anything else happens to the page, so nothing is lost when the editor is taken off it.

import { useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Files, Host } from "../../registry.js";
import { LOST, type Live, type Of } from "../live.js";
import type { PanelWays } from "../dashboard/ways.js";
import type { DocWays } from "../doc/ways.js";
import type { FromFrame, FromPage, Look } from "../messages.js";
import type { Session } from "../session.js";

/** What the app's page gives an editor that's drawn in it. */
export interface ViewProps {
  session: Session;
  host?: Host;
  look: Look;
  /** The file to start with, or to go to. */
  at?: string;
  /** The package as its readers have it. */
  read(files: Files): ReactNode;
  /** The same as the app shows it. Null: nothing does. */
  preview?: ((files: Files, at: string) => ReactNode) | null;
  /** Of a dashboard. */
  panels?: PanelWays;
  /** Of a doc. */
  doc?: DocWays;
}
export class Link<L extends Live = Live> {
  readonly live: L;
  /** Goes up with each change to what there is to show. */
  n = 0;
  /** Why something couldn't be done, in words for whoever did it. */
  said: { text: string } | null = null;
  readonly #session: Session;
  readonly #subs = new Set<() => void>();
  #port: { onmessage: ((e: { data: FromFrame }) => void) | null; closed: boolean } | null = null;

  constructor(session: Session, make: (of: Of) => L) {
    this.#session = session;
    this.live = make({
      send: (n, patch) => this.#say({ n, patch }),
      changed: () => this.tell(),
      say: (text) => this.say(text),
    });
    this.open();
  }
  /** As a frame does once it's there. Again when something else had the session since. */
  open(): void {
    if (this.#port && !this.#port.closed) return;
    const port = {
      onmessage: null,
      closed: false,
      close: () => void (port.closed = true),
      // In its turn, as over a port that goes somewhere.
      postMessage: (m: FromPage) =>
        queueMicrotask(() => {
          if (port.closed) return;
          if ("rows" in m || "patch" in m) this.#say({ heard: true });
          this.#hear(m);
        }),
    };
    this.#port = port;
    this.#hear(this.#session.open(port as unknown as MessagePort, { theme: "light", user: "", edit: true }));
  }
  #say(m: FromFrame): void {
    this.#port?.onmessage?.({ data: m });
  }
  #hear(m: FromPage): void {
    if ("rows" in m) this.live.start(new Map(m.rows));
    else if ("patch" in m) {
      this.live.take(m.patch, m.has, m.both);
      if (m.lost) this.say(LOST);
    } else if ("has" in m) this.live.has(m.has);
    else if ("say" in m) this.say(m.say);
    else this.tell();
  }
  /** The package with all that was changed in it. */
  get files(): Files {
    return this.#session.files;
  }
  /** What the editor has of a file: its text, say. Undefined: it's one that it only names. */
  kindOf(path: string): ReturnType<Session["kindOf"]> {
    return this.#session.kindOf(path);
  }
  /** Throws where a file can't say that, for its type. */
  check(path: string, text: string): void {
    this.#session.check(path, text);
  }
  /** What's typed in some files and waits, for the app to know: what's wrong in each, by path. */
  holds(held: Readonly<Record<string, string>>): void {
    this.#session.holds(held);
  }
  /** A file to put in the package: it's there once something names it. -> its path. */
  attach(file: File): Promise<string> {
    return this.#session.attach(file);
  }
  /** Whether one can be put in. */
  get attaches(): boolean {
    return this.#session.attaches;
  }
  say(text: string): void {
    this.said = { text };
    this.tell();
  }
  readonly tell = (): void => {
    this.n++;
    for (const sub of this.#subs) sub();
  };
  readonly subscribe = (sub: () => void): (() => void) => {
    this.#subs.add(sub);
    return () => void this.#subs.delete(sub);
  };
}
/** What an editor asks of its link. One that's inside another has it go through that one's. */
export interface Linked extends Pick<Link, "files" | "attach" | "attaches" | "say" | "tell" | "subscribe"> {
  readonly live: Pick<Live, "rows" | "edit" | "undo" | "redo" | "undoes" | "redoes">;
}
export function useLink<L extends Live>(session: Session, make: (of: Of) => L): Link<L> {
  const [link] = useState(() => new Link(session, make));
  useLayoutEffect(() => link.open(), [link]);
  useSyncExternalStore(
    link.subscribe,
    () => link.n,
    () => link.n,
  );
  return link;
}
/** The files that `written` isn't said of: the same object for as long as none of those changed. */
export function useOthers(files: Files, written: (path: string) => boolean): Files {
  const [kept, keep] = useState(files);
  const some = (all: Files) => Object.keys(all).filter((path) => !written(path));
  if (kept === files) return kept;
  const now = some(files);
  if (now.length === some(kept).length && now.every((path) => kept[path] === files[path])) return kept;
  keep(files);
  return files;
}
