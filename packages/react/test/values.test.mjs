// What another program came to, and the calculator here doesn't: a formula's value that this makes an error of, and a number
// in words of its own ("5 kg"). It stays as long as it's right, and it's back once all is as it was for it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rowsIn } from "../dist/editor/workbook/book.js";
import { cellOf, valueOf } from "../dist/editor/workbook/cells.js";
import { kept } from "../dist/editor/workbook/refs.js";
import { calculator } from "./calculator.mjs";
import { open } from "./workbook-random.mjs";

const kg = (number) => ({ number, shown: `${number} kg` });
const no = { error: "#VALUE!" };
const f = (formula, value = null) => ({ formula, value });
// VALUE("x") is an error here. To whoever saved the sheet it wasn't.
const x = (rest, value) => f(`=VALUE("x")+${rest}`, value);
const by = (spill, value) => ({ spill, value });
/** A sheet's files, by its rows: with columns a, b, c and so on, and rows r1, r2, r3 … */
const filesOf = (rows, columns = 4) => ({
  "sheet.json": JSON.stringify({
    tabs: [{ id: "t", name: "Data", columns: Array.from({ length: columns }, (_, i) => ({ id: "abcdef"[i] })) }],
  }),
  "rows.json": JSON.stringify({
    t: rows.map((r) => ({
      cells: Object.fromEntries(r.flatMap((cell, i) => (cell == null ? [] : [["abcdef"[i], cell]]))),
    })),
  }),
});
const inT = (kind, more) => ({ kind, tab: "t", ...more });
const type = (cells) =>
  inT("writeCells", { cells: Object.entries(cells).map(([at, cell]) => [`r${at.slice(1)}`, at[0], cell]) });
const put = (id, after) => inT("insertRows", { after, rows: [{ id, cells: {} }] });
const cut = (from, to) => {
  const cells = (all) => ({
    tab: "t",
    rows: [...new Set(all.map((at) => `r${at.slice(1)}`))],
    columns: [...new Set(all.map((at) => at[0]))],
  });
  return { kind: "moveCells", from: cells(from), to: cells(to) };
};
/** One that's open, with a calculator of its own. What's typed names its cells as somebody does who types it. */
async function opened(files, calculated = true, saves) {
  const sheet = open(files, { calculator: calculator(), saves });
  const { edit } = sheet;
  sheet.edit = (one) => {
    const typed = (cell) => (cell?.formula ? { ...cell, formula: kept(cell.formula, "t", sheet.book()) } : cell);
    edit(one.cells ? { ...one, cells: one.cells.map(([row, column, cell]) => [row, column, typed(cell)]) } : one);
  };
  await sheet.ready();
  if (calculated) sheet.calculate();
  return sheet;
}
const shown = (sheet) =>
  rowsIn(sheet.book(), "t").map((r) =>
    sheet.book().shape.tabs[0].columns.map(({ id }) => valueOf(cellOf(r, id)) ?? null),
  );

test("a value that nothing here comes to goes once it's wrong, and is back with what it goes by", async () => {
  const three = [
    [1, null, x("A1:A3", 1)],
    [2, null, by("C1", 2)],
    [3, null, by("C1", 3)],
    [4, null, null],
  ];
  const sorted = [
    [kg(3), f("=SORT(A1:A3)", kg(1)), f("=SUM(B1:B3)", kg(6))],
    [kg(1), by("B1", kg(2))],
    [kg(2), by("B1", kg(3))],
  ];
  const twice = [
    [4, f("=A1:A3*2", kg(8)), x("A1:A2", 4), null],
    [5, by("B1", kg(10)), by("C1", 5), null],
    [6, by("B1", kg(12)), null, null],
    [null, null, f("=D1+$C2*2", 10), null],
  ];
  for (const [what, rows, edits, ...then] of [
    // What it names says something else.
    [
      "One, and one by it",
      [[1, x("A1", 10), f("=B1*2", 20), x("C1", 22)]],
      [type({ a1: "Words" })],
      ["Words", no, no, no],
    ],
    ["In words of its own", [[kg(5), f("=A1", kg(5)), f("=B1", kg(5))]], [type({ a1: 7 })], [7, 7, 7]],
    ["In words, and typed without", [[kg(5), f("=A1", kg(5)), f("=B1", kg(5))]], [type({ a1: 5 })], [5, 5, kg(5)]],
    ["A day", [[{ date: "2027-01-02" }, f("=A1", { number: 46389, shown: "2 Jan" })]], [type({ a1: 7 })], [7, 7]],
    ["One that's typed over", [[1, x("A1", 10), f("=B1*2", 20)]], [type({ b1: 3 })], [1, 3, 6]],
    [
      "One whose row goes, too",
      [
        [1, x("A1", 10)],
        [2, x("A1", 11)],
      ],
      [inT("deleteRows", { rows: ["r1"] })],
      [2, no],
    ],
    // With the cells that it fills.
    ["What fills cells", three, [type({ a2: 9 })], [1, null, no], [9, null, no], [3, null, no], [4, null, null]],
    [
      "One of them typed over",
      three,
      [type({ c3: "Over" })],
      [1, null, { error: "#SPILL!" }],
      [2, null, null],
      [3, null, "Over"],
      [4, null, null],
    ],
    [
      "One of them typed over while a row goes",
      three,
      [type({ c3: "Over" }), inT("deleteRows", { rows: ["r4"] })],
      [1, null, { error: "#SPILL!" }],
      [2, null, null],
      [3, null, "Over"],
    ],
    [
      "A row put in between what it names",
      three,
      [put("n", "r1")],
      [1, null, no],
      [null, null, no],
      [2, null, no],
      [3, null, no],
      [4, null, null],
    ],
    ["In words, sorted", sorted, [type({ a2: 9 })], [kg(3), 2, 14], [9, 3], [kg(2), 9]],
    [
      "In words, and one of the rows goes",
      sorted,
      [inT("deleteRows", { rows: ["r2"] })],
      [kg(3), 2, 5],
      [kg(2), kg(3)],
    ],
    // Where one is typed in, whatever that says: "5 kg" is a number like any other.
    [
      "In words, and typed over in words",
      twice,
      [type({ b2: kg(5) })],
      [4, { error: "#SPILL!" }, 4, null],
      [5, kg(5), 5, null],
      [6, null, null, null],
      [null, null, 10, null],
    ],
    [
      "One that's put where another filled a cell in words",
      twice,
      [cut(["c1"], ["b3"])],
      [4, { error: "#SPILL!" }, null, null],
      [5, null, null, null],
      [6, 4, null, null],
      [null, 5, 0, null],
    ],
    // That was filled a moment ago, which whoever typed there hadn't seen.
    [
      "In words, typed in a row that was just put in",
      [
        [4, f("=A1:A3*2", kg(8))],
        [5, by("B1", kg(10))],
        [6, by("B1", kg(12))],
      ],
      [put("n", "r1"), inT("writeCells", { cells: [["n", "b", kg(5)]] })],
      [4, { error: "#SPILL!" }],
      [null, kg(5)],
      [5, null],
      [6, null],
    ],
    [
      "One that fills nothing, put in the place of one that did",
      [
        [1, null, x("A1:A3", 1), x("A1", 10)],
        [2, null, by("C1", 2)],
        [3, null, by("C1", 3)],
      ],
      [cut(["d1"], ["c1"])],
      [1, null, 10, null],
      [2, null, null, null],
      [3, null, null, null],
    ],
    // Which says nothing to one that adds up what there is.
    [
      "A blank row put in between what it adds up",
      [
        [1, x("SUM(A1:A2)", 3)],
        [2, null],
      ],
      [put("n", "r1")],
      [1, 3],
      [null, null],
      [2, null],
    ],
    // It names nothing, so it's right wherever its cells are.
    [
      "In words, and one of the rows that it fills goes",
      [[f("=SEQUENCE(3)", kg(1)), null], [by("A1", kg(2))], [by("A1", kg(3))], [null, "Last"]],
      [inT("deleteRows", { rows: ["r2"] })],
      [kg(1), null],
      [kg(2), null],
      [kg(3), "Last"],
    ],
    // For a moment all that it names says what it did, until that turns out to go by itself.
    [
      "One in a circle",
      twice,
      [type({ a1: f("=SUM(B4:D6)"), b1: f("=SEQUENCE(4)") })],
      [4, 1, { error: "#CIRC!" }, null],
      [5, 2, null, null],
      [6, 3, null, null],
      [null, 4, 0, null],
    ],
  ]) {
    const files = filesOf(rows, Math.max(...rows.map((r) => r.length)));
    const all = then.map((r) => rows[0].map((_, i) => r[i] ?? null));
    // Each is worked out before the next is made, or later on, or not even the sheet is that they're made in.
    for (const late of ["", ", later on", ", at once"]) {
      const [sheet, about] = [await opened(files, late !== ", at once"), what + late];
      assert.deepEqual(sheet.files(), files, about);
      for (const how of ["edit", "undo", "redo", "undo"]) {
        for (const edit of edits) {
          sheet[how](edit);
          if (!late) sheet.calculate();
        }
        sheet.calculate();
        if (how === "undo")
          assert.deepEqual(JSON.parse(sheet.files()["rows.json"]), JSON.parse(files["rows.json"]), about);
        else assert.deepEqual(shown(sheet), all, `${about}, ${how}`);
      }
    }
  }
});

test("an older number of the calculator's own is none that another program came to", async () => {
  const plus = f("=A1+1", 2);
  for (const [what, rows, edits, heard, then] of [
    ["Typed over before it's heard", [[1, plus]], [type({ a1: "x" }), type({ b1: 7 })], [], ["x", no]],
    ["Typed over once it's heard", [[1, plus]], [type({ a1: "x" }), type({ b1: 7 })], [0, 1], ["x", no]],
    ["Typed over while it's worked out", [[1, plus]], [type({ a1: "x" }), type({ b1: 7 })], [1], ["x", no]],
    ["Another error", [[1, f("=6/A1", 6)]], [type({ a1: 0 }), type({ b1: 7 })], [], [0, { error: "#DIV/0!" }]],
  ]) {
    const sheet = await opened(filesOf(rows, 2));
    edits.forEach((edit, i) => {
      sheet.edit(edit);
      if (heard.includes(i)) sheet.answer();
    });
    sheet.undo();
    sheet.calculate();
    assert.deepEqual(shown(sheet), [then], what);
  }
});

test("a value that somebody else's program came to goes once what it's for isn't so, though its formula still says the same", async () => {
  const three = [
    [1, null, x("A1:A3", 1)],
    [2, null, by("C1", 2)],
    [3, null, by("C1", 3)],
  ];
  for (const [what, rows, edits, then] of [
    // What it names is moved, and somebody types where it filled a cell.
    [
      "No room any more",
      three,
      [cut(["a1", "a2", "a3"], ["b1", "b2", "b3"]), type({ c2: "Over" })],
      [
        [null, 1, { error: "#SPILL!" }],
        [null, 2, "Over"],
        [null, 3, null],
      ],
    ],
    // It's moved to the cell that it names.
    ["In a circle", [[4, x("A1", 4), x("B1", 4)]], [cut(["c1"], ["b1"])], [[4, { error: "#ERROR!" }, null]]],
    // The rows that it fills are in another order, and it's worked out for that. Then they're as they were.
    ["In their places", three, [inT("moveRows", { rows: ["r3"], after: "r1" }), "undo"], [[1, null, 1], [2, null, 2], [3, null, 3]]], // prettier-ignore
  ]) {
    const files = filesOf(rows, 3);
    const sheet = await opened(files);
    // While it's working on something else.
    sheet.edit(inT("setFrozen", { rows: 1, columns: 0 }));
    for (const edit of edits) edit === "undo" ? sheet.undo() : sheet.edit(edit);
    sheet.calculate();
    assert.deepEqual(shown(sheet), then, what);
    while (sheet.live.undoes) sheet.undo();
    sheet.calculate();
    assert.deepEqual(sheet.files(), files, what);
  }
});

test("a value goes along with a formula that's cut, but where what it names is pasted over", async () => {
  const files = filesOf([
    [1, x("A1+C2", 10), 7],
    [2, null, 3],
  ]);
  const sheet = await opened(files);
  for (const [to, then] of [
    [["b2", "c2"], [[1, null, null, null], [2, no, 7, null]]], // prettier-ignore
    [["c1", "d1"], [[1, null, 10, 7], [2, null, 3, null]]], // prettier-ignore
  ]) {
    sheet.edit(cut(["b1", "c1"], to));
    sheet.calculate();
    assert.deepEqual(shown(sheet), then);
    sheet.undo();
    sheet.calculate();
    assert.deepEqual(sheet.files(), files);
  }
});

test("what a formula fills is what it fills now, whatever is undone that was changed before that was known", async () => {
  const files = filesOf([[1, null, x("A1:A3", 1)], [2, null, by("C1", 2)], [3, null, by("C1", 3)], [4]]);
  // What it fills is an error again and then what it was, both while there's a step before that isn't calm.
  const first = await opened(files);
  first.edit(type({ d1: 5 }));
  first.edit(type({ a1: 7 }));
  first.answer();
  first.edit(type({ d2: 5 }));
  first.answer();
  for (let i = 0; i < 2; i++) first.undo();
  first.calculate();
  first.undo();
  first.calculate();
  assert.deepEqual(first.files(), files);
  // It was an error for a moment, and one of the cells is another one's then. That goes with the first of the steps.
  const moved = await opened(files, false);
  moved.edit(type({ a4: 5 }));
  moved.edit(type({ a1: 7 }));
  moved.answer();
  moved.edit(inT("moveRows", { rows: ["r2"], after: "r4" }));
  for (let i = 0; i < 3; i++) {
    moved.calculate();
    moved.undo();
  }
  moved.calculate();
  assert.deepEqual(moved.files(), files);
  // It filled one more when that was typed over, and then that wasn't so any more.
  const second = await opened(files);
  second.edit(type({ c1: x("A1:A4", null) }));
  second.calculate();
  second.edit(type({ c1: x("A1:A3", null) }));
  second.edit(type({ c4: 9 }));
  second.calculate();
  second.undo();
  second.calculate();
  assert.deepEqual(second.files(), files);
  // Rows that are sorted, where the last one of a range is past the end then, and rows are made for what it fills.
  const files2 = filesOf([
    [1, null, x("A1:A3", 1), 0, f("=SUM(C1:C3)", 6)],
    [2, null, by("C1", 2), null, x("C2*2", 4)],
    [3, null, by("C1", 3)],
    [4, f("=A4:A6*2", kg(8)), x("A4:A5", 4)],
    [5, by("B4", kg(10)), by("C4", 5), null, x("A4", 4)],
    [6, by("B4", kg(12)), null, null, x("E5", 4)],
  ], 5); // prettier-ignore
  const third = await opened(files2, false);
  const order = (...n) => inT("orderRows", { rows: n.map((i) => `r${i}`) });
  third.edit(order(6, 5, 4, 1, 2, 3));
  third.edit(order(5, 4, 3, 2, 1, 6));
  third.edit(cut(["c4", "d4", "e4"], ["b6", "c6", "d6"]));
  third.edit(
    inT("insertRows", {
      after: null,
      rows: [{ id: "n1", cells: {} }, { id: "n2", cells: { b: 2671 } }, { id: "n3", cells: { a: 9, b: f("=SEQUENCE(2,3)") } }], // prettier-ignore
    }),
  );
  third.calculate();
  third.undo();
  third.calculate();
  third.undo();
  third.answer();
  while (third.live.undoes) third.undo();
  third.calculate();
  assert.deepEqual(third.files(), files2);
});

test("two changes come to the same, and are undone and done again, however fast that goes", async () => {
  const rows = [
    [1, f("=SEQUENCE(3)", 1), x("A1:A3", 1)],
    [2, by("B1", 2), by("C1", 2), x("C2", 2)],
    [3, by("B1", 3), by("C1", 3)],
    [4],
  ];
  const files = filesOf(rows, 5);
  const move = (row, after) => inT("moveRows", { rows: [row], after });
  const out = (row) => inT("deleteRows", { rows: [row] });
  // The calculator says nothing in between, or one thing, or all there is to say.
  const answers = [() => {}, (sheet) => sheet.answer(), (sheet) => sheet.calculate()];
  const three = answers.flatMap((a) => answers.flatMap((b) => answers.map((c) => [a, b, c])));
  // Rows that are left blank may have been made for the first of the two.
  const filled = (sheet) => shown(sheet).filter((r) => r.some((value) => value !== null));
  for (const one of [type({ a4: 5 }), move("r1", "r3")])
    for (const other of [type({ c2: "Over" }), type({ b1: 8 }), out("r2"), move("r2", "r4"), cut(["b1"], ["e1"])]) {
      const slow = await opened(files);
      for (const edit of [one, other]) {
        slow.edit(edit);
        slow.calculate();
      }
      for (const [n, [a, b, c]] of three.entries()) {
        const [sheet, about] = [await opened(files, n % 2 > 0), JSON.stringify([one, other, n])];
        sheet.edit(one);
        a(sheet);
        sheet.edit(other);
        b(sheet);
        const done = b === answers[2] && sheet.files();
        if (done) assert.deepEqual(filled(sheet), filled(slow), about);
        sheet.undo();
        c(sheet);
        sheet.undo();
        sheet.calculate();
        assert.deepEqual(sheet.files(), files, about);
        sheet.redo();
        a(sheet);
        sheet.redo();
        sheet.calculate();
        assert.deepEqual(filled(sheet), filled(slow), about);
        if (done) assert.deepEqual(JSON.parse(sheet.files()["rows.json"]), JSON.parse(done["rows.json"]), about);
      }
    }
});

test("a number in words of its own is right for each order of the rows that it was right for", async () => {
  const files = filesOf([[kg(1), f("=AVERAGE(A1:A4)", kg(2.5))], [2], [3], [4]], 2);
  const sheet = await opened(files);
  sheet.edit(inT("moveRows", { rows: ["r2"], after: "r3" }));
  sheet.calculate();
  assert.deepEqual(shown(sheet)[0][1], kg(2.5));
  sheet.edit(inT("deleteRows", { rows: ["r3"] }));
  sheet.edit(type({ a4: 9 }));
  sheet.calculate();
  assert.deepEqual(shown(sheet)[0][1], 4);
  while (sheet.live.undoes) sheet.undo();
  sheet.calculate();
  assert.deepEqual(sheet.files(), files);
});

test("a long line of formulas that nothing here comes to opens right, leaves nothing old, and is all back", async () => {
  for (const n of [15, 25, 400])
    for (const [what, first, next] of [
      ["An error here", () => x("A1", 10), (y) => x(`B${y - 1}+A${y}`, 9 + y)],
      ["In words", () => f("=A1", kg(1)), (y) => f(`=B${y - 1}+A${y}`, kg(y))],
    ]) {
      const files = filesOf(
        Array.from({ length: n }, (_, i) => [1, i ? next(i + 1) : first()]),
        2,
      );
      const [sheet, about] = [await opened(files), `${what}, ${n}`];
      assert.deepEqual(sheet.files(), files, about);
      const before = shown(sheet).map(([, value]) => value);
      sheet.edit(type({ a1: 7 }));
      sheet.calculate();
      const now = shown(sheet).map(([, value]) => value);
      assert.deepEqual(
        now.filter((value, i) => JSON.stringify(value) === JSON.stringify(before[i])),
        [],
        about,
      );
      sheet.undo();
      sheet.calculate();
      assert.deepEqual(sheet.files(), files, about);
    }
});

/** A sheet's files as somebody else has them, who changed something in those. */
function theirs(files, change) {
  const [rows, shape] = ["rows.json", "sheet.json"].map((path) => JSON.parse(files[path]));
  change(rows.t, shape.tabs[0].columns);
  return { "sheet.json": JSON.stringify(shape), "rows.json": JSON.stringify(rows) };
}

test("such a value is back whatever somebody else puts in between", async () => {
  const files = filesOf([
    [1, x("A1", 10), f("=B1*2", 20)],
    [2, f("=A2", kg(2))],
  ]);
  for (const [what, change, then] of [
    [
      "A row above",
      (rows) => {
        // As that says it, with each formula by where its cells are now.
        rows.unshift({ cells: {} });
        rows[1].cells.b.formula = '=VALUE("x")+A2';
        rows[1].cells.c.formula = "=B2*2";
        rows[2].cells.b.formula = "=A3";
      },
      [[], [1, 10, 20], [2, kg(2)]],
    ],
    ["A row below", (rows) => rows.push({ cells: { a: 3 } }), [[1, 10, 20], [2, kg(2)], [3]]],
    [
      "A column",
      (_, columns) => columns.push({ id: "z" }),
      [
        [1, 10, 20],
        [2, kg(2)],
      ],
    ],
  ]) {
    const sheet = await opened(files);
    sheet.edit(type({ a1: 5 }));
    sheet.edit(type({ a2: 5 }));
    sheet.calculate();
    sheet.given(theirs(sheet.files(), change));
    sheet.calculate();
    while (sheet.live.undoes) sheet.undo();
    sheet.calculate();
    const all = sheet.book().shape.tabs[0].columns;
    assert.deepEqual(shown(sheet), then.map((r) => all.map((_, i) => r[i] ?? null)), what); // prettier-ignore
  }
});

test("what somebody else's program comes to is right for the sheet as they had it", async () => {
  const files = filesOf([
    [1, x("A1+A2", 13), f("=B1*2", 26)],
    [2, x("A2>0", "Yes")],
  ]);
  const three = ([r]) => Object.assign(r.cells, { a: 3, b: x("A1+A2", 15), c: f("=B1*2", 30) });
  // What's typed here, what the app shows then (`ours`: with that in it), and the first row after that.
  for (const [what, typed, ours, change, then] of [
    ["It works out ours", { a1: 5 }, true, ([r]) => Object.assign(r.cells, { b: x("A1+A2", 17), c: f("=B1*2", 34) }), [5, 17, 34]], // prettier-ignore
    ["It works out ours, in words", { a1: 5 }, true, ([r]) => (r.cells.b.value = kg(17)), [5, kg(17), 34]],
    ["They type after us", { a1: 5 }, true, three, [3, 15, 30]],
    // Both type at once, and ours is on its way there still.
    ["In the same cell", { a1: 5 }, false, three, [3, 15, 30]],
    ["In one that it doesn't name", { d1: 5 }, false, three, [3, 15, 30]],
    ["In another one that it names", { a2: 5 }, false, three, [3, no, no]],
  ])
    for (const [when, waits] of [
      ["", false],
      [", before that's worked out here", true],
    ]) {
      const sheet = await opened(files, true, ours ? undefined : () => new Promise(() => {}));
      sheet.edit(type(typed));
      if (!waits) sheet.calculate();
      // The app shows what it got, and then what they made of that.
      if (ours) sheet.given(sheet.files());
      sheet.given(theirs(ours ? sheet.files() : files, change));
      sheet.calculate();
      assert.deepEqual(shown(sheet)[0].slice(0, 3), then, what + when);
      // It's saved as it's shown.
      const again = await opened(sheet.files());
      assert.deepEqual(shown(again), shown(sheet), what + when);
    }
  // It may be what it was for something else.
  const sheet = await opened(files);
  sheet.edit(type({ a2: 5 }));
  sheet.calculate();
  sheet.given(sheet.files());
  assert.deepEqual(shown(sheet)[1], [5, no, null, null]);
  sheet.given(theirs(sheet.files(), ([, r]) => (r.cells.b.value = "Yes")));
  sheet.calculate();
  assert.deepEqual(shown(sheet)[1], [5, "Yes", null, null]);
  // And they may put another formula where one filled cells, which are left as they were.
  const fills = await opened(filesOf([[1, x("A1:A2", 1)], [2, by("B1", 2)]])); // prettier-ignore
  fills.given(theirs(fills.files(), ([r]) => (r.cells.b = x("A1", 10))));
  fills.calculate();
  assert.deepEqual(shown(fills).map((r) => r[1]), [10, null]); // prettier-ignore
});

test("one that names another has what's right for that one's words", async () => {
  const files = filesOf([[kg(5), f("=A1", kg(5)), f("=B1", kg(5))]], 3);
  const sheet = await opened(files);
  const euros = { number: 5, shown: "€5" };
  sheet.given(theirs(files, ([r]) => Object.assign(r.cells, { a: 5, b: f("=A1", 5), c: f("=B1", euros) })));
  sheet.calculate();
  assert.deepEqual(shown(sheet), [[5, 5, euros]]);
  sheet.edit(type({ a1: 7 }));
  sheet.calculate();
  assert.deepEqual(shown(sheet), [[7, 7, 7]]);
  // Both have what they had with these. The last had that where the one in between said 5 in no words, too.
  sheet.edit(type({ a1: kg(5) }));
  sheet.calculate();
  assert.deepEqual(shown(sheet), [[kg(5), kg(5), kg(5)]]);
});
