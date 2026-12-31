// The page that an editor's frame is in, as the editor sees it (session.ts is the other end). The page starts it, with a
// port of its own for all they say to each other: the frame has no other way out. An editor that has a page of its own
// (../standalone/) is started there, in the same way.

import type { RowChanges } from "../rows.js";
import type { Asked, FromFrame, FromPage, Look } from "../messages.js";
import { say } from "./ui.js";

let port: MessagePort | null = null;
const asked = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
let last = 0;
const post = (m: FromFrame) => port?.postMessage(m);
/** `first` and `more` as messages.ts has them. */
export const send = (n: number, patch: RowChanges, first?: RowChanges, more?: boolean): void =>
  post({ n, patch, ...(first ? { first } : {}), ...(more ? { more } : {}) });
export const openLink = (url: string): void => post({ open: url });
export const saveFile = (name: string, text: string): void => post({ save: name, text });
export const overPage = (full: boolean): void => post({ full });
let place = "";
/** Where whoever has it is now, as `Hears.go` takes it. Told once for each place. */
export const isAt = (at: string): void => {
  if (at !== place) post({ at: (place = at) });
};
export const ask = <T>(op: Asked, value: unknown): Promise<T> =>
  new Promise((resolve, reject) => {
    asked.set(++last, { resolve: resolve as (v: unknown) => void, reject });
    post({ ask: last, op, value });
  });

export interface Hears {
  start(rows: Map<string, unknown>): void;
  take(patch: RowChanges, has: number, both?: number, off?: RowChanges, lost?: boolean): void;
  has(n: number): void;
  files(refs: readonly string[]): void;
  look(look: Look): void;
  /** To a place in it, by an id: false where there's none. */
  go(at: string): boolean;
}
// A link in what's shown would take the frame itself somewhere, whatever its own rules say: whoever shows it opens it.
for (const press of ["click", "auxclick"])
  addEventListener(
    press,
    (e) => e.composedPath().some((x) => x instanceof Element && /^(a|area)$/.test(x.localName)) && e.preventDefault(),
    true,
  );

/** The editor goes by what's said over `line`, and first by `first`. */
export function connect(to: Hears, line: MessagePort, first: FromPage): void {
  const look = (l: Look) => {
    document.documentElement.dataset.theme = l.theme;
    to.look(l);
  };
  const hear = (m: FromPage) => {
    if ("answer" in m) {
      const a = asked.get(m.answer);
      asked.delete(m.answer);
      if (m.error != null) a?.reject(new Error(m.error));
      else a?.resolve(m.value);
    } else if ("rows" in m) {
      look(m.look);
      to.start(new Map(m.rows));
      if (m.at) to.go((place = m.at));
    } else if ("look" in m) look(m.look);
    else if ("go" in m) to.go((place = m.go));
    else if ("say" in m) say(m.say);
    else if ("patch" in m) to.take(m.patch, m.has, m.both, m.off, m.lost);
    else if ("files" in m) to.files(m.files);
    else to.has(m.has);
  };
  port = line;
  port.onmessage = ({ data }: MessageEvent<FromPage>) => {
    if ("rows" in data || "patch" in data) post({ heard: true });
    hear(data);
  };
  post({ ready: true });
  hear(first);
}
/** In a frame: by the first message from the page around it that has a port. */
export function listen(to: Hears): void {
  addEventListener("message", function first(e) {
    if (e.source !== parent || !e.ports[0]) return;
    removeEventListener("message", first);
    connect(to, e.ports[0], e.data as FromPage);
  });
}
