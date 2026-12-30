// An editor's two ends (its frame, and the page that keeps the files), the app that has them, and somebody else who changes
// the same package, taking turns in an order that a number decides.
import { Live } from "../dist/editor/frame/live.js";
import { applied, mergeRow } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";

const TEXT = "t/one.html";
const kind = {
  marker: "m.json",
  read(text) {
    if (JSON.parse(text).v !== 1) throw new Error("Another version");
  },
  file: (path) => (path === "m.json" ? "json" : path.startsWith("t/") ? "text" : undefined),
  row: (path) => path.startsWith("e/"),
};
const ROWS = {
  "e/a": { x: 0, y: 0, theirs: 0, deep: { mine: 0, theirs: 0 } },
  "e/b": { x: 0, y: 0, theirs: 0 },
};
// Rows that an app has itself, with what's changed in them.
function withRows(rows, patch) {
  const now = Object.entries(patch).map(([path, change]) => [path, mergeRow(rows[path], change)]);
  return Object.fromEntries(Object.entries({ ...rows, ...Object.fromEntries(now) }).filter(([, row]) => row));
}
const rowsIn = ({ files, rows }) => ({
  "m.json": JSON.parse(files["m.json"]),
  [TEXT]: files[TEXT],
  ...(rows ?? JSON.parse(files["rows.json"])),
});

// Each of the two has lines, fields and rows of their own, that the other one doesn't touch: all of it has to be there at
// the end, as they left it. And others put a field of theirs in the rows made here, which stays as long as the row does.
const lineIn = (text, who) => new RegExp(`<p>${who}:(.*?)</p>`).exec(text)[1];
const withLine = (text, who, words) => text.replace(new RegExp(`<p>${who}:.*?</p>`), `<p>${who}:${words}</p>`);
const those = (rows, start) => Object.fromEntries(Object.entries(rows).filter(([path]) => path.startsWith(start)));
const mineIn = (rows) => ({
  lines: ["one", "two"].map((who) => lineIn(rows[TEXT], who)),
  title: rows["m.json"].title,
  a: [rows["e/a"].x, rows["e/a"].y, rows["e/a"].deep.mine, rows["e/a"].extra],
  b: [rows["e/b"].x, rows["e/b"].y],
  rows: Object.fromEntries(Object.entries(those(rows, "e/mine")).map(([path, { x, y }]) => [path, { x, y }])),
});
// What others put in one of those: a field of the row's, and one of an object's in it.
const intoIn = (row) => [row?.theirs, row?.more?.theirs];
const theirsIn = (rows) => ({
  line: lineIn(rows[TEXT], "theirs"),
  note: rows["m.json"].note,
  a: [rows["e/a"].theirs, rows["e/a"].deep.theirs],
  b: rows["e/b"].theirs,
  rows: those(rows, "e/theirs"),
});
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// JSON as PostgreSQL gives it back: the short names first.
function rewritten(value) {
  if (Array.isArray(value)) return `[${value.map(rewritten).join(", ")}]`;
  if (!value || typeof value !== "object") return JSON.stringify(value);
  const keys = Object.keys(value).sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  return `{${keys.map((key) => `${JSON.stringify(key)}: ${rewritten(value[key])}`).join(", ")}}`;
}

/**
 * `app`: "state" keeps each change as it's handed over, and "late" a while after. "async" does at once, and says when it's
 * saved. "slow" only shows what's been saved. "server" saves over the version it has, and gives back the newest when
 * somebody else was first. Some of its answers get lost.
 *
 * `hosted`: it keeps the rows itself. `rewrites`: what it shows is read anew each time, with the JSON written its own way.
 * `alone`: nobody else changes anything. `closes`: the editor is taken off the page with its last changes on their way.
 * `says`: the server gives back the rows that it keeps, too. `whole`: and they go in with the files, over the version of
 * both, or not at all. That's the README's.
 */
export function simulate(seed, app, { hosted, rewrites, alone, closes, says, whole } = {}, steps = 60) {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(chance() * list.length)];

  const start = {
    "m.json": '{ "v": 1, "title": "T", "note": "N" }',
    [TEXT]: "<p>one:</p>\n<p>theirs:</p>\n<p>two:</p>\n",
    ...(hosted ? {} : { "rows.json": JSON.stringify(ROWS, null, 2) }),
  };
  // What there is where it's kept, what the app shows of it, and the version that it saves over.
  let kept = { files: start, rows: hosted ? ROWS : undefined, version: 1 };
  let shown = kept;
  let version = 1;
  let open = true;

  const queues = { page: [], frame: [], app: [], render: [], timers: [] };
  const now = [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError];
  globalThis.setTimeout = (act, ms) => {
    const timer = { act, ms };
    queues.timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    queues.timers = queues.timers.filter((one) => one !== timer);
  };
  globalThis.reportError = () => {};

  const show = () => open && session.given(rewrites ? { ...shown.files } : shown.files, shown.rows);
  const render = () => queues.render.length || queues.render.push(show);
  // The latest change made here that the page has, that's in what's kept, and that took each row out.
  let [sent, had] = [0, 0];
  const outs = new Map();
  const keep = (files, { paths, rows, n }) => {
    had = n;
    const written = Object.entries(files).map(([path, text]) => [
      path,
      rewrites && path.endsWith(".json") ? rewritten(JSON.parse(text)) : text,
    ]);
    kept = {
      files: paths.length ? Object.fromEntries(written) : kept.files,
      rows: hosted ? withRows(kept.rows, rows) : undefined,
      version: kept.version + (paths.length || whole ? 1 : 0),
    };
  };
  const showNow = () => {
    shown = kept;
    render();
  };
  // It never shows an older one than it has.
  const hears = (newest) => {
    if (newest.version <= shown.version) return;
    shown = newest;
    render();
  };
  let saving = 0;
  function saved(act) {
    if (++saving > 1) throw new Error("It was handed one while it was saving another");
    let settle;
    const done = (how, value) => {
      saving--;
      settle[how](value);
    };
    queues.app.push(() => act(() => done(0), done));
    return { then: (...both) => void (settle = both) };
  }
  const apps = {
    state(files, change) {
      keep(files, change);
      showNow();
    },
    late: (files, change) => void queues.app.push(() => apps.state(files, change)),
    async(files, change) {
      apps.state(files, change);
      return saved((done) => done());
    },
    slow: (files, change) =>
      saved((done) => {
        const both = [() => apps.state(files, change), done];
        for (const act of chance() < 0.5 ? both : both.reverse()) act();
      }),
    server: (files, change) =>
      saved((_, done) => {
        const lost = closes ? 1 : chance();
        const fail = () => queues.app.push(() => done(1, new Error("No answer")));
        if (lost < 0.05) return fail();
        if (version === kept.version || (!whole && !change.paths.length)) keep(files, change);
        // Its rows go in whatever the files are.
        else if (hosted && !whole) keep(files, { ...change, paths: [] });
        const newest = kept;
        if (lost < 0.1) return fail();
        queues.app.push(() => {
          if (whole) {
            hears(newest);
            version = shown.version;
            return done(0, { files: shown.files, rows: shown.rows });
          }
          version = newest.version;
          if (newest.version >= shown.version) shown = { ...newest, rows: kept.rows };
          render();
          done(0, says ? { files: newest.files, rows: kept.rows } : newest.files);
        });
      }),
  };

  const session = new Session(kind, start, kept.rows, {
    change: (files, change) => apps[app](files, { ...change, n: sent }),
    open() {},
    full() {},
    url: () => undefined,
    there: () => open,
  });
  const port = { postMessage: (m) => queues.frame.push(structuredClone(m)), close() {}, onmessage: null };
  const live = new Live({
    send(n, patch) {
      queues.page.push(structuredClone({ n, patch }));
      for (const path of Object.keys(patch)) if (!patch[path]) outs.set(path, n);
    },
    changed() {},
    say() {},
  });
  live.start(new Map(session.open(port, { theme: "light", user: "" }).rows));

  const into = new Map(); // what others put in rows made here, by path
  let mine = mineIn(Object.fromEntries(live.rows));
  let theirs = theirsIn(rowsIn(kept));
  let [turn, flickers] = [0, 0];
  const type = (rows) => {
    const [text, who] = [rows[TEXT], pick(["one", "two"])];
    const had = lineIn(text, who);
    const words = had && chance() < 0.3 ? had.slice(0, -1) : had + "abcdefghij"[++turn % 10];
    live.edit({ [TEXT]: { put: withLine(text, who, words) } }, chance() < 0.7 ? `typed ${who}` : "");
  };
  const change = () => {
    const id = pick(["e/a", "e/b"]);
    if (id === "e/a" && chance() < 0.3) live.edit({ [id]: { set: { deep: { mine: pick([0, ++turn]) } } } });
    else live.edit({ [id]: { set: { [pick(["x", "y"])]: pick([0, 1, ++turn]) } } });
  };
  const make = (rows) => {
    const [own, what] = [Object.keys(those(rows, "e/mine")), chance()];
    if (!own.length || what < 0.4) live.edit({ [`e/mine${++turn}`]: { put: { x: turn, y: 0, more: {} } } });
    else if (what < 0.7) live.edit({ [pick(own)]: null });
    else if (what < 0.9) live.edit({ [pick(own)]: { set: { y: ++turn } } });
    else live.edit({ "e/a": { set: { extra: rows["e/a"].extra ? { __delete__: true } : { k: ++turn } } } });
  };
  const acts = {
    mine() {
      const [what, rows] = [chance(), Object.fromEntries(live.rows)];
      if (what < 0.45) type(rows);
      else if (what < 0.55) live.edit({ "m.json": { set: { title: `T${++turn}` } } });
      else if (what < 0.85) change();
      else make(rows);
      mine = mineIn(Object.fromEntries(live.rows));
    },
    undo() {
      if (chance() < 0.5) live.undo();
      else live.redo();
      mine = mineIn(Object.fromEntries(live.rows));
    },
    page() {
      const m = queues.page.shift();
      if (!m) return;
      sent = m.n;
      port.onmessage({ data: m });
    },
    frame() {
      const m = queues.frame.shift();
      if (!m) return;
      if ("patch" in m) live.take(m.patch, m.has);
      else if ("has" in m) live.has(m.has);
      // Nothing that they typed or moved goes away, not even for a moment.
      if (!equal(mineIn(Object.fromEntries(live.rows)), mine)) flickers++;
    },
    app: () => queues.app.shift()?.(),
    render: () => queues.render.shift()?.(),
    again: () => rewrites && render(),
    timers() {
      const timer = queues.timers.sort((a, b) => a.ms - b.ms).shift();
      timer?.act();
    },
    others() {
      // An app that keeps an older one has theirs out of it for a moment. They go on from one that has it all.
      const all_ = rowsIn(kept);
      if (alone || !equal(theirsIn(all_), theirs) || [...into].some(([path, n]) => !equal(intoIn(all_[path]), n)))
        return;
      let { files, rows } = kept;
      const [what, all] = [chance(), { ...(rows ?? JSON.parse(files["rows.json"])) }];
      if (what < 0.4) files = { ...files, [TEXT]: withLine(files[TEXT], "theirs", `${theirs.line}[${++turn}]`) };
      else if (what < 0.5) {
        const m = { ...JSON.parse(files["m.json"]), note: `N${++turn}` };
        files = { ...files, "m.json": JSON.stringify(m) };
      } else {
        const own = Object.keys(theirs.rows);
        if (what < 0.65) {
          // Where a save may go over a newer one, a row that they took out can come back.
          if (own.length && app === "server" && chance() < 0.4) delete all[pick(own)];
          else all[`e/theirs${++turn}`] = { theirs: turn };
        } else if (what < 0.7) all["e/a"] = { ...all["e/a"], deep: { ...all["e/a"].deep, theirs: ++turn } };
        else if (what < 0.8) {
          const path = pick(Object.keys(those(all, "e/mine")));
          if (!path) return;
          all[path] = { ...all[path], theirs: ++turn, more: { theirs: turn } };
          // Where its being taken out is on its way, this goes with it, though the row may be put back later.
          if (!(outs.get(path) > had)) into.set(path, [turn, turn]);
        } else {
          const id = pick(["e/a", "e/b"]);
          all[id] = { ...all[id], theirs: ++turn };
        }
        if (hosted) rows = all;
        else files = { ...files, "rows.json": JSON.stringify(all, null, 2) };
      }
      kept = { files, rows, version: kept.version + (files === kept.files && !whole ? 0 : 1) };
      theirs = theirsIn(rowsIn(kept));
      if (app !== "server") {
        shown = kept;
        show();
      } else if (chance() < 0.6) {
        const newest = kept;
        queues.app.push(() => {
          if (whole) return hears(newest);
          if (newest.version >= shown.version) shown = { ...newest, rows: kept.rows };
          render();
        });
      }
    },
  };
  const most = [
    [0.3, "mine"],
    [0.35, "undo"],
    [0.5, "page"],
    [0.65, "frame"],
    [0.68, "timers"],
    [0.78, "app"],
    [0.87, "render"],
    [0.9, "again"],
    [1, "others"],
  ];
  try {
    for (let i = 0; i < steps; i++) {
      const what = chance();
      acts[most.find(([to]) => what < to)[1]]();
      // With the row it goes, whenever that's taken out here.
      for (const path of into.keys()) if (!live.rows.has(path)) into.delete(path);
    }
    if (closes) {
      while (queues.page.length) acts.page();
      session.close();
      open = false;
      queues.frame = [];
      // One that was taken out and put back may go to the app after they changed it, and it hears of nothing any more.
      into.clear();
    }
    let turns = 0;
    const settle = () => {
      for (;;) {
        const left = ["page", "frame", "app", "render"].filter((name) => queues[name].length);
        if (!left.length && !queues.timers.length) return;
        if (++turns > 4000) throw new Error("It goes on and on");
        acts[left.length ? pick(left) : "timers"]();
      }
    };
    settle();
    // It hears of what others did at last.
    showNow();
    settle();
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError] = now;
  }
  const end = rowsIn(kept);
  return {
    // As each of them left it, and as it's kept.
    left: { mine, theirs, into: Object.fromEntries(into) },
    kept: {
      mine: mineIn(end),
      theirs: theirsIn(end),
      into: Object.fromEntries([...into.keys()].map((path) => [path, intoIn(end[path])])),
    },
    editor: closes ? end : Object.fromEntries(live.rows),
    app: end,
    flickers,
  };
}
