// The package's files as an editor's frame shows them: each by what names it, from the page around the frame.

import { ask } from "./page.js";

const had = new Map<string, string | null>();
const coming = new Map<string, Promise<string | null>>();

// Where the browser shows it from, null when it isn't there, or undefined until `fetched` says.
export const urlOf = (ref: string): string | null | undefined => (/^data:/i.test(ref) ? ref : had.get(ref));
/** The other way: what names the file that's shown from there. */
export const refOf = (url: string): string | undefined => [...had].find(([, from]) => from === url)?.[0];
export function fetched(ref: string): Promise<string | null> {
  const url = urlOf(ref);
  if (url !== undefined) return Promise.resolve(url);
  const on = coming.get(ref);
  if (on) return on;
  const get = async () => {
    const file = await ask<string | Blob | null>("file", ref).catch(() => null);
    const found = file instanceof Blob ? URL.createObjectURL(file) : file;
    if (coming.get(ref) === me) {
      had.set(ref, found);
      coming.delete(ref);
    }
    return found;
  };
  const me = get();
  coming.set(ref, me);
  return me;
}
// `use` gets that, now or once it's known.
export function located(ref: string, use: (url: string | null) => void): void {
  const url = urlOf(ref);
  if (url !== undefined) use(url);
  else void fetched(ref).then(use);
}
// Those asked for so far are here.
export const arrived = (): Promise<unknown> => Promise.all(coming.values());
// They're others now.
export function forget(refs: readonly string[]): void {
  for (const ref of refs) {
    // What has loaded it goes on showing it.
    const url = had.get(ref);
    if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
    had.delete(ref);
    coming.delete(ref);
  }
}
