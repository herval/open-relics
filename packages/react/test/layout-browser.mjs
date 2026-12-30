// A whiteboard's pages, changed by hand in Chrome.
import assert from "node:assert/strict";
import { pagesOf, boardFrom } from "../dist/board.js";
import { drag, editorApp, LINE_END, rowsOf } from "./editor-app.mjs";
import { validate } from "./packages.mjs";

const flow = {
  "board.json": '{"v": 1, "title":"Flow",  "order": ["cart", "pay"], "later": {"kept":  1}}\n',
  "rows.json": `{
  "elements/cart": {"type":"shape", "x":0, "y":0, "w":220, "h":120, "text":"Cart", "later":[1,  2]},
  "elements/pay": { "type": "shape", "x": 440, "y": 0, "w": 220, "h": 120, "text": "Pay" },
  "elements/a1": { "type": "arrow", "from": "cart", "to": "pay", "label": "continue" },
  "elements/note": { "type": "note", "x": 0, "y": 300, "w": 180, "h": 180, "text": "Ask", "locked": true }
}
`,
};
const pagesIn = (files) =>
  pagesOf(boardFrom(new Map([["board.json", JSON.parse(files["board.json"])], ...Object.entries(rowsOf(files))])));
const namesIn = (files) => pagesIn(files).map((p) => p.name);

export async function layoutTest(browser) {
  const open = await editorApp(browser);

  async function pages() {
    const on = await open("pages", flow);
    const { page, frame, until, undo } = on;
    const button = frame.locator("#pages");
    const list = frame.getByRole("menu", { name: "Pages" });
    const item = (name) => list.getByRole("menuitem", { name });
    const go = (name) => list.getByRole("menuitemradio", { name, exact: true });
    const isAt = (name) => frame.getByRole("button", { name: `Page: ${name}`, exact: true }).waitFor();
    const drawn = () => frame.locator("#stage [data-id]").evaluateAll((all) => all.map((g) => g.dataset.id).sort());
    await frame.locator('[data-id="cart"]').waitFor();
    const was = await on.now();

    // There's a list of them with one page too. A new one has its name there to be typed over.
    await isAt("Page 1");
    await button.click();
    await item("Add page").click();
    await isAt("Page 2");
    assert.deepEqual(await drawn(), []);
    await page.keyboard.type("Refunds ");
    await page.keyboard.press("Enter");
    await isAt("Refunds");
    await list.waitFor({ state: "detached" });
    const added = await until((now) => {
      const { pages } = rowsOf(now)["board/pages"];
      assert.deepEqual(Object.values(pages), [{ name: "Refunds", at: 1 }]);
      // The rest of the file is as it was written.
      assert.ok(now["rows.json"].startsWith(was["rows.json"].slice(0, -3)), now["rows.json"]);
      assert.equal(now["board.json"], was["board.json"]);
      return now;
    }, "A page");
    validate(added);

    // What's picked goes to another one, with the arrow between them. What's locked stays.
    await page.keyboard.press("PageUp");
    await isAt("Page 1");
    await frame.locator("#board").focus();
    await page.keyboard.press("ControlOrMeta+a");
    await frame.getByRole("toolbar", { name: "Selected" }).getByRole("button", { name: "More" }).click();
    await frame.getByRole("menuitem", { name: "Move to page" }).click();
    await frame.getByRole("menuitem", { name: "Refunds" }).click();
    const refunds = Object.keys(rowsOf(added)["board/pages"].pages)[0];
    await until((now) => {
      const rows = rowsOf(now);
      assert.deepEqual(
        ["cart", "pay", "a1", "note"].map((id) => rows[`elements/${id}`].page),
        [refunds, refunds, refunds, undefined],
      );
      assert.deepEqual([rows["elements/a1"].from, rows["elements/a1"].to], ["cart", "pay"]);
    }, "On the other page");
    assert.deepEqual(await drawn(), ["note"]);
    await frame.getByRole("button", { name: "Go there" }).click();
    await isAt("Refunds");
    assert.deepEqual(await drawn(), ["a1", "cart", "pay"]);

    // A copy has all of it, and is right after it.
    await button.click();
    await go("Refunds").click({ button: "right" });
    await list.waitFor();
    await item("Duplicate").click();
    await isAt("Refunds copy");
    const copied = await until((now) => {
      assert.deepEqual(namesIn(now), ["Page 1", "Refunds", "Refunds copy"]);
      return now;
    }, "A copy");
    validate(copied);
    assert.equal((await drawn()).length, 3);

    // Moved among the others: dragged, by its keys, and from its menu.
    await button.click();
    await drag(page, go("Refunds copy"), [0, -90]);
    await until((now) => assert.deepEqual(namesIn(now), ["Refunds copy", "Page 1", "Refunds"]), "Dragged");
    await go("Refunds copy").focus();
    await page.keyboard.press("Alt+ArrowDown");
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1", "Refunds copy", "Refunds"]), "By its keys");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await item("Move later").click();
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1", "Refunds", "Refunds copy"]), "From its menu");
    validate(await on.now());

    // Named where it is: Escape leaves it as it was, and a press elsewhere keeps what's typed.
    await go("Refunds copy").focus();
    await page.keyboard.press("F2");
    await page.keyboard.type("No");
    await page.keyboard.press("Escape");
    await isAt("Refunds copy");
    await button.click();
    await page.keyboard.press("F2");
    await page.keyboard.type("Returns");
    await frame.locator("#board").click({ position: { x: 20, y: 600 } });
    await isAt("Returns");

    // Deleted, with its elements kept in the file, and back again.
    await button.click();
    await page.keyboard.press("Delete");
    await isAt("Refunds");
    const [kept] = await until((now) => {
      assert.deepEqual(namesIn(now), ["Page 1", "Refunds"]);
      return Object.entries(rowsOf(now)["board/pages"].pages).filter(([, p]) => p.gone);
    }, "Deleted");
    assert.equal(Object.values(rowsOf(await on.now())).filter((row) => row.page === kept[0]).length, 3);
    validate(await on.now());
    await frame.getByRole("button", { name: "Undo", exact: true }).last().click();
    await isAt("Returns");
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1", "Refunds", "Returns"]), "Back again");
    // The first one is always there.
    await button.click();
    await go("Page 1").focus();
    await page.keyboard.press("Delete");
    assert.equal(await list.getByRole("menuitemradio").count(), 3);
    await page.keyboard.press("Escape");

    // Undone, it shows the page where it was.
    await frame.locator("#board").focus();
    const steps = [...Array(4).fill("Refunds copy"), "Refunds", "Page 1", "Page 2", "Page 1"];
    for (const [i, at] of steps.entries()) {
      await undo();
      await isAt(at).catch(() => assert.fail(`It isn't on ${at} after ${i + 1} steps back`));
    }
    await until((now) => assert.deepEqual(now, was), "All of it undone");
    await isAt("Page 1");
    await on.done();
  }

  // Somebody else deletes the page that you're on, whatever you're doing there.
  async function gone() {
    const on = await open("gone", {
      "board.json": '{ "v": 1, "title": "Three pages" }\n',
      "rows.json": JSON.stringify(
        {
          "board/pages": { pages: { p2: { name: "Two", at: 1 }, p3: { name: "Three", at: 2 } } },
          "elements/a": { type: "shape", x: 0, y: 0, w: 200, h: 100, text: "A" },
          "elements/b": { type: "shape", x: 0, y: 0, w: 200, h: 100, text: "B", page: "p2" },
          "elements/c": { type: "shape", x: 0, y: 0, w: 200, h: 100, text: "C", page: "p3" },
        },
        null,
        2,
      ),
    });
    const { page, frame, until } = on;
    const list = frame.getByRole("menu", { name: "Pages" });
    const isAt = (name) => frame.getByRole("button", { name: `Page: ${name}`, exact: true }).waitFor();
    const goTo = async (name) => {
      await frame.locator("#pages").click();
      await list.getByRole("menuitemradio", { name }).click();
      await isAt(name);
    };
    const theirs = (id, said) =>
      page.evaluate(
        ([id, said]) => {
          const { files } = window.app;
          const rows = JSON.parse(files["rows.json"]);
          Object.assign(rows["board/pages"].pages[id], said);
          window.app.set({ ...files, "rows.json": JSON.stringify(rows, null, 2) });
        },
        [id, said],
      );
    await frame.locator('[data-id="a"]').waitFor();

    // In the middle of a word: what's typed until then is kept with the page.
    await goTo("Two");
    await frame.locator('[data-id="b"]').dblclick();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type("ee");
    await theirs("p2", { gone: true });
    await isAt("Page 1");
    await frame.getByText("Somebody else deleted “Two”.").waitFor();
    await page.keyboard.type("x");
    await frame.locator('[data-id="a"]').waitFor();
    await until((now) => assert.equal(rowsOf(now)["elements/b"].text, "Bee"), "Typed until then");
    await theirs("p2", { gone: false });

    // In the middle of a drag.
    await page.keyboard.press("Escape");
    await goTo("Two");
    const { x, y } = await frame.locator('[data-id="b"]').boundingBox();
    const was = await on.now();
    await page.mouse.move(x + 30, y + 30);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 90, { steps: 4 });
    await theirs("p2", { gone: true });
    await isAt("Page 1");
    await page.mouse.move(x + 90, y + 120, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    await until((now) => assert.equal(rowsOf(now)["elements/b"].y, rowsOf(was)["elements/b"].y), "It stays");
    assert.equal(rowsOf(await on.now())["elements/a"].x, 0);

    // While it's being named, or has its menu open. The list goes on without it.
    await frame.locator("#pages").click();
    await list.getByRole("menuitemradio", { name: "Three" }).focus();
    await page.keyboard.press("F2");
    await page.keyboard.type("3");
    await theirs("p3", { gone: true });
    await page.keyboard.press("Enter");
    await list.waitFor({ state: "detached" });
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1"]), "Named, and gone all the same");
    await theirs("p3", { name: "Three", gone: false });
    await frame.locator("#pages").click();
    await list.getByRole("menuitemradio", { name: "Three" }).click({ button: "right" });
    await list.getByRole("menuitem", { name: "Rename" }).waitFor();
    await theirs("p3", { gone: true });
    await list.getByRole("menuitem", { name: "Add page" }).waitFor();
    assert.equal(await list.getByRole("menuitemradio").count(), 1);
    // Another one of theirs is in it as it comes.
    await theirs("p2", { gone: false, name: "Two again" });
    await list.getByRole("menuitemradio", { name: "Two again" }).waitFor();
    await on.done();
  }

  // With a finger: everything is 44 pixels high.
  async function phone() {
    const on = await open("phone-pages", flow, { theme: "dark" }, { width: 390, height: 800, hasTouch: true });
    const { page, frame, until, undo } = on;
    const list = frame.getByRole("menu", { name: "Pages" });
    await frame.locator('[data-id="cart"]').waitFor();
    const was = await on.now();
    const large = async () => {
      for (const one of await list.locator("button, input").all()) {
        const { x, width, height } = await one.boundingBox();
        assert.ok(height >= 42 && width >= 44 && x >= 0 && x + width <= 390, `${width} by ${height} at ${x}`);
      }
    };
    await frame.locator("#pages").tap();
    await large();
    await list.getByRole("menuitem", { name: "Add page" }).tap();
    await list.getByRole("textbox", { name: "Name of the page" }).waitFor();
    await large();
    await page.keyboard.type("Refunds");
    // A tap on another page keeps the name, and goes there.
    await list.getByRole("menuitemradio", { name: "Page 1" }).tap();
    await frame.locator('[data-id="cart"]').waitFor();
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1", "Refunds"]), "Named");
    await frame.locator("#pages").tap();
    await list.getByRole("menuitem", { name: "More" }).last().tap();
    await large();
    await list.getByRole("menuitem", { name: "Move earlier" }).tap();
    await until((now) => assert.deepEqual(namesIn(now), ["Refunds", "Page 1"]), "Moved");
    await page.keyboard.press("Escape");
    await undo(3);
    await until((now) => assert.deepEqual(now, was), "Undone");
    await on.done();
  }

  await Promise.all([pages(), gone(), phone()]);
  console.log("A whiteboard's pages passed");
}
