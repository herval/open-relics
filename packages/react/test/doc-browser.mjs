// The doc's editor, used by hand in Chrome: what's typed is in the Markdown as it's made, and what wasn't changed is as it was
// written.
import assert from "node:assert/strict";
import { crc32, deflateSync } from "node:zlib";
import { alone, beside, drag, editorApp, HARBOR, harbor, itsOwn, LINE_END, LINE_START, lines, looksOf, mac } from "./editor-app.mjs";
import { validate } from "./packages.mjs";

// A picture of one color, 160 by 90.
function png(width = 160, height = 90) {
  const part = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + body.length);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), out.length - 4);
    return out;
  };
  const size = Buffer.alloc(13);
  size.writeUInt32BE(width);
  size.writeUInt32BE(height, 4);
  size.set([8, 2], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x6a)]);
  const sign = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const rows = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([sign, part("IHDR", size), part("IDAT", rows), part("IEND", Buffer.alloc(0))]);
}
const dot = png();
// Laid out in many ways, with some in it that an editor doesn't know.
const plan = `Launch   plan
=============

Due [[2027-01-15]] · Status [[Status:  Doing]] and *some*   __words__ <!-- kept -->

\`\`\`choices
Status: To do | Doing:blue | Done:green
\`\`\`

* one
* two
     continued
    1) deep
    2) deeper

+ [x] Write   the spec
+ [ ] Extract it
- > Why MIT
  - Anyone can.

> 💡 Every number comes from
the budget.

Package | Owner|Lines
---|:-:|--:
core|  Ana |206
sheet | Rui | 5,300
{: widths="240,160,120" fills="1,2:green"}

<div class="odd">
Some <b>HTML</b>
</div>

[ref]: https://example.com/a  "A title"

See [the ref][ref], a note.[^why]

[^why]: Because   so.

    indented code

Last\\
line
`;
const only = (was, now, out, into) => {
  const { out: gone, in: added } = lines(was, now);
  assert.deepEqual([gone, added], [out, into]);
};

/** What opens a doc in its editor, with what a test does there. */
export async function docApp(browser) {
  const open = await editorApp(browser);
  const start = async (files, props, page) => {
    const given = typeof files === "string" ? { "doc.md": files } : files;
    const on = await open("doc", given, props, page);
    await on.page.locator(".or-paper article").waitFor();
    const { page: at } = on;
    const k = at.keyboard;
    const paper = at.locator(".or-paper article");
    const line = (text) => paper.locator("[data-w]").filter({ hasText: new RegExp(`(?:^|\\W)${text}`) }).last();
    return {
      ...on,
      k,
      paper,
      line,
      // The caret goes to the end of a line, or its start, by a click on its first plain words: in its middle there may be a
      // chip or a link, by how wide the letters are.
      async at(text, end = true) {
        const position = await line(text).evaluate((el) => {
          const all = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          while (all.nextNode()) {
            const node = all.currentNode;
            const from = node.data.search(/\w/);
            if (from < 0 || node.parentElement.closest("a, button, [data-t], [data-n]")) continue;
            const range = document.createRange();
            range.setStart(node, from);
            range.setEnd(node, from + 1);
            const [letter, line] = [range, el].map((one) => one.getBoundingClientRect());
            return { x: letter.x - line.x + letter.width / 2, y: letter.y - line.y + letter.height / 2 };
          }
        });
        await line(text).click({ position });
        await k.press(end ? LINE_END : mac ? "Meta+ArrowLeft" : "Home");
      },
      says: (what, md) => on.until((files) => assert.equal(files["doc.md"], md), what),
      // Keys by their names, and letters.
      async press(keys) {
        for (const key of keys) await (/^[A-Z]/.test(key) ? k.press(key) : k.type(key));
      },
      // What's on a clipboard, by its types.
      paste: (data) =>
        at.evaluate((data) => {
          const clipboardData = new DataTransfer();
          for (const [type, value] of Object.entries(data)) clipboardData.setData(type, value);
          document.querySelector("article").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
        }, data),
      // Somebody else has the doc say something other.
      theirs: (from, to) => at.evaluate(([from, to]) => window.app.set({ ...window.app.files, "doc.md": window.app.files["doc.md"].replace(from, to) }), [from, to]),
      // Each in an editor of its own: what a doc says, what's done to it, and what it says then.
      async each(cases) {
        for (const [what, md, run, now] of cases) {
          await on.again({ ...given, "doc.md": md });
          await paper.waitFor();
          await run();
          await on.until((files) => assert.equal(files["doc.md"], now), what);
        }
      },
      menu: (name) => at.locator(".or-ui-row").filter({ has: at.getByText(name, { exact: true }) }).click(),
      tool: (name) => at.getByRole("button", { name, exact: true }).click(),
    };
  };
  return { open, start };
}
export async function docTest(browser) {
  const { open, start } = await docApp(browser);
  const engine = browser.browserType().name();

  async function typing() {
    const on = await start("# Plan\n\nFirst line.\n");
    const { k, says, undo } = on;
    await on.at("First line.");
    await k.type(" And more");
    await says("typed", "# Plan\n\nFirst line. And more\n");
    await k.press("Enter");
    await k.type("Second");
    await k.press("Enter");
    await k.type("## A heading");
    await k.press("Enter");
    await k.type("- one");
    await k.press("Enter");
    await k.type("two");
    await k.press("Tab");
    await k.press("Enter");
    await k.type("three");
    await k.press("Shift+Tab");
    const list = "# Plan\n\nFirst line. And more\n\nSecond\n\n## A heading\n\n- one\n  - two\n- three\n";
    await says("a list", list);
    // An empty item is the end of the list.
    await k.press("Enter");
    await k.press("Enter");
    await k.type("Some **bold**, _it_, `co_de` and $x^2$ [here](https://example.com) 3*2*1");
    const marks = "Some **bold**, *it*, `co_de` and $x^2$ [here](https://example.com) 3*2\\*1";
    await says("marks", `${list}\n${marks}\n`);
    // What's typed one after another is one step, and what became of it is another.
    await undo();
    await says("undone to the last that was made", `${list}\nSome **bold**, *it*, \`co_de\` and $x^2$ [here](https://example.com)\n`);
    await undo(2);
    await k.press(mac ? "Meta+Shift+z" : "Control+Shift+z");
    await k.press(mac ? "Meta+Shift+z" : "Control+Shift+z");
    await k.press(mac ? "Meta+Shift+z" : "Control+Shift+z");
    await says("done again", `${list}\n${marks}\n`);
    await undo(40);
    await says("all undone", "# Plan\n\nFirst line.\n");
    await on.done();
  }

  async function untouched() {
    const on = await start(plan);
    const { k, says } = on;
    await on.at("Every number");
    await k.type(" Now.");
    await on.until((files) => only(plan, files["doc.md"], ["the budget."], ["> the budget. Now."]), "one line changed");
    await on.undo(1);
    await says("as it was written", plan);
    await on.done();
  }

  async function adding() {
    const on = await start("# Plan\n\nText\n");
    const { page, k, says } = on;
    const put = async (q, then) => {
      await k.press("Enter");
      await k.type(`/${q}`);
      await page.getByRole("option").first().waitFor();
      await k.press("Enter");
      if (then) await k.type(then);
    };
    let md = "# Plan\n\nText\n";
    const now = async (what, more) => says(what, (md += more));
    await on.at("Text");
    await put("tod", "Do it");
    await now("a to-do", "\n- [ ] Do it\n");
    await k.press("Enter");
    await k.press("Backspace");
    await k.type("After");
    await now("out of the list", "\nAfter\n");
    await put("callout", "Mind this");
    await now("a callout", "\n> 💡 Mind this\n");
    await k.press("Enter");
    await k.press("Enter");
    await k.type("Next");
    await now("out of the callout", "\nNext\n");
    await put("table", "Name");
    await k.press("Tab");
    await k.type("Age");
    await now("a table", "\n| Name | Age |  |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |\n");
    await k.press("ArrowDown");
    await k.press("ArrowDown");
    await k.press("ArrowDown");
    await k.type("Under");
    await now("under the table", "\nUnder\n");
    await put("code", "let a = 1;");
    await k.press("Enter");
    await k.type("a++;");
    await now("code", "\n```\nlet a = 1;\na++;\n```\n");
    await k.press("ControlOrMeta+Enter");
    await k.type("Then /");
    await k.type("div");
    await k.press("Enter");
    await now("a rule", "\nThen\n\n---\n");
    // Nobody can type beside one.
    await k.type("Last");
    await now("under the rule", "\nLast\n");
    await on.undo();
    await says("undone", md.replace("\nLast\n", ""));
    await on.undo();
    await says("the rule too", md.replace("Then\n\n---\n\nLast\n", "Then /div\n"));
    await on.done();
  }

  const table = `Before

| Name | Age | City |
| --- | --: | --- |
| Ana | 31 | Lisbon |
| Rui | 45 | Porto |

After
`;
  async function tables() {
    const on = await start(table);
    const { page, k, says, line } = on;
    await on.at("Ana");
    await k.type(" B");
    await k.press("Tab");
    await k.type("32");
    await k.press("Enter");
    await k.type("46");
    const typed = table.replace("Ana", "Ana B").replace("31", "32").replace("45", "46");
    await says("cells", typed);
    await k.press("Enter");
    await k.type("50");
    await says("a new row", typed.replace("Porto |\n", "Porto |\n|  | 50 |  |\n"));
    await on.undo(2);
    await says("undone", typed);
    // A space at a cell's end isn't in the Markdown, and is there for what's typed after it.
    await on.at("Lisbon");
    await k.type(" **now** and");
    await says("a space after bold", typed.replace("Lisbon", "Lisbon **now** and"));
    await on.undo(3);
    await says("undone, bold", typed);

    await line("Lisbon").hover();
    await on.tool("Column");
    await on.menu("Move left");
    const moved = typed.replace("Age | City", "City | Age").replace("--: | ---", "--- | --:").replace("32 | Lisbon", "Lisbon | 32").replace("46 | Porto", "Porto | 46");
    await says("a column moved", moved);
    await line("Rui").hover();
    await on.tool("Row");
    await on.menu("Delete the row");
    await says("a row deleted", moved.replace("| Rui | Porto | 46 |\n", ""));
    await on.undo(2);
    await line("Porto").hover();
    await on.tool("Add a column");
    await says("a column added", typed.replace("City |", "City |  |").replace("--: | --- |", "--: | --- | --- |").replace("Lisbon |", "Lisbon |  |").replace("Porto |", "Porto |  |"));
    await on.undo();

    // From one cell to another they're selected, and are one.
    await line("Ana B").click();
    await line("Rui").click({ modifiers: ["Shift"] });
    await on.tool("More");
    await on.menu("Color of the cells");
    await on.menu("Green");
    await says("colored", typed.replace("Porto |\n", 'Porto |\n{: fills="1,0:green 2,0:green"}\n'));
    await on.undo();
    await line("Ana B").click();
    await line("32").click({ modifiers: ["Shift"] });
    await on.tool("More");
    await on.menu("Merge the cells");
    await on.until((files) => assert.match(files["doc.md"], /spans="1,0:2x1"/), "merged");
    await says("undone, merged", await on.undo().then(() => typed));

    // By its edge a column is wider, and the others stay as they are.
    await line("City").hover();
    const edge = page.locator(".or-edge").nth(0);
    await drag(page, edge, [40, 0]);
    await on.until((files) => assert.match(files["doc.md"], /widths="\d+,\d+,\d+"/), "wider");
    await on.done();
  }

  async function lists() {
    const on = await start("- one\n- two\n- three\n\n1. a\n2. b\n\n- [ ] do\n- [x] done\n\n- > Fold\n  - In it\n");
    const { page, k, paper, says } = on;
    await on.at("two");
    await k.press("Tab");
    await k.press("Enter");
    await k.type("new");
    await k.press("Shift+Tab");
    let md = "- one\n  - two\n- new\n- three\n\n1. a\n2. b\n\n- [ ] do\n- [x] done\n\n- > Fold\n  - In it\n";
    await says("in and out", md);
    await on.at("a");
    await k.press("Enter");
    await k.type("then");
    await says("numbered on", (md = md.replace("1. a\n2. b", "1. a\n2. then\n3. b")));
    await paper.getByRole("checkbox").first().click();
    await says("ticked", (md = md.replace("[ ] do", "[x] do")));
    assert.equal(await on.line("In it").count(), 0);
    await paper.getByRole("button", { name: "Unfold" }).click();
    await on.at("In it");
    await k.type("!");
    await says("in a toggle", (md = md.replace("In it", "In it!")));
    await on.at("one", false);
    await k.press("Backspace");
    await says("no item any more", (md = md.replace("- one\n  - two\n- new", "one\n\n- two\n- new")));
    await on.done();
  }

  async function selecting() {
    const on = await start("# Plan\n\nThe first line.\n\nThe second line.\n\n- an item\n- another\n");
    const { page, k, says, line } = on;
    const to = async (from, a, till, b) => {
      const at = async (text, n) => {
        const box = await line(text).evaluate((el, n) => {
          const range = document.createRange();
          range.setStart(el.firstChild, n);
          range.setEnd(el.firstChild, n);
          const { x, y, height } = range.getBoundingClientRect();
          return { x, y: y + height / 2 };
        }, n);
        return [box.x, box.y];
      };
      await page.mouse.move(...(await at(from, a)));
      await page.mouse.down();
      await page.mouse.move(...(await at(till, b)), { steps: 5 });
      await page.mouse.up();
    };
    await to("first", 4, "first", 9);
    await page.getByRole("toolbar", { name: "Look of the words" }).getByRole("button", { name: /^Bold/ }).click();
    await says("bold", "# Plan\n\nThe **first** line.\n\nThe second line.\n\n- an item\n- another\n");
    await k.press("ControlOrMeta+b");
    await says("not bold", "# Plan\n\nThe first line.\n\nThe second line.\n\n- an item\n- another\n");
    // A press on what's selected already, held for a while, would be to drag it.
    await k.press("ArrowRight");
    await to("first", 4, "second", 4);
    await k.type("only ");
    await says("typed over two", "# Plan\n\nThe only second line.\n\n- an item\n- another\n");
    await on.undo();
    await k.press("ArrowLeft");
    await to("second", 4, "another", 2);
    await k.press("ControlOrMeta+x");
    await says("cut", "# Plan\n\nThe first line.\n\nThe other\n");
    await k.press("ControlOrMeta+v");
    await says("put back", "# Plan\n\nThe first line.\n\nThe second line.\n\n- an item\n- another\n");
    await k.press("ControlOrMeta+a");
    await k.press("ControlOrMeta+a");
    await k.press("Backspace");
    await says("all gone", "");
    await k.type("New");
    await says("typed in an empty doc", "New\n");
    // The looks over what's selected go with that, however soon a key is there.
    await on.again({ "doc.md": "Some words\n\nEnd\n" });
    const looks = page.getByRole("toolbar", { name: "Look of the words" });
    await to("Some", 0, "Some", 4);
    await looks.waitFor();
    await line("End").click();
    await k.press("Shift");
    await looks.waitFor({ state: "detached" });
    await on.done();
  }

  async function moving() {
    const md = "# Plan\n\nOne\n\nTwo\n\n> Three\n\n- a\n- b\n";
    const on = await start(md);
    const { page, k, says, line } = on;
    const grip = page.getByRole("button", { name: "Block menu" });
    const take = async (what, to, dx = 0) => {
      await line(what).hover();
      const [a, b] = [await grip.boundingBox(), await line(to).boundingBox()];
      await grip.hover();
      await page.mouse.down();
      await page.mouse.move(a.x + 4, a.y + 20, { steps: 3 });
      await page.mouse.move(b.x + 10 + dx, b.y + b.height - 2, { steps: 6 });
      await page.mouse.up();
    };
    await take("One", "Two");
    await says("moved after", "# Plan\n\nTwo\n\nOne\n\n> Three\n\n- a\n- b\n");
    await on.undo();
    await line("Two").hover();
    await grip.click();
    await on.menu("Duplicate");
    await says("twice", md.replace("Two\n", "Two\n\nTwo\n"));
    await on.undo();
    await line("Two").hover();
    await grip.click();
    await on.menu("Turn into");
    await on.menu("Heading 2");
    await says("a heading", md.replace("Two", "## Two"));
    await on.undo();
    await line("One").click();
    await k.press("ControlOrMeta+Shift+ArrowDown");
    await says("down", "# Plan\n\nTwo\n\nOne\n\n> Three\n\n- a\n- b\n");
    await line("One").hover();
    await grip.click();
    await on.menu("Delete");
    await says("deleted", "# Plan\n\nTwo\n\n> Three\n\n- a\n- b\n");
    await on.done();
  }

  async function things() {
    const md = "Due [[2027-01-15]] is [[Status: Doing]] with $x^2$ and [a link](https://example.com/).\n\n```choices\nStatus: To do | Doing:blue | Done:green\n```\n\nNote[^1]\n\n[^1]: Why\n";
    const on = await start(md);
    const { page, k, paper, says } = on;
    let now = md;
    const is = (what, from, to) => says(what, (now = now.replace(from, to)));
    await paper.getByText("Status: Doing").click();
    await on.menu("Done");
    await is("another choice", "Status: Doing", "Status: Done");
    await paper.getByText("Status: Done").click();
    await on.menu("Change the choices…");
    await on.tool("Add a choice");
    await page.getByRole("textbox", { name: "Choice" }).last().fill("Later | on");
    await page.getByRole("combobox").last().selectOption("pink");
    await page.locator(".or-ui-list").getByRole("button", { name: "Done", exact: true }).click();
    await is("one more", "Done:green\n", "Done:green | Later on:pink\n");
    await paper.getByText("2027-01-15").click();
    await page.getByLabel("Date", { exact: true }).last().fill("2027-02-01");
    await k.press("Enter");
    await is("another day", "2027-01-15", "2027-02-01");
    await paper.getByText("$x^2$").click();
    await page.getByRole("textbox", { name: "The formula, in TeX" }).fill("y^3");
    await k.press("Enter");
    await is("another formula", "$x^2$", "$y^3$");
    await on.undo();
    await is("undone", "$y^3$", "$x^2$");
    // A chip goes with one press, and what's typed after it isn't in it.
    await on.at("is");
    await k.type(" So.");
    await is("after a link", "com/).", "com/). So.");
    // A link opens with the key held, by the app, and is changed where it is.
    await paper.locator("a[data-h]").click({ modifiers: ["ControlOrMeta"] });
    assert.deepEqual(await page.evaluate(() => window.app.opened), ["https://example.com/"]);
    await paper.locator("a[data-h]").click();
    await on.tool("Change the link");
    await page.getByRole("textbox", { name: "Address" }).fill("open-relics.org/spec");
    await k.press("Enter");
    await is("another address", "https://example.com/", "https://open-relics.org/spec");
    await paper.locator("a[data-h]").click();
    await k.press("ControlOrMeta+k");
    await on.tool("Remove");
    await is("no link", "[a link](https://open-relics.org/spec)", "a link");
    await paper.locator('[data-t="note"]').click();
    await k.press(LINE_END);
    await k.type(" not");
    await is("its footnote", "[^1]: Why", "[^1]: Why not");
    await on.done();
  }

  async function pictures() {
    const md = "Top\n\n![A dot](files/dot.png)\n\nEnd\n";
    const on = await start({ "doc.md": md, "files/dot.png": dot });
    const { page, k, paper, says } = on;
    const picture = paper.locator('[data-is="picture"]');
    await picture.locator("img").click();
    assert.equal(await picture.getAttribute("data-on"), "", "it's picked");
    await on.tool("More");
    await on.menu("Side");
    await on.menu("Center");
    await says("in the middle", md.replace("png)", "png){align=center}"));
    await on.undo();
    await picture.locator("img").click();
    await on.tool("More");
    await on.menu("Description…");
    await page.getByRole("textbox", { name: "Description" }).fill("One [dot]");
    await k.press("Enter");
    await says("described", md.replace("A dot", "One \\[dot\\]"));
    await on.undo();
    await picture.locator("img").hover();
    await drag(page, picture.locator(".or-size"), [60, 20]);
    await on.until((files) => assert.match(files["doc.md"], /png\)\{width=2\d\d\}/), "larger");
    await on.undo();
    await picture.locator("img").click();
    await k.press("Backspace");
    await says("gone", "Top\n\nEnd\n");
    if (engine === "firefox") return on.done();
    // One that's pasted is in the package, by a name of its own.
    await on.at("End");
    await page.evaluate((data) => {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      const clipboardData = new DataTransfer();
      clipboardData.items.add(new File([bytes], "Dot.png", { type: "image/png" }));
      document.querySelector("article").dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }, dot.toString("base64"));
    await on.until((files) => {
      const path = /!\[\]\((files\/[^)]+)\)/.exec(files["doc.md"])?.[1];
      assert.ok(path && path !== "files/dot.png", files["doc.md"]);
      assert.equal(files[path], `data:image/png;base64,${dot.toString("base64")}`);
      validate(files);
    }, "a pasted picture");
    await k.type("After");
    await on.until((files) => assert.match(files["doc.md"], /^Top\n\nEnd\n\n!\[\]\(files\/[^)]+\)\n\nAfter\n$/), "typed after it");
    await on.done();
  }

  // What a line under a block says of that, or under a quote of all that's in it.
  async function sides() {
    const md = "Top\n\n> 💡 One\n>\n> Two\n{: align=center}\n\nEnd\n{: align=right}\n";
    const on = await start(md);
    const { page, k, paper, says, line } = on;
    const are = (what, all) => on.until(async () => assert.deepEqual(await paper.locator("[data-w]").evaluateAll((all) => all.map((el) => getComputedStyle(el).textAlign)), all), what);
    const side = async (what, to) => {
      await line(what).hover();
      await page.getByRole("button", { name: "Block menu" }).click();
      await on.menu("Side");
      await on.menu(to);
    };
    await are("as they're set", ["start", "center", "center", "right"]);
    await on.at("Two");
    await k.press("Enter");
    await k.type("Three");
    await says("another", md.replace("> Two\n", "> Two\n>\n> Three\n"));
    await are("another too", ["start", "center", "center", "center", "right"]);
    await on.undo(2);
    await says("as it was", md);
    await side("Two", "Right");
    await says("a quote", md.replace("center", "right"));
    await side("Two", "Left");
    await side("End", "Left");
    await says("neither", "Top\n\n> 💡 One\n>\n> Two\n\nEnd\n");
    await are("neither", ["start", "start", "start", "start"]);
    await on.done();
  }

  async function sources() {
    const md = "Top\n\n```js\nlet a;\n```\n\n```math\nx^2\n```\n\n<div>raw</div>\n\n```ask\nWhich one?\n```\n\n```toc\n```\n\n## Part\n";
    const on = await start(md);
    const { page, k, paper, says } = on;
    let now = md;
    const is = (what, from, to) => says(what, (now = now.replace(from, to)));
    await on.at("let a;");
    await k.press("Enter");
    await k.press("Tab");
    await k.type("```");
    await is("code with a fence in it", "```js\nlet a;\n```", "````js\nlet a;\n  ```\n````");
    await paper.getByRole("textbox", { name: "Language" }).fill("ts");
    await k.press("Enter");
    await is("its language", "````js", "````ts");
    // A press picks it, and another opens what it's drawn from.
    const [math, tex] = [paper.locator('[data-is="math"]'), page.getByRole("textbox", { name: "The formula, in TeX" })];
    await math.click();
    await paper.locator('[data-is="math"][data-on]').waitFor();
    assert.equal(await tex.count(), 0);
    await math.click();
    await tex.fill("y\n+ 1");
    await k.press("Escape");
    await is("the formula", "x^2", "y\n+ 1");
    await paper.locator('[data-is="raw"]').dblclick();
    await page.getByRole("textbox", { name: "Markdown" }).fill("Now *words*");
    await k.press("ControlOrMeta+Enter");
    await is("Markdown that's words now", "<div>raw</div>", "Now *words*");
    await on.at("Which one");
    await k.type(" And why?");
    await is("a question", "Which one?", "Which one? And why?");
    await paper.locator("nav").getByRole("button", { name: "Part" }).click();
    await k.press(LINE_END);
    await k.type(" one");
    await is("where the contents lead", "## Part", "## Part one");
    await paper.locator("nav").getByText("Part one").waitFor();
    await on.done();
  }

  async function settings() {
    const files = { "doc.md": "# Plan\n\nText\n", "doc.json": '{\n  "title": "Plan",\n  "later": [1,  2]\n}\n' };
    const on = await start(files);
    const { page, k, until } = on;
    const json = (files) => JSON.parse(files["doc.json"]);
    await on.tool("Letters and width");
    await on.menu("Serif letters");
    await until((files) => assert.deepEqual(json(files).look, { font: "serif" }), "serif");
    await on.tool("Letters and width");
    await on.menu("Wide");
    await until((files) => assert.deepEqual(json(files).look, { font: "serif", width: "wide" }), "wide");
    assert.match((await on.now())["doc.json"], /"later": \[1, {2}2\]/);
    await on.tool("What agents should know");
    await page.getByRole("textbox", { name: /What agents/ }).fill("Keep the order.");
    await page.locator(".or-ui-guide").getByRole("button", { name: "Done" }).click();
    await until((files) => assert.equal(json(files).guide, "Keep the order."), "a guide");
    await on.tool("Add a tab");
    await page.getByRole("textbox", { name: "The tab's name" }).fill("Open *questions*");
    await k.press("Enter");
    await until((files) => {
      assert.deepEqual(json(files).tabs, [{ id: "open-questions", title: "Open *questions*", file: "tabs/open-questions.md" }]);
      assert.equal(files["tabs/open-questions.md"], "# Open \\*questions\\*\n");
      validate(files);
    }, "a tab");
    await on.at("Open");
    await k.press("Enter");
    await k.type("First");
    await until((files) => assert.equal(files["tabs/open-questions.md"], "# Open \\*questions\\*\n\nFirst\n"), "words in it");
    await on.tool("Open *questions*: more");
    await on.menu("Rename…");
    await page.getByRole("textbox", { name: "The tab's name" }).fill("Asked");
    await k.press("Enter");
    await until((files) => assert.equal(json(files).tabs[0].title, "Asked"), "another name");
    await on.tool("Asked: more");
    await on.menu("Delete the tab");
    await until((files) => {
      assert.equal(json(files).tabs, undefined);
      assert.equal(files["tabs/open-questions.md"], undefined);
    }, "no tab");
    await on.tool(mac ? "Undo (⌘Z)" : "Undo (Ctrl+Z)");
    await until((files) => assert.equal(files["tabs/open-questions.md"], "# Open \\*questions\\*\n\nFirst\n"), "the tab is back");
    // Its Markdown is there to change too.
    await page.getByRole("tab", { name: "Plan" }).click();
    await on.tool("Markdown");
    await page.getByRole("textbox", { name: "Markdown" }).fill("# Plan\n\nOther *text*\n");
    await on.tool("Markdown");
    await on.line("Other text").waitFor();
    await until((files) => assert.equal(files["doc.md"], "# Plan\n\nOther *text*\n"), "from its Markdown");
    await on.done();
  }

  // One that follows a design system is as its reader has it, in light or dark. What's over it is in its colors, and the
  // editor's bar in the app's.
  async function designed() {
    const files = {
      ...harbor,
      "doc.md":
        "# Plan\n\nDue [[Status: Late]] for @ana, *`code`* and [a link](https://example.com/)\n\n```choices\nStatus: Late:yellow\n```\n\n" +
        '<span data-c="red">red</span> <mark data-c="yellow">lit</mark> <span data-c="blue"><mark data-c="green">both</mark></span>\n\n' +
        '## Steps\n\n> 💡 Said aside\n\n| One | Two |\n|---|---|\n| [filled](https://example.com/) | plain |\n{: fills="1,0:yellow"}\n\n```js\nlet a = 1;\n```\n\n```math\nx^2\n```\n',
    };
    const filled = [".or-chip", "article mark", "article td", "article td :is(a, .or-text-link)"];
    const parts = [
      ".or-designed", ...filled, ".or-callout",
      ...["h1", "h2", "p :is(a, .or-text-link)", "em code", 'span[style*="color"]', "span mark", "th", "td + td", "pre", '[data-drawn="math"]'].map((part) => `article ${part}`),
    ];
    for (const [theme, { words, ground, card, bar }] of Object.entries(HARBOR)) {
      const on = await start(files, { theme, draws: true });
      const { page } = on;
      const editing = await looksOf(page, parts);
      const look = async (at) => Object.values((await looksOf(page, [at]))[at]).slice(0, 2);
      assert.deepEqual(await look(".or-designed"), [words, ground], theme);
      assert.equal((await look(".or-bar"))[1], bar);
      // On a color of the doc's own, the words that read there, whatever the theme.
      assert.deepEqual(filled.map((part) => editing[part].color), filled.map(() => "rgb(31, 48, 46)"), theme);
      await on.at("Steps");
      await on.k.type(" to take");
      await on.until((files) => assert.match(files["doc.md"], /^## Steps to take$/m), "typed in");
      await on.paper.locator(".or-chip").first().click();
      assert.deepEqual(await look(".or-ui-pop"), [words, card], theme);
      await page.keyboard.press("Escape");
      await page.evaluate(() => window.app.read(true));
      await page.locator("article p").first().waitFor();
      assert.deepEqual(await looksOf(page, parts), editing, `${theme}, in its reader`);
      await on.done();
    }
  }

  async function inAnApp() {
    const md = "# Plan\n\nDue [[2027-01-15]] is $x^2$ and [a link](https://example.com/).\n\n- [ ] Write it\n\n| Who | Lines |\n|---|---|\n| Ana | 206 |\n\n```js\nlet a = 1;\n```\n";
    const on = await start({ "doc.md": md, "doc.json": '{ "tabs": [{ "id": "more", "title": "More", "file": "tabs/more.md" }] }\n', "tabs/more.md": "# More\n" });
    const { page, k, paper } = on;
    await on.at("Plan");
    await itsOwn(page, "A doc");
    await on.at("206");
    await itsOwn(page, "A table");
    await on.at("let a");
    await itsOwn(page, "Code");
    await paper.locator("a[data-h]").click();
    await on.tool("Change the link");
    await itsOwn(page, "A link");
    await k.press("Escape");
    await paper.getByText("$x^2$").click();
    await itsOwn(page, "A formula");
    await k.press("Escape");
    await on.tool("What agents should know");
    await itsOwn(page, "What agents should know");
    await k.press("Escape");
    await on.tool("Markdown");
    await itsOwn(page, "Its Markdown");
    await on.done();
  }

  // What other apps put on the clipboard.
  async function pasting() {
    const on = await start("");
    const { page, says, undo, paste } = on;
    await page.locator(".or-paper article").click();
    const all = {
      "Google Docs": [
        {
          "text/html": `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><h1 dir="ltr" style="line-height:1.38"><span style="font-size:20pt;font-weight:400;">Title</span></h1><p dir="ltr"><span style="font-weight:700;">Bold</span><span style="font-weight:400;"> and </span><span style="font-style:italic;">italic</span><span> with </span><a href="https://example.com/" style="text-decoration:none;"><span style="text-decoration:underline;color:#1155cc;">a link</span></a><span>.</span></p><ul style="margin-top:0"><li dir="ltr" style="list-style-type:disc;font-weight:400" aria-level="1"><p dir="ltr" role="presentation"><span>one</span></p></li><ul><li dir="ltr" aria-level="2"><p dir="ltr" role="presentation"><span>deep</span></p></li></ul></ul><div dir="ltr" align="left"><table><colgroup><col width="100"/><col width="100"/></colgroup><tbody><tr><td><p dir="ltr"><span>A</span></p></td><td><p dir="ltr"><span>B</span></p></td></tr><tr><td><p dir="ltr"><span>1 | 2</span></p></td><td><br></td></tr></tbody></table></div></b><br class="Apple-interchange-newline">`,
          "text/plain": "Title",
        },
        "# Title\n\n**Bold** and *italic* with [a link](https://example.com/).\n\n- one\n  - deep\n\n| A | B |\n| --- | --- |\n| 1 \\| 2 |  |\n",
      ],
      Word: [
        {
          "text/html": `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p{mso-style-name:x}</style></head><body><!--StartFragment--><h2>Part<o:p></o:p></h2><p class=MsoNormal>Some\nwords<o:p></o:p></p><p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp;</span></span></span><![endif]>One<o:p></o:p></p><p class=MsoListParagraphCxSpLast style='margin-left:1.0in;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp;&nbsp;</span></span><![endif]>Two<o:p></o:p></p><!--EndFragment--></body></html>`,
          "text/plain": "Part",
        },
        "## Part\n\nSome words\n\n- One\n  - Two\n",
      ],
      "VS Code": [
        {
          "text/html": `<div style="font-family:Menlo;white-space:pre"><div><span>let a = *1*;</span></div><div><span>  b();</span></div></div>`,
          "text/plain": "let a = *1*;\n  b();",
          "vscode-editor-data": '{"version":1,"mode":"typescript"}',
        },
        "```typescript\nlet a = *1*;\n  b();\n```\n",
      ],
      "a page that would run": [
        {
          "text/html": `<p onclick="window.ran=1">Hi <a href="javascript:window.ran=1">you</a><img src="data:image/gif;base64,x" onerror="window.ran=1"><svg onload="window.ran=1"></svg></p><script>window.ran=1</script><style>body{display:none}</style>`,
          "text/plain": "Hi you",
        },
        "Hi you\n",
      ],
      Markdown: [{ "text/plain": "# Plan\n\n- [ ] one\n- [x] *two*\n" }, "# Plan\n\n- [ ] one\n- [x] *two*\n"],
      words: [{ "text/plain": "Costs $5 and $6, 3*2*1 is <b>six</b>\n\nNext" }, "Costs $5 and $6, 3*2\\*1 is \\<b>six\\</b>\n\nNext\n"],
      "an address": [{ "text/plain": "https://example.com/a_b_c" }, "<https://example.com/a_b_c>\n"],
    };
    for (const [name, [data, md]] of Object.entries(all)) {
      await paste(data);
      await says(name, md);
      await undo();
      await says(`${name}, undone`, "");
    }
    assert.equal(await page.evaluate(() => window.ran), undefined, "nothing that's pasted runs");
    // An address over words is where they lead.
    await on.page.keyboard.type("Look here");
    await on.page.keyboard.press("Shift+ArrowLeft");
    for (let i = 0; i < 3; i++) await on.page.keyboard.press("Shift+ArrowLeft");
    await paste({ "text/plain": "https://example.com/" });
    await says("a link over words", "Look [here](https://example.com/)\n");
    // After a space, which the doc doesn't say while it's the last there.
    await on.again({ "doc.md": "Look\n" });
    await on.at("Look");
    await page.keyboard.type(" ");
    await paste({ "text/markdown": "**here** now" });
    await says("after a space", "Look **here** now\n");
    // In a table's cell, cells go in the cells from there on, and lines in those under one another.
    const table = (...rows) => ["| a | b |", "|---|---|", ...rows].join("\n") + "\n";
    for (const [what, data, now] of [
      ["cells", { "text/plain": "x\ty\nz\tw\n" }, table("| x | y |", "| z | w |")],
      ["cells, with their looks", { "text/html": "<table><tr><td><b>x</b></td><td>y</td></tr></table>", "text/plain": "x\ty" }, table("| **x** | y |")],
      ["lines", { "text/plain": "one\ntwo" }, table("| one | 2 |", "| two |  |")],
      ["a word", { "text/plain": "one" }, table("| 1one | 2 |")],
    ]) {
      await on.again({ "doc.md": table("| 1 | 2 |") });
      await on.at("1");
      await paste(data);
      await says(what, now);
    }
    // A long log goes in code whole, and there it's typed in as in any other.
    const log = Array.from({ length: 2500 }, (_, i) => `2026-12-29 10:00:00 INFO line ${i} of a log that somebody pastes, as they do\n`).join("");
    await on.again({ "doc.md": "```\nstart\n```\n" });
    await on.at("start");
    await paste({ "text/plain": log });
    await on.page.keyboard.type("end");
    await says("a log", `\`\`\`\nstart${log}end\n\`\`\`\n`);
    await on.done();
  }

  // The last letter is kept, whatever the app does next: it shows the reader, hides the editor or takes it away.
  async function kept() {
    for (const [how, leave] of [
      ["read", (page) => page.evaluate(() => window.app.read(true))],
      ["hidden", (page) => page.evaluate(() => window.app.setHidden(true))],
      ["away", (page) => page.evaluate(() => window.hide())],
    ]) {
      const on = await start("Text\n");
      const { page, k } = on;
      await on.at("Text");
      await k.type(" and more");
      await leave(page);
      assert.equal(await page.evaluate(() => window.app.handed["doc.md"]), "Text and more\n", how);
      if (how === "hidden") {
        await page.evaluate(() => window.app.setHidden(false));
        await on.at("Text and more");
        await k.type("!");
        await on.says("on again", "Text and more!\n");
      }
      if (how === "read") await page.getByText("Text and more").waitFor();
      await on.done();
    }
  }

  // An app that's slow to say what it has, and one that saves to a server: each letter is there once.
  async function slow() {
    for (const props of [{ late: 120 }, { server: true }]) {
      const on = await start("Text\n\nEnd\n", props);
      const { k, says } = on;
      await on.at("Text");
      await k.type(" that is typed", { delay: 25 });
      await k.press("Enter");
      await k.type("- one", { delay: 25 });
      await k.press("Enter");
      await k.type("two", { delay: 25 });
      await says(JSON.stringify(props), "Text that is typed\n\n- one\n- two\n\nEnd\n");
      await k.type("!");
      await says("the caret is where it was", "Text that is typed\n\n- one\n- two!\n\nEnd\n");
      await on.done();
    }
  }

  // With the keyboard alone, through what isn't words too.
  async function keyboard() {
    const md = "Top\n\n---\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n![Dot](files/dot.png)\n\nEnd\n";
    const on = await start({ "doc.md": md, "files/dot.png": dot });
    const { page, k, paper, says } = on;
    const picked = () => paper.locator("[data-on]").evaluateAll((all) => all.map((el) => el.dataset.is ?? el.dataset.kind ?? el.firstElementChild?.tagName));
    await on.at("Top");
    await k.press("ArrowDown");
    assert.equal((await picked()).length, 1, "the rule is picked");
    await k.press("ArrowDown");
    await k.type("x");
    await says("the table's first cell", md.replace("| A |", "| xA |"));
    await k.press("Backspace");
    await k.press("Tab");
    await k.press("Tab");
    await k.press("Tab");
    await k.press(LINE_END);
    await k.type("y");
    await says("its last", md.replace("| 2 |", "| 2y |"));
    await k.press("Tab");
    await says("another row", md.replace("| 2 |", "| 2y |\n|  |  |"));
    await on.undo(2);
    await says("as it was", md);
    await on.at("End");
    await k.press("ArrowUp");
    assert.deepEqual(await picked(), ["picture"]);
    await k.press("Enter");
    await k.type("Under it");
    await says("a line under it", md.replace("dot.png)", "dot.png)\n\nUnder it"));
    // A line in the line, and out of the way of what's next. The WebKit that tests are run in says that of no key.
    if (engine !== "webkit") {
      await k.press("Shift+Enter");
      await k.type("next");
      await says("two lines in one", md.replace("dot.png)", "dot.png)\n\nUnder it  \nnext"));
    }
    await k.press("ControlOrMeta+a");
    await k.press("ControlOrMeta+a");
    await k.press("Backspace");
    await k.type("New");
    await says("all of it", "New\n");
    // Out of the doc with the keyboard: Escape lets Tab go on in the page.
    await page.evaluate(() => (document.body.appendChild(document.createElement("button")).id = "after"));
    await k.press("Escape");
    await k.press("Tab");
    assert.equal(await page.evaluate(() => !document.activeElement.closest("article")), true, "Tab leaves");
    await on.done();
  }

  // With a finger: the bar has what a selection's own has with a mouse.
  async function touch() {
    const md = "# Plan\n\nSome words\n\n- [ ] Do it\n\n![A dot](dot.png)\n\n---\n";
    const on = await start({ "doc.md": md, "dot.png": dot }, {}, { width: 390, height: 844, hasTouch: true, isMobile: true });
    const { page, k, paper, says } = on;
    await paper.getByText("Some words").tap();
    await k.press(LINE_END);
    for (let i = 0; i < 5; i++) await k.press("Shift+ArrowLeft");
    await page.getByRole("button", { name: /^Bold/ }).tap();
    await says("bold", md.replace("words", "**words**"));
    await paper.getByRole("checkbox").tap();
    await says("done", md.replace("words", "**words**").replace("[ ]", "[x]"));
    // What isn't words is picked by a tap, also where its click says that a mouse made it, as on an iPhone (WebKit 282988).
    const picked = (is) =>
      on.until(async () => assert.deepEqual(await paper.locator("[data-on]").evaluateAll((all) => all.map((el) => el.dataset.is)), [is]), `a ${is}`);
    await paper.locator('[data-is="picture"]').tap();
    await picked("picture");
    await paper.locator('[data-is="rule"] hr').evaluate((el) => {
      for (const [type, pointerType] of [["pointerdown", "touch"], ["click", "mouse"]])
        el.dispatchEvent(new PointerEvent(type, { pointerType, bubbles: true, cancelable: true }));
    });
    await picked("rule");
    const small = await page.evaluate(() =>
      [...document.querySelectorAll(".or-bar button, .or-tabs button")]
        .map((el) => [el.getAttribute("aria-label") ?? el.textContent, el.getBoundingClientRect()])
        .filter(([, { width, height }]) => width && (width < 32 || height < 36))
        .map(([name, { width, height }]) => `${name} ${width}x${height}`),
    );
    assert.deepEqual(small, []);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing is wider than the phone");
    await on.done();
  }

  // What the app draws, it draws here too, and again as its source is changed.
  async function drawn() {
    const md = "Is $x^2$ it?\n\n```math\na+b\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```ask\nWhy?\n```\n\n![Live](files/live.html)\n\nHTML <b onclick=\"window.ran=1\">is</b> <img src=x onerror=\"window.ran=1\"> kept\n";
    const live = "<p>Live</p><script>document.body.append('ran')</script>";
    const on = await start({ "doc.md": md, "files/live.html": live }, { draws: true });
    const { page, k, paper, says } = on;
    let now = md;
    const is = (what, from, to) => says(what, (now = now.replace(from, to)));
    const inline = paper.locator('[data-t="math"] [data-drawn="inlineMath"]');
    assert.equal(await inline.innerText(), "x^2");
    await on.at("Is", false);
    await k.type("So ");
    await is("beside a formula", "Is $", "So Is $");
    assert.equal(await inline.innerText(), "x^2");
    await inline.click();
    const tex = page.getByRole("textbox", { name: "The formula, in TeX" });
    await tex.fill("y^3");
    await page.locator('.or-ui-shows [data-drawn="inlineMath"]').getByText("y^3").waitFor();
    await k.press("Enter");
    await is("another formula", "$x^2$", "$y^3$");
    await paper.locator('[data-drawn="inlineMath"]').getByText("y^3").waitFor();
    await paper.locator('[data-drawn="mermaid"]').dblclick();
    const source = page.getByRole("textbox", { name: "The diagram, in Mermaid" });
    await source.press(mac ? "Meta+ArrowDown" : "Control+End");
    await source.pressSequentially("\n  B --> C");
    await paper.locator('[data-drawn="mermaid"]').getByText("B --> C").waitFor();
    await is("a diagram, as it's typed", "A --> B\n", "A --> B\n  B --> C\n");
    await k.press("Escape");
    await on.undo();
    await is("undone at once", "A --> B\n  B --> C\n", "A --> B\n");
    await on.tool("Draft message");
    assert.deepEqual(await page.evaluate(() => window.app.drafts), ["Why?"]);
    await paper.frameLocator('iframe[data-drawn="live"]').getByText("ran").waitFor();
    assert.equal(await page.evaluate(() => window.ran), undefined, "nothing in the doc runs in the page");
    await on.done();
  }

  // Somebody else changes the doc while it's typed in: both are there, and the caret stays with its words.
  async function together() {
    const on = await start("# Plan\n\nThis one is mine\n\nTheirs\n");
    const { page, k, says } = on;
    const give = (make) => page.evaluate((make) => window.app.set({ ...window.app.files, "doc.md": new Function("md", `return ${make}`)(window.app.files["doc.md"]) }), make);
    await on.at("mine");
    await k.type(" and");
    await give('md.replace("Theirs", "Theirs now").replace("# Plan", "# Plan\\n\\nAbove")');
    await on.line("Theirs now").waitFor();
    await k.type(" longer");
    await says("both", "# Plan\n\nAbove\n\nThis one is mine and longer\n\nTheirs now\n");
    await give('md.replace("This", "So this")');
    await on.line("So this").waitFor();
    await k.type("!");
    await says("in one line", "# Plan\n\nAbove\n\nSo this one is mine and longer!\n\nTheirs now\n");
    await on.undo(6);
    await says("only what was done here is undone", "# Plan\n\nAbove\n\nSo this one is mine\n\nTheirs now\n");
    // It doesn't take the keyboard from where it is.
    await page.evaluate(() => {
      const field = document.body.appendChild(document.createElement("input"));
      field.id = "other";
      field.focus();
    });
    await give('md.replace("So this", "This")');
    await on.line("This one").waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "other");
    // The caret stays by its letters, wherever those are then.
    const table = (...rows) => ["| a | b |", "|---|---|", ...rows].join("\n") + "\n";
    for (const [what, md, at, from, to, now] of [
      ["a line above, and in mine", "# Plan\n\nThis is mine\n", "mine", "This is", "New line\n\nThis one is", "# Plan\n\nNew line\n\nThis one is mine!?\n"],
      ["an item above", "- one\n- two\n- three\n", "two", "- two", "- new\n- TWO or two", "- one\n- new\n- TWO or two!?\n- three\n"],
      ["my line in two", "First part. Second part\n\nEnd\n", "part", "t. S", "t.\n\nS", "First part.\n\nSecond part!?\n\nEnd\n"],
      ["mine with the one before", "First part.\n\nSecond\n\nEnd\n", "Second", ".\n\nS", ". S", "First part. Second!?\n\nEnd\n"],
      ["a row above", table("| one | two |", "| three | four |"), "three", "| one", "| new | row |\n| one", table("| new | row |", "| one | two |", "| three!? | four |")],
      ["a column before", table("| one | two |"), "one", table("| one! | two |"), "| x | a | b |\n|---|---|---|\n| y | one! | two |\n", "| x | a | b |\n|---|---|---|\n| y | one!? | two |\n"],
      ["code above mine", "```js\nlet a\n```\n", "let", "let", "// new\nlet", "```js\n// new\nlet a!?\n```\n"],
    ]) {
      await on.again({ "doc.md": md });
      await on.at(at);
      await k.type("!");
      await on.until((files) => assert.match(files["doc.md"], /!/), what);
      await on.theirs(from, to);
      await page.waitForTimeout(60);
      await k.type("?");
      await says(what, now);
    }
    await on.done();
  }

  // As a keyboard for Japanese puts letters together, and a phone's does with every word.
  async function composing() {
    const on = await start("# Plan\n\nSome\n");
    const { page, k, says } = on;
    await on.at("Some");
    const cdp = await page.context().newCDPSession(page);
    for (const text of ["ｎ", "に", "にほ", "日本"]) await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await cdp.send("Input.insertText", { text: "日本" });
    await says("composed", "# Plan\n\nSome日本\n");
    await k.type(" ok");
    await k.press("Enter");
    await cdp.send("Input.imeSetComposition", { text: "あ", selectionStart: 1, selectionEnd: 1 });
    await cdp.send("Input.insertText", { text: "亜" });
    await says("in a new line", "# Plan\n\nSome日本 ok\n\n亜\n");

    // The page changes under a word that isn't whole yet. Whatever comes of that, what's typed next is kept.
    const begin = (text) => cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    const commit = (text) => cdp.send("Input.insertText", { text });
    const md = "One\n\nWords here\n\nEnd\n";
    const meanwhile = async (what, make, end, now) => {
      await on.again({ "doc.md": md });
      await on.at("Words");
      await begin("に");
      await make();
      await end();
      await k.type("!");
      await says(what, now);
      await on.at("End");
      await k.type(" too");
      await says(`${what}, and in another line`, now.replace("End", "End too"));
    };
    const word = () => commit("日本");
    await meanwhile("its line is another's too", () => on.theirs("Words", "Words right"), word, md.replace("Words here", "Words right here日本!"));
    await meanwhile("a line above it", () => on.theirs("One", "One\n\nNew"), word, md.replace("One", "One\n\nNew").replace("here", "here日本!"));
    // One that's drawn anew has what there was of the word by then.
    await meanwhile("its line is a heading", () => on.theirs("Words", "## Words"), word, md.replace("Words here", "## Words hereに日本!"));
    await meanwhile("its line is gone", () => on.theirs("Words here\n\n", ""), word, "One\n\n日本!End\n");
    await meanwhile("no word after all", () => on.theirs("Words", "Words right"), () => begin(""), md.replace("Words here", "Words right here!"));
    await on.again({ "doc.md": md });
    await on.at("Words");
    await begin("に");
    await page.evaluate(() => window.app.setHidden(true));
    await page.evaluate(() => window.app.setHidden(false));
    await on.at("Words");
    await k.type("!");
    await says("hidden meanwhile", md.replace("here", "hereに!"));
    // One in bold, and one over a picture.
    await on.again({ "doc.md": "Some\n\n---\n\nEnd\n" });
    await on.at("Some");
    await k.type(" ");
    await k.press("ControlOrMeta+b");
    await begin("に");
    await word();
    await says("in bold", "Some **日本**\n\n---\n\nEnd\n");
    await on.page.locator('[data-is="rule"]').click();
    await begin("に");
    await word();
    await says("over a rule", "Some **日本**\n\n日本\n\nEnd\n");
    await on.done();
  }

  // What has no words is picked whole: what's typed is in a line in its place, and Backspace takes all of it.
  async function wordless() {
    const all = ["---", "![Dot](files/dot.png)", "```toc\n```", "<div>Hi</div>", "```mermaid\nflowchart LR\n```"];
    const on = await start({ "doc.md": "", "files/dot.png": dot });
    const { page, k, paper, each } = on;
    const pick = () => paper.locator("[data-b]").nth(1).click();
    const [text, gone] = [(one) => `Top\n\n${one}\n\nEnd\n`, "Top\n\nEnd\n"];
    const cut = () => page.evaluate(() => document.querySelector("article").dispatchEvent(new ClipboardEvent("cut", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })));
    for (const one of all) {
      const md = text(one);
      await each([
        [`typed over ${one}`, md, () => pick().then(() => k.type("xy")), text("xy")],
        [`undone ${one}`, md, () => pick().then(() => k.type("x")).then(() => on.undo()), md],
        [`Backspace at ${one}`, md, () => pick().then(() => k.press("Backspace")), gone],
        [`cut ${one}`, md, () => pick().then(cut), gone],
      ]);
      // Firefox has nothing on a clipboard that a test makes.
      if (engine !== "firefox") await each([[`pasted over ${one}`, md, () => pick().then(() => on.paste({ "text/plain": "pasted" })), text("pasted")]]);
      // At an end of the doc, where the browser has no place beside it.
      const whole = async () => {
        await on.at("Words");
        await k.press("ControlOrMeta+a");
        await k.press("ControlOrMeta+a");
      };
      for (const md of [`${one}\n\nWords\n`, `Words\n\n${one}\n`, `${one}\n\nWords\n\n${one}\n`])
        await each([
          [`typed over all of ${md}`, md, () => whole().then(() => k.type("xy")), "xy\n"],
          [`all of ${md} gone`, md, () => whole().then(() => k.press("Backspace")), ""],
        ]);
    }
    await on.done();
  }

  // A caret is only where it can type: not in a date at an end of a line, nor beside a table's cells or between two pictures.
  async function edges() {
    const picture = "![Dot](files/dot.png)";
    const on = await start({ "doc.md": "", "files/dot.png": dot });
    const { page, k, paper, each, line, press } = on;
    const due = "Above\n\nDue [[2027-01-15]]\n\nBelow\n";
    const end = (...keys) => async () => {
      await line("Due").click({ position: { x: 5, y: 5 } });
      await k.press(LINE_END);
      await press(keys);
    };
    const say = (words) => due.replace("Due [[2027-01-15]]", words);
    await each([
      ["typed after a date", due, end("xy"), say("Due [[2027-01-15]]xy")],
      ["a new line after it", due, end("Enter", "next"), say("Due [[2027-01-15]]\n\nnext")],
      // To Playwright's WebKit that's Enter.
      ...(engine === "webkit" ? [] : [["a break after it", due, end("Shift+Enter", "next"), say("Due [[2027-01-15]]  \nnext")]]),
      ["taken out", due, end("Backspace"), say("Due")],
      ["joined with the next", due, end("Delete"), "Above\n\nDue [[2027-01-15]]Below\n"],
      ["before it", due, end("ArrowLeft", "xy"), say("Due xy[[2027-01-15]]")],
      ["at the start of a line", due.replace("Due ", "").replace("15]]", "15]] due"), async () => {
        await line("due").click();
        await k.press(LINE_START);
        await k.type("xy");
      }, "Above\n\nxy[[2027-01-15]] due\n\nBelow\n"],
    ]);
    // Pressed in the middle between two blocks, or beside one.
    const between = (a, b = a + 1, x = 2) => async () => {
      const box = (i) => paper.locator("[data-b]").nth(i).boundingBox();
      const [one, next] = [await box(a), await box(b)];
      await page.mouse.click(one.x + x, (one.y + one.height + next.y) / 2);
      await k.type("xy");
    };
    const at = (...blocks) => ["# Plan", ...blocks, "End"].join("\n\n") + "\n";
    await each([
      ["between two pictures", at(picture, picture), between(1), at(picture, "xy", picture)],
      ["a rule and a picture", at("---", picture), between(1), at("---", "xy", picture)],
      ["a picture and words", at(picture, "Words"), between(1), at(picture, "xyWords")],
      ["a table and a rule", at("| a |\n|---|\n| b |", "---"), between(1, 2, 300), at("| a |\n|---|\n| bxy |", "---")],
      ["on a footnote's number", "Words[^1]\n\n[^1]: why\n", async () => {
        const { x, y } = await paper.locator(".or-sign").first().boundingBox();
        await page.mouse.click(x + 2, y + 8);
        await k.type("xy");
      }, "Words[^1]\n\n[^1]: xywhy\n"],
    ]);
    const table = "| a | b |\n|---|---|\n| c | d |\n";
    const from = (cell, ...keys) => async () => {
      await line(cell).click();
      await press(keys);
    };
    await each([
      ["left of the first cell", table, from("a", LINE_START, "ArrowLeft", "xy"), table.replace("| a", "| xya")],
      ["up from it", table, from("a", LINE_START, "ArrowUp", "xy"), table.replace("| a", "| xya")],
      ["past the last one there's a line", table, from("d", LINE_END, "ArrowRight", "xy"), `${table}\nxy\n`],
    ]);
    await on.done();
  }

  // Beside a box, which is a letter to the words around it.
  async function boxes() {
    const table = "| Done | What |\n|---|---|\n| [x] | one |\n";
    const on = await start(table);
    const { page, k, paper, each } = on;
    await each([
      ["after one in a cell", table, async () => {
        const { x, y, width, height } = await paper.locator('[data-w="1,0"]').boundingBox();
        await page.mouse.click(x + width - 5, y + height / 2);
        await k.type("yes");
      }, table.replace("[x]", "[x] yes")],
      ["before one", "[ ] do\n\nEnd\n", () => on.at("do", false).then(() => k.type("xy")), "xy[ ] do\n\nEnd\n"],
    ]);
    await on.done();
  }

  // What a toggle that's shut has in it stays there, and is seen before anything is joined to it.
  async function folded() {
    const on = await start("");
    const { page, k, each, press } = on;
    const md = "- > Why\n  - Secret one\n  - Secret two\n\nAfter words\n";
    const at = (text, end, ...keys) => async () => {
      await on.at(text, end);
      await press(keys);
    };
    await each([
      ["joined to its title", md, at("After", false, "Backspace", "x"), "- > WhyxAfter words\n  - Secret one\n  - Secret two\n"],
      ["from its title", md, at("Why", true, "Delete", "x"), "- > WhyxAfter words\n  - Secret one\n  - Secret two\n"],
      ["into it", "- > Why\n  - Secret one\n- Next\n", at("Next", true, "Tab", "x"), "- > Why\n  - Secret one\n  - Nextx\n"],
      ["over its end", md, at("Why", true, "Shift+ArrowRight", "Shift+ArrowRight", "Backspace"), "- > Whyfter words\n  - Secret one\n  - Secret two\n"],
    ]);
    // All of the doc has it too.
    await on.again({ "doc.md": "First\n\n- > Why\n  - Secret one\n" });
    await on.at("First");
    await k.press("ControlOrMeta+a");
    await k.press("ControlOrMeta+a");
    const cut = await page.evaluate(() => {
      const clipboardData = new DataTransfer();
      document.querySelector("article").dispatchEvent(new ClipboardEvent("cut", { clipboardData, bubbles: true, cancelable: true }));
      return clipboardData.getData("text/markdown");
    });
    if (engine !== "firefox") assert.equal(cut, "First\n\n- > Why\n  - Secret one");
    await on.says("all of it cut", "");
    await on.done();
  }

  // What's typed in a field in the doc is kept as the field is left, and as the editor goes.
  async function fields() {
    const on = await start("```\ncode\n```\n\n<div>\none\n</div>\n");
    const { page, k, paper, says } = on;
    const last = (what, md) => on.until(async () => assert.equal(await page.evaluate(() => window.app.handed?.["doc.md"]), md), what);
    const lang = page.getByRole("textbox", { name: "Language" });
    await lang.click();
    await k.type("js");
    await k.press("Enter");
    await k.type("let ");
    await says("the language, and on in the code", "```js\nlet code\n```\n\n<div>\none\n</div>\n");
    await lang.fill("ts");
    await page.evaluate(() => window.hide());
    await last("the language as it goes", "```ts\nlet code\n```\n\n<div>\none\n</div>\n");
    // What reads as several blocks waits until it's done. Others' changes are in it by then.
    await on.again({ "doc.md": "Top\n\n<div>\none\ntwo\n</div>\n\nEnd\n" });
    await paper.locator(".or-drawn").dblclick();
    const source = page.getByRole("textbox", { name: "Markdown" });
    await source.fill("Mine\n\n<div>\none\ntwo\n</div>");
    await on.theirs("two", "two of theirs");
    await on.until(async () => assert.equal(await source.inputValue(), "Mine\n\n<div>\none\ntwo of theirs\n</div>"), "theirs in the field");
    await on.at("End");
    await says("both", "Top\n\nMine\n\n<div>\none\ntwo of theirs\n</div>\n\nEnd\n");
    // The whole doc as Markdown: its lines end as they did, and the caret stays where it is.
    await on.again({ "doc.md": "# Plan\r\n\r\nOne\r\n\r\nTwo\r\n" });
    await on.tool("Markdown");
    const raw = page.getByRole("textbox", { name: "Markdown" });
    await raw.evaluate((el) => el.setSelectionRange(el.value.indexOf("One") + 3, el.value.indexOf("One") + 3));
    await k.type(" more");
    await on.theirs("Two", "Two now");
    await on.until(async () => assert.match(await raw.inputValue(), /Two now/), "theirs");
    await k.type(" words");
    await says("typed on", "# Plan\r\n\r\nOne more words\r\n\r\nTwo now\r\n");
    // Back in the doc, the keyboard is too: what was typed is undone.
    await on.tool("Markdown");
    await on.line("Two now").waitFor();
    await k.press("ControlOrMeta+z");
    await says("undone", "# Plan\r\n\r\nOne\r\n\r\nTwo now\r\n");
    await on.at("One");
    await on.tool("Markdown");
    await raw.waitFor();
    await on.tool("Markdown");
    await k.type(" and on");
    await says("where it was", "# Plan\r\n\r\nOne and on\r\n\r\nTwo now\r\n");
    await on.done();
  }

  // What a browser can't be driven to do: to put a word together from several keys, to be a phone, or to take a made-up paste.
  const cannot = { webkit: [composing], firefox: [composing, touch, pasting] }[engine] ?? [];
  const run = (...tests) => beside(open, tests.filter((test) => !cannot.includes(test)));
  await run(typing, untouched, adding, tables, lists, selecting, moving, things, pictures, sides, sources);
  await run(wordless, edges, boxes, folded, fields);
  await run(settings, designed, pasting, kept, slow, keyboard, touch, drawn, together, composing, inAnApp);
  console.log("A doc written in, by two people too, with nothing in it or pasted into it run, passed");
}
await alone(import.meta.url, docTest);
