// Two people in one sheet at once, each with an editor (its frame, its calculator, and the page that keeps the files), and
// the app between them, taking turns in an order that a number decides.
import { isDeepStrictEqual as equal } from "node:util";
import { Store } from "../dist/editor/frame/sheet/store.js";
import { mergeRow } from "../dist/editor/rows.js";
import { Session } from "../dist/editor/session.js";
import { bookOf, rowsIn } from "../dist/editor/workbook/book.js";
import { cellOf, isFormula, valueOf } from "../dist/editor/workbook/cells.js";
import { seriesOf, withMore, withOne } from "../dist/editor/workbook/chart.js";
import { sortedBy } from "../dist/editor/workbook/edits.js";
import { chartOf, withLine } from "../dist/editor/workbook/guess.js";
import { chartsOf } from "../dist/editor/workbook/looks.js";
import { addressed, LOST, rangeAt, refsIn } from "../dist/editor/workbook/refs.js";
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
const TWO = {
  ...{ id: "t", name: "Two", frozen: { rows: 1 }, columns },
  conditionalFormats: [{ range: "B2:B7", when: { ">": 5 }, style: { bold: true } }],
  charts: [{ id: "c", kind: "line", x: "A2:A7", series: [{ values: "B2:B7" }], at: "G2:K9" }],
};
// Another tab, that a chart in the first one has its labels from. One of its own has numbers from there.
const NAMES = {
  ...{ id: "n", name: "Names", columns: [{ id: "a" }, { id: "b", type: "number" }] },
  charts: [
    {
      ...{ id: "own", kind: "bar", title: "Own", x: "A2:A5", at: "G2:K9" },
      series: [{ values: "Two!B2:B5" }, { values: "B2:B5" }],
    },
  ],
};
const FAR = { id: "far", kind: "bar", title: "Far", x: "Names!A2:A", series: [{ values: "B2:B" }], at: "M2:Q9" };
const NAMED = [
  { cells: { a: "Name", b: "Size" } },
  ...[1, 2, 3, 4, 5].map((n) => ({ cells: { a: `name ${n}`, b: n } })),
  ...[{ cells: {} }, { cells: {} }],
];
/** What they start with: a package, and the rows by path. */
function started(far) {
  const shape = { tabs: far ? [{ ...TWO, charts: [...TWO.charts, FAR] }, NAMES] : [TWO] };
  const rows = far ? { t: ROWS, n: NAMED } : { t: ROWS };
  const byPath = Object.entries(rows).flatMap(([tab, all]) =>
    all.map((row, i) => [`${tab}/r${i + 1}`, { at: `a${i}`, ...row }]),
  );
  return {
    files: { "sheet.json": JSON.stringify(shape, null, 2), "rows.json": JSON.stringify(rows, null, 2) },
    hosted: { "sheet/shape": shape, ...Object.fromEntries(byPath) },
  };
}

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
 * `formulas`: whether what they name and come to has to be right too. `looks`: they pick colors, merge blank cells, and make
 * charts as well, and change those. `far`: there's another tab, and charts with lines in both. `late`: how many ms what
 * somebody hands on may wait at most, before the clock goes on. After ten seconds an editor takes it for lost.
 */
export async function together(seed, app, options = {}) {
  const { steps = 80, formulas = true, looks = false, far = false, late = 5_000, trace } = options;
  const numbers = (n) => () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const chance = numbers(seed * 7919 + 13);
  const pick = (list) => list[Math.floor(chance() * list.length)];

  const hosted = app === "rows" || app === "saves";
  const begun = started(far);
  const files = hosted ? { "sheet.json": begun.files["sheet.json"] } : begun.files;
  let kept = { files, rows: hosted ? begun.hosted : undefined, version: 1 };
  // Each line of what waits to go on, and since when.
  const [lines, since] = [[], new WeakMap()];
  const line = (next = (list) => list.shift()()) => {
    const list = [];
    list.push = (one) => (since.set(one, time), Array.prototype.push.call(list, one));
    lines.push({ list, next });
    return list;
  };
  const queue = line(); // the app's
  const answers = line(); // what it says to one who saves: that may come after what it has told both since
  const renders = [];
  let timers = [];
  let turn = 10; // names and numbers that nobody has yet
  const problems = [];
  const gone = new Set(); // names that a row had, and that none had after
  const picked = new Map(); // how each of them left a chart's kind, title and colors, and a column's colors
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
    const [page, frame, calc] = ["page", "frame", "calc"].map((what) => line(() => me.acts[what]()));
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
      change: (files, change) => (trace?.(name, change), save[app](files, change)),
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
          const [before, had, first] = [Object.keys(saidBy(store.book)), picksIn(store.book), firstsIn(store.book)];
          me.edit();
          const [after, has] = [new Set(Object.keys(saidBy(store.book))), picksIn(store.book)];
          for (const who of before) if (!after.has(who)) gone.add(who);
          for (const what of new Set([...Object.keys(had), ...Object.keys(has)])) {
            if (had[what] === has[what]) continue;
            // With one series more, or one less, nobody picked another color, unless it's another one that's left. With the
            // chart taken out, or put back, they did.
            const kind = what.replace("the color of chart", "the kind of chart");
            const isThere = [had, has].every((all) => all[kind] !== undefined);
            const isMore = kind !== what && isThere && [had, has].some((all) => all[what] === undefined);
            if (isMore && first[what] === firstsIn(store.book)[what]) continue;
            if (isMore && has[what] === undefined) picked.delete(what);
            else picked.set(what, { ...picked.get(what), [name]: has[what] });
          }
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
        const sum = list.findIndex((r) => nameOf(r) === "all");
        const after = () => pick(list.slice(0, sum)).id; // not under the sum
        const { columns } = book.shape.tabs[0];
        const make = (kind, more) => store.make([{ kind, tab: "t", ...more }]);
        const write = (...cells) => make("writeCells", { cells });
        const blank = list.find((r) => r.id.startsWith(`${name}new`) && !nameOf(r));
        if (looks && chance() < 0.4) return this.dress(book, make);
        if (far && chance() < 0.45) return this.label(rowsIn(book, "n"));
        // Under the sum, where a chart goes on to the last row.
        const last = list.at(-1).id;
        if (far && chance() < 0.12) return make("insertRows", { after: last, rows: [{ id: `${name}e${++turn}` }] });
        if (far && chance() < 0.12 && /^(ann|bob)e/.test(last)) return make("deleteRows", { rows: [last] });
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
          return make("orderRows", { rows: sortedBy(list.slice(1, sum), "n", chance() < 0.5, "en-US") });
        if (chance() < 0.6) store.undo();
        else store.redo();
      },
      // In the other tab: rows come and go, mostly at its end, and get another name, or none.
      label(rows) {
        const make = (kind, more) => store.make([{ kind, tab: "n", ...more }]);
        const [what, last, isAny] = [chance(), rows.at(-1)?.id, rows.length > 1];
        const one = () => ({ rows: [{ id: `${name}f${++turn}` }] });
        if (what < 0.3) return make("insertRows", { after: last ?? null, ...one() });
        if (what < 0.45 && last) return make("insertRows", { after: pick(rows).id, ...one() });
        if (what < 0.7 && isAny) return make("deleteRows", { rows: [last] });
        if (what < 0.78 && isAny) return make("deleteRows", { rows: [pick(rows.slice(1)).id] });
        if (what < 0.86 && last)
          return isAny && make("writeCells", { cells: [[pick(rows.slice(1)).id, pick(["a", "b"]), null]] });
        if (last) make("writeCells", { cells: [[chance() < 0.5 ? last : pick(rows).id, "a", `${name} ${++turn}`]] });
      },
      dress(book, make) {
        const [tab] = book.shape.tabs;
        const [list, { columns }] = [rowsIn(book, "t"), tab];
        const upTo = (n) => Math.floor(chance() * n);
        const run = (all, most) => {
          const from = upTo(all.length);
          return all.slice(from, from + 1 + upTo(most)).map(({ id }) => id);
        };
        const what = chance();
        if (what < 0.3) {
          const to = { [pick(["fill", "color"])]: pick(["red", "teal", "#ffeecc", null]) };
          const [rows, across] = [chance() < 0.3 ? null : run(list, 3), chance() < 0.3 ? null : run(columns, 2)];
          return make("setStyle", { rows, columns: across, to });
        }
        if (what < 0.55) {
          // Nobody's names, numbers or formulas are in those.
          const isBlank = ({ id }) => !["who", "n", "of"].includes(id);
          const from = columns.findIndex((c, x) => isBlank(c) && !(x && isBlank(columns[x - 1])));
          const spare = from < 0 ? [] : columns.slice(from);
          const end = spare.findIndex((c) => !isBlank(c));
          return (
            spare.length &&
            make("mergeCells", { rows: run(list, 3), columns: run(end < 0 ? spare : spare.slice(0, end), 3) })
          );
        }
        if (what < 0.62) return make("splitCells", { rows: run(list, 4), columns: run(columns, 4) });
        const at = () => {
          const [top, left] = [upTo(list.length + 4), upTo(columns.length + 3)];
          return rangeAt({ top, left, bottom: top + 4 + upTo(4), right: left + 1 + upTo(3) }, "t", book);
        };
        const charts = chartsOf(book, tab);
        const n = columns.findIndex((c) => c.id === "n");
        const lineOf = () => {
          const top = 1 + upTo(Math.max(1, list.length - 3));
          return { top, bottom: Math.min(list.length - 2, top + 1 + upTo(4)), left: n, right: n };
        };
        if (what < 0.72 && charts.length < 4) {
          const made = chartOf(book, tab, lineOf());
          return (
            made &&
            store.make([{ kind: "addChart", tab: "t", id: `${name}k${++turn}`, chart: { ...made.chart, at: at() } }])
          );
        }
        if (!charts.length) return;
        const { name: chart, chart: its } = pick(charts);
        if (what > 0.96) return make("deleteChart", { chart });
        const one = pick(seriesOf(its).map(([id]) => id));
        const to = pick([
          () => ({ at: at() }),
          () => ({ kind: pick(["bar", "line", "stacked"]), title: `Title ${++turn}` }),
          () => ({ series: withOne(its, one, { color: pick(["red", "blue"]) }).series }),
          () => ({ series: withOne(its, one, null).series }),
          // Called what they are, wherever they start.
          () => {
            const { values } = seriesOf(its)[0][1];
            return { series: withMore(its, { name: "Number", values }, `${name}s${++turn}`).series };
          },
          () => {
            const next = withLine(book, tab, its, one, rangeAt(lineOf(), "t", book));
            const all = seriesOf(next).reduce((chart, [id]) => withOne(chart, id, { name: "Number" }), next);
            return { x: all.x, series: all.series };
          },
        ])();
        return make("setChart", { chart, to });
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
  // What has waited for long goes on before the clock does.
  const hurried = () => {
    for (;;) {
      const next = Math.min(...timers.filter(({ ms }) => ms < 30_000).map(({ at }) => at));
      const from = ({ list }) => since.get(list[0]);
      const [oldest] = lines.filter(({ list }) => list.length).sort((a, b) => from(a) - from(b));
      if (!oldest || next === Infinity || next <= from(oldest) + late) return;
      oldest.next(oldest.list);
      drawn();
    }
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
      else {
        hurried();
        tick();
      }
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
  const out = (rows) => packed(Object.fromEntries(kind.form(files, begun.hosted).out(rows)));
  const views = people.map(({ session, store }) => says(hosted ? out(store.rows) : session.files));
  if (!equal(views[0], views[1])) problems.push("They see two sheets");
  if (!equal(views[0], says(end))) problems.push("What they see isn't what's kept");
  for (const { name, left, store } of people) {
    const is = Object.fromEntries(Object.entries(saidBy(store.book)).filter(([who]) => who.startsWith(name)));
    if (!same(left, is)) problems.push(`${name} left ${JSON.stringify(left)}, and it's ${JSON.stringify(is)}`);
  }
  // What somebody picked is as one of them left it, whoever changed something else of the same chart or column meanwhile.
  const picks = picksIn(people[0].store.book);
  for (const [what, by] of looks ? picked : [])
    if (picks[what] !== undefined && !Object.values(by).includes(picks[what]))
      problems.push(`${what} is ${picks[what]}, and they left it ${JSON.stringify(by)}`);
  if (formulas) {
    problems.push(...wrong(end));
    const charts = says(end)[0].tabs.flatMap((tab) => tab.charts ?? []);
    namesIn(end).forEach((names, i) => {
      // One that somebody made of cells with no header has nothing to be called.
      const isBare = names.length === 1 && !names[0] && /^(ann|bob)k/.test(charts[i].id);
      for (const name of isBare ? [] : names)
        if (!/^(Number|Size|Column [A-Z])$/.test(name)) problems.push(`The chart's line is called "${name}"`);
    });
  }
  return { files: end, problems, views };
}
// Each thing that only somebody's pick changes, as text. The rest of a chart goes along with the cells.
function picksIn(book) {
  const [tab] = book.shape.tabs;
  const all = (tab?.columns ?? []).flatMap(({ id, style = {} }) =>
    ["fill", "color"].map((key) => [`the ${key} of column ${id}`, style[key]]),
  );
  for (const { name, chart } of tab ? chartsOf(book, tab) : []) {
    for (const key of ["kind", "title"]) all.push([`the ${key} of chart ${name}`, chart[key]]);
    // A file gives its lines no names.
    const series = seriesOf(chart);
    if (series.length === 1) all.push([`the color of chart ${name}`, series[0][1].color]);
  }
  return Object.fromEntries(all.map(([what, value]) => [what, JSON.stringify(value ?? null)]));
}
// The series that a chart's color is of, where it has one.
const firstsIn = (book) =>
  Object.fromEntries(
    (book.shape.tabs[0] ? chartsOf(book, book.shape.tabs[0]) : []).map(({ name, chart }) => [
      `the color of chart ${name}`,
      seriesOf(chart)[0]?.[0],
    ]),
  );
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
  all.sort(([a, x], [b, y]) => (x.at < y.at ? -1 : x.at > y.at ? 1 : a < b ? -1 : 1));
  const tabs = {};
  for (const { id } of rows["sheet/shape"].tabs) tabs[id] = [];
  for (const [path, { at: _, ...row }] of all) tabs[path[0]].push({ id: path.slice(2), ...row });
  return { "sheet.json": JSON.stringify(rows["sheet/shape"]), "rows.json": JSON.stringify(tabs) };
}
