// An editor that has a page of its own, for an app that has one for it already: a frame with the app's own rules for what's
// loaded there, or a page with no React. It's the page that RelicEditor puts in a frame (../frame/), started from here.

import { asset } from "../../paths.js";
import { around, lookFrom } from "../around.js";
import type { FramedName } from "../framed.js";
import type { Hears } from "../frame/page.js";
import type { Engine } from "../messages.js";
import { Session, type Kind } from "../session.js";
import type { OpenEditor, OpenProps } from "./types.js";

/** `frame`: its own page, which is drawn in this one as it loads. `engine`: a sheet's. */
export async function opened(
  kind: Kind & { readonly name: FramedName },
  frame: () => Promise<{ hears: Hears }>,
  props: OpenProps,
  engine: (now: OpenProps) => Promise<Engine> = () => Promise.reject(new Error("Only a sheet has one.")),
): Promise<OpenEditor> {
  let now = props;
  let on = true;
  const of = around(() => now, {
    here: true,
    there: () => on,
    ready() {},
    full: (full) => now.onFull?.(full),
    engine: () => engine(now),
  });
  // One that was just put in is only here.
  const url: typeof of.url = (ref, files) => asset(ref, files) ?? now.url?.(ref) ?? of.url(ref, files);
  const people: typeof of.people = (words) => now.sheet?.people?.(words);
  const session = new Session(kind, now.files, now.host?.rows, { ...of, url, people });
  const look = () => {
    const { bare, slides, sheet } = now;
    const says = sheet && { values: sheet.values === true, people: !!sheet.people };
    return { ...lookFrom(now), bare, slides, sheet: says };
  };
  const [{ hears }, { connect }, { say }] = await Promise.all([
    frame(),
    import("../frame/page.js"),
    import("../frame/ui.js"),
  ]);
  if (now.at) session.go(now.at);
  const { port1, port2 } = new MessageChannel();
  connect(hears, port2, session.open(port1, look()));
  return {
    update(more) {
      now = { ...now, ...more };
      const { files, rows } = session.seen;
      if (more.files || more.host) session.given(more.files ?? files, more.host ? more.host.rows : rows, "new");
      session.look(look());
      if (more.at !== undefined) session.go(more.at);
    },
    say,
    get broken() {
      return session.broken;
    },
    close() {
      on = false;
      session.close();
    },
  };
}
