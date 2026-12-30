// Somebody who does anything at all to a sheet: edits made at random, as the editor's frame makes them, through the page to
// the package's files. What each formula names is held against what it named before.
import { Store } from "../dist/editor/frame/sheet/store.js";
import { editors } from "../dist/editor/kinds.js";
import { Session } from "../dist/editor/session.js";
import { rowsIn } from "../dist/editor/workbook/book.js";
import { cellOf, isFormula, isHead, newId } from "../dist/editor/workbook/cells.js";
import { sortedBy } from "../dist/editor/workbook/edits.js";
import { mergedOf, chartsOf } from "../dist/editor/workbook/looks.js";
import { addressed, kept, refsIn } from "../dist/editor/workbook/refs.js";

export const kind = editors.find(({ name }) => name === "sheet");

/** Why a change can't be made. */
class Said extends Error {}
const ENGINE = { script: "", wasm: new ArrayBuffer(0) };
/**
 * A sheet that's open: `edit` makes edits, and `files` is the package after them. `calculator`: calculator.mjs's `hear`,
 * and `engine` loads it.
 */
export function open(files, { app, calculator, engine = async () => ENGINE } = {}) {
  let now = { files, rows: app };
  const session = new Session(kind, files, app, {
    change(files, change) {
      now = { files, rows: change.rows };
      sent.push(change);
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
        live.take(m.patch, m.has);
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
  live.start(new Map(structuredClone(session.open(port, { theme: "light", user: "" }).rows)));
  const book = () => live.book;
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
    /** What formulas come to, once everything is calculated. */
    calculate() {
      for (let m = asked.shift(); m; m = asked.shift()) {
        worker.onmessage({ data: structuredClone(calculator(structuredClone(m))) });
        hear();
      }
    },
    /** The app shows something else now: somebody else changed it. */
    given: (files, rows) => (session.given(files, rows), hear()),
    undo: () => (live.undo(), hear()),
    redo: () => (live.redo(), hear()),
    /** A formula, as it's typed on a tab. */
    formula: (text, tab) => ({ formula: kept(text, tab, book()), value: 1 }),
  };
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
/** What of `now` names other cells than it did in `was`: what's gone aside, and what was put in between. */
function strays(was, now, edit) {
  if (["writeCells", "orderRows"].includes(edit.kind)) return [];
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

/** `steps` edits on `files`. -> each package on the way, what was wrong, and the sheet, still open. */
export function hands(files, seed, steps, calculator) {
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
  const sheet = open(files, { calculator });
  let next = 0;
  const fresh = (prefix) => `${prefix}n${++next}`;
  const cellName = (t, more = 3) =>
    `${chance() < 0.1 ? "$" : ""}${String.fromCharCode(65 + upTo(Math.min(26, t.columns.length + 1)))}${chance() < 0.1 ? "$" : ""}${1 + upTo(rowsIn(sheet.book(), t.id).length + more)}`;
  function formula(own) {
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
    return sheet.formula(text, own.id);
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
    wrong.push(...strays(was, now, edit).map((what) => `${i} ${edit.kind}: ${what}`));
    states.push({ files: sheet.files(), did: edit });
  }
  return { sheet, states, wrong };
}
export { cellOf, chartsOf, mergedOf, newId };
