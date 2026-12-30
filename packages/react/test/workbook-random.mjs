// Somebody who does anything at all to a sheet: edits made at random, as the editor's frame makes them, through the page to
// the package's files. What each formula names is held against what it named before.
import { Store } from "../dist/editor/frame/sheet/store.js";
import { editors } from "../dist/editor/kinds.js";
import { Session } from "../dist/editor/session.js";
import { rowsIn, tabIn } from "../dist/editor/workbook/book.js";
import { cellOf, columnAt, isFormula, isHead, newId } from "../dist/editor/workbook/cells.js";
import { sortedBy } from "../dist/editor/workbook/edits.js";
import { mergedOf, chartsOf } from "../dist/editor/workbook/looks.js";
import { addressed, areaIn, kept, refsIn } from "../dist/editor/workbook/refs.js";

export const kind = editors.find(({ name }) => name === "sheet");

/** Why a change can't be made. */
class Said extends Error {}
const ENGINE = { script: "", wasm: new ArrayBuffer(0) };
/**
 * A sheet that's open: `edit` makes edits, and `files` is the package after them. `app`: the rows, of one that keeps those
 * itself, and `saves` what it says to a change. `calculator`: calculator.mjs's `hear`, and `engine` loads it. `none`: the
 * app has no such thing.
 */
export function open(files, { app, saves, calculator, engine = async () => ENGINE, none = false } = {}) {
  let now = { files, rows: app };
  const session = new Session(kind, files, app, {
    change(files, change) {
      now = { files, rows: change.rows };
      sent.push(change);
      return saves?.(change);
    },
    open() {},
    full() {},
    save() {},
    engine: async () => ENGINE,
    url: () => undefined,
    there: () => true,
  });
  const sent = [];
  const port = { close() {}, onmessage: null, postMessage: (m) => queue.push(structuredClone(m)) };
  const queue = [];
  const hear = () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      if (!("patch" in m)) live.has(m.has);
      else {
        port.onmessage({ data: { heard: true } });
        live.take(m.patch, m.has, m.both, m.off);
      }
    }
  };
  const said = [];
  const live = new Store({
    send: (n, patch, first, more) => port.onmessage({ data: structuredClone({ n, patch, first, more }) }),
    changed() {},
    say(message, undo) {
      if (!undo) throw new Said(message);
      said.push(message);
    },
    engine: () => (calculator ? engine() : new Promise(() => {})),
    // It answers when it's told to.
    worker: () =>
      (worker = {
        onmessage: null,
        onerror: null,
        terminate: () => asked.splice(0),
        postMessage: (m) => "wasm" in m || asked.push(m),
      }),
  });
  let worker;
  const asked = [];
  /** It has started, where there are formulas. */
  const ready = () => new Promise(setImmediate);
  live.none = none;
  live.start(new Map(structuredClone(session.open(port, { theme: "light", user: "" }).rows)));
  const book = () => live.book;
  const answer = () => {
    const m = asked.shift();
    if (!m) return false;
    worker.onmessage({ data: structuredClone(calculator(structuredClone(m))) });
    hear();
    return true;
  };
  return {
    live,
    sent,
    ready,
    book,
    files: () => session.files,
    /** What was said since this was last called. */
    said: () => said.splice(0),
    edit(...edits) {
      const done = live.make(edits);
      hear();
      return done;
    },
    /** The calculator answers what it was asked first. -> whether it was asked anything. */
    answer,
    /** What formulas come to, once everything is calculated. */
    calculate() {
      while (answer());
    },
    /** The app shows something else now: somebody else changed it. */
    given: (files, rows) => (session.given(files, rows), hear()),
    /** The same, but the editor's frame hasn't heard of it when the next thing is done there. */
    crosses: (files, rows) => session.given(files, rows),
    undo: () => (live.undo(), hear()),
    redo: () => (live.redo(), hear()),
    /** A formula, as it's typed on a tab. */
    formula: (text, tab) => ({ formula: kept(text, tab, book()), value: 1 }),
  };
}

const placeOf = (address) => {
  const [, x, y] = /^([A-Z]+)(\d+)$/.exec(address);
  return { y: y - 1, x: columnAt(x) };
};
/** The edits that move cells, by their addresses, to where the first of them goes: `on` another tab, or their own. */
export function moving(book, tab, cells, to, on = tab) {
  const ends = cells.split(":").map(placeOf);
  const [first, last, at] = [ends[0], ends.at(-1), placeOf(to)];
  const [height, width] = [last.y - first.y + 1, last.x - first.x + 1];
  const [rows, columns] = [rowsIn(book, on), tabIn(book, on).columns];
  // As many as it takes.
  const more = (list, n) => Array.from({ length: Math.max(0, n - list.length) }, () => ({ id: newId("n") }));
  const [freshRows, freshColumns] = [more(rows, at.y + height), more(columns, at.x + width)];
  const ids = (list, from, n) => list.slice(from, from + n).map(({ id }) => id);
  return [
    ...(freshRows.length ? [{ kind: "insertRows", tab: on, after: rows.at(-1)?.id ?? null, rows: freshRows }] : []),
    ...(freshColumns.length
      ? [{ kind: "insertColumns", tab: on, after: columns.at(-1).id, columns: freshColumns }]
      : []),
    {
      kind: "moveCells",
      from: {
        tab,
        rows: ids(rowsIn(book, tab), first.y, height),
        columns: ids(tabIn(book, tab).columns, first.x, width),
      },
      to: {
        tab: on,
        rows: ids([...rows, ...freshRows], at.y, height),
        columns: ids([...columns, ...freshColumns], at.x, width),
      },
    },
  ];
}

// The cells that each formula names by themselves, by their ids, and what else of a range is one of those that were there.
function named(book) {
  const out = new Map();
  for (const tab of book.shape.tabs)
    for (const r of rowsIn(book, tab.id))
      for (const [column, cell] of Object.entries(r.cells)) {
        if (!isFormula(cell)) continue;
        const refs = refsIn(addressed(cell.formula, tab.id, book)).map(({ tab: name, area }) => {
          const on = name === null ? tab : book.shape.tabs.find((t) => t.name.toLowerCase() === name.toLowerCase());
          const rows = on ? rowsIn(book, on.id).slice(area.top, Math.min(area.bottom, 1e6) + 1) : [];
          const columns = on ? on.columns.slice(area.left, Math.min(area.right, 1e6) + 1) : [];
          return { on: on?.id, area, rows: rows.map((x) => x.id), columns: columns.map((c) => c.id) };
        });
        out.set(`${tab.id}/${r.id}/${column}`, { formula: cell.formula, refs });
      }
  return out;
}
/** What of `now` names other cells than it did in `was`, once a block of them was moved. */
function straysOf(was, now, { from, to }) {
  const [before, after, wrong] = [named(was), named(now), []];
  const there = (list, ids) => new Map(list.map((id, i) => [id, ids[i]]));
  const [rows, columns] = [there(from.rows, to.rows), there(from.columns, to.columns)];
  const placeIn = (block) => (tab, row, column) =>
    tab === block.tab && block.rows.includes(row) && block.columns.includes(column);
  const [isMoved, isUnder] = [placeIn(from), placeIn(to)];
  for (const [at, { refs }] of before) {
    const [tab, row, column] = at.split("/");
    const goes = isMoved(tab, row, column);
    if (!goes && isUnder(tab, row, column)) continue;
    const has = after.get(goes ? `${to.tab}/${rows.get(row)}/${columns.get(column)}` : at);
    if (has?.refs.length !== refs.length) {
      wrong.push(`${at} names ${refs.length} places, and then ${has?.refs.length}`);
      continue;
    }
    refs.forEach((ref, i) => {
      const lists = [rowsIn(was, ref.on ?? tab), tabIn(was, ref.on ?? tab)?.columns ?? []];
      const beyond = (last, n) => last >= n && last < 1e6;
      const whole =
        ref.on === from.tab &&
        ref.rows.length > 0 &&
        ref.columns.length > 0 &&
        ref.rows.every((id) => rows.has(id)) &&
        ref.columns.every((id) => columns.has(id)) &&
        !beyond(ref.area.bottom, lists[0].length) &&
        !beyond(ref.area.right, lists[1].length);
      const want = whole
        ? [to.tab, ref.rows.map((id) => rows.get(id)), ref.columns.map((id) => columns.get(id))]
        : [ref.on, ref.rows, ref.columns];
      const got = [has.refs[i].on, has.refs[i].rows, has.refs[i].columns];
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${at} is to name ${want}, and names ${got}`);
    });
  }
  return wrong;
}
/** What of `now` names other cells than it did in `was`: what's gone aside, and what was put in between. */
function strays(was, now, edit) {
  if (["writeCells", "orderRows"].includes(edit.kind)) return [];
  if (edit.kind === "moveCells") return straysOf(was, now, edit);
  const [before, after] = [named(was), named(now)];
  const wrong = [];
  const moves = edit.kind.startsWith("move");
  const there = new Map(
    now.shape.tabs.map((t) => [
      t.id,
      { rows: new Set(rowsIn(now, t.id).map((r) => r.id)), columns: new Set(t.columns.map((c) => c.id)) },
    ]),
  );
  for (const [at, { refs }] of before) {
    const has = after.get(at);
    if (!has) continue;
    // One that's lost isn't there to compare, and those after it are others.
    if (has.refs.length !== refs.length) {
      const lost = refs.some(({ on, rows, columns }) => {
        const left = there.get(on);
        return !left || !rows.some((id) => left.rows.has(id)) || !columns.some((id) => left.columns.has(id));
      });
      if (!lost) wrong.push(`${at} lost what it names`);
      continue;
    }
    refs.forEach(({ on, area, rows, columns }, i) => {
      const [left, ref] = [there.get(on), has.refs[i]];
      if (!left || !rows.length || !columns.length) return;
      const one = area.top === area.bottom && area.left === area.right;
      if (moves && !one) return;
      for (const [what, ids] of [
        ["rows", rows],
        ["columns", columns],
      ]) {
        const [want, got] = [ids.filter((id) => left[what].has(id)), ref[what]];
        const fresh = new Set(edit.kind.startsWith("insert") ? edit[what]?.map(({ id }) => id) : []);
        // To the end, whatever comes there.
        if (JSON.stringify(got.filter((id) => !fresh.has(id))) !== JSON.stringify(want))
          wrong.push(`${at} named the ${what} ${want}, and names ${got}`);
        if (one && got.length > 1) wrong.push(`${at} named one cell`);
      }
    });
  }
  return wrong;
}

// The charts that have headers among their numbers, and not nothing else.
function headed(book) {
  const isMixed = (range, tab) => {
    const at = typeof range === "string" ? areaIn(range, tab, book) : null;
    if (!at || at.area.left !== at.area.right) return false;
    const heads = rowsIn(book, at.tab)
      .slice(at.area.top, at.area.bottom + 1)
      .map(isHead);
    return heads.includes(true) && heads.includes(false);
  };
  return book.shape.tabs.flatMap((t) =>
    chartsOf(book, t)
      .filter(({ chart }) => [chart.x, ...chart.series.map(({ values }) => values)].some((r) => isMixed(r, t.id)))
      .map(({ name }) => `${t.id} ${name} has a header among its numbers`),
  );
}

/**
 * `steps` edits on `files`. `sheet`: it's open already. `fills`: some formulas fill cells. `then`: what's done after each,
 * with something that says chances. -> each package on the way, what was wrong, and the sheet, still open.
 */
export function hands(files, seed, steps, { sheet = open(files), fills = false, then = () => {} } = {}) {
  let n = seed * 7919 + 13;
  const chance = () => (n = (n * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const upTo = (most) => Math.floor(chance() * most);
  const pick = (list) => list[upTo(list.length)];
  const some = (list, most) => {
    const at = upTo(list.length);
    return chance() < 0.8 ? list.slice(at, at + 1 + upTo(most)) : list.filter(() => chance() < 0.3);
  };
  const id = (x) => x?.id;
  const after = (list) => (chance() < 0.15 ? null : (id(chance() < 0.3 ? list.at(-1) : pick(list)) ?? null));
  let next = 0;
  const fresh = (prefix) => `${prefix}n${++next}`;
  const cellName = (t, more = 3) =>
    `${chance() < 0.1 ? "$" : ""}${String.fromCharCode(65 + upTo(Math.min(26, t.columns.length + 1)))}${chance() < 0.1 ? "$" : ""}${1 + upTo(rowsIn(sheet.book(), t.id).length + more)}`;
  function formula(own) {
    if (fills && chance() < 0.35)
      return { formula: pick(["=SEQUENCE(3)", "=SEQUENCE(2,3)", "=SEQUENCE(4)"]), value: null };
    const { tabs } = sheet.book().shape;
    const on = chance() < 0.7 ? own : pick(tabs);
    const said = on === own ? "" : `'${on.name.replace(/'/g, "''")}'!`;
    const [a, b] = [cellName(on), cellName(on)];
    const text = pick([
      `=${said}${a}`,
      `=${said}${a}+${b}*2`,
      `=SUM(${said}${a}:${b})`,
      `=SUM(${said}${a}:${b})-${said}${a}`,
      `=COUNT(${said}${a.replace(/[$\d]/g, "")}:${b.replace(/[$\d]/g, "")})`,
      `=IF(${a}>0,"«${b}»",${said}${b})`,
      `=${a.toLowerCase()}`,
    ]);
    return { ...sheet.formula(text, own.id), ...(fills ? { value: null } : {}) };
  }
  const value = (t) => {
    const what = chance();
    if (what < 0.12) return null;
    if (what < 0.3) return formula(t);
    if (what < 0.65) return upTo(5000) - 500;
    return pick([
      "Words",
      "=not one",
      true,
      { date: "2027-03-04" },
      { markdown: "**So**" },
      { number: 5, shown: "5 kg" },
      "Late",
    ]);
  };
  const cellsOf = (t) =>
    Object.fromEntries(
      t.columns.flatMap((c) => (chance() < 0.4 ? [[c.id, value(t)]] : [])).filter(([, v]) => v !== null),
    );
  function one() {
    const book = sheet.book();
    const { tabs } = book.shape;
    const t = pick(tabs);
    const rows = rowsIn(book, t.id);
    const [tab, what] = [t.id, chance()];
    const [ids, columns] = [rows.map(id), t.columns.map(id)];
    if (what < 0.08) {
      // Cells that are cut, here and there where rows are hidden, and pasted next to each other.
      const on = chance() < 0.7 ? t : pick(tabs);
      const [list, across] = [rowsIn(book, on.id).map(id), on.columns.map(id)];
      const [from, over] = [some(ids, 4), columns.slice(upTo(columns.length))];
      const [y, x] = [upTo(list.length), upTo(across.length)];
      const height = Math.min(from.length, list.length - y);
      const width = Math.min(over.length, across.length - x, 1 + upTo(4));
      if (!height || !width) return { kind: "setFrozen", tab, rows: 0, columns: 0 };
      return {
        kind: "moveCells",
        from: { tab, rows: from.slice(0, height), columns: over.slice(0, width) },
        to: { tab: on.id, rows: list.slice(y, y + height), columns: across.slice(x, x + width) },
      };
    }
    if (what < 0.26) {
      const cells = [];
      for (const r of some(rows, 3)) for (const c of some(t.columns, 2)) cells.push([r.id, c.id, value(t)]);
      return { kind: "writeCells", tab, cells };
    }
    if (what < 0.38)
      return {
        kind: "insertRows",
        tab,
        after: after(rows),
        rows: Array.from({ length: 1 + upTo(3) }, () => ({ id: fresh("r"), cells: chance() < 0.5 ? cellsOf(t) : {} })),
      };
    if (what < 0.48) return { kind: "deleteRows", tab, rows: some(ids, 3) };
    if (what < 0.58) return { kind: "moveRows", tab, rows: some(ids, 3), after: after(rows) };
    if (what < 0.63) {
      const from = rows.findLastIndex(isHead) + 1;
      return { kind: "orderRows", tab, rows: sortedBy(rows.slice(from), pick(columns), chance() < 0.5, book.locale) };
    }
    if (what < 0.66) return { kind: "setHeader", tab, rows: some(ids, 2), head: chance() < 0.5 };
    if (what < 0.72)
      return {
        kind: "insertColumns",
        tab,
        after: after(t.columns),
        columns: Array.from({ length: 1 + upTo(2) }, () => ({ id: fresh("c") })),
      };
    if (what < 0.77) return { kind: "deleteColumns", tab, columns: some(columns, 2) };
    if (what < 0.84) return { kind: "moveColumns", tab, columns: some(columns, 2), after: after(t.columns) };
    if (what < 0.88)
      return {
        kind: "setColumn",
        tab,
        column: pick(columns),
        to: pick([{ width: 60 + upTo(200) }, { type: "number", format: "0.0" }, { type: null, format: null }]),
      };
    if (what < 0.91)
      return {
        kind: "addTab",
        after: after(tabs),
        tab: { id: fresh("t"), name: `Tab ${++next}`, columns: [{ id: "a" }, { id: "b" }] },
        rows: [{ id: "r1", cells: { a: upTo(9) } }],
      };
    if (what < 0.94) return { kind: "renameTab", tab, name: pick([`It's ${++next}`, `Name${++next}`, "R1"]) };
    if (what < 0.96) return { kind: "moveTabs", tabs: [tab], after: after(tabs) };
    if (what < 0.975) return { kind: "deleteTab", tab };
    return { kind: "setFrozen", tab, rows: upTo(4), columns: upTo(3) };
  }
  const [states, wrong] = [[], []];
  for (let i = 0; i < steps; i++) {
    const was = sheet.book();
    const edit = one();
    try {
      sheet.edit(edit);
    } catch (e) {
      if (!(e instanceof Said)) throw Object.assign(e, { edit, states });
      continue;
    }
    const now = sheet.book();
    wrong.push(...[...strays(was, now, edit), ...headed(now)].map((what) => `${i} ${edit.kind}: ${what}`));
    then(chance);
    states.push({ files: sheet.files(), did: edit });
  }
  return { sheet, states, wrong };
}
export { cellOf, chartsOf, mergedOf, newId };
