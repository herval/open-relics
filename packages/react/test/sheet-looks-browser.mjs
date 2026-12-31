// What a sheet's buttons make, used by hand in Chrome: colors, merged cells and charts, by the mouse, by the keyboard and by
// finger. The files are right after each, and what's done in one go is undone in one.
import assert from "node:assert/strict";
import { drag, lines, rowsOf } from "./editor-app.mjs";
import { validate } from "./packages.mjs";
import { charts, drawn, same, shapeOf, sheetApp } from "./sheet-app.mjs";

const ROW = 36;

export async function sheetLooksTest(browser) {
  const app = await sheetApp(browser);
  async function open(name, files, ...how) {
    const on = await app(name, files, ...how);
    const { page, frame, cell } = on;
    const button = (name) => frame.getByRole("button", { name, exact: true });
    const panel = frame.getByRole("dialog", { name: "Chart", exact: true });
    const pop = frame.locator(".pop");
    return {
      ...on,
      button,
      panel,
      pop,
      picked: frame.locator(".chart.is-picked"),
      // Some cells, by the first and the last of them.
      async some(a1, b2) {
        await cell(a1).click();
        await cell(b2).click({ modifiers: ["Shift"] });
        await on.at(`${a1}:${b2}`);
      },
      async dyed(what, hue) {
        await button(what).click();
        await pop.getByRole("button", { name: hue, exact: true }).click();
      },
      // A chart's own buttons, and a series of it in the panel.
      tool: (name) => frame.getByRole("toolbar", { name: "Chart" }).getByRole("button", { name, exact: true }),
      field: (name) => panel.getByRole("textbox", { name, exact: true }),
      series: (name) => panel.getByRole("group", { name, exact: true }),
      said: (words) => frame.locator("#say").getByText(words).waitFor(),
      // What has the keyboard in the frame.
      inFrame: () =>
        frame.locator("html").evaluate(() => {
          const e = document.activeElement;
          return e.id || e.getAttribute("aria-label") || e.className;
        }),
      css: (a1, what) => cell(a1).evaluate((el, what) => getComputedStyle(el)[what], what),
      // The same, as the reader has it.
      async read() {
        const seen = await frame.locator("body").evaluate(drawn, "editor");
        const ink = await frame.locator("body").evaluate((el) => getComputedStyle(el).color);
        await page.addStyleTag({ content: `#app { --or-text: ${ink} }` });
        await page.evaluate(() => window.app.read(true));
        await page.locator(".or-sheet-scroll").waitFor();
        await page.waitForTimeout(200);
        assert.deepEqual(seen, await page.locator("body").evaluate(drawn, "reader"), name);
      },
    };
  }
  const chartsOf = (now, tab = 0) => shapeOf(now).tabs[tab].charts ?? [];

  async function colored() {
    const on = await open("sheet-colored", charts);
    const { page, frame, cell, until, letter, number, button, pop, some, dyed } = on;
    const { keyboard } = page;
    await cell("B5").click();
    await dyed("Cell color", "Green");
    await until((now) => {
      assert.deepEqual(rowsOf(now).budget[4].styles, { planned: { fill: "green" } });
      assert.equal(lines(on.was["rows.json"], now["rows.json"]).out.length, 1);
      assert.equal(now["sheet.json"], on.was["sheet.json"]);
      validate(now);
    }, "One cell");
    // The keyboard is where it was, and the cell says what color it has.
    assert.equal(await on.inFrame(), "grid");
    await button("Cell color").click();
    assert.equal(await pop.locator('[aria-pressed="true"]').getAttribute("aria-label"), "Green");
    await keyboard.press("Escape");
    await some("B3", "C4");
    await dyed("Text color", "Purple");
    await until((now) => {
      const { budget } = rowsOf(now);
      for (const row of budget.slice(2, 4))
        assert.deepEqual(row.styles, { planned: { color: "purple" }, actual: { color: "purple" } });
      validate(now);
    }, "Some cells");
    await on.undo(2);

    // All of a column, and all of a row, are one color each: not one for every cell.
    await letter("B").click();
    await dyed("Cell color", "Teal");
    await until((now) => {
      assert.deepEqual(shapeOf(now).tabs[0].columns[1].style, { fill: "teal" });
      // A column's color isn't its header's, nor that of a row which has one: those cells have their own.
      const { budget } = rowsOf(now);
      const own = budget.flatMap(({ styles }, i) => (styles?.planned ? [[i, styles.planned]] : []));
      assert.deepEqual(own, [
        [1, { fill: "teal" }],
        [8, { fill: "teal" }],
      ]);
      validate(now);
    }, "A column");
    await number(4).click();
    await dyed("Text color", "Blue");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual([budget[3].style, budget[3].styles], [{ color: "blue" }, undefined]);
      validate(now);
    }, "A row");
    // One of its cells has none any more, and the others keep theirs.
    const teal = await on.css("B5", "backgroundColor");
    await cell("B6").click();
    await dyed("Cell color", "No color");
    await until(async (now) => {
      validate(now);
      assert.equal(await on.css("B5", "backgroundColor"), teal);
      assert.notEqual(await on.css("B6", "backgroundColor"), teal);
      assert.equal(await on.css("B7", "backgroundColor"), teal);
    }, "None");
    await same(on, 3);

    // A color of one's own, and what isn't one.
    await cell("D12").click();
    await button("Cell color").click();
    const other = pop.getByRole("textbox", { name: "Other" });
    await other.fill("salmon");
    await keyboard.press("Enter");
    assert.equal(await other.getAttribute("aria-invalid"), "true");
    await other.fill("#FaC");
    await keyboard.press("Enter");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.equal(budget.length, 12);
      assert.deepEqual(budget[11].styles, { left: { fill: "#ffaacc" } });
      validate(now);
    }, "Another color, past the last row");
    await keyboard.type("5");
    await keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[11].cells.left, 5), "The keyboard is in the cells");

    // By the keyboard alone: from the menu, and by the arrows in it.
    await keyboard.press("ArrowUp");
    await keyboard.press("Shift+F10");
    await frame.getByRole("menuitem", { name: "Text color" }).focus();
    for (const key of ["Enter", "ArrowDown", "ArrowRight", "Enter"]) await keyboard.press(key);
    await until((now) => {
      assert.deepEqual(rowsOf(now).budget[11].styles, { left: { fill: "#ffaacc", color: "red" } });
      validate(now);
    }, "By the keyboard");
    await on.at("D12");
    // Where a conditional format has a say, it says so.
    const red = await on.css("C4", "backgroundColor");
    await cell("C4").click();
    await dyed("Cell color", "Strong green");
    await on.said("A conditional format still colors some of these cells.");
    await until((now) => assert.match(rowsOf(now).budget[3].styles.actual.fill, /^#[0-9a-f]{6}$/), "Under it");
    assert.equal(await on.css("C4", "backgroundColor"), red);

    // Of rows that are filtered out, none is changed.
    await on.menu(letter("E"), "Filter");
    await pop.getByRole("checkbox", { name: "Closed" }).uncheck();
    await keyboard.press("Escape");
    await until(async () => assert.equal(await cell("A3").count(), 0), "Filtered");
    await letter("D").click();
    await dyed("Cell color", "Orange");
    await until((now) => {
      const { budget } = rowsOf(now);
      const dyed = budget.map((row) => row.styles?.left?.fill === "orange");
      assert.deepEqual(dyed.slice(2, 9), [false, false, false, false, false, true, true]);
      validate(now);
    }, "Those that are shown");
    await same(on, 5);
    await on.done();
  }

  async function joined() {
    const on = await open("sheet-joined", charts);
    const { page, cell, until, button, some, menu } = on;
    const merge = button("Merge cells");
    await cell("A11").click();
    assert.equal(await merge.isDisabled(), true, "There's one cell");
    await some("A11", "C12");
    await merge.click();
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.equal(budget.length, 12);
      assert.deepEqual(budget[10].merged, { month: { columns: 3, rows: 2 } });
      validate(now);
    }, "Merged");
    assert.equal(await merge.getAttribute("aria-pressed"), "true");
    const [one, wide] = [await cell("A10").boundingBox(), await cell("A11").boundingBox()];
    assert.ok(wide.width > 2.5 * one.width && wide.height > 1.8 * one.height, "It's as large as they were");
    await page.keyboard.type("Notes");
    await page.keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[10].cells.month, "Notes"), "Typed in it");
    await cell("A11").click();
    await merge.click();
    await until((now) => {
      assert.equal(rowsOf(now).budget[10].merged, undefined);
      assert.equal(rowsOf(now).budget[10].cells.month, "Notes");
      validate(now);
    }, "Split");
    assert.equal(await merge.getAttribute("aria-pressed"), "false");

    // What the others held is gone, which it says, and what brings it back.
    await some("A3", "B3");
    await menu(cell("B3"), "Merge cells");
    await on.said("The merged cell keeps “Jan”, and another one was cleared.");
    await until((now) => {
      const { budget } = rowsOf(now);
      assert.deepEqual([budget[2].cells.planned, budget[2].merged], [undefined, { month: { columns: 2 } }]);
      assert.deepEqual(budget[2].cells.left, { formula: "=B3-C3", value: -3980 });
      validate(now);
    }, "Merged by the menu");
    await on.frame.locator("#say").getByRole("button", { name: "Undo" }).click();
    await until((now) => assert.equal(rowsOf(now).budget[2].cells.planned, 4200), "Brought back");
    // Those that are one already, across the top, come apart by the menu.
    await menu(cell("A1"), "Split cells");
    await until((now) => {
      assert.equal(rowsOf(now).budget[0].merged, undefined);
      validate(now);
    }, "Split by the menu");
    await same(on, 4);
    await on.done();
  }

  // A chart is made of what's selected, put elsewhere, made larger and smaller, and taken out.
  async function charted() {
    const on = await open("sheet-charted", charts, {}, { width: 1600, height: 1200 });
    const { page, frame, cell, until, button, some, picked, tool } = on;
    const { keyboard } = page;
    const last = (now) => chartsOf(now).at(-1);
    await some("A2", "B8");
    await button("Insert chart").click();
    const made = await until((now) => {
      const [first, one, ...others] = chartsOf(now);
      assert.deepEqual([first, others], [chartsOf(on.was)[0], []]);
      const { id, at, ...rest } = one;
      assert.deepEqual(rest, { kind: "bar", title: "Planned", x: "A3:A8", series: [{ values: "B3:B8" }] });
      validate(now);
      return one;
    }, "Made");
    assert.equal(await picked.getAttribute("aria-label"), "Chart, Planned");
    assert.equal(await on.inFrame(), "Chart, Planned");
    await on.at("A2:B8");

    // Dragged by the mouse: down, and over cells that hold something, which it doesn't cover.
    const frameOf = frame.locator(".pick");
    const [left, , row] = /^([A-Z]+)((\d+)):/.exec(made.at).slice(1);
    await drag(page, frameOf, [0, 3 * ROW]);
    await until((now) => {
      assert.match(last(now).at, new RegExp(`^${left}${Number(row) + 3}:`));
      validate(now);
    }, "Moved");
    const below = await on.now();
    const [from, to] = [await frameOf.boundingBox(), await cell("A2").boundingBox()];
    await drag(page, frameOf, [to.x - from.x, to.y - from.y]);
    await until((now) => {
      assert.notEqual(last(now).at, last(below).at);
      validate(now);
    }, "Over the table");
    await on.undo();
    await until((now) => assert.deepEqual(now, below), "Put back");
    // By its corner, and one of its sides.
    const box = await frameOf.boundingBox();
    await drag(page, frame.locator('.handle[data-side="se"]'), [130, 2 * ROW]);
    await until(async (now) => {
      const { width, height } = await frameOf.boundingBox();
      assert.ok(width > box.width + 60, `${width} is wider than ${box.width}`);
      assert.equal(Math.round(height - box.height), 2 * ROW);
      validate(now);
    }, "Larger");
    await drag(page, frame.locator('.handle[data-side="n"]'), [0, 4 * ROW]);
    await until(async (now) => {
      assert.equal(Math.round((await frameOf.boundingBox()).height - box.height), -2 * ROW);
      validate(now);
    }, "Smaller, from its top");
    // Escape gives up what's dragged.
    const kept = await on.now();
    await frameOf.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 200, box.y + 300, { steps: 4 });
    await keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(200);
    assert.deepEqual(await on.now(), kept, "Given up");
    assert.equal(await picked.count(), 1);

    // Held at the edge of the sheet, it goes on that way.
    const sheet = await frame.locator("#grid").boundingBox();
    await frameOf.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 200, sheet.y + sheet.height - 8, { steps: 5 });
    const down = () => frame.locator("#grid").evaluate((el) => el.scrollTop);
    await until(async () => assert.ok((await down()) > 20 * ROW, `${await down()}`), "It scrolls along");
    await page.mouse.up();
    await until((now) => {
      const top = Number(/^[A-Z]+(\d+):/.exec(last(now).at)[1]);
      assert.ok(top > 30, last(now).at);
      validate(now);
    }, "Further down");
    await on.undo();
    await until((now) => assert.deepEqual(now, kept), "And back");

    // Its kinds, by its buttons.
    await tool("Line").click();
    await until((now) => assert.equal(last(now).kind, "line"), "A line");
    assert.equal(await tool("Line").getAttribute("aria-pressed"), "true");
    // One with words for labels has no numbers for the bottom.
    await tool("Scatter").click();
    await on.said("There are no numbers in A3:A8.");
    assert.equal(last(await on.now()).kind, "line");
    await tool("Stacked").click();
    await until((now) => {
      assert.equal(last(now).kind, "stacked");
      validate(now);
    }, "Stacked");
    await tool("Delete chart").click();
    await until((now) => assert.equal(chartsOf(now).length, 1), "Taken out");
    assert.equal(await on.inFrame(), "grid");
    // Undone, it's there again, and picked.
    await on.undo();
    await until(async (now) => {
      assert.equal(chartsOf(now).length, 2);
      assert.equal(await picked.getAttribute("aria-label"), "Chart, Planned");
    }, "Brought back");
    await keyboard.press("Escape");
    assert.equal(await picked.count(), 0);
    assert.equal(await on.inFrame(), "grid");

    // What's typed in a cell is kept when a chart is pressed. The buttons for cells are for the cells all the same.
    await cell("B12").click();
    await keyboard.type("120");
    await frame.locator(".chart").first().click();
    await until((now) => assert.equal(rowsOf(now).budget[11].cells.planned, 120), "Typed, and a chart pressed");
    assert.equal(await picked.getAttribute("aria-label"), "Chart, February and April went over");
    await on.dyed("Cell color", "Green");
    await until((now) => {
      assert.deepEqual(rowsOf(now).budget[11].styles, { planned: { fill: "green" } });
      validate(now);
    }, "A cell's color");
    assert.equal(await picked.count(), 0);
    // The reader has all of it the same way.
    await on.read();
    await on.done();
  }

  // All of that by the keyboard, and what a chart shows, by typing alone.
  async function keyed() {
    const on = await open("sheet-chart-keys", charts, {}, { width: 1500 });
    const { page, frame, until, picked, cell, field } = on;
    const { keyboard } = page;
    const press = async (...keys) => {
      for (const key of keys) await keyboard.press(key);
    };
    const first = (now) => chartsOf(now)[0];
    await cell("B5").click();
    await press("Escape", "Tab");
    // Safari's Tab goes past buttons.
    if ((await on.inFrame()) === "Add column") await press("Tab");
    assert.equal(await picked.getAttribute("aria-label"), "Chart, February and April went over");
    await press("ArrowDown", "ArrowDown", "ArrowRight");
    await until((now) => {
      assert.match(first(now).at, /^G3:/);
      validate(now);
    }, "Moved by the arrows");
    // One after another they're one step, as moving it by hand is.
    await on.undo();
    await until((now) => assert.deepEqual(now, on.was), "In one step");
    await press("Shift+ArrowDown", "Shift+ArrowDown", "Shift+ArrowRight");
    await until((now) => assert.equal(first(now).at, "F1:J11"), "Larger");
    await press("Shift+ArrowUp");
    await until((now) => assert.equal(first(now).at, "F1:J10"), "Smaller");
    await on.undo();
    await until((now) => assert.deepEqual(now, on.was), "In one step too");

    await press("Enter");
    assert.equal(await on.inFrame(), "Title");
    await keyboard.type("Over in spring");
    await until((now) => {
      assert.equal(first(now).title, "Over in spring");
      validate(now);
    }, "Its title");
    await picked.getByText("Over in spring").waitFor();
    await on.undo();
    await until((now) => assert.deepEqual(now, on.was), "All of it typed in one step");
    await until(
      async () => assert.equal(await field("Title").inputValue(), "February and April went over"),
      "In the field",
    );
    assert.equal(await on.inFrame(), "Title", "And it's typed on in");
    // With no title at all.
    await field("Title").fill("");
    await until((now) => {
      assert.equal("title" in first(now), false);
      validate(now);
    }, "None");
    await on.undo();
    await press("Escape");
    assert.equal(await on.panel.isVisible(), false);
    assert.equal(await on.inFrame(), "Chart, February and April went over");
    // Its menu, and out of the sheet.
    await press("Shift+F10");
    await frame
      .getByRole("menuitem", { name: "Line" })
      .or(frame.getByRole("menuitemradio", { name: "Line" }))
      .focus();
    await press("Enter");
    await until((now) => assert.equal(first(now).kind, "line"), "By its menu");
    await press("Delete");
    await until((now) => {
      assert.deepEqual(chartsOf(now), []);
      validate(now);
    }, "Taken out");
    assert.equal(await on.inFrame(), "grid");
    await same(on, 2);
    await on.done();
  }

  // What a chart shows, beside it: its series by their names, colors and cells, which are typed or picked in the sheet.
  async function detailed() {
    const on = await open("sheet-chart-panel", charts, {}, { width: 1500, height: 900 });
    const { page, frame, cell, letter, until, panel, field, series, pop } = on;
    const { keyboard } = page;
    const first = (now) => chartsOf(now)[0];
    const note = panel.locator("#chart-note");
    await frame.locator(".chart").dblclick();
    assert.equal(await on.inFrame(), "Title");
    assert.deepEqual(
      [
        await field("Labels").inputValue(),
        await series("Planned").getByRole("textbox", { name: "Cells" }).inputValue(),
      ],
      ["A3:A8", "B3:B8"],
    );

    // A name of its own, and what its header says without one.
    const actual = panel.locator(".one").nth(1);
    const [name, cells] = ["Name", "Cells"].map((label) => actual.getByRole("textbox", { name: label }));
    assert.equal(await name.getAttribute("placeholder"), "Actual");
    await name.fill("Spent");
    await until((now) => {
      assert.deepEqual(first(now).series[1], { name: "Spent", values: "C3:C8", color: "blue" });
      validate(now);
    }, "Named");
    await frame.locator(".chart .or-legend").getByText("Spent").waitFor();
    await name.fill("");
    await until((now) => assert.deepEqual(now, on.was), "By its header again");
    await actual.getByRole("button", { name: "Color" }).click();
    await pop.getByRole("button", { name: "Orange", exact: true }).click();
    await until((now) => {
      assert.equal(first(now).series[1].color, "orange");
      validate(now);
    }, "Colored");
    assert.equal(await on.inFrame(), "Color", "The keyboard is where it was");

    // Its cells: typed, dragged over, or a column by its letter.
    await cells.fill("d3:d8");
    await keyboard.press("Enter");
    await until((now) => {
      assert.equal(first(now).series[1].values, "D3:D8");
      validate(now);
    }, "Typed");
    assert.equal(await cells.inputValue(), "D3:D8");
    await cells.click();
    await cell("C3").hover();
    await page.mouse.down();
    await cell("C6").hover();
    assert.equal(await cells.inputValue(), "C3:C6");
    assert.equal(first(await on.now()).series[1].values, "D3:D8", "Not before it's let go of");
    await cell("C8").hover();
    await page.mouse.up();
    await until((now) => {
      assert.equal(first(now).series[1].values, "C3:C8");
      validate(now);
    }, "Dragged over");
    // With the header over them it's the same cells, called what that says.
    await cells.click();
    await cell("D2").hover();
    await page.mouse.down();
    await cell("D8").hover();
    await page.mouse.up();
    await until((now) => {
      assert.deepEqual(first(now).series[1], { values: "D3:D8", color: "orange" });
      validate(now);
    }, "Dragged over with its header");
    assert.equal(await cells.inputValue(), "D3:D8");
    await cells.fill("C2:C8");
    await keyboard.press("Enter");
    await until((now) => assert.equal(first(now).series[1].values, "C3:C8"), "Typed with its header");
    assert.equal(await cells.inputValue(), "C3:C8");
    await on.at("A1");
    await letter("D").click();
    await until((now) => assert.equal(first(now).series[1].values, "D3:D8"), "A column by its letter");
    // Fewer rows of one are fewer of all, with their labels.
    await cells.fill("D3:D6");
    await keyboard.press("Enter");
    await until((now) => {
      const { x, series } = first(now);
      assert.deepEqual([x, ...series.map(({ values }) => values)], ["A3:A6", "B3:B6", "D3:D6"]);
      validate(now);
    }, "Fewer rows");

    // What can't be says why, and changes nothing.
    const now = await on.now();
    for (const [text, why] of [
      ["here", /“here” isn't a range of cells, like B2:B9\./],
      ["D3:D60", /D3:D60 is past the last row, 9\./],
      ["C3:D6", /C3:D6 is several rows and columns/],
      ["E3:E6", /There are no numbers in E3:E6\./],
    ]) {
      await cells.fill(text);
      await keyboard.press("Enter");
      await until(async () => assert.match(await note.innerText(), why), text);
      assert.equal(await cells.getAttribute("aria-invalid"), "true");
      assert.deepEqual(await on.now(), now, text);
    }
    await keyboard.press("Escape");
    assert.equal(await cells.inputValue(), "D3:D6");
    assert.equal(await cells.getAttribute("aria-invalid"), null);
    assert.equal(await panel.isVisible(), true, "The first Escape gives up what's typed");

    // One more: the next numbers there are, or where there are none, whichever are picked.
    await panel.getByRole("button", { name: "Add series" }).click();
    await until((now) => {
      const { series } = first(now);
      assert.deepEqual(series[2], { values: "C3:C6" });
      validate(now);
    }, "One more");
    await panel.getByRole("button", { name: "Add series" }).click();
    const fresh = panel.getByRole("group", { name: "New series" });
    assert.equal(await fresh.count(), 1);
    await keyboard.type("C3:C6");
    await keyboard.press("Enter");
    await until((now) => {
      assert.equal(first(now).series.length, 4);
      validate(now);
    }, "Those that are picked");
    assert.equal(await fresh.count(), 0);
    for (const n of [3, 2]) {
      await panel.locator(".one").nth(n).getByRole("button", { name: "Remove" }).click();
      await until((now) => assert.equal(first(now).series.length, n), "One less");
    }
    await field("Labels").fill("");
    await keyboard.press("Enter");
    await until((now) => {
      assert.equal("x" in first(now), false);
      validate(now);
    }, "No labels");
    // A scatter has numbers along the bottom: those of its first series.
    await panel.getByRole("button", { name: "Scatter" }).click();
    await until((now) => {
      const { kind, x, series } = first(now);
      assert.deepEqual([kind, x, series.map(({ values }) => values)], ["scatter", "B3:B6", ["D3:D6"]]);
      validate(now);
    }, "A scatter");
    assert.equal(await field("Across").inputValue(), "B3:B6");
    await panel.getByRole("button", { name: "Delete chart" }).click();
    await until((now) => {
      assert.deepEqual(chartsOf(now), []);
      validate(now);
    }, "Taken out");
    assert.equal(await panel.isVisible(), false);

    // On another tab, a chart of rows: a row by its number.
    await frame.getByRole("tab", { name: "Busy hours" }).click();
    await frame.locator(".chart").dblclick();
    const saturday = panel.locator(".one").first();
    assert.equal(await saturday.getByRole("textbox", { name: "Name" }).getAttribute("placeholder"), "Saturday");
    await saturday.getByRole("textbox", { name: "Cells" }).click();
    await on.number(5).click();
    await until((now) => {
      assert.equal(chartsOf(now, 1)[0].series[0].values, "B5:G5");
      validate(now);
    }, "A row by its number");
    await panel.getByRole("button", { name: "Close" }).click();
    assert.equal(await panel.isVisible(), false);
    await on.done();
  }

  // From one chart to another, while a field waits for cells: what's pressed or typed for one is never the other's.
  async function switched() {
    // A chart on each tab, both with one id.
    const twins = { ...charts, "sheet.json": charts["sheet.json"].replace('"saturday"', '"spend"') };
    const on = await open("sheet-chart-switched", twins, {}, { width: 1500, height: 1200 });
    const { page, frame, cell, until, panel, picked, button, some } = on;
    const { keyboard } = page;
    await some("A2", "C8");
    await button("Insert chart").click();
    await until((now) => assert.equal(chartsOf(now).length, 2), "Another one");
    await keyboard.press("Escape");
    const two = chartsOf(await on.now());
    const [first, second] = [0, 1].map((n) => frame.locator(".chart").nth(n));
    const cells = panel.locator(".one").first().getByRole("textbox", { name: "Cells" });
    const isSame = (what) => until((now) => assert.deepEqual(chartsOf(now), two), what);
    const other = await second.getAttribute("aria-label");
    await first.dblclick();
    await cells.click();
    await second.click();
    await until(async () => assert.equal(await picked.getAttribute("aria-label"), other), "The other one");
    await cell("D4").click();
    await on.at("D4");
    await isSame("A cell that's pressed is only that");
    // Nor is a range that the first one couldn't have.
    await first.dblclick();
    await cells.fill("E3:E8");
    await keyboard.press("Enter");
    await panel.getByText("There are no numbers in E3:E8.").waitFor();
    await second.click();
    await until(async () => assert.equal(await picked.getAttribute("aria-label"), other), "The other one again");
    await isSame("Each has its own");
    assert.equal(await panel.getByText("There are no numbers").count(), 0);
    // A title that's typed, and an arrow key, after the same on another tab.
    const was = [0, 1].map((tab) => chartsOf(on.was, tab)[0]);
    const both = (what, check) => until((now) => check(...[0, 1].map((tab) => chartsOf(now, tab)[0])), what);
    const title = on.field("Title");
    await first.dblclick();
    await title.fill("Ours");
    await frame.getByRole("tab", { name: "Busy hours" }).click();
    await first.dblclick();
    await title.fill("Theirs");
    await both("Titles", (one, other) => assert.deepEqual([one.title, other.title], ["Ours", "Theirs"]));
    await keyboard.press("Escape");
    await keyboard.press("ArrowDown");
    await both("Down", (_, other) => assert.notEqual(other.at, was[1].at));
    await frame.getByRole("tab", { name: "Budget" }).click();
    await first.click();
    await keyboard.press("ArrowDown");
    await both("Both down", (one, other) => {
      assert.notEqual(one.at, was[0].at);
      assert.notEqual(other.at, was[1].at);
    });
    await on.done();
  }

  // Somebody else changes the chart that's open here, and what's typed isn't lost.
  async function together() {
    const on = await open("sheet-chart-together", charts, {}, { width: 1500 });
    const { page, frame, until, field, panel, picked, cell } = on;
    const { keyboard } = page;
    const theirs = (from, to) =>
      page.evaluate(
        ([from, to]) => {
          if (!window.app.files["sheet.json"].includes(from)) throw Error(`There's no ${from}`);
          window.app.set((files) => ({ ...files, "sheet.json": files["sheet.json"].replace(from, to) }));
        },
        [from, to],
      );
    await frame.locator(".chart").dblclick();
    await theirs("February and April went over", "Two months over");
    await until(async () => assert.equal(await field("Title").inputValue(), "Two months over"), "Their title");
    await field("Title").press("End");
    await keyboard.type(" in 2027");
    await theirs('"kind": "bar"', '"kind": "line"');
    await until((now) => {
      const [{ title, kind }] = chartsOf(now);
      assert.deepEqual([title, kind], ["Two months over in 2027", "line"]);
      validate(now);
    }, "Both");
    assert.equal(await panel.getByRole("button", { name: "Line" }).getAttribute("aria-pressed"), "true");
    // A range that's half typed stays, while its chart is something else.
    const cells = panel.locator(".one").first().getByRole("textbox", { name: "Cells" });
    await cells.fill("C3:C");
    await theirs('"kind": "line"', '"kind": "bar"');
    await until(async () => {
      assert.equal(await panel.getByRole("button", { name: "Bar" }).getAttribute("aria-pressed"), "true");
      assert.equal(await cells.inputValue(), "C3:C");
    }, "Half typed");
    await keyboard.press("Escape");
    // They take it out: there's nothing to change any more, and the keyboard is in the cells.
    await page.evaluate(() =>
      window.app.set((files) => {
        const shape = JSON.parse(files["sheet.json"]);
        delete shape.tabs[0].charts;
        return { ...files, "sheet.json": JSON.stringify(shape, null, 2) + "\n" };
      }),
    );
    await until(async () => {
      assert.equal(await panel.isVisible(), false);
      assert.equal(await picked.count(), 0);
      assert.equal(await on.inFrame(), "grid");
    }, "Theirs is gone");
    await cell("B12").click();
    await keyboard.type("7");
    await keyboard.press("Enter");
    await until((now) => assert.equal(rowsOf(now).budget[11].cells.planned, 7), "And typed on");
    await on.done();
  }

  // On a phone: a chart by a tap, what it shows by another, and its cells by their first and last.
  async function fingers() {
    const phone = { width: 390, height: 800, hasTouch: true };
    const on = await open("sheet-looks-phone", charts, { theme: "dark" }, phone);
    const { page, frame, cell, until, picked, panel, field, button, pop } = on;
    const touch = browser.browserType().name() === "chromium" && (await page.context().newCDPSession(page));
    const finger = (type, ...touchPoints) => touch.send("Input.dispatchTouchEvent", { type, touchPoints });
    const first = (now) => chartsOf(now)[0];
    assert.equal(await button("Cell color").isVisible(), false, "There's no room for it in the bar");
    await cell("B5").tap();
    await button("Menu").tap();
    await frame.getByRole("menuitem", { name: "Cell color" }).tap();
    await pop.getByRole("button", { name: "Green", exact: true }).tap();
    await until((now) => {
      assert.deepEqual(rowsOf(now).budget[4].styles, { planned: { fill: "green" } });
      validate(now);
    }, "Colored");
    await on.undo();

    await frame.locator(".chart").tap();
    assert.equal(await picked.count(), 1);
    assert.equal(await panel.isVisible(), false);
    if (touch) {
      // Dragged, it goes along: a finger scrolls the sheet anywhere else.
      const { x, y } = await frame.locator(".pick").boundingBox();
      const from = { x: Math.max(x, 60) + 80, y: y + 120 };
      await finger("touchStart", from);
      for (const by of [40, 80, 2 * ROW + 40]) await finger("touchMove", { x: from.x, y: from.y + by });
      await finger("touchEnd");
      await until((now) => {
        assert.match(first(now).at, /^F4:/);
        validate(now);
      }, "Dragged by finger");
      await on.undo();
      await until((now) => assert.deepEqual(now, on.was), "Put back");
    }
    await frame.locator(".pick").tap();
    await panel.waitFor();
    // Half of it is the sheet still, and the keyboard isn't up before a field is tapped.
    const [sheet, half] = [await frame.locator("#grid").boundingBox(), await panel.boundingBox()];
    assert.ok(sheet.height > 250 && half.y >= sheet.y + sheet.height - 1, `${sheet.height} high, over ${half.y}`);
    assert.ok(half.width <= 390);
    assert.notEqual(await on.inFrame(), "Title");
    const cells = panel.locator(".one").nth(1).getByRole("textbox", { name: "Cells" });
    await cells.tap();
    await frame.locator("#grid").evaluate((el) => el.scrollTo(0, 0));
    await cell("B3").tap();
    assert.equal(await cells.inputValue(), "B3");
    await cell("B8").tap();
    await until((now) => {
      assert.equal(first(now).series[1].values, "B3:B8");
      validate(now);
    }, "The first and the last");
    await field("Title").fill("On a phone");
    await until((now) => assert.equal(first(now).title, "On a phone"), "Its title");
    await panel.getByRole("button", { name: "Close" }).tap();
    assert.equal(await panel.isVisible(), false);
    await cell("A5").tap();
    assert.equal(await picked.count(), 0);
    await on.done();
  }

  await Promise.all([colored(), joined(), charted(), switched()]);
  await Promise.all([keyed(), detailed(), together(), fingers()]);
  console.log("Colors, merged cells and charts made in a sheet by hand passed");
}
