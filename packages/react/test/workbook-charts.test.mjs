// What a chart shows and what its lines are called, as people put rows in, take them out and pick other cells: by oneself,
// and two at once in each kind of app.
import assert from "node:assert/strict";
import { test } from "node:test";
import { applied, changesIn } from "../dist/editor/rows.js";
import { bookOf, rowsIn, tabIn } from "../dist/editor/workbook/book.js";
import { idFor } from "../dist/editor/workbook/cells.js";
import { chartOf, withLine } from "../dist/editor/workbook/guess.js";
import { chartsOf } from "../dist/editor/workbook/looks.js";
import { mendedRows } from "../dist/editor/workbook/mend.js";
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
const chart = (x, ...values) => ({
  id: "c",
  ...(x && { x }),
  series: values.map((values) => ({ values })),
  at: "G1:K9",
});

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
  // A title that only says what the header does goes along.
  const titled = open(sheetOf({ id: "t", rows: years, charts: [{ ...chart("A2:A4", "B2:B4"), title: "In 2026" }] }));
  pick(titled, "s1", "B12:B14");
  assert.equal(chartIn(titled.files()).title, "In 2024");
  // Without its header, it's what the numbers were called.
  const cleared = open(sheetOf({ id: "t", rows: TABLE, charts: [chart("Names!A1:A3", "B2:B4")] }, labels()));
  cleared.edit(row(cleared, 0, "new", { a: "Dec", b: 9 }), type(cleared, 0, "b", null));
  assert.deepEqual([shown(cleared.files())[0].charts, namesIn(cleared.files())], [["Names!A1:A3 B3:B5"], [["Rent"]]]);
});

test("a header that somebody picks along with a line's cells isn't one of them", () => {
  // A row that's a header, and words at the top of a table that nobody has made one.
  for (const rows of [TABLE, [TABLE[0].cells, ...TABLE.slice(1)]])
    for (const [its, line, cells, is, name = "Rent"] of [
      [chart("Names!A1:A3", "B2:B4"), "x", "A1:A4", "A2:A4 B2:B4"],
      [chart(undefined, "B2:B4"), "x", "A1:A4", "A2:A4 B2:B4"],
      [chart("A2:A4", "B2:B4"), "x", "A1:A4", "A2:A4 B2:B4"],
      [chart("A3:A4", "B3:B4"), "x", "A2:A4", "A2:A4 B2:B4"],
      [chart("A2:A4", "B2:B4"), "s1", "C1:C4", "A2:A4 C2:C4", "Food"],
      [chart("Names!A1:A3", "B2:B4"), "s1", "C1:C4", "Names!A1:A3 C2:C4", "Food"],
    ]) {
      const sheet = open(sheetOf({ id: "t", rows, charts: [its] }, labels()));
      pick(sheet, line, cells);
      assert.deepEqual(
        [shown(sheet.files())[0].charts, namesIn(sheet.files())],
        [[is], [[name]]],
        `${line} = ${cells}`,
      );
      validate(sheet.files());
    }
  // Words are what's there where they aren't at the top of a table, and among numbers one may be missing.
  const missing = open(sheetOf({ id: "t", rows: [...TABLE, ["Apr", "?", 4]], charts: [chart("A2:A4", "C2:C4")] }));
  pick(missing, "s1", "B4:B5");
  assert.deepEqual(shown(missing.files())[0].charts, ["A4:A5 B4:B5"]);
  const across = open(
    sheetOf({
      id: "t",
      rows: [
        ["", ...MONTHS],
        ["Rent", 1, 2, 3],
        ["Food", 4, 5, 6],
      ],
      charts: [chart("B1:D1", "B2:D2")],
    }),
  );
  pick(across, "s1", "A3:D3");
  assert.deepEqual([shown(across.files())[0].charts, namesIn(across.files())], [["B1:D1 B3:D3"], [["Food"]]]);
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
  // It isn't called what a number says that comes right before its own, and one with such a letter keeps to it by itself.
  const alone = open(sheetOf({ id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] }, labels()));
  assert.deepEqual(namesIn(alone.files()), [[""]]);
  alone.edit(row(alone, null, "new", { a: "Dec", b: 9 }));
  assert.deepEqual(namesIn(alone.files()), [["Column B"]]);
  alone.edit(less(alone, 0), inT("insertColumns", { after: "a", columns: [{ id: "new" }] }));
  assert.deepEqual(namesIn(alone.files()), [["Column C"]]);
});

test("a name that a chart gets from its header is as that's shown", () => {
  const columns = [{ id: "a" }, { id: "b", format: "$#,##0" }];
  for (const [head, says] of [
    [{ cells: [null, { date: "2026-01-31", format: "mmm yyyy" }] }, "Jan 2026"],
    // Its column's format isn't for the header.
    [{ head: true, cells: [null, 2026] }, "2026"],
  ]) {
    const files = sheetOf(
      { id: "t", rows: [head, ...NUMBERS], columns, charts: [chart("Names!A1:A3", "B2:B4")] },
      labels(),
    );
    assert.deepEqual(namesIn(files), [[says]]);
    const sheet = open(files);
    sheet.edit(row(sheet, 0, "new", { a: "Dec", b: 9 }));
    assert.deepEqual([namesIn(sheet.files()), chartIn(sheet.files()).series[0].name], [[[says]], says]);
  }
});

test("a line goes on being called what its header says as that's moved away, and is what a sort put there", () => {
  const moved = open(
    sheetOf({
      id: "t",
      rows: [["In 2027"], TABLE[0].cells, ...TABLE.slice(1)],
      charts: [chart("A3:A5", "B3:B5", "C3:C5")],
    }),
  );
  moved.edit(inT("moveRows", { rows: ["r2"], after: null }));
  assert.deepEqual(shown(moved.files())[0].charts, ["A3:A5 B3:B5 C3:C5"]);
  assert.deepEqual(namesIn(moved.files()), [["Rent", "Food"]]);
  // A line for each month, with a column between its name and its numbers.
  const across = { id: "c", x: "C1:D1", series: [{ values: "C2:D2", name: "Jan" }], at: "G1:K9" };
  const rows = [["", "Note", "Rent", "Food"], ...MONTHS.map((month, i) => [month, null, i + 1, i + 11])];
  const sorted = open(sheetOf({ id: "t", rows, charts: [across] }));
  sorted.edit(inT("orderRows", { rows: ["r4", "r3", "r2"] }));
  assert.deepEqual([shown(sorted.files())[0].charts, namesIn(sorted.files())], [["C1:D1 C2:D2"], [["Mar"]]]);
  // Undone and done again, it's what it was.
  sorted.undo();
  assert.deepEqual(namesIn(sorted.files()), [["Jan"]]);
  sorted.redo();
  assert.deepEqual(namesIn(sorted.files()), [["Mar"]]);
});

test("what's undone and done again is as it was, with the names that a chart's lines had", () => {
  // Columns go, and one cell is left of a line that went across: it doesn't say so any more.
  const across = { id: "c", x: "C1:D1", series: [{ values: "C2:D2", name: "Jan" }], at: "G1:K9" };
  const rows = [["", "Note", "Rent", "Food"], ...MONTHS.map((month, i) => [month, null, i + 1, i + 11])];
  const sheet = open(sheetOf({ id: "t", rows, charts: [across] }));
  sheet.edit(inT("deleteColumns", { columns: ["b", "c"] }));
  const was = sheet.files();
  assert.deepEqual([shown(was)[0].charts, namesIn(was)], [["B1:B1 B2:B2"], [["Jan"]]]);
  sheet.undo();
  sheet.redo();
  assert.deepEqual(sheet.files(), was);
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

test("what two people change at once is there for both, also where the app has only seen one of them", (t) => {
  const beside = sheetOf({ id: "t", rows: TABLE, charts: [chart("A2:A4", "B2:B4", "C2:C4")] });
  // She puts a column in, and he a row, before his page has heard of hers. An app that takes the rows of both of them has his
  // columns without hers then: they're there again after a while.
  for (const [files, rows, is] of [
    [beside, ["Month · Rent Food", "Jan · 1 11", "Apr · 4 14", "Feb · 2 12", "Mar · 3 13"], "A2:A5 C2:C5 D2:D5"],
    [apart(), ["Jan · 1", "Apr · 4", "Feb · 2", "Mar · 3"], "Names!A1:A C1:C"],
  ])
    for (const waits of [0, 1000])
      inEach(t, files, ([ann, bob], both, app) => {
        ann.edit(inT("insertColumns", { after: "a", columns: [{ id: "new" }] }));
        if (waits) both.wait(waits);
        const cells = files === beside ? { a: "Apr", b: 4, c: 14 } : { a: "Apr", b: 4 };
        bob.edit(row(bob, files === beside ? 1 : 0, "his", cells));
        assert.deepEqual(shown(both.files())[0], { rows, charts: [is] }, `${app}, ${waits}`);
      });
});

test("a chart has all of its rows, and its names, when somebody else sorts or puts one in at once", (t) => {
  const beside = sheetOf({ id: "t", rows: TABLE, charts: [chart("A2:A4", "B2:B4", "C2:C4")] });
  const elsewhere = sheetOf({ id: "t", rows: TABLE, charts: [chart("Names!A1:A3", "B2:B4", "C2:C4")] }, labels());
  const sorts = () => inT("orderRows", { rows: ["r4", "r3", "r2"] });
  const new9 = (one) => row(one, 0, "new", { a: "Dec", b: 9 });
  for (const [files, hers, his, rows, is] of [
    [beside, sorts, (one) => less(one, -1), ["Feb 2 12", "Jan 1 11"], "A2:A3 B2:B3 C2:C3"],
    [beside, sorts, (one) => less(one, 2), ["Mar 3 13", "Jan 1 11"], "A2:A3 B2:B3 C2:C3"],
    [beside, new9, (one) => less(one, -1), ["Dec 9 ·", "Jan 1 11", "Feb 2 12"], "A2:A4 B2:B4 C2:C4"],
    // One more label: there's a blank number with it.
    [
      elsewhere,
      sorts,
      (one) => row(one, 0, "new", { a: "Dec" }, "n"),
      ["Mar 3 13", "Feb 2 12", "Jan 1 11", "· · ·"],
      "Names!A1:A4 B2:B5 C2:C5",
    ],
  ])
    for (const first of [0, 1])
      for (const waits of [0, 1000])
        inEach(t, files, (people, both, app) => {
          const does = first ? [his, hers] : [hers, his];
          people.forEach((one, i) => {
            one.edit(does[i](one));
            both.wait(waits);
          });
          const now = both.files();
          const said = `${app}, ${is}, ${first}, ${waits}`;
          assert.deepEqual(shown(now)[0], { rows: ["Month Rent Food", ...rows], charts: [is] }, said);
          assert.deepEqual(namesIn(now), [["Rent", "Food"]], said);
        });
});

test("blank rows that come for two people at once are new ones, whatever a tab's rows are called", (t) => {
  // Each of them has one blank label left, and both need two. The first of these is called what the next one would be: it came
  // as one, and was dragged up since.
  const names = [{ id: idFor("r", "n/end/0"), cells: ["Jan"] }, ["Feb"], ["Mar"], { id: "end", cells: [null] }];
  const files = sheetOf(
    { id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] },
    { id: "n", name: "Names", rows: names },
  );
  inEach(t, files, (people, both, app) => {
    people.forEach((one, i) => one.edit(row(one, i, ["ann", "bob"][i], { a: "New", b: 5 + i })));
    const [{ charts }, { rows }] = shown(both.files());
    assert.deepEqual([charts, rows], [["Names!A1:A5 B1:B5"], [...MONTHS, "·", "·"]], app);
  });
});

test("until the page has put two people's changes together, no blank rows come for them", () => {
  const files = sheetOf({ id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] }, labels([...MONTHS, null]));
  const [ann, bob] = [open(files), open(files)];
  const was = ann.live.rows;
  ann.edit(row(ann, 0, "ann", { a: "New", b: 5 }));
  bob.edit(row(bob, 1, "bob", { a: "New", b: 6 }));
  const now = applied(ann.live.rows, changesIn(was, bob.live.rows));
  const many = (how) => rowsIn(bookOf(mendedRows(now, [was, bob.live.rows], [was, bob.live.rows], how)), "n").length;
  assert.deepEqual([many("for now"), many("both")], [4, 5]);
});

test("a line that somebody picks other cells for isn't called what its old ones were, whoever puts a row in", (t) => {
  const files = sheetOf({ id: "t", rows: TABLE, charts: [chart("A2:A4", "B2:B4", "C2:C4")] });
  inEach(t, files, ([ann, bob], both, app) => {
    ann.edit(row(ann, 0, "new", { a: "Dec", b: 9 }));
    pick(bob, "s1", "C2:C4");
    const now = both.files();
    // Hers may be what the app keeps.
    const first = shown(now)[0].charts[0].split(" ")[1];
    assert.deepEqual(namesIn(now), [[first.startsWith("B") ? "Rent" : "Food", "Food"]], app);
  });
});

test("two small changes at once come to one sheet, whichever app has it and whoever hears of the other first", (t) => {
  const files = {
    open: apart(),
    closed: sheetOf({ id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] }, labels()),
    spare: sheetOf({ id: "t", rows: NUMBERS, charts: [chart("Names!A1:A3", "B1:B3")] }, labels([...MONTHS, null])),
    away: sheetOf({ id: "t", rows: TABLE, charts: [chart("Names!A1:A3", "B2:B4")] }, labels()),
  };
  const blank = (tab) => (one) => row(one, -1, tab ?? "blank", {}, tab);
  const puts = (y, n) => (one) => row(one, y, `row${n}`, { a: "New", b: n });
  const takes = (id) => () => inT("deleteRows", { rows: [id] });
  const labelsIn = (one) => pick(one, "x", "A1:A3");
  const [three, one] = [
    ["Jan 1", "Feb 2", "Mar 3"],
    ["Jan 1", "Mar 3"],
  ];
  for (const [its, hers, his, rows, charts, names, called] of [
    // A line that goes on to the last row still does, and a blank row that somebody may be typing in stays.
    ["open", blank(), labelsIn, [...three, "· ·"], "A1:A4 B1:B", [...MONTHS, "·"], ""],
    ["open", takes("r3"), blank("n"), ["Jan 1", "Feb 2", "· ·", "· ·"], "Names!A1:A B1:B", [...MONTHS, "·"], ""],
    ["open", takes("r2"), blank(), [...one, "· ·", "· ·"], "Names!A1:A B1:B", [...MONTHS, "·"], ""],
    // Both of them need a blank row for theirs, and get the same one.
    [
      ...["spare", puts(0, 5), puts(1, 6), ["Jan 1", "New 5", "Feb 2", "New 6", "Mar 3"]],
      ...["Names!A1:A5 B1:B5", [...MONTHS, "·", "·"], ""],
    ],
    ["closed", takes("r2"), takes("r3"), ["Jan 1", "· ·", "· ·"], "Names!A1:A3 B1:B3", MONTHS, ""],
    // A chart has all of its cells where one of them sorts these, and the other takes one out.
    [
      ...["spare", takes("r2"), () => inT("orderRows", { rows: ["r3", "r2"] })],
      ...[[...one, "· ·"], "Names!A1:A3 B1:B3", [...MONTHS, "·"], ""],
    ],
    // His header goes while a row comes in under it.
    [
      ...["away", (one) => row(one, 0, "new", { a: "New", b: 5 }), (one) => type(one, 0, "b", null)],
      ...[["Month · Food", "New 5 ·", "Jan 1 11", "Feb 2 12", "Mar 3 13"], "Names!A1:A3 B3:B5", MONTHS, "Rent"],
    ],
  ])
    for (const crosses of [false, true])
      inEach(t, files[its], ([ann, bob], both, app) => {
        const does = (one, act) => {
          const edit = act(one);
          if (edit) one.edit(edit);
        };
        does(ann, hers);
        if (crosses) {
          both.wait(1000);
          both.arrive("crosses");
        }
        does(bob, his);
        const now = both.files();
        const [numbers, labels] = shown(now);
        assert.deepEqual(
          [numbers, labels.rows, namesIn(now)],
          [{ rows, charts: [charts] }, names, [[called]]],
          `${its}, ${rows}, ${app}, ${crosses ? "crossed" : "at once"}`,
        );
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
