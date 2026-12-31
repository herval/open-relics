// Two people in one sheet, with the app between them: what somebody does by hand there, where workbook-two.mjs does anything.
import assert from "node:assert/strict";
import { validate } from "./packages.mjs";
import { kind, open } from "./workbook-random.mjs";
import { mergedIn } from "./workbook-two.mjs";

/**
 * Files of these tabs. A tab's `rows` are lists of what's in its columns, which are called a, b, c and so on, or whole rows
 * with such a list as their `cells`.
 */
export function sheetOf(...tabs) {
  const shape = tabs.map(({ rows, id, name = id.toUpperCase(), ...more }) => {
    const wide = Math.max(...rows.map((row) => (row.cells ?? row).length));
    return { id, name, columns: Array.from({ length: wide }, (_, x) => ({ id: "abcdef"[x] })), ...more };
  });
  const cellsOf = (list) => Object.fromEntries(list.flatMap((cell, x) => (cell == null ? [] : [["abcdef"[x], cell]])));
  const lists = tabs.map(({ id, rows }) => [
    id,
    rows.map((row) => (Array.isArray(row) ? { cells: cellsOf(row) } : { ...row, cells: cellsOf(row.cells) })),
  ]);
  return { "sheet.json": JSON.stringify({ tabs: shape }), "rows.json": JSON.stringify(Object.fromEntries(lists)) };
}
/** What's in each tab, a line for a row, and what each chart is of. */
export function shown(files) {
  const rows = JSON.parse(files["rows.json"]);
  const said = (cell) => cell?.formula ?? cell?.date ?? cell ?? "·";
  return JSON.parse(files["sheet.json"]).tabs.map(({ id, columns, charts = [] }) => ({
    rows: (rows[id] ?? []).map(({ cells }) => columns.map((column) => said(cells[column.id])).join(" ")),
    charts: charts.map(({ x, series }) => [x, ...series.map(({ values }) => values)].join(" ")),
  }));
}
/** The rows of files as an app has them that keeps them by path. */
export function hosted(files) {
  const lists = Object.entries(JSON.parse(files["rows.json"]));
  const rows = lists.flatMap(([tab, list]) => list.map((row, i) => [`${tab}/r${i + 1}`, { at: `a${i}`, ...row }]));
  return { "sheet/shape": JSON.parse(files["sheet.json"]), ...Object.fromEntries(rows) };
}
function packed(rows) {
  const { [`sheet/shape`]: shape, ...all } = rows;
  const inTab = (id) => Object.entries(all).filter(([path]) => path.startsWith(`${id}/`));
  const inOrder = ([a, x], [b, y]) => (x.at < y.at || (x.at === y.at && a < b) ? -1 : 1);
  const listOf = (id) =>
    inTab(id)
      .sort(inOrder)
      .map(([, { at: _, ...row }]) => row);
  const lists = shape.tabs.map(({ id }) => [id, listOf(id)]);
  return { "sheet.json": JSON.stringify(shape), "rows.json": JSON.stringify(Object.fromEntries(lists)) };
}

/** How an app may keep a sheet: its files or its rows, which it takes from anybody, or only from who had the last ones. */
export const APPS = ["files", "last files", "rows", "last rows"];
/**
 * Two people who have `files` open. What they change waits until `settle`: then it goes to the app, one after the other, and
 * both hear of it, for as long as somebody answers. `t`: the test, whose clock goes by that.
 */
export function pair(t, files, app = "files") {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.UTC(2027, 0, 4) });
  const first = app.endsWith("rows") ? hosted(files) : undefined;
  let kept = { files, rows: first, version: 1 };
  const queue = [];
  const had = [1, 1]; // the version that each of them has
  const tell = (how = "given") =>
    people.forEach((one, i) => {
      had[i] = kept.version;
      one[how](kept.files, kept.rows);
    });
  const people = [0, 1].map((i) => {
    const one = open(files, {
      app: first,
      saves({ rows }) {
        const [mine, of] = [one.files(), had[i]];
        const keep = () => {
          const now = first ? { files, rows: mergedIn(kept.rows, rows) } : { files: mine };
          kept = { ...now, version: kept.version + 1 };
        };
        if (!app.startsWith("last")) return (keep(), void queue.push(tell));
        // It says what it has by then, with this one or without.
        const then = (done) =>
          queue.push((how) => {
            if (of === kept.version) keep();
            tell(how);
            done(kept);
          });
        return { then };
      },
    });
    return one;
  });
  // As each of them sees it. What an app keeps by path isn't in its files.
  const seen = ({ live, files: its }) =>
    first ? packed(Object.fromEntries(kind.form(files, first).out(live.rows))) : its();
  return {
    people,
    /** Time goes by, and nothing gets anywhere. */
    wait: (ms) => t.mock.timers.tick(ms),
    /** What's on its way by now gets there. `crosses`: each of them does something yet that they haven't heard of it. */
    arrive(how = "given") {
      for (const get of queue.splice(0)) get(how);
    },
    settle() {
      for (let turn = 0; turn < 60; turn++) {
        for (let seconds = 0; seconds < 12 && !queue.length; seconds++) t.mock.timers.tick(1000);
        if (!queue.length) return;
        queue.shift()();
      }
      throw new Error("They go on answering each other");
    },
    /** The files that the app has in the end, where they're right and both see just that. */
    files() {
      this.settle();
      const now = first ? packed(kept.rows) : kept.files;
      validate(now);
      for (const one of people) assert.deepEqual(shown(seen(one)), shown(now), "They see what the app has");
      return now;
    },
  };
}
