// The sheet editor, used by hand in Chrome: what's typed, moved and picked is in the files, formulas are calculated as it is,
// and charts, colors and merged cells go where their cells do.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APP, drag, editorApp, lines, rowsOf } from "./editor-app.mjs";
import { example, validate } from "./packages.mjs";

const charts = example("sheet-charts", "sheet.json", "rows.json");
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
    // Where words that are written from the right begin, and where they are in their cell.
    let from;
    if (/[\u0590-\u08ff]/.test(text)) {
      const all = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
      const rects = [];
      for (let node = all.nextNode(); node; node = all.nextNode())
        for (let i = 0; i < node.data.length; i++) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          rects.push(range.getBoundingClientRect());
        }
      const [cell, lefts, rights] = [el.getBoundingClientRect(), rects.map((r) => r.left), rects.map((r) => r.right)];
      const gaps = [Math.min(...lefts) - cell.left, cell.right - Math.max(...rights)];
      from = [rects[0].left > rects.at(-1).left ? "right" : "left", gaps[0] > gaps[1] ? "right" : "left"];
    }
    cells[`${row}:${column}`] = {
      text,
      from,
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
      at: (a1) => on.until(async () => assert.equal(await frame.locator("#name").innerText(), a1), "The cell it's at"),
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
    };
  }
  const same = (on, times, what = "Undone") =>
    on.undo(times).then(() => on.until((now) => assert.deepEqual(now, on.was), what));

  async function typed() {
    const on = await open("sheet", charts, {}, { patient: true });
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

    // A block copied somewhere else: numbers, dates and money as they'd be if they were typed.
    await page.evaluate(() => {
      const box = document.body.appendChild(document.createElement("textarea"));
      box.value = 'Jul\t"5,100"\t$4,900\t=B12-C12\tOpen\n"Two\nlines"\t5%\n';
      box.focus();
      box.select();
    });
    await press("ControlOrMeta+c");
    await cell("A12").click();
    await press("ControlOrMeta+v");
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
    }, "Pasted from somewhere else");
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

  // What's cut moves once it's pasted, from where it is by then and with what names it. What's copied is what it was.
  async function cut() {
    const on = await open("sheet-cut", charts);
    const { page, frame, cell, letter, until, menu, type } = on;
    const { keyboard } = page;
    const press = async (...all) => {
      for (const one of all) await keyboard.press(one);
    };
    const select = async (from, to) => {
      await cell(from).click();
      await cell(to).click({ modifiers: ["Shift"] });
    };
    const budget = (now) => rowsOf(now).budget;
    const cellsAt = (now, n) => budget(now)[n - 1]?.cells ?? {};
    const ranges = (now) => {
      const [t] = shapeOf(now).tabs;
      const [chart] = t.charts;
      return [
        ...[chart.x, ...chart.series.map((s) => s.values)],
        ...t.conditionalFormats.map(({ range }) => range),
      ].join(" ");
    };
    const around = frame.locator("#over > .ghost:visible");

    await select("A2", "E9");
    await press("ControlOrMeta+x");
    await around.waitFor();
    await menu(cell("A1"), "Insert row below");
    await until((now) => assert.equal(budget(now)[2].head, true), "A row above it");
    await cell("A14").click();
    await press("ControlOrMeta+v");
    await on.at("A14:E21");
    await around.waitFor({ state: "detached" }).catch(() => assert.fail("It isn't cut any more"));
    await until((now) => {
      assert.equal(ranges(now), "A15:A20 B15:B20 C15:C20 C15:C20 D15:D20 A15:E20");
      assert.deepEqual(cellsAt(now, 15).left, { formula: "=B15-C15", value: 220 });
      assert.equal(cellsAt(now, 21).planned.formula, "=SUM(B15:B20)");
      assert.deepEqual([budget(now)[2].head, budget(now)[13].head, cellsAt(now, 4)], [undefined, true, {}]);
      validate(now);
    }, "Moved, with its chart, colors and headers");
    // Once more, it's a copy of that.
    await cell("A24").click();
    await press("ControlOrMeta+v");
    await until((now) => {
      assert.deepEqual(cellsAt(now, 25).left, { formula: "=B25-C25", value: 220 });
      assert.deepEqual(cellsAt(now, 15).left, { formula: "=B15-C15", value: 220 });
      assert.match(ranges(now), /^A15:A20 /);
      validate(now);
    }, "Copied");
    await same(on, 3);
    await press("ControlOrMeta+Home");

    // Escape has it copied and not cut. And what's copied in another program since isn't what was cut here.
    await cell("A3").click();
    await press("ControlOrMeta+x");
    await around.waitFor();
    await press("Escape");
    assert.equal(await around.count(), 0);
    await cell("A12").click();
    await press("ControlOrMeta+v");
    await until(
      (now) =>
        assert.deepEqual(
          [3, 12].map((n) => cellsAt(now, n).month),
          ["Jan", "Jan"],
        ),
      "Copied after all",
    );
    await cell("A4").click();
    await press("ControlOrMeta+x");
    const box = await page.evaluateHandle(() => document.body.appendChild(document.createElement("textarea")));
    await box.evaluate((el) => {
      el.value = "Feb";
      el.focus();
      el.select();
    });
    await press("ControlOrMeta+c");
    await cell("A13").click();
    await press("ControlOrMeta+v");
    await until(
      (now) =>
        assert.deepEqual(
          [4, 13].map((n) => cellsAt(now, n).month),
          ["Feb", "Feb"],
        ),
      "Another's",
    );
    await same(on, 2);

    // Words go to another program as they are.
    await type("A12", 'A 5" pipe');
    await cell("A12").click();
    await press("ControlOrMeta+c");
    await box.evaluate((el) => {
      el.value = "";
      el.focus();
    });
    await press("ControlOrMeta+v");
    await until(async () => assert.equal(await box.evaluate((el) => el.value), 'A 5" pipe'), "In another program");
    await cell("A12").click();
    await same(on, 1);

    // A whole column is as many cells as there are rows.
    await menu(letter("E"), "Insert column right");
    await letter("B").click();
    await press("ControlOrMeta+c");
    await letter("F").click();
    await press("ControlOrMeta+v");
    await until((now) => {
      const sixth = shapeOf(now).tabs[0].columns[5].id;
      assert.deepEqual([budget(now).length, cellsAt(now, 3)[sixth]], [9, 4200]);
      assert.equal(cellsAt(now, 9)[sixth].formula, "=SUM(F3:F8)");
      validate(now);
    }, "A column copied");
    await letter("B").click();
    await letter("C").click({ modifiers: ["Shift"] });
    await press("ControlOrMeta+r");
    await until((now) => {
      assert.deepEqual([budget(now).length, cellsAt(now, 3).actual], [9, 4200]);
      assert.equal(cellsAt(now, 9).actual.formula, "=SUM(C3:C8)");
    }, "The first in the rest");
    await same(on, 3);

    // The ends of two months go on with the next ones'.
    await type("A12", "2027-01-31");
    await type("A13", "2027-02-28");
    await select("A12", "A13");
    await drag(page, frame.locator("#over > .corner"), [0, 36 * 2]);
    await until(
      (now) =>
        assert.deepEqual(
          [14, 15].map((n) => cellsAt(now, n).month),
          [{ date: "2027-03-31" }, { date: "2027-04-30" }],
        ),
      "By months",
    );
    await same(on, 3);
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
    await frame.getByRole("textbox", { name: "Option" }).nth(1).fill("Not yet");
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
        ["Harbor Coffee, first half of 2027", "Month", "Apr", "May", "Feb", "Mar", "Jan", "Jun", "Total"],
      );
      assert.deepEqual(budget(now)[8].cells.actual, { formula: "=SUM(C3:C8)", value: 25970 });
      validate(now);
    }, "Sorted, with the headers and the total where they were");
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
    // A row that's typed in stays, whatever it says then, until that's asked for again. The next is the one below it.
    await menu(letter("A"), "Filter");
    await frame.locator(".fi", { hasText: "Feb" }).click();
    await keyboard.press("Escape");
    await until(async () => assert.deepEqual((await names()).slice(1, 4), ["Jan", "Mar", "Apr"]), "Without February");
    await cell("A5").click();
    await keyboard.type("Feb");
    await keyboard.press("Enter");
    await on.at("A6");
    assert.deepEqual((await names()).slice(1, 4), ["Jan", "Feb", "Apr"]);
    await menu(letter("A"), "Filter");
    await until(async () => assert.deepEqual((await names()).slice(1, 3), ["Jan", "Apr"]), "Asked for again");
    await frame.locator(".fi", { hasText: "All" }).click();
    await keyboard.press("Escape");
    await same(on, 1);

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

  // A formula that names another tab's cells, as that's called something else, moved and taken out.
  async function tabs() {
    const on = await open("sheet-tabs", charts);
    const { page, frame, cell, menu, until } = on;
    const { keyboard } = page;
    const tab = (name) => frame.getByRole("tab", { name, exact: true });
    const names = (now) => shapeOf(now).tabs.map((t) => t.name);
    const total = (now) => {
      const { id } = shapeOf(now).tabs.find((t) => t.name === "Sheet3");
      return Object.values(rowsOf(now)[id][0].cells)[0];
    };
    const rename = async (from, to) => {
      await menu(tab(from), "Rename");
      await frame.getByLabel("Name").fill(to);
      await keyboard.press("Enter");
    };
    await frame.getByRole("button", { name: "Add tab" }).click();
    await tab("Sheet3").waitFor();
    await cell("A1").click();
    await keyboard.type("=SUM(");
    await tab("Budget").click();
    await cell("B3").click();
    await cell("B8").click({ modifiers: ["Shift"] });
    await keyboard.press("Enter");
    await until((now) => {
      assert.deepEqual(total(now), { formula: "=SUM(Budget!B3:B8)", value: 27_600 });
      validate(now);
    }, "A formula with another tab's cells");
    await on.at("A2");

    await rename("Budget", "Ana's plan");
    await until((now) => {
      assert.equal(total(now).formula, "=SUM('Ana''s plan'!B3:B8)");
      validate(now);
    }, "Renamed");
    await rename("Sheet3", "BUSY hours");
    await frame.getByText('There\'s a tab called "BUSY hours" already.').waitFor();
    // Pressed twice, another one opens and can be given a name, with no menu open beside that.
    await tab("Busy hours").dblclick();
    assert.equal(await frame.getByLabel("Name").inputValue(), "Busy hours");
    assert.equal(await frame.locator(".menu").count(), 0);
    await keyboard.press("Escape");
    await tab("Sheet3").click();
    await menu(tab("Ana's plan"), "Move right");
    await until((now) => assert.deepEqual(names(now), ["Busy hours", "Ana's plan", "Sheet3"]), "Moved");
    await menu(tab("Ana's plan"), "Delete");
    await until((now) => {
      assert.deepEqual(names(now), ["Busy hours", "Sheet3"]);
      assert.deepEqual(total(now), { formula: "=SUM(#REF!)", value: { error: "#REF!" } });
      assert.ok(!("budget" in rowsOf(now)));
      validate(now);
    }, "Taken out");
    await same(on, 5);
    await on.done();
  }

  // Words are found wherever they are, a tab is kept as a CSV file, and its first rows are a header or aren't.
  async function found() {
    const on = await open("sheet-found", charts);
    const { page, frame, cell, menu, number, until } = on;
    const { keyboard } = page;
    const finds = async (a1, said) => {
      await frame.locator("#find").getByText(said, { exact: true }).waitFor();
      await on.at(a1);
    };
    await cell("A1").click();
    await keyboard.press("ControlOrMeta+f");
    await keyboard.type("closed");
    await finds("E3", "1 of 5");
    await keyboard.press("Enter");
    await finds("E4", "2 of 5");
    await keyboard.press("Shift+Enter");
    await keyboard.press("Shift+Enter");
    await finds("E7", "5 of 5");
    await frame.getByRole("searchbox", { name: "Find" }).fill("nobody");
    await finds("E7", "None");
    await keyboard.press("Escape");
    await keyboard.press("ArrowDown");
    await on.at("E8");

    const [file] = await Promise.all([
      page.waitForEvent("download"),
      menu(frame.getByRole("tab", { name: "Budget" }), "Download CSV"),
    ]);
    assert.equal(file.suggestedFilename(), "Budget.csv");
    const [title, head, first, ...rest] = readFileSync(await file.path(), "utf8").split("\r\n");
    assert.deepEqual(
      [title, head, first, rest.at(-2), rest.length],
      [
        '\ufeff"Harbor Coffee, first half of 2027",,,,',
        "Month,Planned,Actual,Left,Books",
        'Jan,"$4,200","$3,980",$220,Closed',
        'Total,"$27,600","$25,970","$1,630",',
        7,
      ],
    );
    assert.deepEqual(await on.now(), on.was);

    // What's in a header isn't in a chart's numbers.
    const heads = (now) => rowsOf(now).budget.filter((r) => r.head).length;
    await menu(number(3), "Header");
    await until((now) => {
      const [t] = shapeOf(now).tabs;
      assert.deepEqual([heads(now), t.frozen, t.charts[0].x], [3, { rows: 3 }, "A4:A8"]);
      validate(now);
    }, "One more");
    await menu(number(2), "Header");
    await until((now) => {
      assert.deepEqual([heads(now), shapeOf(now).tabs[0].frozen?.rows ?? 0], [0, 0]);
      validate(now);
    }, "None any more");
    await same(on, 2);
    await on.done();
  }

  // What's typed is a date, a time, a tick, money or a share when it reads as one, and a person is one that the sheet names.
  async function read() {
    const columns = [
      { id: "any" },
      { id: "when", type: "date" },
      { id: "who", type: "person" },
      { id: "n" },
      { id: "m" },
    ];
    const files = {
      "sheet.json": JSON.stringify({ tabs: [{ id: "t", name: "One", columns }] }),
      "rows.json": JSON.stringify({ t: [{ cells: { who: { user: "u1", name: "Ana Prado" } } }, { cells: {} }] }),
    };
    const on = await open("sheet-read", files);
    const { page, frame, cell, until, says } = on;
    for (const [a1, text] of Object.entries({
      ...{ A1: "4 March 2027 3:15 pm", A2: "3:15 pm", A3: "TRUE", A4: "'=1+1", A5: "4 March", A6: "1.5e3" },
      ...{ B1: "3/4/27", B2: "2027-02-30", D1: "12.5%", D2: "7", E1: "$1,200.50", E2: "3 apples" },
    }))
      await on.type(a1, text);
    await cell("C2").click();
    await page.keyboard.type("pra");
    await frame.getByRole("option", { name: "Ana Prado" }).waitFor();
    await page.keyboard.press("Enter");
    const year = new Date().getFullYear();
    await until((now) => {
      const { t } = rowsOf(now);
      const column = (id) => t.map((r) => r.cells[id]).filter((v) => v !== undefined);
      assert.deepEqual(column("any"), [
        ...[{ dateTime: "2027-03-04T15:15:00" }, { time: "15:15:00" }, true, "=1+1", { date: `${year}-03-04` }, 1500],
      ]);
      assert.deepEqual(column("when"), [{ date: "2027-03-04" }, "2027-02-30"]);
      assert.deepEqual(column("who"), Array(2).fill({ user: "u1", name: "Ana Prado" }));
      assert.deepEqual(
        [column("n"), column("m")],
        [
          [0.125, 0.07],
          [1200.5, "3 apples"],
        ],
      );
      assert.deepEqual(
        shapeOf(now)
          .tabs[0].columns.slice(3)
          .map((c) => c.format),
        ["0.0%", "$#,##0.00"],
      );
      validate(now);
    }, "Typed");
    await says("D2", "7.0%");
    // The box has a cell as it was typed.
    await cell("A4").dblclick();
    assert.equal(await frame.locator("#edit").inputValue(), "'=1+1");
    await page.keyboard.press("Escape");
    await same(on, 13);
    await on.done();
  }

  // Typed in again where it is, a cell stays what it was: a number with all its digits, Markdown, and words like a formula's.
  async function again() {
    const cells = { a: 411111111111111, b: { markdown: "**Ship** it" }, c: "=not a formula", d: 0.12345678901234 };
    const tab = { id: "t", name: "One", columns: [{ id: "a" }, { id: "b" }, { id: "c", type: "text" }, { id: "d" }] };
    const files = {
      "sheet.json": JSON.stringify({ tabs: [tab] }),
      "rows.json": JSON.stringify({ t: [{ cells }, { cells: {} }] }),
    };
    const on = await open("sheet-again", files);
    const { page, frame, cell, until } = on;
    for (const a1 of ["A1", "B1", "C1", "D1"]) {
      await cell(a1).dblclick();
      await page.keyboard.press("End");
      await page.keyboard.type("5");
      await page.keyboard.press("Enter");
    }
    const [now, copies] = [{ a: 4111111111111115, b: { markdown: "**Ship** it5" }, c: "=not a formula5" }, {}];
    await until((files) => {
      assert.deepEqual(rowsOf(files).t[0].cells, { ...now, d: 0.123456789012345 });
      validate(files);
    }, "Typed again");
    // Typed over, it's what the words say.
    await on.type("B1", "Ship it");
    await until((files) => assert.equal(rowsOf(files).t[0].cells.b, "Ship it"), "Typed over");
    // And another program gets the digits that the cell has no room for.
    for (const a1 of ["A1", "D1"]) {
      await cell(a1).click();
      copies[a1] = await frame.locator("body").evaluate(() => {
        const e = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
        document.activeElement.dispatchEvent(e);
        return e.clipboardData.getData("text/plain");
      });
    }
    assert.deepEqual(copies, { A1: "4111111111111115", D1: "0.123456789012345" });
    await same(on, 5);
    await on.done();
  }

  // A long sheet draws the rows in view: its header stays, a merged cell says its words for as long as some of it shows, and
  // a chart goes with its cells.
  async function scrolled() {
    const columns = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((id) => ({ id, width: 200 }));
    const list = Array.from({ length: 3000 }, (_, i) =>
      i ? { cells: { a: `Row ${i + 1}`, b: i + 1 } } : { head: true, cells: { a: "Name", b: "Number", j: "Last" } },
    );
    list[9] = { cells: { a: "Row 10", b: "Tall" }, merged: { b: { rows: 40 } } };
    for (const row of list.slice(10, 49)) delete row.cells.b;
    const sum = ((51 + 2999) * 2949) / 2;
    list[2999].cells.b = { formula: "=SUM(B51:B2999)", value: sum };
    const chart = { id: "c", kind: "line", x: "A51:A60", series: [{ values: "B51:B60" }], at: "D5:E14" };
    const tab = { id: "t", name: "Long", frozen: { rows: 1, columns: 1 }, columns, charts: [chart] };
    const files = { "sheet.json": JSON.stringify({ tabs: [tab] }), "rows.json": JSON.stringify({ t: list }) };
    const on = await open("sheet-scrolled", files);
    const { page, frame, cell, until, says } = on;
    const grid = frame.locator("#grid");
    const top = async (what) => (await what.boundingBox()).y;
    const [head, own] = [await top(cell("A1")), await top(frame.locator(".chart"))];
    await cell("A2").click();
    // To a little under the merged cell's first row.
    await grid.evaluate((el) => el.scrollTo(300, 36 * 20));
    await until(async () => {
      assert.ok(Math.abs((await top(frame.locator(".chart"))) - (own - 36 * 20)) < 2, "The chart went with its cells");
      assert.equal(await top(cell("A1")), head);
      const [words, first] = [frame.getByText("Tall", { exact: true }), await cell("A1").boundingBox()];
      const box = await words.boundingBox();
      assert.ok(box.y > first.y + first.height - 1 && box.y < 600, `The merged cell's words are at ${box.y}`);
      assert.ok((await cell("A30").boundingBox()).x <= first.x + 1, "The first column stays");
    }, "Scrolled");
    await page.keyboard.press("ControlOrMeta+End");
    await page.keyboard.press("Home");
    await page.keyboard.press("ControlOrMeta+ArrowUp");
    await on.at("A3000");
    await says("B3000", String(sum));
    assert.equal(await top(cell("A1")), head);
    assert.ok((await frame.locator(".r").count()) < 150, "Only what's in view is drawn");
    await on.type("B3000", "12");
    await until((now) => assert.equal(rowsOf(now).t[2999].cells.b, 12), "Typed at the end");
    await page.keyboard.press("ControlOrMeta+Home");
    await on.at("A1");
    await cell("A2").waitFor();
    await same(on, 1);
    await on.done();
  }

  // The bar has one line of what a cell says, and all of it while it's pointed at or typed in. The sheet stays where it is.
  async function bar() {
    const on = await open("sheet-bar", charts);
    const { page, frame, cell, until, type } = on;
    const place = async () => (await cell("A8").boundingBox()).y;
    const [holds, box] = [frame.locator("#holds"), frame.locator("#type")];
    const size = (l) => l.evaluate((el) => [el.clientHeight, el.scrollHeight]);
    const long = "The papers of the last two years that Ana asked for, and those of the years before them. "
      .repeat(4)
      .trim();
    const y = await place();
    await type("A5", long);
    // The second press of a double click is on the cell that the first was on.
    await cell("C3").click();
    await cell("A5").dblclick();
    await on.at("A5");
    assert.equal(await frame.locator("#edit").inputValue(), long);
    await page.keyboard.press("Escape");
    assert.equal(await place(), y);
    const [line] = await size(holds);
    await holds.hover();
    await until(async () => {
      const [height, all] = await size(holds);
      assert.ok(height > line && height === all, `${line} high, then ${height} of ${all}`);
    }, "Pointed at, it has all of it");
    assert.equal(await place(), y);
    await cell("C8").hover();
    await until(async () => assert.equal((await size(holds))[0], line), "One line again");
    await holds.click();
    await page.keyboard.type(" And more.");
    const [height, all] = await size(box);
    assert.ok(height > line && height === all, `${line} high, then ${height} of ${all} as it's typed in`);
    assert.equal(await place(), y);
    await page.keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[4].cells.month, `${long} And more.`), "Typed in the bar");
    await cell("A6").click();
    await holds.click();
    assert.deepEqual([await box.getAttribute("class"), (await size(box))[0]], ["", line]);
    await page.keyboard.press("Escape");
    // Where it's typed is in view, also in the last row and the last column that are.
    const { width, height: high } = page.viewportSize();
    for (const [a1, wide] of Object.entries({ A19: width, E19: 560 })) {
      await page.setViewportSize({ width: wide, height: high });
      await cell(a1).click();
      await page.keyboard.type(long);
      const [grid, its] = [await frame.locator("#grid").boundingBox(), await frame.locator("#edit").boundingBox()];
      const [height, all] = await size(frame.locator("#edit"));
      assert.ok(height >= all && its.width > 200, `${height} high, for ${all}, and ${its.width} wide`);
      assert.ok(its.y > grid.y && its.y + its.height <= grid.y + grid.height, `${its.y} and ${its.height} in the grid`);
      assert.ok(its.x + its.width <= grid.x + grid.width, `${its.x} and ${its.width} in the grid`);
      await page.keyboard.press("Escape");
    }
    await same(on, 2);
    await on.done();
  }

  // On a page that says nothing of its charset, what's kept of a formula is read all the same.
  async function plain() {
    const on = await open("sheet-plain", charts, {}, { plain: true });
    assert.equal(await on.page.evaluate(() => document.characterSet), "windows-1252");
    await on.menu(on.cell("B5"), "Insert row above");
    await on.cell("B5").dblclick();
    await on.page.keyboard.type("€1,000");
    await on.page.keyboard.press("Enter");
    await on.until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual(budget[4].cells.planned, { number: 1000, shown: "€1,000" });
      assert.deepEqual(budget[9].cells.planned, { formula: "=SUM(B3:B9)", value: 28_600 });
      assert.equal(shapeOf(now).tabs[0].charts[0].x, "A3:A9");
      validate(now);
    }, "A row in between");
    await same(on, 2);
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
      { cells: { a: "שלום, עולם!", n: { number: 5, shown: "5 ر.س" }, x: "a של b" } },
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
        if (files === package_)
          assert.deepEqual(
            ["8:1", "8:2", "8:6"].map((at) => read.cells[at].from),
            [
              ["right", "right"],
              ["right", "right"],
              ["left", "left"],
            ],
          );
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
    await until(async () => {
      const [box, over] = [await cell("C6").boundingBox(), await frame.locator("#edit").boundingBox()];
      assert.ok(Math.abs(box?.y - over?.y) < 4, `The box is at ${over?.y}, and its cell at ${box?.y}`);
    }, "What's being typed goes with its cell");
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

  // What's typed where there are options is the one that it says, or that it begins, and one of several goes after another.
  async function picked() {
    const options = (...all) => ({ type: "dropdown", options: all.map((label) => ({ label })) });
    const on = await open("sheet-picked", {
      "sheet.json": JSON.stringify({
        tabs: [
          {
            id: "bills",
            name: "Bills",
            columns: [
              { id: "one", ...options("Unpaid", "Paid", "Half paid") },
              { id: "some", ...options("Late", "Paid", "Held"), several: true },
              { id: "done", type: "checkbox" },
            ],
          },
        ],
      }),
      "rows.json": JSON.stringify({ bills: [{ cells: { done: true } }, { cells: {} }, { cells: {} }] }),
    });
    const { page, frame, cell, until } = on;
    const { keyboard } = page;
    const typed = frame.locator("#edit");
    const says = (a1, words) =>
      until((now) => {
        const [row, column] = [rowsOf(now).bills[a1.slice(1) - 1], { A: "one", B: "some" }[a1[0]]];
        assert.equal(row.cells[column], words);
        validate(now);
      }, a1);
    for (const [a1, words, comes] of [
      ["A1", "paid", "Paid"],
      ["A2", "un", "Unpaid"],
      ["A3", "ha", "Half paid"],
    ]) {
      await on.type(a1, words);
      await says(a1, comes);
    }
    await cell("B1").click();
    await keyboard.type("late");
    // A screen reader is told that there's a list, and what's marked in it.
    assert.deepEqual(
      [await typed.getAttribute("role"), await typed.getAttribute("aria-expanded")],
      ["combobox", "true"],
    );
    const marked = await typed.getAttribute("aria-activedescendant");
    assert.equal(await frame.locator(`#${marked}`).textContent(), "Late");
    await keyboard.press("Enter");
    assert.equal(await typed.inputValue(), "Late, ");
    await keyboard.type("held");
    await keyboard.press("Enter");
    await keyboard.press("Enter");
    await says("B1", "Late, Held");
    assert.equal(await frame.getByRole("listbox").count(), 0);
    await cell("B2").click();
    await keyboard.type("Late, Paid");
    await keyboard.press("Tab");
    await says("B2", "Late, Paid");
    await on.at("C2");
    // One that's pressed goes, when it's there.
    await cell("B2").dblclick();
    await frame.getByRole("option", { name: "Late" }).click();
    await keyboard.press("Enter");
    await says("B2", "Paid");
    assert.deepEqual(
      [await cell("C1").getByRole("img").getAttribute("aria-label"), await cell("C2").getByRole("img").count()],
      ["Checked", 1],
    );
    // Its column, moved by the keyboard.
    await cell("B3").click();
    await keyboard.press("Control+Space");
    await on.at("B1:B100");
    await keyboard.press("Shift+F10");
    await frame.getByRole("menuitem", { name: "Move right" }).focus();
    await keyboard.press("Enter");
    await until((now) => {
      const ids = shapeOf(now).tabs[0].columns.map(({ id }) => id);
      assert.deepEqual(ids, ["one", "done", "some"]);
    }, "Moved");
    await on.at("C1:C100");
    await same(on, 7);
    await on.done();
  }

  // All that a mouse does, by the keyboard: in the cells, in the menu of what's selected, and out again.
  async function keyed() {
    const on = await open("sheet-keyed", charts);
    const { page, frame, cell, until } = on;
    const { keyboard } = page;
    const press = async (...all) => {
      for (const one of all) await keyboard.press(one);
    };
    const inFrame = () =>
      frame.locator("body").evaluate(() => {
        const e = document.activeElement;
        return e.id || e.getAttribute("aria-label") || e.innerText;
      });
    const pick = async (name) => {
      await press("Shift+F10");
      await frame.getByRole("menuitem", { name, exact: true }).focus();
      await press("Enter");
    };
    await cell("A3").click();
    await press("Tab", "Tab", "Shift+Tab");
    await on.at("B3");
    // Escape gives up what's typed, and then Tab goes on from the cells.
    await keyboard.type("5");
    await press("Escape", "Tab");
    await on.at("C3");
    await press("Escape", "Tab");
    assert.equal(await inFrame(), "Add column");
    await press("Enter");
    await until((now) => assert.equal(shapeOf(now).tabs[0].columns.length, 6), "Add column by Enter");
    assert.equal(await inFrame(), "grid");
    await press("Escape", "Shift+Tab");
    assert.equal(await inFrame(), "Find");
    await press("Tab");

    await cell("A4").click();
    await press("Shift+Space");
    await on.at("A4:F4");
    await pick("Move up");
    await until((now) => {
      assert.deepEqual(
        [3, 4].map((n) => rowsOf(now).budget[n - 1].cells.month),
        ["Feb", "Jan"],
      );
      validate(now);
    }, "A row moved");
    await on.at("A3:F3");
    await same(on, 2);

    // The menu copies, cuts, pastes and fills.
    const box = await page.evaluateHandle(() => document.body.appendChild(document.createElement("textarea")));
    await cell("A3").click();
    await cell("B4").click({ modifiers: ["Shift"] });
    await pick("Copy Ctrl+C".replace("Ctrl+", process.platform === "darwin" ? "⌘" : "Ctrl+"));
    await box.evaluate((el) => el.focus());
    await press("ControlOrMeta+v");
    await until(async () => assert.equal(await box.evaluate((el) => el.value), "Jan\t$4,200\nFeb\t$4,200"), "Copied");
    await cell("A12").click();
    await press("Shift+F10");
    await frame.getByRole("menuitem", { name: "Paste" }).click();
    await until((now) => assert.equal(rowsOf(now).budget[12].cells.month, "Feb"), "Pasted");
    await on.at("A12:B13");
    await press("Shift+F10");
    await frame.getByRole("menuitem", { name: "Cut" }).click();
    await cell("D12").click();
    await press("Shift+F10");
    await frame.getByRole("menuitem", { name: "Paste" }).click();
    await until((now) => {
      const { month, left } = rowsOf(now).budget[12].cells;
      assert.deepEqual([month, left], [undefined, "Feb"]);
    }, "Cut, and pasted");
    await on.type("A14", "1");
    await on.type("A15", "3");
    await cell("A14").click();
    await cell("A17").click({ modifiers: ["Shift"] });
    await pick("Fill down");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual([budget[15].cells.month, budget[16].cells.month], [5, 7]);
    }, "Filled");
    await same(on, 5);
    // A tab that's added is where the keyboard is.
    await frame.getByRole("button", { name: "Add tab" }).focus();
    await press("Enter");
    await keyboard.type("Here");
    await press("Enter");
    await until((now) => assert.equal(shapeOf(now).tabs.length, 3), "A tab");
    await cell("A1").getByText("Here").waitFor();
    await same(on, 2);
    await on.done();
  }

  // Words that are put together from several keys, as in Japanese: the first of them is part of the word too.
  async function composed(locale) {
    const on = await open(`sheet-composed-${locale}`, charts, {}, { locale });
    const { page, frame, cell, until, says } = on;
    const { keyboard } = page;
    const engine = browser.browserType().name();
    const box = frame.locator("#edit");
    const has = () => box.evaluate((el) => el === document.activeElement);
    const seen = () => box.evaluate((el) => !el.hidden && getComputedStyle(el).opacity === "1");
    const at = () => frame.locator("#name").innerText();
    // The box has the keyboard before a key is pressed, and it's out of sight. The grid's keys are what they were.
    await cell("A4").click();
    assert.deepEqual([await has(), await seen()], [locale === "ja-JP", false]);
    await keyboard.press("ArrowRight");
    await keyboard.press("Shift+ArrowDown");
    assert.equal(await at(), "B4:B5");
    await keyboard.press("Delete");
    await until((now) => assert.ok(!("planned" in rowsOf(now).budget[4].cells)), "Cleared");
    await on.undo();
    await cell("B3").click();
    await keyboard.press("Alt+Enter");
    await keyboard.press("Tab");
    assert.deepEqual([await at(), await seen()], ["C3", false]);
    // Out of the cells, and back. Safari's Tab goes to no buttons.
    if (engine !== "webkit") {
      await keyboard.press("Escape");
      await keyboard.press("Tab");
      assert.equal(await has(), false);
      await keyboard.press("Shift+Tab");
    }
    await keyboard.type("12");
    assert.equal(await seen(), true);
    await keyboard.press("ArrowDown");
    assert.equal(await at(), "C4");
    await until((now) => assert.equal(rowsOf(now).budget[2].cells.actual, 12), "Typed");
    // An Enter that ends something else begins nothing.
    await on.menu(frame.getByRole("tab", { name: "Budget" }), "Rename");
    await keyboard.type("Plan");
    await keyboard.press("Enter");
    await until((now) => assert.equal(shapeOf(now).tabs[0].name, "Plan"), "Renamed");
    assert.deepEqual([await at(), await seen(), await box.inputValue()], ["C4", false, ""]);
    if (engine === "chromium") {
      const keys = await page.context().newCDPSession(page);
      const part = async (text, code) => {
        const key = { key: "Process", code, windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 };
        await keys.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
        if (text)
          await keys.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
        await keys.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
      };
      await cell("A4").click();
      // In a browser that says nothing of such a language, it's so from the first word on, in a box that's open.
      if (locale === "en-US") {
        await keyboard.press("F2");
        await keyboard.press("ControlOrMeta+a");
      }
      for (const [text, code] of [
        ["ｋ", "KeyK"],
        ["か", "KeyA"],
        ["かｎ", "KeyN"],
        ["かん", "KeyN"],
        ["漢", "Space"],
      ])
        await part(text, code);
      assert.deepEqual([await box.inputValue(), await seen()], ["漢", true]);
      assert.equal(await frame.locator("#type").inputValue(), "漢");
      // The Enter that ends the word isn't the cell's.
      await part("", "Enter");
      await keys.send("Input.insertText", { text: "漢" });
      assert.equal(await at(), "A4");
      await keyboard.press("Enter");
      assert.deepEqual([await at(), await has(), await seen()], ["A5", true, false]);
      await until((now) => assert.equal(rowsOf(now).budget[3].cells.month, "漢"), "Put together");
      // Gone on elsewhere in the middle of one, it's in its own cell.
      await part("か", "KeyK");
      await cell("A7").click();
      await until((now) => assert.equal(rowsOf(now).budget[4].cells.month, "か"), "Half of one");
      assert.deepEqual([await at(), await seen()], ["A7", false]);
      await says("A7", "May");
      await on.undo(2);
    }
    await same(on, 2);
    await on.done();
  }

  // However typing ends, what was typed isn't lost.
  async function ended() {
    const on = await open("sheet-ended", charts);
    const { page, frame, cell, letter, until } = on;
    const { keyboard } = page;
    const budget = (now) => rowsOf(now).budget;
    const type = async (a1, words) => {
      await cell(a1).click();
      await keyboard.type(words);
    };
    // A button that's pressed does what it does, once what's typed is in its cell.
    await type("A12", "Tab");
    await frame.getByRole("tab", { name: "Busy hours" }).click();
    await until((now) => assert.equal(budget(now)[11].cells.month, "Tab"), "Another tab pressed");
    await cell("A3").getByText("Monday").waitFor();
    await frame.getByRole("tab", { name: "Budget" }).click();
    await type("A13", "Column");
    await frame.getByRole("button", { name: "Add column" }).click();
    await until((now) => {
      assert.equal(budget(now)[12].cells.month, "Column");
      assert.equal(shapeOf(now).tabs[0].columns.length, 6);
    }, "Add column pressed");
    await type("A14", "Menu");
    await letter("B").hover();
    await letter("B").getByRole("button").click();
    await frame.getByRole("menuitem", { name: "Sort A → Z" }).waitFor();
    await keyboard.press("Escape");
    await until((now) => assert.equal(budget(now)[13].cells.month, "Menu"), "A column's menu opened");
    await type("A15", "Found");
    await keyboard.press("ControlOrMeta+f");
    await frame.getByPlaceholder("Find").pressSequentially("jan");
    await on.at("A3");
    await keyboard.press("Escape");
    await until((now) => assert.equal(budget(now)[14].cells.month, "Found"), "Find opened");
    await same(on, 5);

    // Its row is deleted by somebody else.
    await type("E5", "Kept?");
    await page.evaluate(() => {
      const { files } = window.app;
      const [sheet, rows] = ["sheet.json", "rows.json"].map((path) => JSON.parse(files[path]));
      rows.budget.splice(4, 1);
      const up = (text) => text.replaceAll(/([A-E])([5-9])\b/g, (_, letter, n) => letter + (n - 1));
      for (const row of rows.budget.slice(4))
        for (const cell of Object.values(row.cells)) if (cell.formula) cell.formula = up(cell.formula);
      const [tab] = sheet.tabs;
      for (const one of tab.conditionalFormats) one.range = up(one.range);
      for (const one of [...tab.charts[0].series, tab.charts[0]])
        for (const key of ["values", "x"]) if (one[key]) one[key] = up(one[key]);
      window.app.set({ ...files, "sheet.json": JSON.stringify(sheet), "rows.json": JSON.stringify(rows) });
    });
    const said = frame.locator("#say");
    await said.getByText("The cell you were typing in was deleted.").waitFor();
    await said.getByRole("button", { name: "Copy it" }).click();
    await cell("E6").click();
    await keyboard.press("ControlOrMeta+v");
    await until((now) => {
      assert.equal(budget(now)[5].cells.books, "Kept?");
      validate(now);
    }, "Copied, and pasted elsewhere");

    // The app goes on to something else while it's typed.
    await type("A12", "Last");
    await page.evaluate(() => window.hide());
    await until(async () => {
      const last = await page.evaluate(() => window.app.handed);
      assert.equal(budget(last)[11].cells.month, "Last");
    }, "Taken off the page");
    await on.done();
  }

  const hostedRows = () => {
    const rows = { "sheet/shape": shapeOf(charts) };
    for (const [tab, list] of Object.entries(rowsOf(charts)))
      list.forEach((row, i) => (rows[`${tab}/r${i + 1}`] = { at: `a${i}`, ...row }));
    return rows;
  };
  // An app that keeps the rows itself: each change is one of the rows it's in, and the shape is a row too.
  async function hosted() {
    const [files, rows] = [{ "sheet.json": charts["sheet.json"] }, hostedRows()];
    const on = await open("sheet-hosted", files, { rows }, { patient: true });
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

  // The README's: its rows are in a database, and a change goes in when it's made of the newest ones. Once with the shape in
  // a row, and once with it in its file.
  async function saved(shape) {
    const { "sheet/shape": its, ...rest } = hostedRows();
    const files = { "sheet.json": charts["sheet.json"] };
    const rows = shape === "row" ? { "sheet/shape": its, ...rest } : rest;
    const on = await open(`sheet-saved-${shape}`, files, { rows, server: true }, { patient: true });
    const { page, until, type, says } = on;
    const kept = (check, what) =>
      until(async (files) => {
        const rows = await page.evaluate(() => window.app.rows);
        check(rows, shape === "row" ? rows["sheet/shape"] : shapeOf(files));
      }, what);
    // Somebody else puts a row in, as their editor has it: what's under it goes down by one.
    const others = (name, at, first) =>
      page.evaluate(
        ([name, at, first]) => {
          const down = (all, column, n) => (n >= first ? `${column}${+n + 1}` : all);
          const text = (value) => JSON.stringify(value);
          const { files, rows } = window.app;
          const [{ "sheet/shape": shape, ...rest }, own] = [rows, "sheet/shape" in rows];
          const theirs = JSON.parse(text(rest), (key, value) =>
            key === "formula" ? value.replace(/([A-Z]+)(\d+)/g, down) : value,
          );
          theirs[`budget/${name}`] = { at, cells: { month: name, planned: 100, actual: 50 } };
          const now = JSON.parse(own ? text(shape) : files["sheet.json"], (key, value) =>
            /^(x|y|range|merged)$/.test(key) ? JSON.parse(text(value).replace(/([A-Z]+)(\d+)/g, down)) : value,
          );
          if (own) window.app.set(files, { ...theirs, "sheet/shape": now });
          else window.app.set({ "sheet.json": text(now) }, theirs);
        },
        [name, at, first],
      );
    await others("Bonus", "a2V", 4);
    // Typed in what's on the page still, where that row isn't yet.
    await type("C5", "4100");
    await kept((now, { tabs: [{ charts, conditionalFormats }] }) => {
      assert.equal(now["budget/Bonus"].cells.actual, 50);
      assert.equal(now["budget/r5"].cells.actual, 4100);
      assert.deepEqual(now["budget/r5"].cells.left, { formula: "=B6-C6", value: 500 });
      assert.deepEqual(now["budget/r9"].cells.actual, { formula: "=SUM(C3:C9)", value: 25_730 });
      assert.deepEqual([charts[0].x, conditionalFormats[0].range], ["A3:A9", "C3:C9"]);
    }, "Both");
    await says("A4", "Bonus");
    // Refused once, it goes again with theirs in it, and what the two come to maybe after that.
    const { saves, refused } = await page.evaluate(() => window.app);
    assert.ok(refused === 1 && saves <= 2, `${saves} saves, ${refused} refused`);

    // One that it's shown as it comes.
    await others("Gift", "a4V", 7);
    await page.evaluate(() => window.app.see());
    await says("A7", "Gift");
    await type("C8", "4200");
    await kept((now) => {
      assert.equal(now["budget/r6"].cells.actual, 4200);
      assert.equal(now["budget/r6"].cells.left.formula, "=B8-C8");
      assert.equal(now["budget/r9"].cells.actual.formula, "=SUM(C3:C10)");
    }, "In the row that it was typed in");
    // And one as the page is closed.
    await on.cell("C4").click();
    await page.keyboard.type("60");
    await page.keyboard.press("Enter");
    await others("Last", "a5V", 9);
    await page.evaluate(() => window.hide());
    await kept((now) => {
      assert.equal(now["budget/Bonus"].cells.actual, 60);
      assert.equal(now["budget/Last"].cells.actual, 50);
      assert.equal(now["budget/r9"].cells.actual.formula, "=SUM(C3:C11)");
    }, "As it's closed");
    await on.done();
  }

  // An app whose own policy lets nothing run but its script and the engine; one where the engine isn't there, or is another
  // version's; and one that has none, until it does.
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

    const kept = (on, value) =>
      on.until((now) => {
        const { actual, left } = rowsOf(now).budget[3].cells;
        assert.deepEqual([actual, left], [4000, { formula: "=B4-C4", value }]);
        validate(now);
      }, "With the values that there are");
    const other = Buffer.from("\0asm\x01\0\0\0");
    for (const [name, page, why] of [
      ["sheet-lost", { without: "/engine.wasm" }, /404/],
      ["sheet-other", { other }, /isn't of the version that @open-relics\/react has/],
    ]) {
      const lost = await open(name, charts, {}, { ...page, allowed: /404|engineUrl/ });
      await lost.type("C4", "4000");
      await lost.frame.getByText("What calculates formulas couldn't be loaded").waitFor();
      const said = lost.said.join("\n");
      assert.match(said, /engineUrl, \/engine\.wasm, isn't that of @open-relics\/formulas/);
      // Firefox has the error itself in its console, and tells Playwright no more than that it's one.
      if (browser.browserType().name() !== "firefox") assert.match(said, why);
      await kept(lost, -310);
      await lost.done();
    }

    const none = await open("sheet-alone", charts, { engineUrl: undefined });
    await none.frame.getByText("Formulas can't be calculated here, so they keep the values they have.").waitFor();
    await none.type("C4", "4000");
    await kept(none, -310);
    await none.type("B12", "=1+1");
    await none.frame.getByText("Formulas can't be calculated here, so there can't be new ones.").waitFor();
    await none.page.keyboard.press("Escape");
    await none.page.evaluate(() => window.app.setEngine("/engine.wasm"));
    await kept(none, 200);
    await none.frame.getByText("Formulas can't be calculated here, so they").waitFor({ state: "hidden" });
    await none.done();
  }

  async function phone() {
    const on = await open("sheet-phone", charts, { theme: "dark" }, { width: 390, height: 800, hasTouch: true });
    const { page, frame, cell, until } = on;
    // Only Chrome's tools have a finger that moves.
    const touch = browser.browserType().name() === "chromium" && (await page.context().newCDPSession(page));
    const finger = (type, ...touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
    const over = await frame.locator("html").evaluate((el) => [el.scrollWidth, innerWidth]);
    assert.ok(over[0] <= over[1], `Wider than the phone: ${over}`);
    // Tapped twice, it's typed in.
    await cell("B4").tap();
    await on.at("B4");
    assert.equal(await frame.locator("#edit").isVisible(), false);
    await cell("B4").tap();
    assert.equal(await frame.locator("#edit").evaluate((el) => el.inputMode), "decimal");
    await frame.locator("#edit").fill("4300");
    await page.keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[3].cells.planned, 4300), "Typed on a phone");
    // A tap on another cell keeps what's typed, and goes there. A long text moves nothing under the finger.
    const { y } = await cell("A8").boundingBox();
    await cell("A5").tap();
    await cell("A5").tap();
    await frame.locator("#edit").fill("March, and the papers of the last two years that Ana asked for");
    await cell("A8").tap();
    await on.at("A8");
    await until((now) => assert.match(rowsOf(now).budget[4].cells.month, /^March, and/), "Typed, and a tap elsewhere");
    await cell("A5").tap();
    await on.at("A5");
    assert.equal((await cell("A8").boundingBox()).y, y);
    // An iPhone's pad for numbers has no minus, nor what a formula is written with: those have the whole keyboard.
    for (const text of ["-20", "50%", "=B4"]) {
      for (const types of [true, false]) {
        // Not right after the last tap there, which would make it a double one.
        await cell("A8").tap();
        await cell("C12").tap();
        await cell("C12").tap();
        if (types) await frame.locator("#edit").fill(text);
        else assert.equal(await frame.locator("#edit").evaluate((el) => el.inputMode), "", text);
        await page.keyboard.press(types ? "Enter" : "Escape");
      }
    }
    await on.undo(3);
    await until((now) => assert.equal(rowsOf(now).budget.length, 9), "Undone");
    // A formula names the cells that are tapped, and none for a finger that scrolls.
    await cell("B12").tap();
    await cell("B12").tap();
    await page.keyboard.type("=");
    await cell("B4").tap();
    assert.equal(await frame.locator("#edit").inputValue(), "=B4");
    await page.keyboard.type("+");
    if (touch) {
      const { x, y } = await cell("B9").boundingBox();
      await finger("touchStart", { x: x + 20, y });
      for (const by of [20, 60]) await finger("touchMove", { x: x + 20, y: y - by });
      // It rests before it's lifted, or the sheet would go on scrolling for a while.
      await page.waitForTimeout(100);
      await finger("touchEnd");
      assert.equal(await frame.locator("#edit").inputValue(), "=B4+");
      await frame.locator("#grid").evaluate((el) => el.scrollTo(0, 0));
    }
    await cell("B5").tap();
    await page.keyboard.press("Enter");
    await until(
      (now) => assert.deepEqual(rowsOf(now).budget[11].cells.planned, { formula: "=B4+B5", value: 8900 }),
      "A formula by finger",
    );
    await page.keyboard.press("ControlOrMeta+z");
    await until((now) => assert.equal(rowsOf(now).budget.length, 9), "Undone");
    // An app that makes room for the keyboard leaves the editor less: the cell that's typed in stays in view.
    await cell("C13").tap();
    await cell("C13").tap();
    await page.keyboard.type("Words");
    const { width, height } = page.viewportSize();
    const seen = async (what) => {
      const { y, height } = await frame.locator(what).boundingBox();
      const { y: top, height: high } = await frame.locator("#grid").boundingBox();
      assert.ok(y > top && y + height <= top + high, `${what} at ${y}, ${height} high, in ${top} to ${top + high}`);
    };
    await page.setViewportSize({ width, height: height / 2 });
    await until(() => seen("#edit:not(.is-off)"), "Typed in, in less room");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width, height });
    await cell("B12").tap();
    await page.setViewportSize({ width, height: height / 2 });
    await until(() => seen("#at"), "Where you're at, in less room");
    await page.setViewportSize({ width, height });
    // A row's number tapped twice has its menu.
    await on.number(4).tap();
    await on.number(4).tap();
    await frame.getByRole("menuitem", { name: "Insert row below" }).tap();
    await until((now) => assert.equal(rowsOf(now).budget.length, 10), "A row");

    // What's selected has its menu in the bar, and a corner to drag: anywhere else, a finger scrolls.
    const menu = async (name) => {
      await frame.getByRole("button", { name: "Menu" }).tap();
      await frame.getByRole("menuitem", { name }).tap();
    };
    const add = await frame.getByRole("button", { name: "Add tab" }).boundingBox();
    await cell("A3").tap();
    if (touch) {
      const [from, to] = [await frame.locator("#over > .corner").boundingBox(), await cell("B4").boundingBox()];
      const at = (box, n = 0.5) => ({ x: Math.round(box.x + box.width * n), y: Math.round(box.y + box.height * n) });
      await finger("touchStart", at(from));
      await finger("touchMove", at(to, 0.4));
      await finger("touchMove", at(to));
      // It rests here too: lifted as it moves it's a flick, and Chrome may make no click of the tap that comes after one.
      await page.waitForTimeout(100);
      await finger("touchEnd");
      await on.at("A3:B4");
      assert.equal(rowsOf(await on.now()).budget[3].cells.month, "Feb");
      // What it says of them lies over nothing that's pressed.
      await frame.getByText("Sum").waitFor();
      assert.deepEqual(await frame.getByRole("button", { name: "Add tab" }).boundingBox(), add);
      await menu("Copy");
      await cell("A12").tap();
      await menu("Paste");
      await until((now) => {
        const { month, planned } = rowsOf(now).budget[12].cells;
        assert.deepEqual([month, planned], ["Feb", 4300]);
      }, "Copied, and pasted");
      await on.at("A12:B13");
      await menu("Clear");
      await until((now) => assert.deepEqual(rowsOf(now).budget[12].cells, {}), "Cleared");
    }
    await on.number(4).tap();
    await menu("Move up");
    await until((now) => assert.equal(rowsOf(now).budget[2].cells.month, "Feb"), "Moved");
    await on.done();
  }

  await Promise.all([typed(), moved(), menus(), tabs(), alike(), picked()]);
  await Promise.all([together(), hosted(), saved("row"), saved("file")]);
  await Promise.all([around(), phone(), plain(), composed("ja-JP"), composed("en-US")]);
  await Promise.all([found(), read(), again(), scrolled(), bar()]);
  // One at a time: they have one clipboard.
  await merged();
  await copied();
  await cut();
  await keyed();
  await ended();
  console.log("A sheet edited by hand, with its formulas, charts, colors and merged cells, passed");
}
