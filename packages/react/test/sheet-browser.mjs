// The sheet editor, used by hand in Chrome: what's typed, moved and picked is in the files, formulas are calculated as it is,
// and charts, colors and merged cells go where their cells do.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, drag, editorApp, lines, mac, rowsOf, validate } from "./editor-app.mjs";

const example = (name) =>
  Object.fromEntries(
    ["sheet.json", "rows.json"].map((path) => [
      path,
      readFileSync(new URL(`../../../examples/${name}/${path}`, import.meta.url), "utf8"),
    ]),
  );
const charts = example("sheet-charts");
const shapeOf = (files) => JSON.parse(files["sheet.json"]);

// A sheet as it's drawn, in a page that has an editor or a reader: each cell by its row and column, and each chart.
function drawn(body, by) {
  const cells = {};
  const look = (el, words, row, column) => {
    const { textAlign, backgroundColor, color, fontWeight, direction } = getComputedStyle(el);
    const chips = [...words.querySelectorAll("span")].filter((s) => getComputedStyle(s).borderRadius === "6px");
    const ticks = [...words.querySelectorAll(".tick, input")].map((x) => x.checked ?? x.classList.contains("is-on"));
    // The reader has a sign before what a formula comes to, and the editor a box for a tick there isn't yet.
    const text = words.innerText.replace(/^ƒ\s*/, "").trim();
    if (!text && !ticks.includes(true) && /^rgb\(255, 255, 255\)$/.test(backgroundColor)) return;
    cells[`${row}:${column}`] = {
      text,
      side: { start: "left", end: "right", "-webkit-auto": "left" }[textAlign] ?? textAlign,
      background: backgroundColor,
      color: el.querySelector(".or-error") || el.matches(".is-bad") ? "red" : color,
      bold: Number(fontWeight) > 550,
      chips: chips.map((s) => [s.innerText, getComputedStyle(s).backgroundColor]),
      ticks: ticks.filter(Boolean),
    };
  };
  if (by === "editor")
    for (const el of body.querySelectorAll("[aria-colindex]"))
      look(el, el, el.parentElement.getAttribute("aria-rowindex"), el.getAttribute("aria-colindex"));
  else {
    const taken = new Set();
    body.querySelectorAll("tbody tr").forEach((tr, y) => {
      let x = 0;
      for (const el of [...tr.children].slice(1)) {
        while (taken.has(`${y}:${x}`)) x++;
        for (let i = 0; i < el.rowSpan; i++) for (let j = 0; j < el.colSpan; j++) taken.add(`${y + i}:${x + j}`);
        look(el, el, String(y + 1), String(x + 1));
      }
    });
  }
  const marks = (el) => [
    el.tagName,
    [...el.attributes].map((a) => `${a.name}=${a.value}`).sort(),
    [...el.childNodes].map((n) => (n.nodeType === 1 ? marks(n) : n.data)),
  ];
  const charts = [...body.querySelectorAll(by === "editor" ? ".chart" : ".or-sheet-chart")].map((el) => ({
    title: el.querySelector("figcaption")?.innerText,
    legend: [...el.querySelectorAll(".or-legend span")].map((s) => s.innerText),
    size: [el.offsetWidth, el.offsetHeight],
    marks: marks(el.querySelector("svg")),
  }));
  return { cells, charts };
}

export async function sheetTest(browser) {
  const app = await editorApp(browser);
  async function open(name, files, ...how) {
    const on = await app(name, files, ...how);
    const { page, frame } = on;
    const [props] = how;
    await frame.locator('#tabs [aria-selected="true"]').waitFor({ state: props?.unseen ? "attached" : "visible" });
    const place = (a1) => {
      const [, letters, row] = /^([A-Z]+)(\d+)$/.exec(a1);
      return [row, [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)];
    };
    const cell = (a1) => {
      const [row, column] = place(a1);
      return frame.locator(`[aria-rowindex="${row}"] > [aria-colindex="${column}"]`);
    };
    return {
      ...on,
      was: await on.now(),
      cell,
      letter: (x) => frame.locator(`.hd > .l:nth-child(${place(`${x}1`)[1] + 1})`),
      number: (row) => frame.locator(`[aria-rowindex="${row}"] > .g`),
      at: (a1) => page.waitForFunction(() => true).then(() => assertAt(frame, a1)),
      says: (a1, words) => cell(a1).getByText(words, { exact: true }).waitFor(),
      async type(a1, text) {
        await cell(a1).click();
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
      },
      async menu(what, ...items) {
        await what.click({ button: "right" });
        // One may say what it's at after its name.
        for (const name of items) await frame.locator('[role^="menuitem"]', { hasText: name }).first().click();
      },
      undone: async (times) => {
        await on.undo(times);
        await on.until((now) => assert.deepEqual(now, on.first ?? {}), "Undone").catch(() => {});
      },
    };
  }
  async function assertAt(frame, a1) {
    assert.equal(await frame.locator("#name").innerText(), a1);
  }
  const same = (on, times, what = "Undone") =>
    on.undo(times).then(() => on.until((now) => assert.deepEqual(now, on.was), what));

  async function typed() {
    const on = await open("sheet", charts);
    const { page, frame, cell, until, type, says } = on;
    assert.equal(await page.evaluate(() => window.app.changes.length), 0, "Opened, it changes nothing");

    // What a formula comes to is saved with the number that it's from, and one line of the file is another for each row.
    await type("C4", "4000");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.equal(budget[3].cells.actual, 4000);
      assert.equal(budget[3].cells.left.value, 200);
      assert.equal(budget[8].cells.actual.value, 25_460);
      assert.equal(lines(on.was["rows.json"], now["rows.json"]).out.length, 2);
      assert.equal(now["sheet.json"], on.was["sheet.json"]);
    }, "Typed");
    assert.equal(await page.evaluate(() => window.app.changes.length), 1, "With what's calculated, one change");
    await says("D9", "$2,140");
    await on.at("C5");
    // A formula by the cells that are pressed as it's typed.
    await cell("E9").click();
    await page.keyboard.type("=MAX(");
    await cell("B3").hover();
    await page.mouse.down();
    await cell("B8").hover();
    await page.mouse.up();
    await page.keyboard.type(")*2");
    assert.equal(await frame.locator("#type").inputValue(), "=MAX(B3:B8)*2");
    await page.keyboard.press("Enter");
    await until((now) => {
      const cell = rowsOf(now).budget[8].cells.books;
      assert.deepEqual([cell.formula, cell.value], ["=MAX(B3:B8)*2", 10_000]);
      validate(now);
    }, "A formula");
    await cell("E9").click();
    assert.equal(await frame.locator("#holds").innerText(), "=MAX(B3:B8)*2");

    // Escape gives up what's typed, and Delete clears.
    await page.keyboard.type("nothing");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Delete");
    await until((now) => assert.ok(!("books" in rowsOf(now).budget[8].cells)), "Cleared");
    // Below the last row there's room for more.
    await type("A12", "Later");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual([budget.length, budget[11].cells], [12, { month: "Later" }]);
    }, "Past the last row");
    await same(on, 4);
    await on.done();
  }

  // Rows and columns put in, moved and taken out: what a chart, a format and a merged cell name goes with its cells.
  async function moved() {
    const on = await open("sheet-moved", charts);
    const { page, frame, cell, letter, number, menu, until, type } = on;
    const budget = (now) => {
      const [t] = shapeOf(now).tabs;
      const [chart] = t.charts;
      return [
        ...[chart.x, ...chart.series.map((s) => s.values), chart.at],
        ...t.conditionalFormats.map(({ range }) => range),
      ].join(" ");
    };
    const bars = () => frame.locator(".chart svg rect").count();
    const was = await bars();

    await menu(cell("B5"), "Insert row above");
    await until((now) => {
      assert.equal(budget(now), "A3:A9 B3:B9 C3:C9 F1:I10 C3:C9 D3:D9 A3:E9");
      assert.equal(rowsOf(now).budget[9].cells.planned.formula, "=SUM(B3:B9)");
      validate(now);
    }, "A row in between");
    for (const [a1, text] of Object.entries({ A5: "Extra", B5: "1000", C5: "1200", D5: "=B5-C5" }))
      await type(a1, text);
    await until((now) => assert.equal(rowsOf(now).budget[9].cells.left.value, 1430), "Typed there");
    // It's in the chart, and has the colors of what's over its plan.
    assert.equal(await bars(), was + 2);
    await frame.locator(".chart").getByText("Extra").waitFor();
    assert.equal(await cell("C5").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 213, 206)");

    // Out from among them: the row's numbers go, and the ranges end at what's left.
    await number(5).click();
    await drag(page, number(5), [0, 36 * 7]);
    await until((now) => {
      assert.equal(budget(now), "A3:A8 B3:B8 C3:C8 F1:I9 C3:C8 D3:D8 A3:E8");
      assert.equal(rowsOf(now).budget[8].cells.planned.formula, "=SUM(B3:B8)");
    }, "Moved below them");
    await on.undo();
    await until((now) => assert.match(budget(now), /^A3:A9 /), "Back in");

    await menu(letter("B"), "Insert column left");
    await until((now) => {
      assert.equal(budget(now), "A3:A9 C3:C9 D3:D9 G1:J10 D3:D9 E3:E9 A3:F9");
      assert.deepEqual(rowsOf(now).budget[0].merged, { month: { columns: 6 } });
      validate(now);
    }, "A column in between");
    await menu(letter("D"), "Delete column");
    await until((now) => {
      const [t] = shapeOf(now).tabs;
      assert.deepEqual(
        [t.charts[0].series.map((s) => s.values), t.conditionalFormats.map(({ range }) => range)],
        [["C3:C9"], ["D3:D9", "A3:E9"]],
      );
      assert.deepEqual(rowsOf(now).budget[0].merged, { month: { columns: 5 } });
      validate(now);
    }, "A chart's column taken out");
    await frame.locator(".chart").getByText("Actual").waitFor({ state: "detached" });
    await same(on, 7);
    assert.equal(await bars(), was);
    await on.done();
  }

  async function merged() {
    const on = await open("sheet-merged", charts);
    const { page, frame, cell, until, menu } = on;
    const { keyboard } = page;
    await frame.getByRole("tab", { name: "Busy hours" }).click();
    const hours = (now) => rowsOf(now).hours;
    // The keys take one as one cell, whichever of its places they come from.
    for (const [key, a1] of [
      ["ArrowRight", "B1"],
      ["ArrowRight", "D1"],
      ["ArrowRight", "D1"],
      ["ArrowDown", "D2"],
      ["ArrowRight", "E2"],
      ["ArrowUp", "D1"],
      ["ArrowDown", "E2"],
      ["ArrowLeft", "D2"],
      ["ArrowLeft", "C2"],
      ["ArrowLeft", "B2"],
      ["ArrowLeft", "A1"],
      ["ArrowDown", "A3"],
    ]) {
      await keyboard.press(key);
      await on.at(a1).catch((e) => assert.fail(`${key}: ${e.message}`));
    }
    // Typed in, over all of it.
    await cell("B1").click();
    await keyboard.type("Before noon");
    const [box, over] = [await cell("B1").boundingBox(), await frame.locator("#edit").boundingBox()];
    assert.ok(over.width >= box.width, `${over.width} is less than ${box.width}`);
    await keyboard.press("Tab");
    await on.at("D1");
    await until((now) => assert.equal(hours(now)[0].cells.h8, "Before noon"), "Typed");
    // What's selected has all of each: D1 is as far as G.
    await cell("C2").click();
    await keyboard.press("Shift+ArrowUp");
    await on.at("B1:C2");
    await keyboard.press("Shift+ArrowRight");
    await on.at("B1:G2");
    await keyboard.press("Shift+ArrowLeft");
    await on.at("B1:C2");

    // A column put in one makes it that much larger, and one taken out, smaller. It goes when its first is.
    const sizes = (now) => hours(now)[0].merged;
    await menu(cell("D1"), "Insert 4 columns left");
    await until((now) => {
      assert.deepEqual(sizes(now), { day: { rows: 2 }, h8: { columns: 2 }, h12: { columns: 4 } });
      validate(now);
    }, "Before it");
    await on.undo();
    await menu(cell("F2"), "Insert column left");
    await until((now) => {
      assert.deepEqual(sizes(now), { day: { rows: 2 }, h8: { columns: 2 }, h12: { columns: 5 } });
      assert.equal(shapeOf(now).tabs[1].conditionalFormats[0].range, "B3:H8");
      validate(now);
    }, "In it");
    await on.undo();
    await menu(on.letter("B"), "Delete column");
    await until((now) => {
      // Its words go with it: they were in that column.
      assert.deepEqual(sizes(now), { day: { rows: 2 }, h12: { columns: 4 } });
      validate(now);
    }, "Its first column taken out");
    await on.undo();

    // One that something's pasted under comes apart. The other has what's put in its first place.
    await cell("B3").click();
    await cell("D4").click({ modifiers: ["Shift"] });
    await keyboard.press("ControlOrMeta+c");
    await cell("B1").click();
    await keyboard.press("ControlOrMeta+v");
    await until((now) => {
      const [first, second] = hours(now);
      assert.deepEqual([first.cells.h8, first.cells.h10, first.cells.h12, second.cells.h12], [42, 31, 38, 41]);
      assert.deepEqual(first.merged, { day: { rows: 2 }, h12: { columns: 4 } });
      validate(now);
    }, "Pasted over them");
    await same(on, 2);
    await on.done();
  }

  // Copied, cut and filled: a formula goes on from where it is, a cut one still names the same cells.
  async function copied() {
    const on = await open("sheet-copied", charts);
    const { page, frame, cell, until, type } = on;
    const { keyboard } = page;
    const row = (now, n) => rowsOf(now).budget[n - 1]?.cells ?? {};
    const select = async (from, to) => {
      await cell(from).click();
      await cell(to).click({ modifiers: ["Shift"] });
    };
    const press = async (...all) => {
      for (const one of all) await keyboard.press(one);
    };

    await cell("D3").click();
    await press("ControlOrMeta+c");
    await cell("D12").click();
    await press("ControlOrMeta+v");
    await until((now) => assert.equal(row(now, 12).left.formula, "=B12-C12"), "Copied");
    await cell("D9").click();
    await press("ControlOrMeta+x");
    await cell("D13").click();
    await press("ControlOrMeta+v");
    await until((now) => {
      assert.deepEqual(row(now, 13).left, { formula: "=SUM(D3:D8)", value: 1630 });
      assert.ok(!("left" in row(now, 9)));
    }, "Cut");
    await same(on, 2);

    // A block from another app: numbers, dates and money as they'd be if they were typed.
    await cell("A12").click();
    await frame.locator("#grid").evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", 'Jul\t"5,100"\t$4,900\t=B12-C12\tOpen\r\n"Two\nlines"\t5%\r\n');
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    });
    await on.at("A12:E13");
    await until((now) => {
      const { month, planned, actual, left, books } = row(now, 12);
      assert.deepEqual(
        [month, planned, actual, left, books],
        ["Jul", 5100, 4900, { formula: "=B12-C12", value: 200 }, "Open"],
      );
      // A column of dollars keeps how a percentage was said.
      assert.deepEqual([row(now, 13).month, row(now, 13).planned], ["Two\nlines", { number: 0.05, shown: "5%" }]);
      validate(now);
    }, "Pasted from another app");
    await same(on, 1);

    // The square at the corner goes on with what's there: a series, or a formula.
    const fill = async (dy) => {
      const handle = await frame.locator("#over > .corner").boundingBox();
      const [x, y] = [handle.x + 4, handle.y + 4];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + dy, { steps: 6 });
    };
    await type("A12", "10");
    await type("A13", "20");
    await select("A12", "A13");
    await fill(36 * 3);
    await keyboard.press("Escape");
    await page.mouse.up();
    await fill(36 * 3);
    await page.mouse.up();
    await until((now) => {
      assert.deepEqual(
        [12, 13, 14, 15, 16].map((n) => row(now, n).month),
        [10, 20, 30, 40, 50],
      );
      assert.equal(rowsOf(now).budget.length, 16);
    }, "Filled down");
    await cell("D8").click();
    await fill(36 * 2);
    await page.mouse.up();
    await until((now) => {
      const { left } = row(now, 10);
      assert.deepEqual([left.formula, left.value], ["=B10-C10", 0]);
    }, "A formula filled down");
    await same(on, 4);

    // The first in the rest, and the total of what's selected.
    await select("B3", "B5");
    await frame.getByText("Sum $13,000").waitFor();
    await press("ControlOrMeta+d");
    await until(
      (now) =>
        assert.deepEqual(
          [4, 5].map((n) => row(now, n).planned),
          [4200, 4200],
        ),
      "The first in the rest",
    );
    await same(on, 1);
    await on.done();
  }

  // What a column holds: options, ticks, how its numbers look. And its order, what's shown of it, and the tabs.
  async function menus() {
    const on = await open("sheet-menus", charts);
    const { page, frame, cell, letter, until, menu, says } = on;
    const { keyboard } = page;
    const budget = (now) => rowsOf(now).budget;
    const shape = (now) => shapeOf(now).tabs[0];
    const names = () => frame.locator('.r[data-i] > [aria-colindex="1"]').allInnerTexts(); // but the merged title

    // Picked by its first letters. A format goes by it.
    await cell("E4").click();
    await keyboard.type("op");
    await keyboard.press("Enter");
    await until((now) => assert.equal(budget(now)[3].cells.books, "Open"), "Picked");
    assert.equal(await cell("A4").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(255, 240, 163)");
    // An option's cells go with its name.
    await menu(letter("E"), "Options");
    await frame.getByLabel("Option").nth(1).fill("Not yet");
    await frame.getByRole("button", { name: "Save" }).click();
    await until((now) => {
      assert.deepEqual([budget(now)[3].cells.books, budget(now)[7].cells.books], ["Not yet", "Not yet"]);
      assert.deepEqual(
        shape(now).columns[4].options.map((o) => o.label),
        ["Closed", "Not yet"],
      );
      validate(now);
    }, "Renamed");
    await same(on, 2);

    await menu(letter("C"), "Sort Z → A");
    await until((now) => {
      assert.deepEqual(
        budget(now).map((r) => r.cells.month),
        ["Harbor Coffee, first half of 2027", "Month", "Total", "Apr", "May", "Feb", "Mar", "Jan", "Jun"],
      );
      validate(now);
    }, "Sorted, with the header where it was");
    await same(on, 1);

    // A filter is only this person's: it isn't in the files.
    await menu(letter("E"), "Filter");
    await frame.locator(".fi", { hasText: "Closed" }).click();
    await keyboard.press("Escape");
    await until(async () => assert.deepEqual(await names(), ["Month", "Jun", "Total"]), "Filtered");
    assert.deepEqual(await on.now(), on.was);
    await menu(letter("E"), "Filter");
    await frame.locator(".fi", { hasText: "All" }).click();
    await keyboard.press("Escape");
    await says("A3", "Jan");

    await menu(letter("B"), "Format", "$4,200.00");
    await says("B3", "$4,200.00");
    await until((now) => assert.equal(shape(now).columns[1].format, "$#,##0.00"), "A format");
    await menu(letter("E"), "Type", "Checkbox");
    await cell("E9").locator(".tick").click();
    await until((now) => {
      assert.equal(budget(now)[8].cells.books, true);
      assert.deepEqual(shape(now).columns[4].type, "checkbox");
    }, "Ticked");
    await cell("E9").click();
    await keyboard.press("Space");
    await until((now) => assert.equal(budget(now)[8].cells.books, false), "Not any more");
    await same(on, 4);

    // As wide as it's dragged, and as its words when it's pressed twice.
    await drag(page, letter("A").locator(".size"), [60, 0]);
    await until((now) => assert.equal(shape(now).columns[0].width, 150), "Dragged wider");
    await letter("A").locator(".size").dblclick();
    await until((now) => {
      const { width } = shape(now).columns[0];
      // A title over all of them has more room than this one.
      assert.ok(width > 40 && width < 90, String(width));
    }, "As wide as its words");
    await menu(letter("A"), "Freeze to A");
    await until((now) => assert.deepEqual(shape(now).frozen, { rows: 2, columns: 1 }), "Frozen");
    validate(await on.now());
    await same(on, 3);
    await on.done();
  }

  // Tabs, and a formula that names another's cells.
  async function tabs() {
    const on = await open("sheet-tabs", charts);
    const { page, frame, cell, until, says } = on;
    const { keyboard } = page;
    const tab = (name) => frame.getByRole("tab", { name });
    await frame.getByRole("button", { name: "Add tab" }).click();
    await tab("Sheet3").waitFor();
    await cell("A1").click();
    await keyboard.type("=SUM(");
    await tab("Budget").click();
    await cell("B3").click();
    await cell("B8")
      .click({ modifiers: ["Shift"] })
      .catch(() => {});
    await keyboard.press("Enter");
    await until((now) => {
      const { tabs } = shapeOf(now);
      const [row] = rowsOf(now)[tabs[2].id];
      assert.match(Object.values(row.cells)[0].formula, /^=SUM\(Budget!B/);
      validate(now);
    }, "A formula with another tab's cells");
    await on.done();
  }

  // What the editor draws is what a reader does: each cell's words, side and colors, and each chart, line by line.
  async function alike() {
    const all = [
      ["a", { width: 160 }],
      ["n", { type: "number", format: "$#,##0.00" }],
      ["d", { type: "date" }],
      ["o", { type: "dropdown", several: true, options: [{ label: "Late", color: "red" }, { label: "Paid" }] }],
      ["c", { type: "checkbox" }],
      ["x", {}],
    ];
    const rows = [
      {
        head: true,
        cells: { a: "All of it", x: 2027 },
        merged: { a: { columns: 3 } },
        style: { fill: "#10273f", color: "#fff" },
      },
      { head: true, cells: { a: "What", n: "How much", d: "When", o: "State", c: "Done", x: 12 } },
      { cells: { a: "**Bold** and _not_", n: 1234.5, d: { date: "2027-03-04" }, o: "Late, Paid", c: true, x: 7 } },
      {
        cells: {
          a: { markdown: "**Bold** _it_ [link](https://x.test/)" },
          n: { number: 0.05, shown: "5%" },
          c: false,
          x: true,
        },
      },
      {
        cells: {
          a: "https://x.test/",
          n: { formula: "=1/0", value: { error: "#DIV/0!" } },
          o: "Else",
          x: { markdown: "~~a~~ `b`" },
        },
      },
      {
        cells: { a: { user: "u1", name: "Ana" }, n: { formula: "=B3*2", value: 2469 }, x: "Tall" },
        merged: { x: { rows: 2 } },
        style: { fill: "gray" },
      },
      { cells: { a: 12, n: -3 }, styles: { n: { color: "green" } } },
    ];
    const tab = {
      ...{ id: "t", name: "One", frozen: { rows: 2, columns: 1 }, columns: all.map(([id, c]) => ({ id, ...c })) },
      conditionalFormats: [
        { range: "B3:B7", scale: [{ color: "#ffffff" }, { color: "teal" }] },
        { range: "A3:A7", when: { contains: "bold" }, style: { fill: "yellow", bold: true } },
      ],
    };
    const files = { "sheet.json": JSON.stringify({ tabs: [tab] }), "rows.json": JSON.stringify({ t: rows }) };
    const page = { width: 1400, height: 1100 };
    for (const [name, package_, tabs] of [
      ["sheet-alike", files, [""]],
      ["sheet-alike-charts", charts, ["Budget", "Busy hours"]],
    ]) {
      // As its frame opens where there's no room for it yet, a chart is drawn anew once there is.
      const on = await open(name, package_, { unseen: true }, page);
      await on.page.evaluate(() => window.app.see());
      const seen = [];
      for (const tab of tabs) {
        if (tab) await on.frame.getByRole("tab", { name: tab }).click();
        await on.page.waitForTimeout(100);
        seen.push(await on.frame.locator("body").evaluate(drawn, "editor"));
      }
      // A color that has a name is mixed with that of the words around it, which an app may set.
      const ink = await on.frame.locator("body").evaluate((el) => getComputedStyle(el).color);
      await on.page.addStyleTag({ content: `#app { --or-text: ${ink} }` });
      await on.page.evaluate(() => window.app.read(true));
      for (const [i, tab] of tabs.entries()) {
        if (tab) await on.page.getByRole("button", { name: tab }).click();
        await on.page.locator(".or-sheet-scroll").waitFor();
        await on.page.waitForTimeout(200);
        const read = await on.page.locator("body").evaluate(drawn, "reader");
        assert.deepEqual(seen[i], read, `${name} ${tab}`);
      }
      await on.done();
    }
  }

  // Somebody else changes the sheet as it's typed in: their row goes in above, and what's typed stays in its cell.
  async function together() {
    const on = await open("sheet-together", charts);
    const { page, frame, cell, until, says } = on;
    await cell("C5").click();
    await page.keyboard.type("4100");
    await page.evaluate(() => {
      const { files } = window.app;
      const rows = files["rows.json"].replace(
        '{ "cells": { "month": "Feb"',
        '{ "cells": { "month": "Bonus", "planned": 100, "actual": 50 } },\n    { "cells": { "month": "Feb"',
      );
      window.app.set({
        ...files,
        "rows.json": rows
          .replaceAll(/=B(\d)-C\1/g, (all, n) => (n > 3 ? `=B${+n + 1}-C${+n + 1}` : all))
          .replaceAll(/=SUM\(([B-D])3:\1(\d)\)/g, "=SUM($13:$19)"),
        "sheet.json": files["sheet.json"].replaceAll(/([A-E])3:([A-E])8/g, "$13:$29"),
      });
    });
    await says("A4", "Bonus");
    const [box, over] = [await cell("C6").boundingBox(), await frame.locator("#edit").boundingBox()];
    assert.ok(Math.abs(box.y - over.y) < 4, `The box is at ${over.y}, and its cell at ${box.y}`);
    await page.keyboard.press("Enter");
    const now = await until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual([budget[3].cells.month, budget[5].cells.actual], ["Bonus", 4100]);
      assert.deepEqual(budget[5].cells.left, { formula: "=B6-C6", value: 500 });
      assert.deepEqual(budget[9].cells.actual, { formula: "=SUM(C3:C9)", value: 25_730 });
      validate(now);
      return now;
    }, "Both");
    // What's undone is only what was done here.
    await on.undo();
    await until((then) => {
      const { budget } = rowsOf(then);
      assert.deepEqual([budget[3].cells.month, budget[5].cells.actual], ["Bonus", 4390]);
      assert.equal(then["sheet.json"], now["sheet.json"]);
    }, "Undone");
    await on.done();
  }

  // An app that keeps the rows itself: each change is one of the rows it's in, and the shape is a row too.
  async function hosted() {
    const shape = shapeOf(charts);
    const rows = { "sheet/shape": shape };
    for (const [tab, list] of Object.entries(rowsOf(charts)))
      list.forEach((row, i) => (rows[`${tab}/r${i + 1}`] = { at: `a${i}`, ...row }));
    const files = { "sheet.json": charts["sheet.json"] };
    const on = await open("sheet-hosted", files, { rows });
    const { page, cell, menu, until, says } = on;
    const kept = (check, what) => until(async () => check(await page.evaluate(() => window.app.rows)), what);
    await on.type("C4", "4000");
    await kept((now) => {
      assert.equal(now["budget/r4"].cells.actual, 4000);
      assert.equal(now["budget/r9"].cells.left.value, 2140);
    }, "Typed");
    assert.deepEqual(await page.evaluate(() => window.app.changes.map((c) => [c.paths, Object.keys(c.rows).sort()])), [
      [[], ["budget/r4", "budget/r9"]],
    ]);
    await menu(cell("A5"), "Insert row above");
    await kept((now) => {
      const { charts, conditionalFormats } = now["sheet/shape"].tabs[0];
      assert.deepEqual([charts[0].x, conditionalFormats[0].range], ["A3:A9", "C3:C9"]);
      assert.equal(now["budget/r9"].cells.planned.formula, "=SUM(B3:B9)");
      const made = Object.entries(now).filter(([path]) => !(path in rows));
      assert.equal(made.length, 1);
      assert.ok(made[0][1].at > "a3" && made[0][1].at < "a4", made[0][1].at);
    }, "A row between two others");
    // Another's change to a row shows.
    await page.evaluate(() =>
      window.app.setRows((rows) => ({
        ...rows,
        "budget/r3": { ...rows["budget/r3"], cells: { ...rows["budget/r3"].cells, month: "January" } },
      })),
    );
    await says("A3", "January");
    await on.undo(2);
    await kept((now) => {
      const { "budget/r3": theirs, ...rest } = now;
      const { "budget/r3": _, ...was } = rows;
      assert.equal(theirs.cells.month, "January");
      assert.deepEqual(rest, was);
    }, "Undone, but for theirs");
    await on.done();
  }

  // An app whose own policy lets nothing run but its script and the engine; and one where the engine isn't there.
  async function around() {
    const policy = [
      ...["default-src 'none'", `script-src ${APP}app.js`, "style-src 'unsafe-inline'", "img-src data:"],
      ...[`frame-src ${APP}`, `connect-src ${APP}engine.wasm`],
    ];
    const strict = await open("sheet-strict", charts, { framed: true }, { csp: policy.join("; ") });
    await strict.type("C4", "4000");
    await strict.until(
      (now) => assert.equal(rowsOf(now).budget[3].cells.left.value, 200),
      "In a frame with an address",
    );
    await strict.done();

    const none = await open("sheet-alone", charts, {}, { without: "/engine.wasm", allowed: /404/ });
    await none.type("C4", "4000");
    await none.frame.getByText("What calculates formulas couldn't be loaded").waitFor();
    await none.until((now) => {
      const { actual, left } = rowsOf(now).budget[3].cells;
      assert.deepEqual([actual, left], [4000, { formula: "=B4-C4", value: -310 }]);
    }, "With the values that there are");
    await none.done();
  }

  async function phone() {
    const on = await open("sheet-phone", charts, { theme: "dark" }, { width: 390, height: 800, hasTouch: true });
    const { page, frame, cell, until } = on;
    const over = await frame.locator("html").evaluate((el) => [el.scrollWidth, innerWidth]);
    assert.ok(over[0] <= over[1], `Wider than the phone: ${over}`);
    // Tapped twice, it's typed in.
    await cell("B4").tap();
    await on.at("B4");
    assert.equal(await frame.locator("#edit").isVisible(), false);
    await cell("B4").tap();
    await frame.locator("#edit").fill("4300");
    await page.keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[3].cells.planned, 4300), "Typed on a phone");
    // A row's number tapped twice has its menu.
    await on.number(4).tap();
    await on.number(4).tap();
    await frame.getByRole("menuitem", { name: "Insert row below" }).tap();
    await until((now) => assert.equal(rowsOf(now).budget.length, 10), "A row");
    await on.done();
  }

  await Promise.all([typed(), moved(), menus(), tabs(), alike()]);
  await Promise.all([together(), hosted(), around(), phone()]);
  // One at a time: they have one clipboard.
  await merged();
  await copied();
  console.log("A sheet edited by hand, with its formulas, charts, colors and merged cells, passed");
}
