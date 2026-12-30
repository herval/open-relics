// Two people in one sheet at once, each with an editor (its frame, its calculator, and the page that keeps the files), and
// the app between them, taking turns in an order that a number decides.
import { isDeepStrictEqual as equal } from "node:util";
import { Store } from "../dist/editor/frame/sheet/store.js";
import { mergeRow } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";
import { bookOf, rowsIn } from "../dist/editor/workbook/book.js";
import { cellOf, isFormula, valueOf } from "../dist/editor/workbook/cells.js";
import { sortedBy } from "../dist/editor/workbook/edits.js";
import { addressed, LOST, refsIn } from "../dist/editor/workbook/refs.js";
import { chartData } from "../dist/sheet-chart-data.js";
import { calculator } from "./calculator.mjs";
import { kind } from "./workbook-random.mjs";

const PEOPLE = ["ann", "bob"];
const hears = PEOPLE.map(() => calculator());

// Each has rows of their own, named after them: a number that they typed, and a formula that says somebody's number again.
const columns = [{ id: "who" }, { id: "n", type: "number" }, { id: "of" }, { id: "x" }];
const FORMULAS = ["B4", "B7", "B2", "B3", "B8", "B6"];
const ROWS = [
  { head: true, cells: { who: "Whose", n: "Number", of: "Another's" } },
  ...["ann1", "bob1", "ann2", "bob2", "ann3", "bob3"].map((who, i) => ({
    cells: { who, n: i + 1, of: { formula: `=${FORMULAS[i]}`, value: 0 } },
  })),
  { cells: { who: "all", n: { formula: "=SUM(B2:B7)", value: 21 } } },
];
for (const [i, name] of FORMULAS.entries()) ROWS[i + 1].cells.of.value = name === "B8" ? 21 : Number(name[1]) - 1;
const SHAPE = {
  tabs: [
    {
      ...{ id: "t", name: "Two", frozen: { rows: 1 }, columns },
      conditionalFormats: [{ range: "B2:B7", when: { ">": 5 }, style: { bold: true } }],
      charts: [{ id: "c", kind: "line", x: "A2:A7", series: [{ values: "B2:B7" }], at: "G2:K9" }],
    },
  ],
};
const FILES = { "sheet.json": JSON.stringify(SHAPE, null, 2), "rows.json": JSON.stringify({ t: ROWS }, null, 2) };
const HOSTED = {
  "sheet/shape": SHAPE,
  ...Object.fromEntries(ROWS.map((row, i) => [`t/r${i + 1}`, { at: `a${i}`, ...row }])),
};

// What a sheet says of each row with a name: its number, and whose its formula names.
function saidBy(book) {
  const list = rowsIn(book, "t");
  const nameAt = (y) => list[y] && valueOf(cellOf(list[y], "who"));
  const out = {};
  for (const r of list) {
    const [who, of] = [valueOf(cellOf(r, "who")), cellOf(r, "of")];
    if (typeof who !== "string" || !PEOPLE.some((name) => who.startsWith(name))) continue;
    const [ref] = isFormula(of) ? refsIn(addressed(of.formula, "t", book)) : [];
    const right = ref && book.shape.tabs[0].columns[ref.area.left]?.id === "n";
    // One that somebody took out may be back again later.
    const names = ref ? (right ? nameAt(ref.area.top) : "another column") : isFormula(of) ? LOST : null;
    out[who] = { n: valueOf(cellOf(r, "n")), of: names };
  }
  return out;
}
/** Formulas in a package whose values aren't what their cells come to: each is one cell, or a sum. */
export function wrong(files) {
  const session = new Session(kind, files, undefined, {});
  const book = bookOf(new Map(session.open({ postMessage() {}, close() {} }, {}).rows));
  const out = [];
  for (const r of rowsIn(book, "t"))
    for (const cell of Object.values(r.cells)) {
      if (!isFormula(cell)) continue;
      const formula = addressed(cell.formula, "t", book);
      const [ref] = refsIn(formula);
      if (!ref || formula.includes(LOST)) continue;
      const named = rowsIn(book, "t")
        .slice(ref.area.top, ref.area.bottom + 1)
        .flatMap((row) =>
          book.shape.tabs[0].columns
            .slice(ref.area.left, ref.area.right + 1)
            .map(({ id }) => valueOf(cellOf(row, id)) ?? 0),
        );
      const lost = named.find((value) => typeof value === "object");
      const sum = formula.startsWith("=SUM(")
        ? (lost ?? named.reduce((sum, value) => sum + (typeof value === "number" ? value : 0), 0))
        : (named[0] ?? 0);
      const value = valueOf(cell);
      if (!equal(value, sum)) out.push(`${formula} is ${JSON.stringify(value)}, and comes to ${JSON.stringify(sum)}`);
    }
  return out;
}

/** What a package's charts call their lines. */
export function namesIn(files) {
  const [{ tabs }, rows] = [JSON.parse(files["sheet.json"]), JSON.parse(files["rows.json"])];
  const book = { tabs, rowsOf: ({ id }) => rows[id] ?? [], locale: "en-US" };
  return tabs.flatMap((tab) =>
    (tab.charts ?? []).map((chart) => chartData(chart, tab, book).data.series.map(({ name }) => name)),
  );
}

/**
 * `app`: "server" is the README's: it saves over the version that an editor has, gives back the newest one there is, and tells
 * the other. Some of what's asked and answered gets lost. "saves" does the same with the rows by path. "state" is one page
 * with both of them on it. "rows" keeps the rows by path, puts each change into them as they are then, and tells both.
 * `formulas`: whether what they name and come to has to be right too.
 */
export async function together(seed, app, { steps = 80, formulas = true } = {}) {
  const numbers = (n) => () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const chance = numbers(seed * 7919 + 13);
  const pick = (list) => list[Math.floor(chance() * list.length)];

  const hosted = app === "rows" || app === "saves";
  const files = hosted ? { "sheet.json": FILES["sheet.json"] } : FILES;
  let kept = { files, rows: hosted ? HOSTED : undefined, version: 1 };
  const queue = []; // the app's
  const answers = []; // what it says to one who saves: that may come after what it has told both since
  const renders = [];
  let timers = [];
  let turn = 10; // names and numbers that nobody has yet
  const problems = [];
  const gone = new Set(); // names that a row had, and that none had after
  // A formula that a sort moves names the cells beside where it is then, as in any spreadsheet.
  const sorts = seed % 3 === 0;
  // Somebody cuts cells and pastes them elsewhere. A formula that the other writes in the meantime names where they were.
  const cuts = seed % 5 === 0;
  const moved = new Set();
  const same = (left, is) => {
    if (!equal(Object.keys(left).sort(), Object.keys(is).sort())) return false;
    // Whether each row is there, and names whom it did: not where the row with that name was taken out.
    const names = (who, of) =>
      !formulas || of === is[who].of || of === LOST || gone.has(of) || sorts || moved.has(of) || moved.has(is[who].of);
    return Object.entries(left).every(([who, { n, of }]) => n === is[who].n && names(who, of));
  };

  const now = [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError, Math.random, Date.now];
  Math.random = numbers(seed); // what rows are named by
  let time = 1e12;
  Date.now = () => time;
  function start(i) {
    const name = PEOPLE[i];
    const [page, frame, calc] = [[], [], []];
    let version = 1; // the one that the editor has, for sure
    const saved = (now) => ({
      then(done, failed) {
        const lost = chance();
        const fail = () => answers.push(() => failed(new Error("No answer")));
        queue.push(() => {
          if (lost < 0.05) return fail();
          if (version === kept.version) {
            kept = { ...now(), version: kept.version + 1 };
            for (const one of people) if (one !== me) one.tell(kept);
          }
          if (lost < 0.1) return fail();
          const answer = kept;
          answers.push(() => {
            const newest = me.show(answer);
            version = newest.version;
            done(newest);
          });
        });
      },
    });
    const save = {
      server(files, change) {
        if (!change.paths.length) problems.push(`${name} hands over nothing`);
        return saved(() => ({ files }));
      },
      saves(_, change) {
        if (!Object.keys(change.rows).length) problems.push(`${name} hands over nothing`);
        return saved(() => ({ files: kept.files, rows: mergedIn(kept.rows, change.rows) }));
      },
      state(files, change) {
        if (!change.paths.length) problems.push(`${name} hands over nothing`);
        kept = { files, version: kept.version + 1 };
        for (const one of people) one.show(kept);
      },
      rows(_, change) {
        kept = { files: kept.files, rows: mergedIn(kept.rows, change.rows), version: kept.version + 1 };
        for (const one of people) one.tell(kept);
      },
    };
    const session = new Session(kind, kept.files, kept.rows, {
      change: (files, change) => save[app](files, change),
      open() {},
      full() {},
      save() {},
      engine() {},
      url: () => undefined,
      there: () => true,
    });
    const port = { close() {}, onmessage: null, postMessage: (m) => frame.push(structuredClone(m)) };
    let worker;
    const store = new Store({
      send: (n, patch, first, more) => page.push(structuredClone({ n, patch, first, more })),
      changed() {},
      say(message, undo) {
        if (!undo) refused = message;
      },
      engine: async () => ({ script: "", wasm: new ArrayBuffer(0) }),
      worker: () => (worker = { terminate() {}, postMessage: (m) => "wasm" in m || calc.push(structuredClone(m)) }),
    });
    let refused = "";
    store.start(new Map(structuredClone(session.open(port, { theme: "light", user: "" }).rows)));

    // What of it is this one's, as they left it.
    const mine = () => Object.fromEntries(Object.entries(saidBy(store.book)).filter(([who]) => who.startsWith(name)));
    const theirs = () => Object.keys(saidBy(store.book)).filter((who) => !who.startsWith(name));
    let left = mine();
    let there = theirs();
    let newest = kept; // what the app shows, once it's drawn
    const me = {
      name,
      store,
      session,
      get left() {
        return left;
      },
      // The app shows this one something, but never one that's older than what it has shown.
      show(state) {
        if (state.version > newest.version) {
          newest = state;
          renders.push(() => session.given(newest.files, newest.rows));
        }
        return newest;
      },
      tell: (state) => void queue.push(() => me.show(state)),
      acts: {
        page() {
          const m = page.shift();
          if (m) port.onmessage({ data: m });
        },
        frame() {
          const m = frame.shift();
          if (!m) return;
          if ("patch" in m) {
            page.push({ heard: true });
            store.take(m.patch, m.has, m.both, m.off);
          } else if ("has" in m) store.has(m.has);
          me.look("heard something");
        },
        calc() {
          const m = calc.shift();
          if (!m) return;
          worker.onmessage({ data: hears[i](m) });
          me.look("calculated something");
        },
        do() {
          const before = Object.keys(saidBy(store.book));
          me.edit();
          const after = new Set(Object.keys(saidBy(store.book)));
          for (const who of before) if (!after.has(who)) gone.add(who);
          left = mine();
        },
      },
      busy: () => Object.entries({ page, frame, calc }).flatMap(([what, list]) => (list.length ? [what] : [])),
      // Nothing that they typed, or put in somewhere, is another one for a moment. And nobody's row comes and goes.
      look(after) {
        const is = mine();
        if (!same(left, is))
          problems.push(`${name} ${after}, and has ${JSON.stringify(is)}, not ${JSON.stringify(left)}`);
        const had = there;
        there = theirs();
        const off = had.filter((who) => !there.includes(who) && !gone.has(who));
        if (off.length) problems.push(`${name} ${after}, and doesn't see ${off} any more`);
      },
      edit() {
        const book = store.book;
        const list = rowsIn(book, "t");
        const nameOf = (r) => String(valueOf(cellOf(r, "who")) ?? "");
        const own = list.filter((r) => nameOf(r).startsWith(name));
        const after = () => pick(list.slice(0, -1)).id; // not under the sum
        const { columns } = book.shape.tabs[0];
        const make = (kind, more) => store.make([{ kind, tab: "t", ...more }]);
        const write = (...cells) => make("writeCells", { cells });
        const blank = list.find((r) => r.id.startsWith(`${name}new`) && !nameOf(r));
        const what = chance();
        if (what < 0.3 && own.length) return write([pick(own).id, "n", ++turn]);
        if (what < 0.45 && own.length) {
          const to = list.indexOf(pick(list.filter((r) => /\d/.test(nameOf(r)))));
          const at = columns.findIndex((c) => c.id === "n");
          const formula = `=«n.${list[to].id}»`;
          if (at >= 0) write([pick(own).id, "of", { formula, value: null }]);
          return;
        }
        if (what < 0.55)
          return make("insertRows", {
            after: after(),
            rows: [{ id: `${name}r${++turn}`, cells: { who: `${name}${turn}`, n: turn } }],
          });
        // Blank rows of one of them: nothing tells two of those apart that are put in one place at once.
        if (what < 0.6 && (seed % 2 === i || blank)) {
          if (blank) return write([blank.id, "who", `${name}${++turn}`], [blank.id, "n", turn]);
          return make("insertRows", { after: after(), rows: [{ id: `${name}new${++turn}` }] });
        }
        if (what < 0.68 && own.length > 1) return make("deleteRows", { rows: [pick(own).id] });
        if (what < 0.76 && own.length && cuts) {
          const from = pick(own);
          const [block, to] = [{ tab: "t", columns: columns.map((c) => c.id) }, `${name}to${++turn}`];
          moved.add(nameOf(from));
          return store.make([
            { kind: "insertRows", tab: "t", after: after(), rows: [{ id: to }] },
            { kind: "moveCells", from: { ...block, rows: [from.id] }, to: { ...block, rows: [to] } },
          ]);
        }
        if (what < 0.76 && own.length) return make("moveRows", { rows: [pick(own).id], after: after() });
        if (what < 0.78)
          return make("insertColumns", { after: pick(columns).id, columns: [{ id: `${name}c${++turn}` }] });
        if (what < 0.8) return make("moveColumns", { columns: [pick(columns).id], after: pick(columns).id });
        if (what < 0.82) {
          const its = columns.find((c) => c.id.startsWith(`${name}c`));
          return its && make("deleteColumns", { columns: [its.id] });
        }
        if (what < 0.84 && sorts)
          return make("orderRows", { rows: sortedBy(list.slice(1, -1), "n", chance() < 0.5, "en-US") });
        if (chance() < 0.6) store.undo();
        else store.redo();
      },
    };
    return me;
  }
  globalThis.setTimeout = (act, ms) => {
    const timer = { act, ms, at: time + ms };
    timers.push(timer);
    return timer;
  };
  globalThis.clearTimeout = (timer) => {
    timers = timers.filter((one) => one !== timer);
  };
  globalThis.reportError = () => {};
  const people = [];
  people.push(start(0), start(1));
  // Their calculators have started.
  await new Promise(setImmediate);
  // `last`: nothing else is left to do. An editor whose saves fail one after the other tries again after half a minute.
  const tick = (last) => {
    const [timer] = timers.filter(({ ms }) => ms < 30_000 || (last && ms === 30_000)).sort((a, b) => a.at - b.at);
    if (!timer) return false;
    timers = timers.filter((one) => one !== timer);
    time = Math.max(time, timer.at);
    timer.act();
    return true;
  };
  const drawn = () => {
    while (renders.length) renders.shift()();
  };
  const settle = () => {
    for (let turns = 0; ; turns++) {
      if (turns > 5000) return void problems.push("It goes on and on");
      const all = people.flatMap((one) => one.busy().map((what) => one.acts[what]));
      for (const line of [queue, answers]) if (line.length) all.push(line.shift.bind(line));
      if (all.length) {
        const act = pick(all)();
        if (typeof act === "function") act();
      } else if (!tick(true)) return;
      drawn();
    }
  };
  try {
    for (let i = 0; i < steps; i++) {
      const [who, what] = [pick(people), chance()];
      time += 20;
      if (what < 0.25) who.acts.do();
      else if (what < 0.42) who.acts.page();
      else if (what < 0.59) who.acts.frame();
      else if (what < 0.74) who.acts.calc();
      else if (what < 0.95) pick([queue, queue, answers]).shift()?.();
      else tick();
      drawn();
    }
    settle();
    // Both hear of what the other did at last.
    for (const one of people) one.tell(kept);
    settle();
  } finally {
    [globalThis.setTimeout, globalThis.clearTimeout, globalThis.reportError, Math.random, Date.now] = now;
  }

  // The package, as it is at the end.
  const end = hosted ? packed(kept.rows) : kept.files;
  const says = (files) => [JSON.parse(files["sheet.json"]), JSON.parse(files["rows.json"])];
  // As the app would have them: how rows and columns are put in order here is nobody's business.
  const out = (rows) => packed(Object.fromEntries(kind.form(files, HOSTED).out(rows)));
  const views = people.map(({ session, store }) => says(hosted ? out(store.rows) : session.files));
  if (!equal(views[0], views[1])) problems.push("They see two sheets");
  if (!equal(views[0], says(end))) problems.push("What they see isn't what's kept");
  for (const { name, left, store } of people) {
    const is = Object.fromEntries(Object.entries(saidBy(store.book)).filter(([who]) => who.startsWith(name)));
    if (!same(left, is)) problems.push(`${name} left ${JSON.stringify(left)}, and it's ${JSON.stringify(is)}`);
  }
  if (formulas) {
    problems.push(...wrong(end));
    for (const name of namesIn(end).flat())
      if (name !== "Number") problems.push(`The chart's line is called "${name}"`);
  }
  return { files: end, problems };
}
/** The rows that an app has once a change is in them. */
export function mergedIn(rows, changes) {
  const out = { ...rows };
  for (const [path, change] of Object.entries(changes)) {
    const row = mergeRow(out[path], change);
    if (row === undefined) delete out[path];
    else out[path] = row;
  }
  return out;
}
function packed(rows) {
  const all = Object.entries(rows).filter(([path]) => path !== "sheet/shape");
  const t = all.sort(([a, x], [b, y]) => (x.at < y.at ? -1 : x.at > y.at ? 1 : a < b ? -1 : 1));
  return {
    "sheet.json": JSON.stringify(rows["sheet/shape"]),
    "rows.json": JSON.stringify({ t: t.map(([path, { at: _, ...row }]) => ({ id: path.slice(2), ...row })) }),
  };
}
