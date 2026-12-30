// An editor without its page, for tests of what's made of a file: what somebody does in it, what somebody else makes of the
// file meanwhile, and what the app has of both.
import { editors } from "../dist/editor/kinds.js";
import { Session } from "../dist/editor/session.js";

/** `Store`: what the editor called `name` keeps its rows in. -> one that's open. */
export function open(name, Store, given) {
  const kind = editors.find((kind) => kind.name === name);
  let files = given;
  const queue = [];
  const sent = [];
  const session = new Session(kind, files, undefined, {
    change(next, change) {
      files = next;
      sent.push(change);
    },
    open() {},
    full() {},
    save() {},
    engine: () => new Promise(() => {}),
    url: () => undefined,
    there: () => true,
  });
  const port = { close() {}, onmessage: null, postMessage: (m) => queue.push(structuredClone(m)) };
  const said = [];
  const live = new Store({
    send: (n, patch) => port.onmessage({ data: structuredClone({ n, patch }) }),
    changed() {},
    say: (message) => said.push(message),
  });
  const hear = () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      if ("rows" in m || "patch" in m) port.onmessage({ data: { heard: true } });
      if ("rows" in m) live.start(new Map(m.rows));
      else if ("patch" in m) live.take(m.patch, m.has);
      else live.has(m.has);
    }
  };
  live.start(new Map(structuredClone(session.open(port, { theme: "light", user: "" }).rows)));
  // What waits to go to the app goes, and the app shows it.
  const now = () => {
    session.close();
    session.open(port, { theme: "light", user: "" });
    session.given(files, undefined);
    hear();
    return files[kind.marker];
  };
  return {
    live,
    said,
    sent,
    hear,
    /** The file, with all that was done in it. */
    now,
    json: () => JSON.parse(now()),
    /** All of them. */
    all: () => (now(), files),
    edit(patch, join) {
      const done = live.edit(patch, join);
      hear();
      return done;
    },
    /** Somebody else changed it, or more: undefined takes a file out. */
    theirs(text, others = {}) {
      files = Object.fromEntries(Object.entries({ ...files, [kind.marker]: text, ...others }).filter(([, value]) => value !== undefined));
      session.given(files, undefined);
      hear();
    },
  };
}
