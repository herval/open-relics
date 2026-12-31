// People in one package at once, each with an editor (its frame, and the page that keeps the files), and the app between them,
// taking turns in an order that a number decides. What each does there is up to the test.
import { mergeRows } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";

const LOOK = { theme: "light", user: "" };
export const numbers = (n) => () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

/**
 * One who edits: `store` is the frame's, `files` the package after it, and `undone` takes all of it back. Everything that
 * one end says, the other hears at once.
 */
export function alone(kind, Store, files) {
  let now = files;
  const [queue, said] = [[], []];
  const session = new Session(kind, files, undefined, {
    change: (files) => void (now = files),
    open() {},
    full() {},
    url: () => undefined,
    there: () => true,
  });
  const port = { close() {}, onmessage: null, postMessage: (m) => queue.push(structuredClone(m)) };
  const store = new Store({
    send(n, patch) {
      port.onmessage({ data: structuredClone({ n, patch }) });
      for (let m = queue.shift(); m; m = queue.shift()) {
        if (!("patch" in m)) store.has(m.has);
        else {
          port.onmessage({ data: { heard: true } });
          store.take(m.patch, m.has);
        }
      }
    },
    changed() {},
    say: (message) => said.push(message),
  });
  store.start(new Map(session.open(port, LOOK).rows));
  return {
    store,
    said,
    session,
    get files() {
      return now;
    },
    undone() {
      while (store.undoes) store.undo();
      return now;
    },
    redone() {
      while (store.redoes) store.redo();
      return now;
    },
  };
}

/**
 * `app`: "state" is one page with all of them on it. "server" is the README's: it saves over the version that an editor has,
 * and gives back the newest one there is. "rows" keeps the rows by path, puts each change into them as they are then, and
 * tells everybody. -> what `acts` did, with `settle` once they're through.
 */
export function together(kind, Store, start, app, seed, people = 2) {
  const chance = numbers(seed * 7919 + 13);
  const pick = (list) => list[Math.floor(chance() * list.length)];
  const [queue, renders] = [[], []];
  let timers = [];
  const hosted = app === "rows";
  const { "rows.json": rows, ...files } = start;
  let kept = hosted ? { files, rows: JSON.parse(rows ?? "{}"), version: 1 } : { files: start, version: 1 };
  const now = [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError, Date.now];
  let time = 1e12;
  // Their clock goes on once they wait for something, and to when that is.
  const ticking = (act) => {
    [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError, Date.now] = [
      (run, ms) => {
        const timer = { run, at: time + ms };
        timers.push(timer);
        return timer;
      },
      (timer) => void (timers = timers.filter((one) => one !== timer)),
      () => {},
      () => time,
    ];
    try {
      return act();
    } finally {
      [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError, Date.now] = now;
    }
  };

  const all = [];
  const save = {
    state(_, files) {
      kept = { files, version: kept.version + 1 };
      for (const one of all) one.show(kept);
    },
    rows(_, files, change) {
      const rows = Object.fromEntries(mergeRows(new Map(Object.entries(kept.rows)), change.rows));
      kept = { files: { ...kept.files, ...files }, rows, version: kept.version + 1 };
      for (const one of all) queue.push(() => one.show(kept));
    },
    server: (me, files) => ({
      then(done) {
        queue.push(() => {
          if (me.version === kept.version) {
            kept = { files, version: kept.version + 1 };
            for (const one of all) if (one !== me) queue.push(() => one.show(kept));
          }
          queue.push(() => {
            const newest = me.show(kept);
            me.version = newest.version;
            done(newest);
          });
        });
      },
    }),
  };
  for (let i = 0; i < people; i++) {
    const [page, frame] = [[], []];
    let newest = kept;
    const session = new Session(kind, kept.files, kept.rows, {
      change: (files, change) => save[app](me, files, change),
      open() {},
      full() {},
      url: () => undefined,
      there: () => true,
    });
    const port = { close() {}, onmessage: null, postMessage: (m) => frame.push(structuredClone(m)) };
    const said = [];
    const store = new Store({
      send: (n, patch) => page.push(structuredClone({ n, patch })),
      changed() {},
      say: (message) => said.push(message),
    });
    store.start(new Map(session.open(port, LOOK).rows));
    const me = {
      store,
      said,
      version: 1,
      show(state) {
        if (state.version > newest.version) {
          newest = state;
          renders.push(() => session.given(newest.files, newest.rows));
        }
        return newest;
      },
      // One thing that's on its way to it, or from it, gets there. -> whether something was.
      turn() {
        const ways = [page, frame].filter((way) => way.length);
        if (!ways.length) return false;
        const way = pick(ways);
        const m = way.shift();
        if (way === page) port.onmessage({ data: m });
        else if ("patch" in m) {
          page.push({ heard: true });
          store.take(m.patch, m.has);
        } else if ("has" in m) store.has(m.has);
        return true;
      },
    };
    all.push(me);
  }
  // An app draws what it has before anything else happens to it.
  const drawn = () => {
    while (renders.length) renders.shift()();
  };
  const turn = () =>
    ticking(() => {
      const one = pick(queue.length ? [...all, null] : all);
      if (one) one.turn();
      else queue.shift()();
      drawn();
    });
  return {
    people: all,
    chance,
    pick,
    turn,
    get kept() {
      return hosted ? { ...kept.files, "rows.json": JSON.stringify(kept.rows) } : kept.files;
    },
    settle() {
      for (let i = 0; i < 20_000; i++) {
        const busy = ticking(() => {
          const act = queue.shift();
          act?.();
          const some = !!act || all.some((one) => one.turn());
          drawn();
          return some;
        });
        if (busy) continue;
        const timer = timers.sort((a, b) => a.at - b.at).shift();
        if (!timer) return;
        time = Math.max(time, timer.at);
        ticking(() => timer.run());
      }
      throw new Error("It goes on and on");
    },
  };
}
