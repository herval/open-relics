// What a chart shows and what its lines are called, as people put rows in, take them out and pick other cells: by oneself,
// and two at once in each kind of app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { changesIn } from "../dist/editor/rows.js";
import { rowsIn, tabIn } from "../dist/editor/workbook/book.js";
import { chartOf, withLine } from "../dist/editor/workbook/guess.js";
import { chartsOf } from "../dist/editor/workbook/looks.js";
import { rangeAt } from "../dist/editor/workbook/refs.js";
import { Room } from "../dist/editor/workbook/tidy.js";
import { validate } from "./packages.mjs";
import { APPS, hosted, pair, sheetOf, shown } from "./workbook-pair.mjs";
import { kind, open } from "./workbook-random.mjs";
import { namesIn } from "./workbook-two.mjs";

const MONTHS = ["Jan", "Feb", "Mar"];
const NUMBERS = MONTHS.map((month, i) => [month, i + 1]);
const TABLE = [{ head: true, cells: ["Month", "Rent", "Food"] }, ...MONTHS.map((month, i) => [month, i + 1, i + 11])];
/** The labels of a chart, on a tab of their own. */
const labels = (names = MONTHS) => ({ id: "n", name: "Names", rows: names.map((name) => [name]) });
const chart = (x, ...values) => ({ id: "c", x, series: values.map((values) => ({ values })), at: "G1:K9" });

const inT = (kind, more) => ({ kind, tab: "t", ...more });
const idAt = (sheet, y, tab = "t") => rowsIn(sheet.book(), tab).at(y).id;
/** A row after the one at `y`, with these cells. */
const row = (sheet, y, id, cells = {}, tab = "t") => ({
  ...{ kind: "insertRows", tab, after: y === null ? null : idAt(sheet, y, tab) },
  rows: [{ id, cells }],
});
const less = (sheet, y, tab = "t") => ({ kind: "deleteRows", tab, rows: [idAt(sheet, y, tab)] });
const type = (sheet, y, column, cell, tab = "t") => ({
  ...{ kind: "writeCells", tab },
  cells: [[idAt(sheet, y, tab), column, cell]],
});
/** Other cells for one of a chart's lines: "B3:B5". */
function pick(sheet, line, said) {
  const [[left, top], [right, bottom]] = said.split(":").map((at) => [at.charCodeAt() - 65, Number(at.slice(1)) - 1]);
  const [book, tab] = [sheet.book(), tabIn(sheet.book(), "t")];
  const [{ name, chart }] = chartsOf(book, tab);
  const {
    x,
    series,
    title = null,
  } = withLine(book, tab, chart, line, rangeAt({ top, left, bottom, right }, "t", book));
  sheet.edit(inT("setChart", { chart: name, to: { x, series, title } }));
}
const chartIn = (files) => JSON.parse(files["sheet.json"]).tabs[0].charts[0];

test("a line is called what the header of its cells says, whichever ones somebody picks for it", () => {
  const beside = sheetOf({ id: "t", rows: TABLE, charts: [chart("A2:A4", "B2:B4")] });
  const elsewhere = sheetOf({ id: "t", rows: TABLE, charts: [chart("Names!A1:A3", "B2:B4")] }, labels());
  for (const [files, under] of [
    [beside, {}],
    [elsewhere, {}],
    [elsewhere, { b: "in $", c: "in $" }],
  ]) {
    // A row comes in under the header: it's still called what that says.
    const sheet = open(files);
    sheet.edit(row(sheet, 0, "new", under));
    assert.deepEqual(namesIn(sheet.files()), [["Rent"]]);
    pick(sheet, "s1", "C3:C5");
    assert.deepEqual(namesIn(sheet.files()), [["Food"]]);
    validate(sheet.files());
  }
  // Years one under the other.
  const years = [2026, 2025, 2024].flatMap((year, i) => [
    ...[[null, `In ${year}`], ...MONTHS.map((month, n) => [month, 10 * i + n])],
    [],
  ]);
  const two = open(sheetOf({ id: "t", rows: years, charts: [chart("A2:A4", "B2:B4", "B7:B9")] }));
  pick(two, "s2", "B12:B14");
  assert.deepEqual(namesIn(two.files()), [["In 2026", "In 2024"]]);
  const one = open(sheetOf({ id: "t", rows: years, charts: [chart("Names!A1:A3", "B2:B4")] }, labels()));
  pick(one, "s1", "B7:B9");
  assert.deepEqual(namesIn(one.files()), [["In 2025"]]);
});

test("a chart of a table without a header has the letters of its columns, until somebody types that header", () => {
  const made = () => {
    const sheet = open(sheetOf({ id: "t", rows: TABLE.slice(1) }));
    const [book, tab] = [sheet.book(), tabIn(sheet.book(), "t")];
    const { chart } = chartOf(book, tab, { top: 0, bottom: 0, left: 0, right: 0 }, { alone: true });
    const at = rangeAt(new Room(book, tab).near({ top: 0, left: 6, bottom: 8, right: 10 }), "t", book);
    sheet.edit(inT("addChart", { id: "c", chart: { ...chart, at } }));
    assert.deepEqual(namesIn(sheet.files()), [["Column B", "Column C"]]);
    return sheet;
  };
  const moved = made();
  moved.edit(inT("insertColumns", { after: "a", columns: [{ id: "new" }] }));
  assert.deepEqual(namesIn(moved.files()), [["Column C", "Column D"]]);
  const typed = made();
  typed.edit(row(typed, null, "head", { b: "Rent", c: "Food" }));
  assert.deepEqual(namesIn(typed.files()), [["Rent", "Food"]]);
  assert.ok(chartIn(typed.files()).series.every((one) => !("name" in one)));
});

test("a name that a chart gets from its header is as that's shown", () => {
  const head = { date: "2026-01-31", format: "mmm yyyy" };
  const files = sheetOf(
    { id: "t", rows: [[null, head], ...NUMBERS], charts: [chart("Names!A1:A3", "B2:B4")] },
    labels(),
  );
  assert.deepEqual(namesIn(files), [["Jan 2026"]]);
  const sheet = open(files);
  sheet.edit(row(sheet, 0, "new", { a: "Dec", b: 9 }));
  assert.deepEqual([namesIn(sheet.files()), chartIn(sheet.files()).series[0].name], [[["Jan 2026"]], "Jan 2026"]);
});

test("what's typed under a table is in its chart, whichever of its lines go on to the last row", () => {
  for (const [its, is] of [
    [chart("A2:A4", "B2:B"), "A2:A5 B2:B"],
    [chart("A2:A", "B2:B4"), "A2:A B2:B5"],
    [chart("A2:A", "B2:B", "C2:C4"), "A2:A B2:B C2:C5"],
    [chart("A2:A4", "B2:B4", "C2:C"), "A2:A5 B2:B5 C2:C"],
  ]) {
    const files = sheetOf({ id: "t", rows: TABLE, charts: [its] });
    for (const cells of [{ a: "Apr", b: 4, c: 14 }, { b: 4 }]) {
      const sheet = open(files);
      const typed = Object.entries(cells).map(([column, cell]) => ["new", column, cell]);
      sheet.edit(row(sheet, -1, "new"), inT("writeCells", { cells: typed }));
      assert.deepEqual([shown(sheet.files())[0].charts, sheet.said()], [[is], []]);
      validate(sheet.files());
      sheet.undo();
      assert.deepEqual(sheet.files(), files);
    }
  }
});

// Numbers on one tab and their labels on another, each to the last row.
const apart = (names = MONTHS, numbers = NUMBERS) =>
  sheetOf({ id: "t", rows: numbers, charts: [chart("Names!A1:A", "B1:B")] }, labels(names));
/** What `does` with two people in `files`, in each kind of app. */
function inEach(t, files, does) {
  for (const app of APPS) {
    const { people, ...both } = pair(t, files, app);
    does(people, both, app);
    t.mock.timers.reset();
  }
}

test("what's undone leaves what somebody else has typed in a blank row that a chart brought", (t) => {
  // She types a number, and a blank row comes among the labels for it. He types its label there.
  inEach(t, apart(), ([ann, bob], both, app) => {
    ann.edit(row(ann, -1, "new", { a: "Apr", b: 4 }));
    assert.deepEqual(shown(both.files())[1].rows, [...MONTHS, "·"]);
    bob.edit(type(bob, -1, "a", "April", "n"));
    both.settle();
    ann.undo();
    const [numbers, names] = shown(both.files());
    assert.deepEqual([names.rows, numbers.rows.length], [[...MONTHS, "April"], 4], app);
    assert.deepEqual(numbers.charts, ["Names!A1:A B1:B"]);
  });
  // She takes the last number out, and the blank label goes with it: that's back once she undoes it, he types in it, and it
  // stays when she does it again.
  inEach(t, apart([...MONTHS, null], [...NUMBERS, ["Apr", 4]]), ([ann, bob], both, app) => {
    ann.edit(less(ann, -1));
    assert.deepEqual(shown(both.files())[1].rows, MONTHS);
    ann.undo();
    both.settle();
    bob.edit(type(bob, -1, "a", "April", "n"));
    both.settle();
    ann.redo();
    const [numbers, names] = shown(both.files());
    assert.deepEqual([names.rows, numbers.rows.at(-1)], [[...MONTHS, "April"], "· ·"], app);
  });
});

test("what two people take out at once is back for both of them when one undoes it", (t) => {
  const year = [...NUMBERS, ["Apr", 4]];
  // The chart goes on to the last row with its labels, and a blank one comes for the number that has none any more.
  const under = [...year, [], ...year.map(([month, n]) => [month, n + 10])];
  for (const [files, is] of [
    [sheetOf({ id: "t", rows: under, charts: [chart("A6:A", "B1:B4")] }), /^A6:A B1:B[45]$/],
    [apart([...MONTHS, "Apr"], year), /^Names!A1:A B1:B$/],
  ])
    // He does it before his page has heard of hers, before he has, or after that. Either of them takes it back.
    for (const order of ["page", "frame", "after"])
      for (const who of [0, 1])
        inEach(t, files, (people, both, app) => {
          const [ann, bob] = people;
          ann.edit(less(ann, -1));
          if (order !== "after") both.wait(1000);
          if (order === "frame") both.arrive("crosses");
          bob.edit(less(bob, -1));
          both.settle();
          people[who].undo();
          const { rows, charts } = shown(both.files())[0];
          assert.ok(rows.includes(shown(files)[0].rows.at(-1)), `${app}, ${order}: ${rows}`);
          assert.match(charts[0], is, `${app}, ${order}`);
        });
});

test("of two rows that are typed at once both stay, however alike they are", (t) => {
  const day = (d) => ({ date: `2026-12-${d}` });
  const files = sheetOf({
    ...{ id: "t", name: "Costs" },
    rows: [{ head: true, cells: ["Day", "What", "Cost"] }, [day(28), "Food", 30], [day(29), "Fuel", 55]],
  });
  for (const theirs of [
    [day(30), "Food", 15],
    [day(30), "Fuel", 40],
    [day(31), "Food", 12],
    [day(31), "Fuel", 40],
  ])
    inEach(t, files, (people, both, app) => {
      people.forEach((one, i) => {
        const [a, b, c] = i ? theirs : [day(30), "Food", 12];
        one.edit(row(one, -1, ["ann", "bob"][i], { a, b, c }));
      });
      const { rows } = shown(both.files())[0];
      const his = [theirs[0].date, ...theirs.slice(1)].join(" ");
      assert.deepEqual(rows.slice(3).sort(), ["2026-12-30 Food 12", his].sort(), app);
    });
});

test("a chart has all of its cells when two people put a row each among them at once", (t) => {
  const blocks = [...NUMBERS, [], ...NUMBERS.map(([month, n]) => [month, n + 10])];
  for (const [files, among, after] of [
    // One that ends before the last row has what comes among its cells, and not what comes after them.
    [
      sheetOf({ id: "t", rows: blocks, charts: [chart("A1:A3", "B1:B3", "B5:B7")] }),
      ["A1:A5 B1:B5 B7:B11"],
      ["A1:A3 B1:B3 B7:B9"],
    ],
    [
      sheetOf({ id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] }, labels()),
      ["Names!A1:A5 B1:B5", 5],
      ["Names!A1:A3 B1:B3", 3],
    ],
    [apart(), ["Names!A1:A B1:B", 5], ["Names!A1:A B1:B", 5]],
  ])
    for (const is of [among, after])
      inEach(t, files, (people, both, app) => {
        people.forEach((one, i) => {
          one.edit(row(one, is === among ? i : 2, ["ann", "bob"][i], { a: "New", b: 5 + i }));
        });
        const [{ rows, charts }, names] = shown(both.files());
        assert.deepEqual(rows.filter((one) => one.startsWith("New")).sort(), ["New 5", "New 6"], app);
        assert.deepEqual([...charts, ...(names ? [names.rows.length] : [])], is, app);
      });
});

test("a change isn't taken for one that an app has because somebody else did some of the same", () => {
  const charts = ["c", "d"].map((id) => ({ ...chart("A2:A4", "B2:B4"), id }));
  const files = sheetOf({ id: "t", rows: TABLE, charts });
  const rows = hosted(files);
  const form = kind.form(files, rows);
  const as = (shape) =>
    form.read(files, { ...rows, "sheet/shape": shape, "t/r2": { ...rows["t/r2"], cells: { b: 7 } } }, []);
  const withTab = (to) => JSON.parse(JSON.stringify({ tabs: [{ ...rows["sheet/shape"].tabs[0], ...to }] }));
  const colored = (...fills) =>
    withTab({ columns: ["a", "b", "c"].map((id, i) => ({ id, ...(fills[i] && { style: { fill: fills[i] } }) })) });
  const was = form.read(files, rows, []);
  const isIn = (mine, theirs) => {
    const [ours, now] = [as(mine), as(theirs)];
    const sent = [{ rows: changesIn(was.out, ours.out), of: was, to: ours.rows }];
    return form.meant(now, was, sent, ours.rows, "the same").n === 1;
  };
  // Both typed 7. A color of ours is there, beside one of theirs, or it isn't.
  assert.ok(isIn(colored(null, "red"), colored(null, "red", "blue")));
  assert.ok(!isIn(colored(null, "red"), colored(null, null, "blue")));
  // We took a chart out, and they gave it a title: they hadn't heard. It may be the last one.
  const [one, two] = charts;
  for (const mine of [[two], undefined])
    assert.ok(!isIn(withTab({ charts: mine }), withTab({ charts: [{ ...one, title: "Costs" }, ...(mine ?? [])] })));
});
