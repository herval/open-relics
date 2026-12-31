// The dashboard's editor in a browser: typing in a panel where it is, and moving panels around.
import assert from "node:assert/strict";
import { bakery, written } from "./dashboard-files.mjs";
import { alone, beside, editorApp, HARBOR, harbor, itsOwn, LINE_END, LINE_START, lines, looksOf } from "./editor-app.mjs";
import { validate } from "./packages.mjs";
import { hand } from "./page-hand.mjs";

const FILE = "dashboard.json";
const json = (files) => JSON.parse(files[FILE]);
const panelOf = (files, id) => json(files).panels.find((panel) => panel.id === id);
const ids = (files) => json(files).panels.map(({ id }) => id);

export async function dashboardTest(browser) {
  const app = await editorApp(browser);
  async function open(name, model = bakery(), props, page = {}, more = {}) {
    const on = await app(name, { ...more, [FILE]: written(model) }, props, { width: 1200, height: 1000, ...page });
    await on.page.locator(".or-dash").waitFor();
    const card = (id) => on.page.locator(`[data-p="${id}"]`);
    const named = (name) => on.page.getByRole("textbox", { name, exact: true });
    const pick = (label) => on.page.locator(".or-ui-pop").getByRole(/^menuitem/, { name: label, exact: true }).click();
    // Where words are on a panel that's closed: they take no press by themselves.
    async function press(id, text, how = "click") {
      const words = card(id).getByText(text).first();
      await words.evaluate((el) => el.scrollIntoView({ block: "center" }));
      const { x, y, width, height } = await words.boundingBox();
      if (how === "tap") await on.page.touchscreen.tap(x + width / 2, y + height / 2);
      else await on.page.mouse.click(x + width / 2, y + height / 2);
    }
    return {
      ...on,
      card,
      named,
      press,
      menu: async (id, ...labels) => {
        await card(id).hover();
        await card(id).getByRole("button", { name: /: more$/ }).first().click();
        for (const label of labels) await on.page.locator(".or-ui-row", { hasText: label }).first().click();
      },
      pick,
      edit: (id) => card(id).getByRole("button", { name: /^Edit / }).click(),
      row: (label) => on.page.locator(".or-ui-pop .or-ui-row", { hasText: label }).first().click(),
      is: (id, want, what) => on.until((files) => assert.deepEqual(panelOf(files, id), want), what),
      data: (id, want, what) => on.until((files) => assert.deepEqual(panelOf(files, id).data, want), what),
      valid: async () => validate(await on.now()),
      /** Somebody else changes it: `change` is code, of the `model` that's in the file. */
      theirs: (change) =>
        on.page.evaluate((source) => {
          const model = JSON.parse(window.app.files["dashboard.json"]);
          new Function("model", source)(model);
          window.app.set({ ...window.app.files, "dashboard.json": JSON.stringify(model, null, 2) + "\n" });
          window.app.see();
        }, change),
    };
  }

  const tests = [
    async function typing() {
      const { page, card, press, named, until, undo, now, valid, done } = await open("dashboard-typing");
      const was = (await now())[FILE];
      // Before the fifth letter of its title.
      const [x, y] = await card("sales").getByRole("heading").evaluate((title) => {
        const range = document.createRange();
        const words = document.createTreeWalker(title, 4).nextNode();
        range.setStart(words, 4);
        range.setEnd(words, 5);
        const { left, top, height } = range.getBoundingClientRect();
        return [left + 1, top + height / 2];
      });
      await page.mouse.click(x, y);
      const at = await named("Title").evaluate((el) => [el === document.activeElement, el.value, el.selectionStart]);
      assert.deepEqual(at, [true, "Sales today", 4]);
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", so far");
      await page.keyboard.press("Enter");
      // Its number is next.
      assert.equal(await named("The number").evaluate((el) => el === document.activeElement), true);
      await named("The number").fill("2045.5");
      await named("Compared to").fill("");
      await until((files) => {
        const { title, data } = panelOf(files, "sales");
        assert.deepEqual([title, data.value, data.vs], ["Sales today, so far", 2045.5, undefined]);
        assert.deepEqual(lines(was, files[FILE]), {
          out: ['      "title": "Sales today",', '        "value": 1840,', '        "vs": "vs last Friday",'],
          in: ['      "title": "Sales today, so far",', '        "value": 2045.5,'],
        });
      }, "What's typed is in the file, and the rest of it is as it was");
      await valid();
      await undo();
      await until((files) => assert.equal(panelOf(files, "sales").data.vs, "vs last Friday"), "Undone, from a field");
      await undo(2);
      await until((files) => assert.equal(files[FILE], was), "All undone, the file is as it was");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await until((files) => assert.equal(panelOf(files, "sales").title, "Sales today, so far"), "Done again");
      // Escape is out of it, and the keyboard is at what opens it.
      await page.keyboard.press("Escape");
      assert.equal(await page.locator("[data-open]").count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Edit Sales today, so far");
      await page.keyboard.press("Enter");
      assert.equal(await named("The number").evaluate((el) => el === document.activeElement), true);
      // A press somewhere else closes it too, and one on another opens that.
      await press("waste", "Thrown away");
      assert.deepEqual(await page.locator("[data-open]").evaluateAll((all) => all.map((el) => el.dataset.p)), ["waste"]);
      // Words that are selected with the mouse, and let go of outside, close nothing.
      const words = await card("waste").getByRole("textbox", { name: "Title" }).boundingBox();
      await page.mouse.move(words.x + 60, words.y + 10);
      await page.mouse.down();
      await page.mouse.move(words.x - 5, words.y - 40, { steps: 4 });
      await page.mouse.up();
      assert.equal(await page.locator("[data-open]").count(), 1);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const under = await page.locator(".or-dash").boundingBox();
      await page.mouse.click(600, under.y + under.height - 20);
      assert.equal(await page.locator("[data-open]").count(), 0);
      await done();
    },

    async function numbers() {
      const { page, card, named, data, edit, until, done } = await open("dashboard-numbers");
      await edit("waste");
      await named("The number").fill("12,400");
      await page.getByLabel("Good when it goes").selectOption("Up");
      await page.getByLabel("Status").selectOption("None");
      await page.getByLabel("Bad at").fill("$1,2");
      await page.getByLabel("Bad at").fill("$1,200");
      await page.getByLabel("Line under the number").fill("3, 4.5 x");
      await page.getByLabel("Line under the number").fill("3, 4.5, 6");
      await data("waste", { value: "12,400", unit: "%", change: "+1.5", good: "up", series: [3, 4.5, 6] }, "A number as it's typed, how it's to be seen, and its line");
      await until((files) => assert.deepEqual(panelOf(files, "waste").thresholds, { bad: 1200 }), "Where it's bad");
      await page.getByLabel("Bad at").fill("");
      await until((files) => assert.equal("thresholds" in panelOf(files, "waste"), false), "Not any more");
      // For one of a filter's values.
      await page.getByRole("button", { name: "Bread", exact: true }).click();
      await card("sales").getByText("1120").waitFor();
      await edit("sales");
      assert.equal(await page.getByLabel("Other numbers for Bread").isChecked(), true);
      await named("The number").fill("1130");
      await named("Unit").fill("€");
      await until((files) => {
        const { value, unit, per } = panelOf(files, "sales").data;
        assert.deepEqual([value, unit, per], [1840, "$", { product: { Bread: { value: 1130, change: "+4%", unit: "€" } } }]);
      }, "What it has of its own for a filter's value");
      await page.getByRole("button", { name: "Cakes", exact: true }).click();
      await named("The number").fill("715");
      await until((files) => assert.equal(panelOf(files, "sales").data.value, 715), "It has none for this one: it's for all of them");
      await page.getByLabel("Other numbers for Cakes").check();
      await named("The number").fill("700");
      await until((files) => assert.deepEqual([panelOf(files, "sales").data.value, panelOf(files, "sales").data.per.product.Cakes], [715, { value: 700 }]), "Now it has");
      await page.getByLabel("Other numbers for Cakes").uncheck();
      await until((files) => assert.deepEqual(Object.keys(panelOf(files, "sales").data.per.product), ["Bread"]), "And it hasn't");
      await done();
    },

    async function listing() {
      const { page, press, data, card, named, row, undo, valid, done } = await open("dashboard-lists");
      const was = bakery().panels.find(({ id }) => id === "news").data.items;
      await press("news", "The oven is fixed");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" again");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Closed on the 1st");
      await data("news", { items: ["The oven is fixed again", { text: "Closed on the 1st" }, was[1]] }, "One that's only words stays so");
      await page.keyboard.press("Alt+ArrowDown");
      await data("news", { items: ["The oven is fixed again", was[1], { text: "Closed on the 1st" }] }, "One down");
      assert.equal(await page.evaluate(() => document.activeElement.value), "Closed on the 1st");
      await page.keyboard.press("ArrowUp");
      assert.equal(await page.evaluate(() => document.activeElement.value), "Butter went up 9%");
      await page.keyboard.press(LINE_START);
      await page.keyboard.press("Backspace");
      await data("news", { items: ["The oven is fixed againButter went up 9%", { text: "Closed on the 1st" }] }, "Two lines are one");
      await undo();
      // Its words, and what else it has.
      await named("Label of line 2").fill("prices");
      await card("news").getByRole("button", { name: "Butter went up 9%: status" }).click();
      await row("Bad");
      await card("news").getByRole("button", { name: "Butter went up 9%: more" }).click();
      await row("Link");
      await page.getByRole("textbox", { name: "Address" }).fill("mill.example/prices");
      await page.keyboard.press("Enter");
      const butter = { text: "Butter went up 9%", status: "bad", sub: "from Monday", label: "prices", link: "https://mill.example/prices" };
      await data("news", { items: ["The oven is fixed again", butter, { text: "Closed on the 1st" }] }, "Its label, status and link");
      // Several that are pasted, in the line that's always there.
      await named("A new line").focus();
      await page.evaluate(() => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "- Flour\n- Salt\n\n- Yeast\n");
        document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      });
      await page.keyboard.type("!");
      await data("news", { items: ["The oven is fixed again", butter, { text: "Closed on the 1st" }, { text: "Flour" }, { text: "Salt" }, { text: "Yeast!" }] }, "Each is a line");
      await valid();

      await press("todo", "Print the price list");
      await page.keyboard.press("ControlOrMeta+Enter");
      await named("Note of line 2").fill("in color");
      await card("todo").getByRole("checkbox", { name: "Order more rye flour: done" }).uncheck();
      await named("A new line").fill("Call Bo");
      await data("todo", {
        items: [
          { text: "Order more rye flour", done: false, note: "25 kg", for: "Ana" },
          { text: "Print the price list", done: true, note: "in color" },
          { text: "Call Bo", done: false },
        ],
      }, "What's to do, and done");
      await valid();
      await done();
    },

    async function tables() {
      const { page, press, card, named, data, row, until, undo, valid, done } = await open("dashboard-tables");
      await press("stock", "Rye flour");
      // The largest is first, as its reader has it.
      assert.deepEqual(await card("stock").locator("tbody tr:not([data-next]) td:first-child textarea").evaluateAll((all) => all.map(({ value }) => value)), ["Wheat flour", "Rye flour", "Butter"]);
      await page.keyboard.press("Enter");
      await page.keyboard.type("Salted butter");
      const cell = (c, r) => named(`${c}, row ${r}`);
      await cell("Left (kg)", 3).fill("120.5");
      // It stays where it is while it's typed in.
      assert.equal(await cell("Item", 3).inputValue(), "Salted butter");
      await cell("State", 2).fill("ordered");
      await cell("State", 3).fill("45");
      await cell("Item", 4).fill("Salt");
      const rows = [
        ["Rye flour", "Bread", 12, { status: "bad", text: "ordered" }],
        ["Wheat flour", "Bread", 80, { status: "ok", text: "fine" }],
        ["Salted butter", "Cakes", 120.5, { meter: 45 }],
        ["Salt", "", "", ""],
      ];
      const columns = ["Item", "Product", "Left (kg)", "State"];
      const rest = { sort: "-Left (kg)", match: { product: "Product" } };
      await data("stock", { columns, rows, ...rest }, "Its cells, in the rows that they're of in the file");
      await valid();
      // What goes by a column's name goes by its new one.
      await named("Name of column 3").fill("Kilos");
      await named("Name of column 2").fill("Kind");
      await data("stock", { columns: ["Item", "Kind", "Kilos", "State"], rows, sort: "-Kilos", match: { product: "Kind" } }, "Two other names");
      await undo(2);
      await data("stock", { columns, rows, ...rest }, "The names that they had");
      await card("stock").getByRole("button", { name: "Item: more" }).click();
      await row("Smallest first");
      await until((files) => assert.equal(panelOf(files, "stock").data.sort, "Item"), "By another column");
      assert.equal(await cell("Item", 1).inputValue(), "Rye flour");
      await card("stock").getByRole("button", { name: "Item: more" }).click();
      await row("As they're written");
      await card("stock").getByRole("button", { name: "Product: more" }).click();
      await row("Delete the column");
      const less = rows.map(([a, , ...others]) => [a, ...others]);
      await data("stock", { columns: ["Item", "Left (kg)", "State"], rows: less }, "A column goes, and what was by it");
      await card("stock").getByRole("button", { name: "Row 1: more" }).click();
      await row("Move down");
      await cell("State", 1).focus();
      await page.getByLabel("This cell").selectOption("Words or a number");
      await data("stock", { columns: ["Item", "Left (kg)", "State"], rows: [["Wheat flour", 80, "fine"], less[0], less[2], less[3]] }, "A row down, and a cell that's words");
      await page.getByRole("button", { name: "Add a column" }).click();
      await page.keyboard.type("Shelf");
      // From a spreadsheet: more rows than there were.
      await cell("Shelf", 4).focus();
      await page.evaluate(() => {
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", "A1\nB2\t7\n");
        document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      });
      await until((files) => {
        const { columns, rows } = panelOf(files, "stock").data;
        assert.deepEqual(columns, ["Item", "Left (kg)", "State", "Shelf", ""]);
        assert.deepEqual(rows.slice(3), [["Salt", "", "", "A1", ""], ["", "", "", "B2", 7]]);
      }, "What's pasted has the rows and columns that it needs");
      await valid();
      await done();
    },

    async function charts() {
      const { page, press, card, named, data, edit, row, until, valid, done } = await open("dashboard-charts");
      const was = bakery().panels.find(({ id }) => id === "week").data;
      await edit("week");
      const drawn = () => card("week").locator(".or-chart svg").innerHTML();
      const before = await drawn();
      await named("Rye, row 6").fill("1,5");
      await named("Rye, row 6").fill("1,500");
      await until((files) => assert.deepEqual(panelOf(files, "week").data.series[0].values, [42, 38, 51, 47, 66, 1500]), "A number as people write one");
      assert.notEqual(await drawn(), before, "It's drawn with it at once");
      await named("Rye, row 6").fill("nine");
      assert.equal(await named("Rye, row 6").getAttribute("aria-invalid"), "true");
      await named("Rye, row 5").fill("");
      await named("Labels, row 7").fill("Sun");
      await named("Wheat, row 7").fill("130");
      await named("Name of column 2").fill("Rye bread");
      await data("week", {
        ...was,
        x: [...was.x, "Sun"],
        series: [{ name: "Rye bread", values: [42, 38, 51, 47, null, 1500] }, { name: "Wheat", values: [...was.series[1].values, 130] }],
      }, "Numbers, one that isn't there, and a label more");
      await valid();
      await card("week").getByRole("button", { name: "Row 2: more" }).click();
      await row("Mark on the chart");
      await page.getByRole("textbox", { name: "What happened then" }).fill("Holiday");
      await page.keyboard.press("Enter");
      await card("week").getByRole("button", { name: "Row 4: more" }).click();
      await row("Delete the row");
      await until((files) => {
        const { x, series, markers } = panelOf(files, "week").data;
        assert.deepEqual([x, series[0].values, markers], [["Mon", "Tue", "Wed", "Fri", "Sat", "Sun"], [42, 38, 51, null, 1500, null], [{ x: "Tue", label: "Holiday" }]]);
      }, "A mark more, and one less with its row");
      await page.getByRole("button", { name: "Add a column" }).click();
      await page.keyboard.type("Spelt");
      await page.getByLabel("Goal", { exact: true }).fill("90");
      await page.getByLabel("Kind of chart").selectOption("Dots");
      await until((files) => {
        const { kind, x, series, target } = panelOf(files, "week").data;
        assert.deepEqual([kind, x, series.map(({ name }) => name), target.value], ["scatter", undefined, ["Rye bread", "Wheat", "Spelt"], 90]);
        assert.deepEqual(series[0].points[0], { x: 1, y: 42, label: "Mon" });
      }, "The same numbers as dots");
      await valid();

      await edit("crowd");
      await named("Up, row 1").fill("95");
      await named("Group, row 2").fill("Cakes");
      // Its row is another one in that group, so it goes there once it's been left.
      await page.keyboard.press("Tab");
      await until((files) => {
        const { series } = panelOf(files, "crowd").data;
        assert.deepEqual(series, [
          { name: "Bread", points: [{ x: 4, y: 95, label: "Rye" }] },
          { name: "Cakes", points: [{ x: 28, y: 12, label: "Carrot" }, { x: 3.5, y: 120, label: "Wheat" }] },
        ]);
      }, "A dot that's higher, and one of another group");
      await valid();
      await done();
    },

    async function kinds() {
      const { page, card, named, data, edit, row, until, valid, done } = await open("dashboard-kinds");
      const kind = (name) => page.getByLabel("Kind of chart").selectOption({ label: name });
      const was = bakery().panels.find(({ id }) => id === "week").data;
      await edit("week");
      // Tried one after another, each of them is drawn, and the first is there again with all that it had.
      const names = await page.getByLabel("Kind of chart").locator("option").allTextContents();
      assert.equal(names.length, 22);
      for (const name of names.filter((name) => name !== "Bars")) {
        await kind(name);
        await card("week").locator(".or-chart svg").first().waitFor();
        assert.equal(await card("week").locator(".or-chart-none, .or-asked").count(), 0, `${name} has something to draw`);
        await valid();
      }
      await kind("Bars");
      await data("week", was, "As it was before all of them");
      await page.getByLabel("Across", { exact: true }).check();
      await until((files) => assert.equal(panelOf(files, "week").data.horizontal, true), "Bars that go across");
      await kind("Bars and lines");
      await card("week").getByRole("button", { name: "Wheat: more" }).click();
      await row("By a scale at the right");
      await page.getByLabel("Unit at the right").fill("kg");
      await until((files) => {
        const { series, right_unit } = panelOf(files, "week").data;
        assert.deepEqual([series.map(({ line, right }) => [line, right]), right_unit], [[[undefined, undefined], [true, true]], "kg"]);
      }, "A line with a scale of its own");
      await kind("Donut");
      await page.getByLabel("In the middle").fill("244");
      await page.getByLabel("under that").fill("loaves");
      await until((files) => assert.deepEqual(panelOf(files, "week").data.center, { value: "244", label: "loaves" }), "What's in the middle");
      await card("week").locator(".or-chart").getByText("loaves").first().waitFor();
      await valid();

      await kind("Box plot");
      await named("Name, row 2").fill("Wheat");
      await named("Lowest, row 2").fill("10");
      await named("Middle, row 2").fill("30");
      await named("Highest, row 2").fill("20");
      await until((files) => assert.deepEqual(panelOf(files, "week").data.boxes[1], { name: "Wheat", min: 10, q1: 10, median: 20, q3: 20, max: 20 }), "The others give way to what's typed last");
      await valid();

      await kind("Treemap");
      const parts = (files) => panelOf(files, "week").data.parts;
      const at = (await page.getByRole("textbox", { name: /^Part, row/ }).count()) - 1;
      const line = (n) => `row ${at + n}`;
      await named(`Part, ${line(1)}`).fill("Cakes");
      await named(`Part, ${line(2)}`).fill("Carrot");
      await named(`Value, ${line(2)}`).fill("12");
      await named(`Part of, ${line(2)}`).fill("Cookies");
      assert.equal(await named(`Part of, ${line(2)}`).getAttribute("aria-invalid"), "true", "There's no such part");
      await named(`Part of, ${line(2)}`).fill("Cakes");
      await until((files) => assert.deepEqual(parts(files).slice(-2), [{ name: "Cakes" }, { name: "Carrot", value: 12, in: "Cakes" }]), "A part in a part");
      await named(`Part, ${line(1)}`).fill("Sweets");
      await until((files) => assert.equal(parts(files).at(-1).in, "Sweets"), "What's in it goes along");
      await valid();

      await kind("Plan");
      const spans = (files) => panelOf(files, "week").data.spans;
      await named("What, row 1").fill("Oven");
      await named("From, row 1").fill("2027-1-4");
      await named("To, row 1").fill("2027-01-02");
      assert.equal(await named("To, row 1").getAttribute("aria-invalid"), "true", "It can't end before it starts");
      await named("To, row 1").fill("2027-01-08");
      await named("Done, %, row 1").fill("40");
      await page.getByLabel("Status of this one").selectOption("Warning");
      await named("After, row 2").fill("Oven");
      await until((files) => {
        const [first, second] = spans(files);
        assert.deepEqual([first, second.after], [{ name: "Oven", start: "2027-01-04", end: "2027-01-08", done: 40, status: "warn" }, ["Oven"]]);
      }, "What's planned, and what comes after it");
      await valid();

      await kind("Calendar");
      await named("Day, row 1").fill("soon");
      assert.equal(await named("Day, row 1").getAttribute("aria-invalid"), "true");
      await named("Day, row 1").fill("2027-01-04");
      await until((files) => assert.equal(panelOf(files, "week").data.x[0], "2027-01-04"), "A day of a calendar");
      await valid();
      await done();
    },

    async function questions() {
      const { page, press, card, named, edit, menu, row, until, valid, done } = await open("dashboard-questions");
      const it = (files) => panelOf(files, "stock");
      await edit("stock");
      const first = (await card("stock").getByRole("textbox", { name: "Name of column 1" }).inputValue()).trim();
      await page.getByLabel("A click on a row asks").fill(`Why is {${first}} low?`);
      await page.getByLabel("Offer the rows as a file").check();
      await card("stock").getByRole("button", { name: "Left (kg): more" }).click();
      await row("Shown as");
      await row("Money");
      await row("EUR");
      await until((files) => {
        const { ask, export: offers, data } = it(files);
        assert.deepEqual([ask, offers, Object.values(data.formats)], [`Why is {${first}} low?`, true, [{ kind: "currency", currency: "EUR" }]]);
      }, "A question, its rows as a file, and money in a column");
      await valid();
      await menu("sales", "Add a button that asks");
      await page.keyboard.type("Compare");
      await named("What button 1 asks").fill("How do sales compare to last week?");
      const compares = [{ label: "Compare", ask: "How do sales compare to last week?" }];
      await until((files) => assert.deepEqual(panelOf(files, "sales").buttons, compares), "A button that asks");
      await named("Button 1").fill("");
      await page.keyboard.press("Escape");
      // It's there to be seen, and a press on it here is one on the panel.
      await press("sales", "Compare");
      assert.equal(await card("sales").getAttribute("data-open"), "true");
      await until((files) => assert.deepEqual(panelOf(files, "sales").buttons, compares), "A button has to say something");
      await valid();

      await edit("product");
      await page.getByLabel("Several values at once").check();
      await page.getByLabel("Begins with").selectOption("Bread");
      await until((files) => assert.deepEqual([panelOf(files, "product").data.multiple, json(files).params], [true, { product: ["Bread"] }]), "Several of them at once");
      await card("product").getByRole("button", { name: "Cakes", exact: true }).click();
      assert.equal(await card("product").locator('[aria-pressed="true"]').count(), 2);
      await page.getByLabel("Several values at once").uncheck();
      await until((files) => assert.deepEqual(json(files).params, { product: "Bread" }), "And one again");
      await page.getByRole("button", { name: "Add a panel" }).first().click();
      await row("Search box");
      await page.keyboard.type("Find");
      await page.getByLabel("Hint in the empty box").fill("Flour, sugar…");
      await until((files) => assert.deepEqual(json(files).panels.find(({ title }) => title === "Find").data, { kind: "search", hint: "Flour, sugar…" }), "A search box");
      await edit("stock");
      await page.getByLabel("Find picks rows by").selectOption("Any column");
      await until((files) => assert.equal(Object.values(it(files).data.match ?? {}).includes("*"), true), "It looks in all of them");
      await valid();
      await done();
    },

    async function notes() {
      const { page, press, card, data, until, undo, valid, done } = await open("dashboard-notes");
      await press("note", "on the 24th");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Not on the **31st**.");
      await page.keyboard.press("Enter");
      await page.keyboard.type("- Keys");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Lights");
      await data("note", { text: "Close at **3 pm** on the 24th. Not on the **31st**.\n\n- Keys\n- Lights" }, "A note is typed in as a doc is");
      // All of it by the keyboard, over a table that's in it.
      await press("plan", "9,400");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("0");
      await until((files) => assert.match(panelOf(files, "plan").data.text, /\| Deck \| 9,4000 \|/), "In a table of its words");
      await undo(30);
      await until((files) => {
        const texts = ["note", "plan"].map((id) => panelOf(files, id).data.text);
        assert.deepEqual(texts, ["note", "plan"].map((id) => bakery().panels.find((panel) => panel.id === id).data.text));
      }, "Undone in both");
      // A picture that's pasted is in the package.
      await press("note", "on the 24th");
      await page.keyboard.press(LINE_END);
      const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
      await page.evaluate((data) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([bytes], "Dot.png", { type: "image/png" }));
        document.querySelector("article").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      }, dot);
      await until((files) => {
        const path = /!\[\]\((files\/[^)]+)\)/.exec(panelOf(files, "note").data.text)?.[1];
        assert.equal(files[path], `data:image/png;base64,${dot}`);
      }, "With a picture");
      await card("note").locator("img").waitFor();
      await valid();
      await done();
    },

    async function others_() {
      const { page, press, card, named, data, edit, row, until, valid, done } = await open("dashboard-others");
      await edit("supplier");
      await page.getByRole("textbox", { name: "Address" }).fill("mill.example/new");
      await named("Name").fill("New prices");
      await data("supplier", { url: "https://mill.example/new", title: "New prices", text: "They change them on the 1st." }, "A link");

      await edit("ovens");
      await card("ovens").getByRole("button", { name: "Add an option" }).click();
      await page.keyboard.type("Keep the old one");
      await named("For Rack oven, 2").fill("Smaller");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Quiet");
      await named("Against Deck oven, 1").fill("");
      await page.keyboard.press("Backspace");
      await card("ovens").getByRole("checkbox", { name: "Recommended" }).nth(0).uncheck();
      await card("ovens").getByRole("button", { name: "Deck oven: more" }).click();
      await row("Take the picture out");
      await data("ovens", {
        items: [
          { name: "Deck oven", text: "Three decks, stone floor.", pros: ["Better crust", "Cheaper"] },
          { name: "Rack oven", text: "One rack at a time.", pros: ["Twice as fast", "Smaller", "Quiet"] },
          { name: "Keep the old one" },
        ],
      }, "Options, with what's good and bad about them");
      await valid();

      await edit("flow");
      await page.getByRole("textbox", { name: "Box 2", exact: true }).fill("In the oven");
      await card("flow").getByRole("button", { name: "Add a box" }).click();
      await page.keyboard.type("Eaten");
      await page.getByLabel("State of box 4").selectOption("Off");
      await page.getByRole("button", { name: "Delete Order" }).click();
      await until((files) => {
        const { nodes, edges } = panelOf(files, "flow").data;
        assert.deepEqual(nodes, [{ id: "b", title: "In the oven", text: "4 to 8 am", state: "on" }, { id: "c", title: "Pick up" }, { id: "n4", title: "Eaten", state: "off" }]);
        assert.deepEqual(edges, [{ from: "b", to: "c", label: "bagged" }, { from: "c", to: "n4" }]);
      }, "Boxes, and the arrows between those that there are");
      await card("flow").locator("svg text", { hasText: "In the oven" }).waitFor();
      await valid();

      await edit("clock");
      await named("HTML").fill("<p>Open until 7</p>");
      await page.getByLabel("Code").selectOption("Data");
      await named("Data").fill('{ "until": ');
      await card("clock").getByRole("alert").waitFor();
      await named("Data").fill('{ "until": 7 }');
      await until((files) => {
        const { html, css, data, height } = panelOf(files, "clock").data;
        assert.deepEqual([html, css, data, height], ["<p>Open until 7</p>", "p { font: 600 22px system-ui; color: teal }", { until: 7 }, 90]);
      }, "A live block's code, also when something else is pressed at once");

      await edit("odd");
      await named("Data").fill('{ "city": "Braga" }');
      await until((files) => assert.deepEqual(panelOf(files, "odd"), { id: "odd", type: "weather", title: "From elsewhere", width: "third", data: { city: "Braga" } }), "One that it doesn't know");
      await valid();
      await done();
    },

    async function filters() {
      const { page, press, card, named, data, edit, menu, until, valid, done } = await open("dashboard-filters");
      await edit("product");
      await named("A new choice").fill("Drinks");
      await page.keyboard.press("Enter");
      await page.keyboard.type("Jam");
      await page.getByRole("button", { name: "Take out Cakes" }).click();
      await page.getByLabel("For all of them").fill("All of it");
      await page.getByLabel("Begins with").selectOption("Bread");
      await data("product", { values: ["Bread", "Drinks", "Jam"], all: "All of it" }, "Its choices");
      await until((files) => assert.deepEqual(json(files).params, { product: "Bread" }), "What it begins with");
      // It works as it does for its readers.
      await card("product").getByRole("button", { name: "Jam", exact: true }).click();
      await valid();
      await menu("product", "Delete");
      await until((files) => assert.deepEqual([ids(files).includes("product"), json(files).params], [false, {}]), "It goes, and what it began with");
      await done();
      // A query may take only some.
      const asks = bakery();
      asks.datasets.orders.source.rules = { product: { enum: ["Bread", "Cakes"], description: "Bread or Cakes" } };
      const other = await open("dashboard-rules", asks);
      await other.edit("product");
      await other.named("A new choice").fill("Drinks");
      await other.card("product").getByText("Not shown: a query here doesn't take Drinks.").waitFor();
      assert.equal(await other.page.getByLabel("For all of them").count(), 0);
      await other.page.getByLabel("Begins with").selectOption("Cakes");
      await other.until((files) => assert.deepEqual(json(files).params, { product: "Cakes" }), "One of those that it takes");
      await other.valid();
      await other.done();
    },

    async function moving() {
      const { page, press, card, menu, until, undo, now, valid, done } = await open("dashboard-moving");
      const order = ids(await now());
      const at = async (id, x, y) => {
        const box = await card(id).boundingBox();
        return [box.x + box.width * x, box.y + box.height * y];
      };
      const grip = (id) => card(id).getByRole("button", { name: /: more$/ }).first();
      async function carry(id, [x, y], by = grip(id)) {
        await card(id).hover();
        const box = await by.boundingBox();
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        await page.mouse.move(box.x + 30, box.y + 40, { steps: 3 });
        await page.mouse.move(x, y, { steps: 5 });
      }
      // By its grip, before another.
      await carry("waste", await at("sales", 0.1, 0.5));
      assert.equal(await page.locator(".or-drop").count(), 1, "A line shows where it goes");
      await page.mouse.up();
      const swapped = [order[0], order[2], order[1], ...order.slice(3)];
      await until((files) => assert.deepEqual(ids(files), swapped), "Before the other");
      await undo();
      await until((files) => assert.deepEqual(ids(files), order), "Back");
      // From anywhere on it, with a mouse. It doesn't open for that.
      await carry("waste", await at("sales", 0.5, 0.9), card("waste").getByRole("heading"));
      await page.mouse.up();
      assert.equal(await page.locator("[data-open]").count(), 0);
      await until((files) => {
        const [sales, waste] = ["sales", "waste"].map((id) => panelOf(files, id));
        assert.ok(sales.stack && sales.stack === waste.stack, "The two are in one place");
        assert.deepEqual(ids(files), order);
      }, "Under the other");
      assert.equal(await page.locator(".or-stack").count(), 2);
      await carry("waste", await at("hours", 0.9, 0.5));
      await page.mouse.up();
      await until((files) => {
        assert.deepEqual(["sales", "waste"].map((id) => panelOf(files, id).stack), [undefined, undefined]);
        assert.deepEqual(ids(files).slice(0, 4), ["product", "sales", "hours", "waste"]);
      }, "Out of it, after a third");
      // Let go of by Escape, it's where it was.
      const there = ids(await now());
      await carry("waste", await at("sales", 0.1, 0.5));
      await page.keyboard.press("Escape");
      await page.mouse.up();
      assert.equal(await page.locator(".or-drop").count(), 0);
      await page.waitForTimeout(350);
      assert.deepEqual(ids(await now()), there);
      await valid();

      // Its right edge.
      const [x, y] = [await card("hours").boundingBox()].map((box) => [box.x + box.width, box.y + box.height / 2])[0];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 90, y, { steps: 3 });
      await page.mouse.move(x + 210, y, { steps: 3 });
      await page.mouse.up();
      await until((files) => assert.equal(panelOf(files, "hours").width, "two-thirds"), "Wider");
      await undo();
      await until((files) => assert.equal(panelOf(files, "hours").width, "half"), "All of the way is one step back");
      await menu("hours", "Width", "A third");
      await until((files) => assert.equal(panelOf(files, "hours").width, "third"), "By the menu");

      // By the keyboard.
      await grip("sales").focus();
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await until((files) => assert.deepEqual(ids(files).slice(0, 4), ["product", "hours", "waste", "sales"]), "Two on");
      assert.equal(await page.evaluate(() => document.activeElement.getAttribute("aria-label")), "Sales today: more");
      await page.keyboard.press("Enter");
      await page.getByRole("menu", { name: "Sales today" }).waitFor();
      await page.keyboard.press("Escape");
      await valid();
      await done();
    },

    async function adding() {
      const { page, press, menu, row, until, undo, now, valid, done } = await open("dashboard-adding", { layout: "grid", datasets: {}, panels: [] });
      await page.getByRole("button", { name: "Add a panel" }).last().click();
      await row("Number");
      await page.keyboard.type("Visitors");
      await page.keyboard.press("Enter");
      await page.keyboard.type("312");
      await until((files) => assert.deepEqual(json(files).panels, [{ id: "metric", type: "metric", title: "Visitors", width: "quarter", data: { value: 312 } }]), "A number");
      const kinds = ["Note", "Chart", "Table", "List", "Tasks", "Text", "Link", "Options to pick from", "Boxes and arrows", "Filter", "Search box", "Live block"];
      for (const kind of kinds) {
        await page.getByRole("button", { name: "Add a panel" }).first().click();
        await page.locator(".or-ui-row").getByText(kind, { exact: true }).click();
        await page.keyboard.type("Something");
        // Whatever it is, it's right from the first letter on.
        await until((files) => assert.equal(json(files).panels.length, kinds.indexOf(kind) + 2), kind);
        await valid();
      }
      await until((files) => assert.deepEqual(json(files).panels.map(({ type }) => type), ["filter", "filter", "metric", "note", "chart", "table", "list", "tasks", "doc", "link", "options", "diagram", "html"]), "Each goes behind the one before");
      // One that nobody put anything in goes again, and there's nothing to undo of it.
      const before = (await now())[FILE];
      await page.getByRole("button", { name: "Add a panel" }).last().click();
      await row("Table");
      await page.keyboard.press("Escape");
      await until((files) => assert.equal(files[FILE], before), "Nothing in it");
      await menu("metric", "Duplicate");
      await until((files) => assert.deepEqual(json(files).panels.filter(({ type }) => type === "metric").map(({ id, data }) => [id, data.value]), [["metric", 312], ["metric_2", 312]]), "Another like it");
      await menu("metric", "Delete");
      await until((files) => assert.equal(ids(files).includes("metric"), false), "Gone");
      await undo();
      await until((files) => assert.equal(ids(files).includes("metric"), true), "And back");
      await valid();
      await done();
    },

    async function writtenOut() {
      const { page, card, named, menu, until, valid, done } = await open("dashboard-json");
      await menu("waste", "Edit as JSON");
      const field = named("Thrown away, as JSON");
      const said = JSON.parse(await field.inputValue());
      assert.equal("id" in said, false);
      await field.fill(JSON.stringify({ ...said, title: 5 }));
      await card("waste").getByRole("alert").waitFor();
      await field.fill(JSON.stringify({ ...said, type: "list", data: { items: ["6.5%"] } }));
      await until((files) => assert.deepEqual(panelOf(files, "waste"), { id: "waste", ...said, type: "list", data: { items: ["6.5%"] } }), "All of it at once");
      await menu("waste", "Edit as usual");
      assert.equal(await named("Line 1").inputValue(), "6.5%");
      await valid();
      await done();
    },

    async function asking() {
      const answers = { hours: { kind: "bar", x: ["8", "9"], series: [{ name: "Orders", values: [4, 9] }] } };
      const { page, card, press, named, menu, edit, until, valid, done } = await open("dashboard-queries", bakery(), { answers });
      await card("hours").locator(".or-chart").waitFor();
      const asked = () => page.evaluate(() => window.app.asked);
      const first = (await asked()).length;
      await press("sales", "Sales today");
      await named("Title").fill("Another name");
      await named("The number").fill("5");
      await edit("hours");
      await named("Title").fill("By hour");
      await page.getByLabel("Bad at").fill("8");
      await until((files) => assert.deepEqual([panelOf(files, "hours").title, panelOf(files, "hours").thresholds], ["By hour", { bad: 8 }]), "What it's called, and where it's bad");
      assert.equal((await asked()).length, first, "Nothing's asked again for that");
      await card("hours").getByText("Filled by “Orders by hour”, from warehouse, each time somebody looks.").waitFor();
      await page.getByLabel("Kind of chart").selectOption("Line");
      await until((files) => assert.deepEqual(panelOf(files, "hours").shape, { kind: "line", x: "hour" }), "How it's drawn");
      await page.waitForFunction((n) => window.app.asked.length === n, first + 1);
      await page.keyboard.press("Escape");
      const before = (await asked()).length;
      await menu("note", "Move earlier");
      await menu("news", "Delete");
      await until((files) => assert.equal(ids(files).includes("news"), false), "Two that don't ask");
      assert.equal((await asked()).length, before, "Nothing's asked again since a panel is somewhere else");
      await menu("hours", "Duplicate");
      await until((files) => assert.equal(ids(files).includes("hours_2"), true), "Another that asks");
      await valid();
      await done();
    },

    async function letters() {
      // A letter at a time, as it's typed by hand: what's on its way to a number, a name or a row isn't taken for one.
      const { page, card, named, data, until, edit, menu, valid, done } = await open("dashboard-letters");
      const type = async (name, typed, key) => {
        await named(name).focus();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type(typed);
        if (key) await page.keyboard.press(key);
      };
      await edit("sales");
      await type("The number", "12.5");
      await type("Compared to", "vs 1,5 before");
      await until((files) => assert.deepEqual([panelOf(files, "sales").data.value, panelOf(files, "sales").data.vs], [12.5, "vs 1,5 before"]), "A number, and words with one");
      await menu("sales", "Edit as JSON");
      const code = page.locator("textarea.or-code");
      const behind = (find) => code.evaluate((el, find) => el.setSelectionRange(...Array(2).fill(el.value.indexOf(find) + find.length)) ?? el.focus(), find);
      await behind('"value": 12.5');
      await page.keyboard.type("5");
      await type("Title", "Sales now");
      await behind('"value": 12.55');
      await page.keyboard.type("0");
      await until((files) => assert.deepEqual([panelOf(files, "sales").data.value, panelOf(files, "sales").title], [12.55, "Sales now"]), "As it's written, and in its fields");
      // What can't be read is taken back first, and then what was typed before it.
      await behind('"title": "Sales now"');
      await page.keyboard.type("}");
      await card("sales").getByRole("alert").waitFor();
      await page.keyboard.press("ControlOrMeta+z");
      await card("sales").getByRole("alert").waitFor({ state: "detached" });
      assert.equal(JSON.parse(await code.inputValue()).title, "Sales now");

      const { columns, rows, ...rest } = bakery().panels.find(({ id }) => id === "stock").data;
      await edit("stock");
      await type("Item, row 4", "Oat flour", "Tab");
      await page.keyboard.type("Bread");
      await page.keyboard.press("Tab");
      await page.keyboard.type("1.25");
      // On its way through the name of another.
      await type("Name of column 4", "Item no");
      await data("stock", { columns: [...columns.slice(0, 3), "Item no"], rows: [...rows, ["Oat flour", "Bread", 1.25, ""]], ...rest }, "One row more, with what was typed in it");
      await edit("week");
      await type("Labels, row 7", "Sun", "Tab");
      await page.keyboard.type("0,125");
      await until((files) => {
        const { x, series } = panelOf(files, "week").data;
        assert.deepEqual([x.slice(6), series[0].values.slice(6)], [["Sun"], [0.125]]);
      }, "One label more, and its number");
      await edit("crowd");
      await type("Group, row 1", "Rolls", "Tab");
      await until((files) => {
        const all = panelOf(files, "crowd").data.series.map(({ name, points }) => `${name}: ${points.map(({ label }) => label)}`);
        assert.deepEqual(all.sort(), ["Bread: Wheat", "Cakes: Carrot", "Rolls: Rye"]);
      }, "One dot in a group of its own");
      await valid();
      await done();
    },

    async function byKeys() {
      // Whatever a panel's menus have can be come to without a mouse.
      const { page, card, row, until, done } = await open("dashboard-by-keys");
      // Safari's goes to buttons with this.
      const safari = browser.browserType().name() === "webkit";
      const tab = safari ? "Alt+Tab" : "Tab";
      for (const id of ["stock", "week", "news"]) {
        await card(id).getByRole("button", { name: /^Edit / }).focus();
        await page.keyboard.press("Enter");
        const all = await card(id).getByRole("button", { name: /: more$/ }).evaluateAll((all) => all.map((el) => el.getAttribute("aria-label")));
        await card(id).getByRole("button", { name: "Done" }).focus();
        const been = [];
        for (let i = 0; i < 90 && (await card(id).evaluate((el) => el.contains(document.activeElement))); i++) {
          been.push(await page.evaluate(() => document.activeElement.getAttribute("aria-label")));
          await page.keyboard.press(tab);
        }
        assert.deepEqual(all.filter((name) => !been.includes(name)), [], `${id}: Tab comes to each`);
        await card(id).getByRole("button", { name: "Done" }).press("Enter");
      }
      // A popup's own field has an undo of its own.
      await card("week").getByRole("button", { name: /^Edit / }).click();
      await page.getByRole("textbox", { name: "Rye, row 6" }).fill("7");
      await card("week").getByRole("button", { name: "Row 2: more" }).press("Enter");
      await row("Mark on the chart");
      await page.keyboard.type("Rain");
      await page.keyboard.press("ControlOrMeta+z");
      assert.equal(await page.getByRole("textbox", { name: "What happened then" }).inputValue(), "");
      await page.keyboard.press("Escape");
      // Playwright's WebKit has all that's typed for it as one step to undo.
      if (!safari) await until((files) => assert.equal(panelOf(files, "week").data.series[0].values[5], 7), "What was typed before it is there still");
      await done();
    },

    async function together() {
      // Two people in one panel.
      const { page, card, press, named, data, edit, menu, row, until, undo, theirs, valid, done } = await open("dashboard-together", bakery(), { server: true });
      const stock = bakery().panels.find(({ id }) => id === "stock").data;
      await edit("stock");
      // It's by what's left: wheat, rye and butter.
      await named("Item, row 2").focus();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", fine");
      // One that they put in above it, while a menu of mine is open.
      await card("stock").getByRole("button", { name: "Row 3: more" }).click();
      const salt = ["Salt", "Bread", 40, ""];
      await theirs(`model.panels.find(({ id }) => id === "stock").data.rows.unshift(${JSON.stringify(salt)})`);
      // The last is the empty one.
      await named("Item, row 5").waitFor();
      assert.equal(await named("Item, row 2").inputValue(), "Salt");
      await row("Delete the row");
      const [rye, wheat] = stock.rows;
      await data("stock", { ...stock, rows: [salt, ["Rye flour, fine", ...rye.slice(1)], wheat] }, "Both, without the one whose menu it was");
      await undo(2);
      await data("stock", { ...stock, rows: [salt, ...stock.rows] }, "Undone, only mine");
      // In one note: each letter of both.
      await press("note", "on the 24th");
      await page.keyboard.press(LINE_START);
      await page.keyboard.type("We ", { delay: 40 });
      await theirs(`model.panels.find(({ id }) => id === "note").data.text += "\\n\\nBy them."`);
      await page.keyboard.type("all ", { delay: 40 });
      await until((files) => assert.match(panelOf(files, "note").data.text, /^We all Close[^]*By them\.$/), "A note that both type in");
      // As it's written: theirs is in the field, and mine goes on from that.
      await menu("sales", "Edit as JSON");
      const code = page.locator("textarea.or-code");
      await code.evaluate((el) => el.setSelectionRange(...Array(2).fill(el.value.indexOf('"Sales today') + 12)) ?? el.focus());
      await page.keyboard.type("!");
      await theirs(`model.panels.find(({ id }) => id === "sales").data.value = 777`);
      await page.waitForFunction(() => document.querySelector("textarea.or-code").value.includes("777"));
      await page.keyboard.type("!");
      await until((files) => assert.deepEqual([panelOf(files, "sales").title, panelOf(files, "sales").data.value], ["Sales today!!", 777]), "Both in what's written");
      // What a menu is about is gone.
      await page.keyboard.press("Escape");
      await edit("ovens");
      await page.getByRole("button", { name: "Add an option" }).click();
      await page.keyboard.type("Third");
      await until((files) => assert.equal(panelOf(files, "ovens").data.items[2]?.name, "Third"), "They have it too");
      await page.getByRole("button", { name: "Third: more" }).click();
      await theirs(`model.panels.find(({ id }) => id === "ovens").data.items.pop()`);
      await page.locator(".or-ui-pop").waitFor({ state: "detached" });
      assert.equal(await page.locator(".or-options-grid [data-side]").count() > 0, true, "Its options are there still");
      await valid();
      await done();
    },

    async function two() {
      const { page, card, named, edit, until, undo, theirs, done } = await open("dashboard-two");
      await edit("sales");
      await named("The number").fill("1900");
      await theirs(`model.panels.find(({ id }) => id === "waste").data.value = 7; model.panels.find(({ id }) => id === "sales").data.vs = "vs Thursday"`);
      await card("waste").getByText(/^7%?$/).waitFor();
      assert.equal(await named("Compared to").inputValue(), "vs Thursday");
      assert.equal(await named("The number").evaluate((el) => el === document.activeElement), true, "The keyboard is where it was");
      await page.keyboard.type("5");
      await until((files) => {
        const [sales, waste] = ["sales", "waste"].map((id) => panelOf(files, id).data);
        assert.deepEqual([sales.value, sales.vs, waste.value], [19005, "vs Thursday", 7]);
      }, "Both have what they did");
      await undo();
      await until((files) => assert.deepEqual([panelOf(files, "sales").data.value, panelOf(files, "waste").data.value], [1900, 7]), "What's typed since theirs is a step of its own");
      await undo();
      await until((files) => {
        const [{ value, vs }, waste] = ["sales", "waste"].map((id) => panelOf(files, id).data);
        assert.deepEqual([value, vs, waste.value], [1840, "vs Thursday", 7]);
      }, "Undone, only mine");
      // One that goes while it's typed in.
      await theirs(`model.panels = model.panels.filter(({ id }) => id !== "sales")`);
      await card("sales").waitFor({ state: "detached" });
      await edit("waste");
      await named("Unit").fill("kg");
      await until((files) => assert.deepEqual([ids(files).includes("sales"), panelOf(files, "waste").data.unit], [false, "kg"]), "The others go on");
      await done();
    },

    async function phone() {
      const { page, press, card, named, until, valid, done } = await open("dashboard-phone", bakery(), {}, { width: 390, height: 780, hasTouch: true, isMobile: true });
      const { width } = await page.evaluate(() => ({ width: document.documentElement.scrollWidth }));
      assert.equal(width, 390, "Nothing's wider than the screen");
      await press("sales", "Sales today", "tap");
      await named("The number").tap();
      await named("The number").fill("99");
      await until((files) => assert.equal(panelOf(files, "sales").data.value, 99), "Typed in with a finger");
      assert.equal((await card("sales").boundingBox()).width > 380, true, "It has all of the width while it's open");
      await press("stock", "Rye flour", "tap");
      assert.equal(await page.evaluate(() => document.activeElement.value), "Rye flour");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      await valid();
      await done();
    },

    // One that follows a design system is as its reader has it, in light or dark, under a bar in the app's colors.
    async function designed() {
      const parts = [
        ".or-designed", ".or-panel", ".or-panel h3", ".or-figure", ".or-filter button", '.or-filter [aria-pressed="true"]',
        ".or-chart rect[fill*='series-1']", ".or-panel th", ".or-panel td", ".or-status",
      ];
      for (const [theme, { words, ground, card: own, bar }] of Object.entries(HARBOR)) {
        const { page, edit, menu, named, until, done } = await open("dashboard-designed", bakery(), { theme }, {}, harbor);
        const look = async (at) => Object.values((await looksOf(page, [at]))[at]).slice(0, 2);
        const editing = await looksOf(page, parts);
        assert.deepEqual([await look(".or-designed"), await look(".or-panel")], [[words, ground], [words, own]], theme);
        assert.equal((await look(".or-bar"))[1], bar);
        await menu("sales");
        assert.deepEqual(await look(".or-ui-pop"), [words, own], theme);
        await page.keyboard.press("Escape");
        await edit("sales");
        await named("The number").fill("1841");
        assert.equal((await look(".or-form select"))[0], words);
        await until((files) => assert.equal(panelOf(files, "sales").data.value, 1841), "Typed in");
        await page.evaluate(() => window.app.read(true));
        await page.locator(".or-designed .or-figure").first().waitFor();
        assert.deepEqual(await looksOf(page, parts), editing, `${theme}, in its reader`);
        await done();
      }
    },

    async function inAnApp() {
      const { page, edit, done } = await open("dashboard-in-an-app");
      for (const id of ["stock", "sales"]) {
        await edit(id);
        await itsOwn(page, id);
      }
      await done();
    },

    async function withoutSome() {
      // What the app has no place for, nobody is asked for.
      const { page, card, edit, menu, done } = await open("dashboard-without", bakery(), { panels: { without: ["limits", "questions", "export", "begins"], theirs: ["note"] } });
      const there = async (...labels) => Promise.all(labels.map((label) => page.getByLabel(label).count()));
      await edit("stock");
      assert.deepEqual(await there("Offer the rows as a file", "A click on a row asks"), [0, 0]);
      await edit("week");
      assert.deepEqual(await there("Kind of chart", "Goal", "Bad at", "A click on a mark asks"), [1, 1, 0, 0]);
      await edit("product");
      assert.deepEqual(await there("Several values at once", "Begins with"), [1, 0]);
      await menu("week");
      await page.locator(".or-ui-row", { hasText: "Duplicate" }).waitFor();
      assert.equal(await page.locator(".or-ui-row", { hasText: "Add a button that asks" }).count(), 0);
      await page.keyboard.press("Escape");
      assert.equal(await card("note").count(), 1);
      await done();
    },

    async function itsOwnPage() {
      // One that draws itself is changed as a page is, and its datasets in their file.
      const html = `<!doctype html>\n<title>Mine</title>\n<h1>Signups</h1>\n<div id="bars"></div>\n<script>bars.textContent = "drawn"</script>\n`;
      const files = { [FILE]: `${JSON.stringify({ layout: "html", datasets: { signups: { file: "data/signups.csv" } } }, null, 2)}\n`, "data/signups.csv": "week,n\n1,4\n", "index.html": html };
      const { page, until, now, done } = await app("dashboard-html", files, { draws: true });
      const { press } = hand(page);
      await press("Signups");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", by week");
      await page.keyboard.press("Escape");
      await until((files) => assert.equal(files["index.html"], html.replace("Signups", "Signups, by week")), "Typed in, as any page");
      await page.getByRole("button", { name: "See the preview" }).click();
      await page.locator(".or-shown iframe[data-drawn=dashboard]").waitFor();
      await page.getByRole("button", { name: "Files" }).click();
      const file = (name) => page.locator(".or-names").getByRole("button", { name }).click();
      const code = page.locator(".or-text");
      await file("data/signups.csv");
      await code.fill("week,n\n1,5\n");
      await file(FILE);
      await code.fill('{ "layout": "html" }');
      await page.getByText("Not kept yet").waitFor();
      assert.equal((await now())[FILE], files[FILE], "A dashboard has datasets");
      await code.fill('{ "layout": "html", "datasets": {} }');
      await until((files) => assert.deepEqual([files[FILE], files["data/signups.csv"]], ['{ "layout": "html", "datasets": {} }', "week,n\n1,5\n"]), "Changed, as they're written");
      for (let i = 0; i < 9 && (await page.getByRole("button", { name: /^Undo/ }).isEnabled()); i++) await page.getByRole("button", { name: /^Undo/ }).click();
      await until((now) => assert.deepEqual(now, files), "All undone");
      await done();
    },
  ];
  await beside(app, tests);
  console.log("A dashboard's panels typed in, moved, added and asked for, by two people and with a finger, passed");
}
await alone(import.meta.url, dashboardTest);
