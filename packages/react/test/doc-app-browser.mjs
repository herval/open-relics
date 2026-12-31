// What an app adds to the doc's editor, used by hand in Chrome: marks on its words, which are never in the Markdown.
import assert from "node:assert/strict";
import { alone, beside, itsOwn, LINE_END, LINE_START, mac } from "./editor-app.mjs";
import { docApp } from "./doc-browser.mjs";

export async function docAppTest(browser) {
  const { open, start } = await docApp(browser);
  // Each mark as it's drawn: its class, and the words in it.
  const drawn = (page) =>
    page.evaluate(() => {
      const out = {};
      for (const el of document.querySelectorAll(".or-paper [data-o]:not([data-f])")) out[el.dataset.o] = (out[el.dataset.o] ?? "") + (el.dataset.b ? `<${el.dataset.is}>` : el.textContent);
      return out;
    });
  // Safari's engine has a line's end after a row's words too.
  const texts = async (rows) => (await rows.allInnerTexts()).map((text) => text.trim());
  const has = (on, what, all) => on.until(async () => assert.deepEqual(await drawn(on.page), all), what);
  const add = (on, more) => on.page.evaluate((more) => window.app.add(more), more);

  async function marks() {
    const md = "# The plan\n\nThe *new* **budget is** due soon.\n\n> 💡 Mind the gap\n\n| Who | What |\n| --- | --- |\n| Ana | the \\| bar |\n\n```js\nlet a = 1;\n```\n";
    const on = await start(md, {
      ways: {
        marks: [
          { key: "a", says: "new budget is", className: "app-mark", title: "Ana said something", data: { c: "7", b: "no" }, style: { "--hue": "40" } },
          { key: "b", says: "budget is due" },
          { key: "c", md: "the \\| bar" },
          { key: "d", says: "a = 1" },
          { key: "e", md: "**budget is** due soon.\n\n> 💡 Mind" },
        ],
      },
    });
    const { page, k, says } = on;
    const all = { a: "new budget is", b: "budget is due", c: "the | bar", d: "a = 1", e: "budget is due soon.💡 Mind" };
    await has(on, "each where it is", all);
    const [first] = await page.locator('[data-o="a"]').all();
    assert.deepEqual(
      await first.evaluate((el) => [el.className, el.title, el.dataset.c, el.dataset.b, el.style.getPropertyValue("--hue"), el.parentElement.localName]),
      ["app-mark", "Ana said something", "7", undefined, "40", "em"],
    );
    // What the app is told of the doc.
    assert.deepEqual(
      await page.evaluate(() => window.app.lines.map(({ id: _, things: __, names: ___, ...line }) => line)),
      [
        { kind: "text", text: "The plan" },
        { kind: "text", text: "The new budget is due soon." },
        { kind: "text", text: "💡 Mind the gap", sign: 3 },
        { kind: "text", cell: [0, 0], text: "Who" },
        { kind: "text", cell: [0, 1], text: "What" },
        { kind: "text", cell: [1, 0], text: "Ana" },
        { kind: "text", cell: [1, 1], text: "the | bar" },
        { kind: "code", lang: "js", text: "let a = 1;" },
      ],
    );
    // Typed before it, and in it: it's marked for as long as the app finds it.
    await on.at("The new");
    await k.type(" Really.");
    await says("typed after", md.replace("soon.", "soon. Really."));
    const { e: __, ...left } = all;
    await has(on, "all but the one that it was typed in", left);
    await k.press(LINE_START);
    for (let i = 0; i < 7; i++) await k.press("ArrowRight");
    await k.type("er");
    await says("typed in one", md.replace("*new*", "*newer*").replace("soon.", "soon. Really."));
    const { a: _, ...rest } = left;
    await has(on, "one that isn't found any more", rest);
    await k.press("Backspace");
    await k.press("Backspace");
    await has(on, "and is again", left);
    await k.type("s");
    await says("the caret stays where it was", md.replace("*new*", "*news*").replace("soon.", "soon. Really."));
    await k.press("Backspace");
    // The app marks others: what's selected stays so.
    await k.press("Shift+ArrowRight");
    await k.press("Shift+ArrowRight");
    await add(on, { marks: [{ key: "x", says: "ew bud", className: "app-other" }] });
    await has(on, "another", { x: "ew bud" });
    assert.equal(await page.evaluate(() => String(getSelection())), " b");
    await k.type("-B");
    await says("in its place, looking as what was before it", md.replace("*new* **budget", "*new*_-B_**udget").replace("soon.", "soon. Really."));
    await add(on, { marks: [] });
    await has(on, "none", {});
    await on.done();
  }

  // Words that are suggested instead stand after those that they're for.
  async function suggested() {
    const md = "One **two** three.\n\nLast words\n";
    const on = await start(md, { ways: { marks: [{ key: "s", md: "**two** three", after: "four five" }, { key: "t", md: "words", after: "ones" }] } });
    const { page, k, says } = on;
    const line = on.paper.locator("[data-w]").first();
    await on.until(async () => assert.equal(await line.innerText(), "One two threefour five."), "both");
    await has(on, "what it's for", { s: "two three", t: "words" });
    // The caret goes over them as over one letter, and is never in them.
    await on.at("One");
    for (let i = 0; i < 3; i++) await k.press("ArrowLeft");
    await k.type("!");
    await says("before", md.replace("three.", "thre!e."));
    await k.press("Backspace");
    await k.press("ArrowRight");
    await k.type(" and");
    await says("right after what it's for", md.replace("three.", "three and."));
    await on.at("Last");
    await k.type(" too");
    await says("at the end of a line", "One **two** three and.\n\nLast words too\n");
    await k.press(LINE_START);
    await k.press(`Shift+${LINE_END}`);
    await k.type("All");
    await says("the whole line", "One **two** three and.\n\nAll\n");
    await on.until(async () => assert.equal(await on.paper.locator("ins").count(), 1), "gone with it");
    // The app takes it as it's suggested.
    await on.theirs("**two** three", "four five");
    await on.until(async () => assert.equal(await line.innerText(), "One four five and."), "taken");
    assert.equal(await on.paper.locator("[data-o]").count(), 0);
    await on.done();
  }

  // What has no line to type in is marked whole.
  async function whole() {
    const on = await start("```math\nx^2\n```\n\n![A dot](dot.svg)\n\nText\n", { ways: { marks: [{ key: "m", says: "x^2", className: "app-mark", data: { c: "1" } }, { key: "p", md: "![A dot](dot.svg)" }] } });
    await has(on, "a formula and a picture", { m: "<math>", p: "<picture>" });
    assert.deepEqual(await on.page.locator('[data-o="m"]').evaluate((el) => [el.className, el.dataset.c]), ["or-b app-mark", "1"]);
    await on.done();
  }

  // Names of the app's own after an @: each is one sign to whoever types, and the letters that it's written with to the doc.
  const NAMES = [
    { name: "claude", label: "Claude", says: "An agent" },
    { name: "claude-code", label: "Claude Code" },
    { name: "note:abc", label: "The plan" },
    { name: "board/sales", label: "Sales" },
  ];
  const chips = (page) => page.locator(".or-paper [data-n]").evaluateAll((all) => all.map((one) => one.textContent));
  async function names() {
    const md = "Ask @claude and @note:abc, not @nobody or me@claude.\n\n(@board/sales) \\@claude and `@claude` or **@claude-code**\n\n| Who |\n| --- |\n| @claude |\n";
    const on = await start(md, { ways: { names: NAMES, shows: true, marks: [{ key: "m", says: "Ask @cl" }] } });
    const { page, k, says } = on;
    const shows = (what, all) => on.until(async () => assert.deepEqual(await chips(page), all), what);
    const all = ["Claude", "The plan", "Sales", "Claude Code", "Claude"];
    await shows("those that there are", all);
    assert.equal(await page.locator(".app-name").first().getAttribute("title"), "An agent");
    // A mark on some of its letters is on all of it, and the app is told which letters they are.
    await has(on, "marked whole", { m: "Ask Claude" });
    assert.deepEqual(
      await page.evaluate(() => window.app.lines.map(({ text, names }) => names.map(([from, to]) => text.slice(from, to)))),
      [["@claude", "@note:abc"], ["@board/sales", "@claude-code"], [], ["@claude"]],
    );
    await page.locator("[data-n]").nth(1).click();
    assert.deepEqual(await page.evaluate(() => window.app.opened), ["note:abc span"]);
    // The caret goes over it as over one letter. Backspace takes it whole, and it's there again when that's undone.
    await on.at("Ask");
    await k.press(LINE_START);
    for (let i = 0; i < 5; i++) await k.press("ArrowRight");
    await k.type("!");
    await says("typed after it", md.replace("Ask @claude", "Ask @claude!"));
    await k.press("Backspace");
    await k.press("Backspace");
    await says("taken out whole", md.replace("Ask @claude", "Ask "));
    await shows("without it", all.slice(1));
    await k.type("you");
    await says("on from there", md.replace("Ask @claude", "Ask you"));
    await on.undo(4);
    await says("undone", md);
    await shows("all of them again", all);
    // Selected with what's around it.
    await k.press(LINE_START);
    for (let i = 0; i < 6; i++) await k.press("Shift+ArrowRight");
    await k.type("Hi");
    await says("typed over it", md.replace("Ask @claude ", "Hi"));
    await on.undo();
    // One that isn't there any more is words, and one that's new is a name.
    await add(on, { names: [{ name: "nobody", label: "Somebody" }, { name: "claude", label: "Clyde" }] });
    await shows("others", ["Clyde", "Somebody", "Clyde"]);
    await says("none of that is in the doc", md);
    await on.done();
  }

  // Somebody types one by hand, or picks it from the list.
  async function named() {
    const on = await start("One\n\n| Who | What |\n| --- | --- |\n| Ana |  |\n\n```js\nlet a;\n```\n", { ways: { names: NAMES, shows: true } });
    const { page, k, says } = on;
    const rest = "\n\n| Who | What |\n| --- | --- |\n| Ana |  |\n\n```js\nlet a;\n```\n";
    const list = page.getByRole("listbox");
    const shows = (what, all) => on.until(async () => assert.deepEqual(await chips(page), all), what);
    await on.at("One");
    await k.type(" @cl");
    await list.waitFor();
    assert.equal(await list.getAttribute("aria-label"), "Who and what");
    assert.deepEqual(await texts(list.getByRole("option")), ["Claude\nAn agent", "Claude Code"]);
    await k.press("ArrowDown");
    await k.press("Enter");
    await says("picked", "One @claude-code" + rest);
    await shows("as the app has it", ["Claude Code"]);
    assert.deepEqual(await page.evaluate(() => window.app.picked), [["claude-code", undefined]]);
    await k.type("and @plan");
    await list.getByRole("option", { name: "The plan" }).click();
    await says("by a click", "One @claude-code and @note:abc" + rest);
    await k.type("so");
    await says("typed on", "One @claude-code and @note:abc so" + rest);
    // By its whole name and a space. Until then it's letters, that could be another's.
    await k.type(" @claude");
    await shows("still letters", ["Claude Code", "The plan"]);
    await k.type("-code");
    await k.press("Escape");
    assert.equal(await list.count(), 0);
    await k.press("ArrowLeft");
    await shows("the caret is in it", ["Claude Code", "The plan"]);
    await k.press("ArrowRight");
    await k.type(" ");
    await shows("the longer one", ["Claude Code", "The plan", "Claude Code"]);
    await k.type("@The plan ");
    await says("by what it's called", "One @claude-code and @note:abc so @claude-code @note:abc" + rest);
    await k.type("(@claude");
    await k.press("Escape");
    await k.press(LINE_START);
    await shows("the caret has left it", ["Claude Code", "The plan", "Claude Code", "The plan", "Claude"]);
    await k.press(LINE_END);
    await k.type(") x@claude @none ");
    await shows("neither of these is one", ["Claude Code", "The plan", "Claude Code", "The plan", "Claude"]);
    const line = "One @claude-code and @note:abc so @claude-code @note:abc (@claude) x@claude @none";
    await says("all as it was typed", line + rest);
    // In a cell too, and not in code.
    await k.press("ArrowDown");
    await on.at("Ana");
    await k.press("Tab");
    await k.type("@sal");
    await list.waitFor();
    assert.deepEqual(await page.evaluate(() => window.app.typed), ["sal", [1, 1]]);
    await k.press("Tab");
    await says("in a cell", line + rest.replace("Ana |  |", "Ana | @board/sales |"));
    assert.deepEqual(await page.evaluate(() => window.app.picked.at(-1)), ["board/sales", [1, 1]]);
    await on.at("let a");
    await k.type(" @claude ");
    assert.equal(await list.count(), 0);
    await says("in code", line + rest.replace("Ana |  |", "Ana | @board/sales |").replace("let a;", "let a; @claude "));
    await shows("letters there", ["Claude Code", "The plan", "Claude Code", "The plan", "Claude", "Sales"]);
    await on.done();
  }
  // Somebody else changes the line while the list is open, and the doc is copied from and put in again.
  async function others() {
    const on = await start("One [[Status: Done]] and [[2026-12-15]]\n\nTwo @claude\n", { ways: { names: NAMES, shows: true } });
    const { page, k, says } = on;
    assert.deepEqual(await page.locator(".or-paper [data-t]").allInnerTexts(), ["Done", "2026-12-15"]);
    const list = page.getByRole("listbox");
    await on.at("One");
    await k.type(" @cl");
    await list.waitFor();
    await on.theirs("One", "Number one");
    await k.type("a");
    await list.getByRole("option", { name: "Claude Code" }).waitFor();
    await k.press("Enter");
    await says("where it was", "Number one [[Status: Done]] and [[2026-12-15]] @claude\n\nTwo @claude\n");
    await k.press("Shift+ArrowLeft");
    await k.press("Shift+ArrowLeft");
    const copied = await page.evaluate(() => {
      const e = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      document.querySelector("article").dispatchEvent(e);
      return Object.fromEntries(["text/plain", "text/markdown"].map((type) => [type, e.clipboardData.getData(type)]));
    });
    assert.deepEqual(copied, { "text/plain": "@claude", "text/markdown": "@claude" });
    // Firefox hands a paste that a script makes over empty.
    if (engine === "firefox") return on.done();
    await on.at("Two");
    await k.type(" and ");
    await on.paste({ "text/markdown": "@note:abc" });
    await says("put in", "Number one [[Status: Done]] and [[2026-12-15]] @claude\n\nTwo @claude and @note:abc\n");
    await k.press("Enter");
    await on.until(async () => assert.deepEqual(await chips(page), ["Claude", "Claude", "The plan"]), "one too");
    await on.done();
  }

  const did = (on, what, all) => on.until(async () => assert.deepEqual(await on.page.evaluate(() => window.app.did.splice(0)), all), what);
  const chrome = { bare: true, cards: true };
  // The page around it, which has the room for the buttons beside a block.
  const room = (on) => on.page.addStyleTag({ content: ".or-editor { box-sizing: border-box; padding: 0 64px }" });
  // A line that's only a link to a file is one thing: it's taken whole, as a picture is.
  async function cards() {
    const md = "One\n\n[Budget.csv](files/budget.csv)\n\nSee [the plan](files/plan.pdf) too\n\n- [In a list](files/list.pdf)\n\n[Elsewhere](https://example.com/)\n\nLast\n";
    const on = await start(md, { ways: { ...chrome, marks: [{ key: "a", says: "Budget" }], menu: ["Comment on it"] } });
    const { page, k, says } = on;
    await room(on);
    const card = page.locator('[data-is="card"]');
    assert.deepEqual(await page.locator(".app-card").allInnerTexts(), ["Budget.csv"]);
    await has(on, "marked whole", { a: "<card>" });
    assert.deepEqual(await page.evaluate(() => window.app.lines.filter(({ card }) => card).map(({ card, text }) => [card, text])), [["files/budget.csv", "Budget.csv"]]);
    // A press on it is the app's.
    await page.locator(".app-card").click();
    assert.deepEqual(await page.evaluate(() => window.app.opened.splice(0)), ["files/budget.csv"]);
    // The keyboard goes over it, and takes it first.
    await on.at("One");
    await k.press("ArrowDown");
    await on.until(async () => assert.equal(await card.getAttribute("data-on"), ""), "taken");
    await k.press("ArrowDown");
    await k.type("Now ");
    await says("typed in the line after it", md.replace("See", "Now See"));
    await k.press(LINE_START);
    await k.press("ArrowUp");
    await k.press("Enter");
    await k.type("Under");
    await says("a line under it", md.replace("See", "Under\n\nNow See"));
    await on.undo(3);
    await says("as it was", md);
    // Copied whole, taken out, and put in again.
    await on.at("One");
    await k.press("ArrowDown");
    const copied = await page.evaluate(() => {
      const e = new ClipboardEvent("cut", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
      document.querySelector("article").dispatchEvent(e);
      return e.clipboardData.getData("text/markdown");
    });
    assert.equal(copied, "[Budget.csv](files/budget.csv)");
    await says("cut", md.replace("[Budget.csv](files/budget.csv)\n\n", ""));
    if (engine === "firefox") await on.undo();
    else {
      await on.at("Last");
      await k.press("Enter");
      await on.paste({ "text/markdown": copied });
      await says("put in elsewhere", md.replace("[Budget.csv](files/budget.csv)\n\n", "") + "\n[Budget.csv](files/budget.csv)\n");
      await k.type("After");
      await says("typed after it", md.replace("[Budget.csv](files/budget.csv)\n\n", "") + "\n[Budget.csv](files/budget.csv)\n\nAfter\n");
    }
    // Its menu has what the app adds first, and nothing to turn it into.
    await card.hover();
    await page.getByRole("button", { name: "Block menu" }).click();
    const menu = page.getByRole("menu", { name: "Block" });
    assert.deepEqual((await texts(menu.getByRole("menuitem"))).slice(0, 3), ["Comment on it", "Side", "Duplicate\n" + (mac ? "⌘D" : "Ctrl+D")]);
    await menu.getByRole("menuitem", { name: "Comment on it" }).click();
    await did(on, "of that one", [["Comment on it", "text", "[Budget.csv](files/budget.csv)"]]);
    // An app that shows them no more: a line to type in.
    await add(on, { cards: false });
    await on.until(async () => assert.equal(await card.count(), 0), "a line");
    await on.at("Budget");
    await k.type(" is here");
    await on.until(({ "doc.md": now }) => assert.match(now, /\[Budget\.csv(?: is here\]\(files\/budget\.csv\)|\]\(files\/budget\.csv\) is here)/), "typed in it");
    await on.done();
  }
  // A picture's description under it, and what an app says of it in the braces.
  async function captions() {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>';
    const md = "Before\n\n![A box](files/box.svg){data=box.json}\n\n![](files/box.svg){width=90 align=center data=box.json}\n\nAfter\n";
    const on = await start({ "doc.md": md, "files/box.svg": svg }, { ways: { captions: true, bare: true } });
    const { page, k, says } = on;
    const fields = page.getByRole("textbox", { name: "Description" });
    assert.deepEqual(await fields.evaluateAll((all) => all.map(({ value }) => value)), ["A box", ""]);
    await fields.first().click();
    await k.press(LINE_END);
    await k.type(" of tea ");
    await says("typed", md.replace("A box", "A box of tea "));
    await k.press("Enter");
    await k.type("Next");
    await says("a line after it", md.replace("A box", "A box of tea").replace("box.json}\n", "box.json}\n\nNext\n"));
    await on.undo(6);
    await says("as it was", md);
    // Its width is another, and all else that's said of it stays.
    await page.locator(".or-pic").last().hover();
    const grip = await page.locator(".or-size").last().boundingBox();
    await page.mouse.move(grip.x + 8, grip.y + 8);
    await page.mouse.down();
    await page.mouse.move(grip.x + 18, grip.y + 8, { steps: 4 });
    await page.mouse.up();
    await says("wider", md.replace("width=90", "width=110"));
    const width = () => page.locator(".or-pic").last().evaluate((el) => el.offsetWidth);
    assert.equal(await width(), 110);
    await fields.last().fill("Two [boxes]");
    assert.equal(await width(), 110);
    await says("described", md.replace("![](files/box.svg){width=90", "![Two \\[boxes\\]](files/box.svg){width=110"));
    await on.done();
  }
  // A cell with a list in it, which Markdown has none for: each sign is one thing to whoever types, and letters to the doc.
  async function lists() {
    const table = (...cells) => `| Who | What |\n| --- | --- |\n${cells.map((cell) => `| Ana | ${cell} |\n`).join("")}`;
    const md = table("Keep:<br>- [ ] one<br>- [x] **two**<br>1. a<br>1. b<br>  - c", "- so<br>- on", "- 5 or `- 6`", "\\- not one<br>-");
    const on = await start(md, { ways: { lists: true, marks: [{ key: "m", says: "one" }] } });
    const { page, k, says } = on;
    // The WebKit that tests are run in says of no key that it's for a line in the line.
    const br = () => (engine === "webkit" ? page.evaluate(() => document.execCommand("insertLineBreak")) : k.press("Shift+Enter"));
    const cell = (row) => page.locator(`[data-w="${row},1"]`);
    // What a cell shows: a sign between angle brackets, with how far in it is.
    const shows = (what, row, all) =>
      on.until(async () => {
        const now = await cell(row).evaluate((el) =>
          [...el.childNodes].map((node) => {
            if (node.dataset?.n !== "sign") return node.textContent;
            const box = node.querySelector("input");
            return `<${box ? (box.checked ? "x" : "_") : node.textContent}${node.style.getPropertyValue("--depth") === "0" ? "" : ` ${node.style.getPropertyValue("--depth")}`}>`;
          }).join(""),
        );
        assert.equal(now, all);
      }, what);
    await shows("each as what it is", 1, "Keep:\n<_>one\n<x>two\n<1.>a\n<2.>b\n<• 1>c");
    await shows("all of it a list", 2, "<•>so\n<•>on");
    await shows("one that starts with a price", 3, "<•>5 or - 6");
    await shows("escaped, and a sign with nothing after it", 4, "- not one\n-");
    assert.deepEqual(await page.evaluate(() => window.app.lines.filter(({ signs }) => signs).map(({ text, signs }) => signs.map(([a, b]) => text.slice(a, b)))), [
      ["- [ ] ", "- [x] ", "1. ", "1. ", "  - "],
      ["- ", "- "],
      ["- "],
    ]);
    // Ticked at its box, which is one step to undo. The keyboard stays where it was.
    const boxes = cell(1).getByRole("checkbox");
    await cell(3).click();
    await boxes.first().click();
    await says("done", md.replace("[ ]", "[x]"));
    await boxes.last().click();
    await says("not done", md.replace("[ ]", "[x]").replace("[x] **", "[ ] **"));
    await on.undo(2);
    await says("as it was", md);
    // The words of an item start after its sign, wherever the caret comes from.
    await cell(2).click({ position: { x: 45, y: 20 } });
    await k.press(LINE_START);
    await k.type("And ");
    await says("typed at its start", md.replace("- so", "- And so"));
    await on.undo();
    await cell(2).click({ position: { x: 8, y: 20 } });
    await k.type("!");
    await says("beside its sign", md.replace("- so", "- !so"));
    await k.press("ArrowDown");
    await k.press(LINE_START);
    await k.press("ArrowLeft");
    await k.type("?");
    await says("on to the line over it", md.replace("- so", "- !so?"));
    await k.press("ArrowRight");
    await k.type("so ");
    await says("and back", md.replace("- so<br>- on", "- !so?<br>- so on"));
    // One line, with Delete at the end of the first.
    await k.press("ArrowUp");
    await k.press(LINE_END);
    await k.press("Delete");
    await says("one line", md.replace("- so<br>- on", "- !so?so on"));
    await on.undo(20);
    await says("as it was again", md);
    // The next item, and out of the list from one that says nothing. Backspace takes a sign out whole.
    await cell(1).getByText("two").click();
    await k.press(LINE_END);
    await br();
    await shows("the next is to do", 1, "Keep:\n<_>one\n<x>two\n<_>\n<1.>a\n<2.>b\n<• 1>c");
    await k.type("three");
    await says("typed in it", md.replace("**two**<br>", "**two**<br>- [ ] three<br>"));
    await k.press("ArrowDown");
    await k.press(LINE_END);
    await br();
    await k.type("half");
    await says("a number", md.replace("**two**<br>1. a<br>", "**two**<br>- [ ] three<br>1. a<br>2. half<br>"));
    await shows("and those after it", 1, "Keep:\n<_>one\n<x>two\n<_>three\n<1.>a\n<2.>half\n<3.>b\n<• 1>c");
    await br();
    await br();
    await k.type("Words");
    await says("no item", md.replace("**two**<br>1. a<br>1. b", "**two**<br>- [ ] three<br>1. a<br>2. half<br>Words<br>1. b"));
    await k.press(LINE_START);
    for (let i = 0; i < 2; i++) await k.press("ArrowUp");
    await k.press(LINE_START);
    await k.press("Backspace");
    await says("its number is gone", md.replace("**two**<br>1. a<br>1. b", "**two**<br>- [ ] three<br>a<br>2. half<br>Words<br>1. b"));
    await on.undo(20);
    await says("all undone", md);
    // Typed by hand, and a look goes on the words alone.
    await cell(4).click();
    await k.press("Tab");
    await k.press("Tab");
    await k.type("- [ ] One");
    await br();
    await k.type("two");
    await br();
    await br();
    await k.type("* three");
    await shows("typed", 5, "<_>One\n<_>two\n<•>three");
    await k.press(mac ? "Meta+a" : "Control+a");
    await k.press(mac ? "Meta+b" : "Control+b");
    const more = md + "|  | - [ ] **One**<br>- [ ] **two**<br>* **three** |\n";
    await says("bold", more);
    await k.press(mac ? "Meta+b" : "Control+b");
    await says("not bold", more.replaceAll("**", "").replace("[x] two", "[x] **two**"));
    // A list from elsewhere stays one. (Firefox hands a paste that a script makes over empty.)
    await k.press("ArrowRight");
    await br();
    await k.press("Backspace");
    if (engine !== "firefox") await on.paste({ "text/markdown": "1. so\n2. on\n   - [x] in\n" });
    if (engine !== "firefox") await says("put in", more.replaceAll("**", "").replace("[x] two", "[x] **two**").replace("three |", "three<br>1. so<br>2. on<br>  - [x] in |"));
    await on.done();
    // Where nobody can change it a box is only looked at.
    const looked = await start(md, { reads: true, ways: { lists: true } });
    assert.deepEqual(await looked.page.getByRole("checkbox").evaluateAll((all) => all.map(({ disabled, checked }) => [disabled, checked])), [[true, false], [true, true]]);
    await looked.done();
  }
  // What the app has under a block, over what's selected, in the menus, and for a key.
  async function tools() {
    const md = "One line here\n\n```ask\nWhy so?\n```\n\n| Who | What |\n| --- | --- |\n| Ana | bar |\n\n> 💡 Mind it\n";
    const ways = {
      under: "Why so?",
      tools: [{ label: "Comment" }, { label: "Suggest", off: "Only words of one line" }],
      menu: ["Comment on it"],
      adds: [{ label: "Doc inside this one", md: "[New](#/notes/new)" }, { label: "Slow", md: "**slow** one", late: 150 }, { label: "Broken", late: 50 }],
      keys: ["Enter"],
      cards: true,
    };
    const on = await start(md, { ways });
    const { page, k, says } = on;
    const ids = await page.evaluate(() => window.app.lines.map(({ id }) => id));
    // Under its block, and in none of its words.
    const under = page.locator(".app-under");
    assert.equal(await under.evaluate((el) => el.closest("[data-b]").querySelector("[data-w]").textContent), "Why so?");
    await on.at("One");
    await under.click();
    await did(on, "pressed", [["code", "ask", "```ask\nWhy so?\n```"]]);
    await k.type("!");
    await says("the caret stayed", md.replace("here", "here!"));
    await k.press("Enter");
    await did(on, "a key", [["Enter", [{ id: ids[0], from: 14, to: 14 }]]]);
    await page.waitForTimeout(100);
    await says("it did nothing else", md.replace("here", "here!"));
    await on.undo();
    // Words of a line, and of several.
    const bubble = page.getByRole("toolbar", { name: "Look of the words" });
    for (let i = 0; i < 4; i++) await k.press("Shift+ArrowLeft");
    await bubble.getByRole("button", { name: "Comment" }).click();
    await did(on, "of these words", [["Comment", [{ id: ids[0], from: 9, to: 13 }], "here"]]);
    assert.equal(await bubble.count(), 0);
    // The same words again, once others were selected. It goes as soon as the keyboard is in a field of the app's.
    await k.press("ArrowRight");
    for (let i = 0; i < 4; i++) await k.press("Shift+ArrowLeft");
    await bubble.waitFor();
    await page.evaluate(() => document.body.append(Object.assign(document.createElement("input"), { id: "own" })));
    await page.locator("#own").focus();
    await bubble.waitFor({ state: "detached" });
    await page.locator("#own").evaluate((el) => el.remove());
    await on.at("One");
    for (let i = 0; i < 5; i++) await k.press("Shift+ArrowLeft");
    await bubble.waitFor();
    assert.deepEqual(await bubble.getByRole("button", { name: "Suggest" }).evaluate(({ disabled, title }) => [disabled, title]), [true, "Only words of one line"]);
    await on.at("One");
    await k.press("ArrowLeft");
    await k.press("Shift+ArrowDown");
    await k.press("Shift+ArrowDown");
    await bubble.getByRole("button", { name: "Comment" }).click();
    const [[, parts]] = await page.evaluate(() => window.app.did.splice(0));
    assert.deepEqual(parts.slice(0, 2), [{ id: ids[0], from: 12, to: 13 }, { id: ids[1], from: 0, to: 7 }]);
    // In code, where words have no looks.
    await on.at("Why");
    await k.press("Shift+ArrowLeft");
    const plain = page.getByRole("toolbar", { name: "The words" });
    await plain.getByRole("button", { name: "Comment" }).click();
    await did(on, "of code", [["Comment", [{ id: ids[1], from: 6, to: 7 }], "?"]]);
    // To add: at once, a while after, and not at all.
    await on.at("One");
    await k.type(" /doc in");
    await k.press("Tab");
    await says("a doc", md.replace("here\n", "here\n\n[New](#/notes/new)\n"));
    assert.deepEqual(await page.locator(".app-card").allInnerTexts(), ["New"]);
    await on.undo();
    await on.at("One");
    await k.type(" /slow");
    await k.press("Tab");
    await on.at("Mind");
    await says("where it was asked for", md.replace("here\n", "here\n\n**slow** one\n"));
    await on.undo();
    await on.at("One");
    await k.type(" /broken");
    await k.press("Tab");
    await page.getByText("There's none today.").waitFor();
    // A callout's sign.
    await page.locator('[data-b]:has-text("Mind it")').last().hover();
    await page.getByRole("button", { name: "Block menu" }).click();
    await page.getByRole("menuitem", { name: "Sign" }).click();
    await page.getByRole("menuitem", { name: "Warning" }).click();
    await on.until(({ "doc.md": now }) => assert.match(now, /> ⚠️ Mind it\n$/), "another sign");
    await on.done();
  }
  // Only its words, on a page that has the rest. With a finger, how words look is under what's selected.
  async function bare() {
    const files = { "doc.md": "# One\n\nTwo words\n\n```math\nx^2\n```\n", "doc.json": '{"tabs":[{"id":"b","title":"B","file":"tabs/b.md"}],"look":{"width":"wide","font":"serif"}}', "tabs/b.md": "# B\n" };
    const on = await start(files, { ways: { bare: true, tools: [{ label: "Comment" }] } }, { width: 390, height: 780, hasTouch: true, ...(engine !== "firefox" && { isMobile: true }) });
    const { page } = on;
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll(".or-bar,.or-tabs")].length), 0);
    assert.deepEqual(await page.locator(".or-doc").evaluate((el) => [el.dataset.width, el.dataset.font]), [undefined, undefined]);
    await on.at("Two");
    await on.k.press("Shift+ArrowLeft");
    const bubble = page.getByRole("toolbar", { name: "Look of the words" });
    await bubble.waitFor();
    const [box, line] = [await bubble.boundingBox(), await on.line("Two").boundingBox()];
    assert.ok(box.y >= line.y + line.height - 4, `${box.y} is under ${line.y + line.height}`);
    assert.ok(box.x >= 0 && box.x + box.width <= 390, "all of it is there");
    await bubble.getByRole("button", { name: "Bold" }).click();
    let now = files["doc.md"].replace("words", "word**s**");
    await on.says("bold", now);
    // With nothing beside a formula, a finger that's on it again opens what it's drawn from.
    await on.k.press("ArrowRight");
    const [math, tex] = [page.locator('[data-is="math"]'), page.getByRole("textbox", { name: "The formula, in TeX" })];
    await math.tap();
    await page.locator('[data-is="math"][data-on]').waitFor();
    assert.equal(await tex.count(), 0);
    await math.tap();
    await tex.fill("x^3");
    await on.says("the formula", (now = now.replace("x^2", "x^3")));
    await on.done();
  }
  // What's beside a block is in the margin of the app's page, if there's room in it, however narrow the words are.
  async function margin() {
    const table = "| A | B |\n| --- | --- |\n| 1 | 2 |\n";
    const on = await start(`One\n\nTwo\n\n${table}`, { ways: { bare: true } }, { width: 800, height: 600 });
    const { page, says } = on;
    const left = (px) => page.addStyleTag({ content: `.or-editor { box-sizing: border-box; width: 560px; padding: 0 20px 0 ${px}px }` });
    await left(64);
    const [two, menu] = [on.line("Two"), page.getByRole("button", { name: "Block menu" })];
    // Beside it still when what's above grows, though the mouse rests: something of the app's is under a line now, say.
    const row = page.getByRole("button", { name: "Add a row" });
    for (const [over, button] of [[page.getByRole("cell", { name: "1" }), row], [two, menu]]) {
      await over.hover();
      const apart = async () => Math.round((await button.boundingBox()).y - (await over.boundingBox()).y);
      const was = await apart();
      const more = await page.addStyleTag({ content: "[data-b]:first-child { padding-bottom: 50px }" });
      await on.until(async () => assert.equal(await apart(), was), "goes along");
      await more.evaluate((el) => el.remove());
      await on.until(async () => assert.equal(await apart(), was), "and back");
    }
    // Slowly over to them: they stay.
    const [words, grip] = [await two.boundingBox(), await menu.boundingBox()];
    const y = words.y + words.height / 2;
    await page.mouse.move(words.x + 6, y);
    await page.mouse.move(grip.x + grip.width / 2, y, { steps: 40 });
    await menu.click();
    await page.getByRole("menuitem", { name: "Duplicate" }).click();
    await says("the same again", `One\n\nTwo\n\nTwo\n\n${table}`);
    await left(30);
    await on.line("One").hover();
    await on.until(async () => assert.equal(await page.locator(".or-gutter").evaluate((el) => getComputedStyle(el).visibility), "hidden"), "no room");
    await on.done();
  }
  // Nobody can change it here. What the app adds can be used still.
  async function still() {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30"/></svg>';
    const md = "# One\n\nTwo [words](https://example.com/) @claude\n\n- [ ] do it\n\n- > More\n\n  Inside\n\n[A file](files/a.pdf)\n\n```js\nlet a;\n```\n\n![A box](files/box.svg)\n\nOn [to it](#/notes/1) or [not](#there) ![dot](files/box.svg)\n";
    const NAMES = [{ name: "claude", label: "Claude" }];
    const on = await start({ "doc.md": md, "files/box.svg": svg }, { reads: true, ways: { ...chrome, bare: false, links: "#/", marks: [{ key: "a", says: "do it", className: "app-mark" }], names: NAMES, shows: true, tools: [{ label: "Comment" }] } });
    const { page, k, paper } = on;
    assert.deepEqual(await page.evaluate(() => document.querySelectorAll(".or-bar,.or-gutter,.or-size,.or-reader .or-doc:not([data-still])").length), 0);
    await has(on, "marked", { a: "do it" });
    assert.deepEqual(await paper.evaluate((el) => [el.isContentEditable, el.getAttribute("aria-readonly")]), [false, "true"]);
    // Each of these would change it. (Where nobody can type, Safari's engine goes back a page for Backspace.)
    await on.at("One");
    await k.type("no");
    await k.press("Enter");
    await k.press(engine === "webkit" ? "Delete" : "Backspace");
    await k.press(mac ? "Meta+b" : "Control+b");
    await on.paste({ "text/plain": "pasted" });
    await page.locator('input[type="checkbox"]').first().click({ force: true });
    // These can be used.
    await page.locator(".app-name").click();
    for (const words of ["words", "to it", "not"]) await page.locator("a[data-h]", { hasText: words }).click();
    await page.locator(".app-card").click();
    for (const img of await page.locator("article img").all()) await img.click();
    assert.deepEqual(await page.evaluate(() => window.app.opened.splice(0)), ["claude span", "https://example.com/", "to #/notes/1", "files/a.pdf", "A box img", "dot img"]);
    assert.equal(await page.getByText("Inside").count(), 0);
    await page.getByRole("button", { name: "Unfold" }).click();
    await page.getByText("Inside").waitFor();
    // Words are selected, and the app does something with them.
    await on.line("do it").click({ clickCount: 2, position: { x: 6, y: 10 } });
    const bubble = page.getByRole("toolbar", { name: "The words" });
    await bubble.getByRole("button", { name: "Comment" }).click();
    assert.deepEqual((await page.evaluate(() => window.app.did.splice(0))).map(([label, , words]) => [label, words.trim()]), [["Comment", "do"]]);
    assert.deepEqual(await page.evaluate(() => [window.app.changes.length, window.app.files["doc.md"]]), [0, md]);
    // Somebody may change it from now on, and then nobody again.
    await page.evaluate(() => window.app.reads(false));
    await on.at("One");
    await k.type(" more");
    await on.says("typed", md.replace("One", "One more"));
    await page.evaluate(() => window.app.reads(true));
    await k.type(" no");
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.app.files["doc.md"]), md.replace("One", "One more"));
    await on.done();
  }

  // Links to a place that only the app knows.
  async function links() {
    const md = "See [the plan](#/notes/1), [this](#there) and more\n";
    const on = await start(md, { ways: { links: "#/" } });
    const { page, k, says } = on;
    const tip = page.getByRole("dialog", { name: "Link" });
    const opened = () => page.evaluate(() => window.app.opened.splice(0));
    await page.locator("a[data-h]").first().click();
    await tip.getByRole("button", { name: "Open" }).click();
    assert.deepEqual(await opened(), ["to #/notes/1"]);
    await page.locator("a[data-h]").first().click({ modifiers: [mac ? "Meta" : "Control"] });
    assert.deepEqual(await opened(), ["to #/notes/1"]);
    await page.locator("a[data-h]").last().click();
    await tip.getByText("#there").waitFor();
    assert.equal(await tip.getByRole("button", { name: "Open" }).count(), 0);
    // One can be made, and one that leads nowhere can't.
    await on.at("See");
    for (let i = 0; i < 4; i++) await k.press("Shift+ArrowLeft");
    await k.press(mac ? "Meta+k" : "Control+k");
    const field = page.getByRole("textbox", { name: "Address" });
    await field.fill("#nowhere");
    await field.press("Enter");
    await page.getByText("Write an address, such as").waitFor();
    await field.fill(" #/tasks ");
    await field.press("Enter");
    await says("made", md.replace("more", "[more](#/tasks)"));
    await on.done();
  }

  const engine = browser.browserType().name();
  const cannot = { webkit: [], firefox: [] }[engine] ?? [];
  const run = (...tests) => beside(open, tests.filter((test) => !cannot.includes(test)));
  await run(marks, suggested, whole);
  await run(names, named, others);
  await run(cards, captions, tools);
  await run(lists);
  await run(bare, still, links);
  await run(margin);
  console.log("What an app adds to a doc run, passed");
}
await alone(import.meta.url, docAppTest);
