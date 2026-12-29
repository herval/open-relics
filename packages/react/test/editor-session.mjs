// An editor's two ends (its frame, and the page that keeps the files), the app that has them, and somebody else who changes
// the same package, taking turns in an order that a number decides.
import { Live } from "../dist/editor/frame/live.js";
import { applied } from "../dist/editor/rows.js";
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
const map = (rows) => new Map(Object.entries(rows));
// Words that one adds to a line of their own.
const add = (text, who, word) => text.replace(new RegExp(`(<p>${who}:.*?)</p>`), `$1${word}</p>`);
const words = (text) => String(text).match(/\[\w+\]/g) ?? [];

/**
 * `app`: "state" keeps each change as it's handed over. "async" does too, and says when it's saved. "slow" only shows what's
 * been saved. "server" saves against the version it showed, and shows what's there when somebody else was first; some of its
 * answers get lost. `hosted`: it keeps the rows itself.
 */
export function simulate(seed, app, hosted = false, steps = 50) {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pick = (list) => list[Math.floor(chance() * list.length)];

  const start = {
    "m.json": '{ "v": 1, "title": "T" }',
    [TEXT]: "<p>mine:</p>\n<p>theirs:</p>\n",
    ...(hosted ? {} : { "rows.json": JSON.stringify(ROWS, null, 2) }),
  };
  // What there is where it's kept, and what the app shows of it.
  let kept = { files: start, rows: hosted ? ROWS : undefined, version: 1 };
  let shown = kept;
  let given = kept.version;
  const show = () => {
    given = shown.version;
    session.given(shown.files, shown.rows);
  };

  const [toApp, toPage, toFrame, timers] = [[], [], [], []];
  const now = [globalThis.setTimeout, globalThis.clearTimeout];
  globalThis.setTimeout = (act, ms) => {
    const timer = { act, ms };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => timers.includes(timer) && timers.splice(timers.indexOf(timer), 1);

  let saving = 0;
  function change(files, { paths, rows }) {
    const keep = () => {
      const all = hosted ? Object.fromEntries(applied(map(kept.rows), rows)) : undefined;
      kept = { files: paths.length ? files : kept.files, rows: all, version: kept.version + (paths.length ? 1 : 0) };
    };
    const base = given;
    if (app === "state") {
      keep();
      shown = kept;
      toApp.push(show);
      return undefined;
    }
    if (++saving > 1) throw new Error("It was handed one while it was saving another");
    let settle;
    const done = (well) => {
      saving--;
      settle[well ? 0 : 1](new Error("No answer"));
    };
    if (app !== "server") {
      if (app === "async") {
        keep();
        shown = kept;
        toApp.push(show);
      }
      toApp.push(() => {
        if (app === "slow") keep();
        shown = kept;
        for (const act of chance() < 0.5 ? [show, () => done(true)] : [() => done(true), show]) act();
      });
    } else
      toApp.push(() => {
        const lost = chance();
        if (lost < 0.05) return toApp.push(() => done(false));
        // Its rows go in one by one, whatever the files are.
        if (base === kept.version || !paths.length) keep();
        else if (hosted) kept = { ...kept, rows: Object.fromEntries(applied(map(kept.rows), rows)) };
        const there = kept;
        if (lost < 0.1) return toApp.push(() => done(false));
        toApp.push(() => {
          if (there.version >= shown.version) shown = { ...there, rows: kept.rows };
          for (const act of chance() < 0.5 ? [show, () => done(true)] : [() => done(true), show]) act();
        });
      });
    return { then: (well, not) => void (settle = [well, not]) };
  }

  const session = new Session(kind, start, kept.rows, { change, open() {}, full() {}, url: () => undefined });
  const port = { postMessage: (m) => toFrame.push(structuredClone(m)), close() {}, onmessage: null };
  const live = new Live({ send: (n, patch) => toPage.push(structuredClone({ n, patch })), changed() {}, say() {} });
  live.start(new Map(session.open(port, { theme: "light", user: "" }).rows));

  const [theirs, lost] = [[], []];
  let turn = 0;
  const acts = {
    mine() {
      const what = chance();
      const text = live.rows.get(TEXT);
      if (what < 0.5) live.edit({ [TEXT]: { put: add(text, "mine", `[m${++turn}]`) } }, chance() < 0.7 ? "typed" : "");
      else if (what < 0.6) live.edit({ "m.json": { set: { title: `T${++turn}` } } });
      else {
        const set = chance() < 0.3 ? { deep: { mine: ++turn } } : { [pick(["x", "y"])]: pick([0, 1, ++turn]) };
        live.edit({ [pick(["e/a", "e/b"])]: { set } });
      }
    },
    undo: () => (chance() < 0.5 ? live.undo() : live.redo()),
    page() {
      const m = toPage.shift();
      if (m) port.onmessage({ data: m });
    },
    frame() {
      const m = toFrame.shift();
      if (m && "patch" in m) {
        const had = words(live.rows.get(TEXT));
        live.take(m.patch, m.has);
        const has = words(live.rows.get(TEXT));
        lost.push(...had.filter((word) => !has.includes(word)));
      } else if (m) live.has(m.has);
    },
    app: () => toApp.shift()?.(),
    later() {
      const timer = timers.sort((a, b) => a.ms - b.ms).shift();
      timer?.act();
    },
    others() {
      const word = `[t${++turn}]`;
      let { files, rows } = kept;
      if (chance() < 0.5) {
        // An app that keeps an older one has theirs out of it for a moment. They go on from one that has it all.
        if (theirs.some((word) => !files[TEXT].includes(word))) return;
        theirs.push(word);
        files = { ...files, [TEXT]: add(files[TEXT], "theirs", word) };
      } else {
        const all = rows ?? JSON.parse(files["rows.json"]);
        const id = pick(Object.keys(all));
        const row = chance() < 0.3 ? { deep: { ...all[id].deep, theirs: turn } } : { theirs: turn };
        const next = { ...all, [id]: { ...all[id], ...row } };
        if (hosted) rows = next;
        else files = { ...files, "rows.json": JSON.stringify(next, null, 2) };
      }
      kept = { files, rows, version: kept.version + (files === kept.files ? 0 : 1) };
      const hear = () => {
        shown = kept;
        show();
      };
      if (app !== "server") hear();
      else if (chance() < 0.5) toApp.push(hear);
    },
  };
  try {
    for (let i = 0; i < steps; i++) {
      const what = chance();
      const act = [
        [0.35, "mine"],
        [0.4, "undo"],
        [0.6, "page"],
        [0.75, "frame"],
        [0.77, "later"],
        [0.9, "app"],
        [1, "others"],
      ].find(([most]) => what < most)[1];
      acts[act]();
    }
    let turns = 0;
    const settle = () => {
      while (toPage.length || toFrame.length || toApp.length || timers.length) {
        if (++turns > 3000) throw new Error("It goes on and on");
        if (toPage.length || toFrame.length || toApp.length) acts[pick(["page", "frame", "app"])]();
        else acts.later();
      }
    };
    settle();
    // It hears of what others did at last.
    shown = kept;
    show();
    settle();
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout] = now;
  }
  const { files, rows } = kept;
  return {
    editor: Object.fromEntries(live.rows),
    app: { "m.json": JSON.parse(files["m.json"]), [TEXT]: files[TEXT], ...(rows ?? JSON.parse(files["rows.json"])) },
    // Words that went out of the frame without anybody taking them out, and somebody else's that aren't anywhere.
    lost: [...lost, ...theirs.filter((word) => !files[TEXT].includes(word))],
  };
}
