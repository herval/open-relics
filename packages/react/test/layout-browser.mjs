// A whiteboard's pages, and what's on a slide and how that's laid out, changed by hand in Chrome.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { build } from "esbuild";
import { pagesOf, boardFrom } from "../dist/board.js";
import { drag, editorApp, LINE_END, lines, rowsOf } from "./editor-app.mjs";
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

// With a look of its own, and written as no browser would.
const deck = {
  "deck.json": '{ "v": 1, "title": "Quay",  "order": ["text", "cards"], "later": [1,  2] }\n',
  "deck.css": `section { width: 1920px; height: 1080px; box-sizing: border-box; padding: 100px 140px; background: #fbfaf7;
  font: 36px/1.4 sans-serif }
h2 { font-size: 72px; line-height: 1.2; margin: 0 0 40px }
p { margin: 0 0 30px; max-width: 1200px }
.cards { display: flex; gap: 40px }
.cards > div { flex: 1; padding: 40px; background: #fff }
img { border-radius: 20px; max-width: 700px }
`,
  "slides/text.html": `<section id='text' DATA-later="1">
  <h2>Four things</h2>
  <UL class=big>
    <li>People arrive
    <li class="fragment">The ferry&rsquo;s full</li>
  </UL>
  <p>Counted in March.<br/>By hand.</p>
  <!-- kept --><aside>Say it &lt;slowly&gt;.</aside>
</section>
`,
  "slides/cards.html": `<section id="cards" data-layout='mine'>
  <h2>What it costs</h2>
  <div class="cards">
    <div><h3>One boat</h3><p>120 a day</p></div>
    <div><h3>Two boats</h3><p>210 a day</p></div>
    <div><h3>A bridge</h3><p>4 million</p></div>
  </div>
</section>
`,
};
const TEXT = "slides/text.html";
const CARDS = "slides/cards.html";
// A plain gray picture.
function png(w, h, gray = 150) {
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  const rows = Buffer.alloc((w + 1) * h, gray);
  for (let y = 0; y < h; y++) rows[y * (w + 1)] = 0;
  const start = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
  return Buffer.concat([start, chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
const picture = (w, h, name = "a.png") => ({ name, mimeType: "image/png", buffer: png(w, h) });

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

  // Each of them is large enough for a finger, and on the phone.
  const forFinger = (on, what, wide = 390) =>
    on.until(async () => {
      const all = await what.all();
      assert.ok(all.length, "There are none");
      for (const one of all) {
        const { x, width, height } = (await one.boundingBox()) ?? {};
        assert.ok(height >= 44 && width >= 44 && x >= 0 && x + width <= wide, `${width} by ${height} at ${x}`);
      }
    }, "For a finger");

  async function phone() {
    const on = await open("phone-pages", flow, { theme: "dark" }, { width: 390, height: 800, hasTouch: true });
    const { page, frame, until, undo } = on;
    const list = frame.getByRole("menu", { name: "Pages" });
    await frame.locator('[data-id="cart"]').waitFor();
    const was = await on.now();
    const large = () => forFinger(on, list.locator("button, input"));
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

  // One with that deck in it.
  async function slides(name, props, context) {
    const on = await open(name, deck, props, context);
    const { page, frame } = on;
    const stage = frame.locator("#stage");
    const choosers = [];
    page.on("filechooser", (chooser) => choosers.push(chooser));
    await stage.getByText("Four things").waitFor();
    const was = await on.now();
    const button = (name) => frame.getByRole("button", { name, exact: true });
    return {
      ...on,
      was,
      stage,
      button,
      words: (text) => stage.getByText(text).first(),
      go: (name) => frame.locator("#strip").getByRole("button", { name }).click(),
      /** What has the frame, by its name. */
      picked: (name) => frame.locator("#frame:not([hidden])").and(frame.getByRole("group", { name })).waitFor(),
      free: () => frame.locator("#frame").waitFor({ state: "hidden" }),
      pull: (at) => frame.locator(`#frame [data-h=${at}]`),
      more: async (item) => {
        await frame.locator("#pick").getByRole("button", { name: "More" }).click();
        await frame.getByRole("menuitem", { name: item }).click();
      },
      /** Where it is on the slide: [left, top, width, height] in the slide's own pixels. */
      async at(what) {
        const [on, box] = [await stage.boundingBox(), await what.boundingBox()];
        const z = on.width / 1920;
        return [(box.x - on.x) / z, (box.y - on.y) / z, box.width / z, box.height / z].map(Math.round);
      },
      /** Of a file, the lines that are other ones, without those that are only somewhere else in it. */
      changed: async (path) => lines(was[path], (await on.now())[path]),
      async give(act, ...files) {
        const n = choosers.length;
        await act();
        for (let i = 0; i < 100 && choosers.length === n; i++) await page.waitForTimeout(30);
        assert.ok(choosers.length > n, "It didn't ask for a picture");
        await choosers[n].setFiles(files);
      },
    };
  }
  const near = (a, b, by = 2) =>
    assert.ok(a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= by), `${a} isn't near ${b}`);

  // What's on a slide, moved, pulled larger, put before another one, copied and taken out.
  async function parts() {
    const on = await slides("parts");
    const { page, frame, until, undo, was, stage, words, picked, at } = on;
    const style = (html, tag) => new RegExp(`<${tag}[^>]* style="([^"]*)"`).exec(html)?.[1];

    // A click in words types in them. Escape picks them, and then lets go.
    await words("Four things").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type("!");
    await page.keyboard.press("Escape");
    await picked("Heading: Four things!, 1 of 3");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    const moved = '  <h2 style="position: relative; left: 0px; top: 8px">Four things!</h2>';
    const heading = { out: ["  <h2>Four things</h2>"], in: [moved] };
    await until(async () => assert.deepEqual(await on.changed(TEXT), heading), "Moved by its keys");
    await page.keyboard.press("Tab");
    await picked("List: People arrive The ferry’s full, 2 of 3");
    await page.keyboard.press("Tab");
    await picked("Text: Counted in March. By hand., 3 of 3");
    await page.keyboard.press("Escape");
    await on.free();

    // Dragged by its words: nothing is typed in them, and what's round them stays where it is.
    const text = stage.locator("p");
    const [list, from] = [await at(stage.locator("ul")), await at(text)];
    await drag(page, text, [200, 90]);
    assert.equal(await frame.locator("[contenteditable]").count(), 0);
    const z = (await stage.boundingBox()).width / 1920;
    await until(async (now) => {
      assert.match(style(now[TEXT], "p"), /^position: relative; left: [\d.]+px; top: [\d.]+px$/);
      near(await at(text), [from[0] + 200 / z, from[1] + 90 / z, from[2], from[3]], 6 / z + 1);
    }, "Dragged by its words");
    near(await at(stage.locator("ul")), list, 0);
    // By its edge, to near where the list starts: it goes there, with a line that says so.
    const edge = await frame.locator("#frame .edge.is-n").boundingBox();
    const by = (list[0] - (await at(text))[0]) * z;
    await page.mouse.move(edge.x + 60, edge.y + 2);
    await page.mouse.down();
    await page.mouse.move(edge.x + 60 + by / 2, edge.y + 30, { steps: 4 });
    await page.mouse.move(edge.x + 63 + by, edge.y + 40, { steps: 4 });
    await frame.locator("#over .guide").first().waitFor();
    await page.mouse.up();
    await frame.locator("#over .guide").first().waitFor({ state: "detached" });
    assert.equal((await at(text))[0], list[0]);
    // What's dragged while Escape is pressed goes back.
    const there = await on.now();
    await page.mouse.move(edge.x + 63 + by, edge.y + 42);
    await page.mouse.down();
    await page.mouse.move(edge.x + 200, edge.y + 200, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await page.waitForTimeout(60);
    assert.deepEqual(await on.now(), there);

    // Narrower: its words go on in more lines. And as wide as somebody says.
    const wide = await at(text);
    await drag(page, on.pull("e"), [-560, 0]);
    await until(async (now) => {
      assert.match(style(now[TEXT], "p"), /width: [\d.]+px/);
      const [, , w, h] = await at(text);
      assert.ok(w < wide[2] - 500 / z && h >= wide[3], `${w} by ${h}`);
    }, "Narrower");
    await on.more("Size and place");
    await frame.getByRole("spinbutton", { name: "Width" }).fill("640");
    await page.keyboard.press("Enter");
    await until((now) => assert.match(style(now[TEXT], "p"), /width: 640px/), "By a number");
    await page.keyboard.press("Escape");
    validate(await on.now());

    // Before another one, copied, and taken out.
    await picked(/^Text: Counted/);
    await page.keyboard.press("Alt+ArrowUp");
    await until((now) => {
      assert.match(now[TEXT], /<\/h2>\n {2}<p [^>]*>Counted in March\.<br\/>By hand\.<\/p>\n {2}<UL class=big>/);
      assert.match(now[TEXT], /full<\/li>\n {2}<\/UL>\n {2}<!-- kept --><aside>Say it &lt;slowly&gt;\.<\/aside>/);
    }, "Before the list");
    await page.keyboard.press("ControlOrMeta+d");
    await picked(/^Text: Counted.*, 3 of 4$/);
    await page.keyboard.press("Tab");
    await picked(/^List: /);
    await page.keyboard.press("Delete");
    await on.free();
    await until((now) => {
      assert.equal(now[TEXT].match(/Counted in March\.<br\/>/g).length, 2);
      assert.doesNotMatch(now[TEXT], /UL|<li/);
    }, "Copied, and taken out");
    validate(await on.now());

    // A box that's among others goes past the next one, and so does what's in it.
    await on.go(/What it costs/);
    const card = stage.locator(".cards > div").first();
    const { x, y, width, height } = await card.boundingBox();
    await page.mouse.click(x + width / 2, y + height - 6);
    await picked("Box: One boat 120 a day, 1 of 3");
    await frame.locator("#pick").getByRole("button", { name: "Move right" }).click();
    await picked("Box: One boat 120 a day, 2 of 3");
    const cards = was[CARDS].split("\n");
    [cards[3], cards[4]] = [cards[4], cards[3]];
    await until((now) => assert.equal(now[CARDS], cards.join("\n")), "The next one's place");
    await words("210 a day").click();
    await page.keyboard.press("Escape");
    await picked("Text: 210 a day, 2 of 2");
    await page.keyboard.press("Shift+Enter");
    await picked("Box: Two boats 210 a day, 1 of 3");
    await page.keyboard.press("Shift+Enter");
    await picked(/^Box: Two boats .*, 2 of 2$/);

    // Copied to another slide, by the keys.
    await words("210 a day").click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+c");
    await on.go(/Four things/);
    await page.keyboard.press("ControlOrMeta+v");
    await picked(/^Text: 210 a day, 4 of 4$/);
    await until((now) => assert.match(now[TEXT], /\n {2}<p>210 a day<\/p>\n/), "Pasted");
    validate(await on.now());

    await undo(30);
    await until((now) => assert.deepEqual(now, was), "All of it undone");
    await on.done();
  }

  // Pictures from this machine, pasted, and dropped at a place.
  async function given() {
    const on = await slides("given");
    const { page, frame, until, undo, was, stage, button, picked, at, give } = on;
    const img = stage.locator("img");
    const told = (now) => /<img src="(_blob\/[0-9a-f]{32}\.png)" alt="([^"]*)" style="([^"]*)">/.exec(now[TEXT]) ?? [];

    // In the middle, no larger than it is, over what the deck says of its pictures' width.
    await give(() => button("Picture").click(), picture(900, 300));
    await picked("Picture, 4 of 4");
    near(await at(img), [510, 390, 900, 300]);
    const now = await until((now) => {
      const [tag, src] = told(now);
      assert.ok(src in now, src);
      assert.deepEqual(
        { ...now, [src]: 0 },
        { ...was, [src]: 0, [TEXT]: was[TEXT].replace("</p>\n", `</p>\n  ${tag}\n`) },
      );
      return now;
    }, "A picture");
    validate(now);

    // Larger by a corner, it keeps its shape. Another one is as large, and where the first one was.
    await drag(page, on.pull("se"), [-150, -20]);
    const small = await until(async () => {
      const box = await at(img);
      assert.ok(box[2] < 800 && Math.abs(box[2] / box[3] - 3) < 0.03, `${box}`);
      near(box.slice(0, 2), [510, 390]);
      return box;
    }, "Smaller");
    await button("Description").click();
    await page.keyboard.type('The "quay"');
    await page.keyboard.press("Enter");
    await picked('Picture: The "quay", 4 of 4');
    const first = told(await on.now())[1];
    await give(() => button("Another picture").click(), picture(400, 400));
    await until((now) => {
      const [, src, alt, style] = told(now);
      assert.ok(src !== first && src in now && !(first in now), `${src} in the place of ${first}`);
      assert.equal(alt, "The &quot;quay&quot;");
      assert.match(style, /object-fit: cover/);
    }, "Another one");
    near(await at(img), small);
    validate(await on.now());

    // Behind the words, and in front again.
    await drag(page, img, [-200, -230]);
    await on.more("Send to back");
    await until((now) => {
      assert.match(told(now)[3], /z-index: -1/);
      assert.match(now[TEXT], /^<section id='text' DATA-later="1" style="isolation: isolate">/);
    }, "Behind");
    await page.keyboard.press("]");
    await until((now) => assert.match(told(now)[3], /z-index: 1/), "In front");

    // Dropped where it's to be, and pasted.
    const files = (name) =>
      frame.locator("body").evaluateHandle(
        (_, [bytes, name]) => {
          const data = new DataTransfer();
          const file = new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name, { type: "image/png" });
          data.items.add(file);
          return data;
        },
        [png(200, 100).toString("base64"), name],
      );
    const box = await stage.boundingBox();
    const z = box.width / 1920;
    const where = { clientX: box.x + 1500 * z, clientY: box.y + 800 * z };
    const dataTransfer = await files("b.png");
    await stage.dispatchEvent("dragover", { dataTransfer, ...where });
    await stage.dispatchEvent("drop", { dataTransfer, ...where });
    await until(() => img.nth(1).waitFor(), "Dropped");
    await picked("Picture, 5 of 5");
    near(await at(img.nth(1)), [1400, 750, 200, 100], 3);
    await stage.evaluate(
      (stage, data) => {
        const event = new Event("paste", { bubbles: true, cancelable: true });
        stage.dispatchEvent(Object.defineProperty(event, "clipboardData", { value: data }));
      },
      await files("c.png"),
    );
    await picked("Picture, 6 of 6");
    near(await at(img.nth(2)), [860, 490, 200, 100]);
    // One that a camera made is made smaller.
    await give(() => button("Picture").click(), picture(5000, 2500));
    await picked("Picture, 7 of 7");
    const large = await until(async (now) => {
      const wide = await img.nth(3).evaluate((img) => img.naturalWidth);
      assert.ok(wide > 1000 && wide < 5000, `${wide}`);
      return now;
    }, "A large one");
    validate(large);

    // The reader shows them where they are here.
    const places = await Promise.all([0, 1, 2, 3].map((i) => at(img.nth(i))));
    await page.evaluate(() => window.app.read(true));
    const read = page.locator(".or-slide section").first();
    await read.locator("img").nth(3).waitFor();
    const size = await read.boundingBox();
    for (const [i, place] of places.entries()) {
      const { x, y, width, height } = await read.locator("img").nth(i).boundingBox();
      const k = 1920 / size.width;
      near([(x - size.x) * k, (y - size.y) * k, width * k, height * k], place, 4);
    }
    await page.evaluate(() => window.app.read(false));
    await stage.locator("img").first().waitFor();
    await on.done();
  }

  // A slide in each of its layouts, seen before it's chosen, and back as it was written.
  async function laid() {
    const on = await slides("laid");
    const { page, frame, until, undo, was, stage, button, words, picked, at, give } = on;
    const panel = frame.getByRole("group", { name: "Layout" });
    const choose = async (name) => {
      await button("Layout").click();
      await panel.getByRole("button", { name, exact: true }).click();
      await panel.waitFor({ state: "detached" });
    };
    await button("Layout").click();
    await panel.waitFor();
    const all = ["Heading and text", "Two columns", "Text and picture", "Picture and text", "Full picture"];
    assert.deepEqual(await panel.locator(".lay > span:last-child").allTextContents(), all);
    assert.equal(await panel.locator("[aria-pressed=true]").textContent(), all[0]);
    // By its keys, and with nothing chosen.
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    assert.deepEqual(await on.now(), was);

    // Side by side. What's said, shown step by step and noted is the same, and so are the deck's own rules.
    await choose("Two columns");
    const two = await until((now) => {
      assert.match(now[TEXT], /^<section id='text' DATA-later="1" data-or-layout="columns">/);
      assert.deepEqual({ ...now, [TEXT]: 0 }, { ...was, [TEXT]: 0 });
      for (const line of was[TEXT].split("\n").slice(3, 6)) assert.ok(now[TEXT].includes(`\n${line}\n`), line);
      assert.match(now[TEXT], /<!-- kept --><aside>Say it &lt;slowly&gt;\.<\/aside>\n<\/section>\n$/);
      return now;
    }, "Two columns");
    validate(two);
    const [list, text] = [await at(stage.locator("ul")), await at(stage.locator("p"))];
    assert.ok(text[0] > 960 && list[0] < 200 && Math.abs(list[1] - text[1]) < 3, `${list} beside ${text}`);
    // What's typed in one layout is there in all of them.
    await words("Counted").click({ position: { x: 20, y: 10 } });
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" Twice.");
    await page.keyboard.press("Escape");
    // What's moved in one stays in that one.
    await page.keyboard.press("Shift+ArrowDown");
    await choose("Text and picture");
    const place = stage.locator("[data-or-box=picture]");
    near(await at(place), [1000, 100, 780, 880]);
    assert.ok((await at(stage.locator("p")))[2] <= 780);
    // A picture that's given to the slide goes in its place.
    await give(() => place.click(), picture(390, 440));
    await picked(/^Picture, /);
    near(await at(stage.locator("img")), [1000, 100, 780, 880]);
    validate(await on.now());
    await choose("Picture and text");
    near(await at(stage.locator("img")), [140, 100, 780, 880]);
    assert.ok((await at(stage.locator("h2")))[0] > 990);
    await choose("Full picture");
    near(await at(stage.locator("img")), [0, 0, 1920, 1080]);
    const over = await at(stage.locator("p"));
    assert.ok(over[1] > 540, `The words are at the bottom: ${over}`);
    validate(await on.now());
    // Whoever reads it sees the picture behind the words too.
    await page.evaluate(() => window.app.read(true));
    const read = page.locator(".or-slide section").first();
    const [size, img] = [await read.boundingBox(), await read.locator("img").boundingBox()];
    near([img.x, img.y, img.width, img.height], [size.x, size.y, size.width, size.height]);
    const top = await read.locator("p").evaluate((p) => {
      const { left, top, height } = p.getBoundingClientRect();
      return p.getRootNode().elementFromPoint(left + 5, top + height / 2).localName;
    });
    assert.equal(top, "p");
    await page.evaluate(() => window.app.read(false));
    await words("Counted").waitFor();
    const full = await on.now();

    // As it was written, with what was typed and given since.
    await choose("Original");
    await until((now) => {
      const [tag] = /<img [^>]*>/.exec(now[TEXT]);
      const said = was[TEXT].replace("March.<br/>By hand.", "March. Twice.<br/>By hand.");
      assert.equal(now[TEXT].replace(`  ${tag}\n`, ""), said);
    }, "Its own again");
    await undo();
    await until((now) => assert.deepEqual(now, full), "Undone");
    await on.done();
  }

  // New slides with something to fill in, and words where there were none.
  async function anew() {
    const on = await slides("anew");
    const { page, frame, until, undo, was, stage, button, picked, give } = on;
    const panel = frame.getByRole("group", { name: "New slide" });
    const added = async (name) => {
      const had = JSON.parse((await on.now())["deck.json"]).order;
      await button("New slide with a layout").click();
      await panel.getByRole("button", { name, exact: true }).click();
      return until((now) => {
        const id = JSON.parse(now["deck.json"]).order.find((id) => !had.includes(id));
        assert.ok(id);
        return `slides/${id}.html`;
      }, name);
    };
    const one = await added("Text and picture");
    const start = (await on.now())[one];
    await stage.locator("h2").click();
    await page.keyboard.type("Ships");
    await page.keyboard.press("Escape");
    await until((now) => assert.match(now[one], /\n {2}<h2>Ships<\/h2>\n/), "A heading");
    // Nothing in it again, it asks for one again.
    await page.keyboard.press("Enter");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Escape");
    await until((now) => assert.equal(now[one], start), "Emptied");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Boats");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await picked("Place for a picture, 3 of 3");
    await give(() => page.keyboard.press("Enter"), picture(300, 200));
    await picked("Picture, 3 of 3");
    const now = await until((now) => {
      assert.match(now[one], /<h2>Boats<\/h2>[^]*<img src="_blob\/\w+\.png" alt="" style="[^"]*width: 780px/);
      return now;
    }, "Filled");
    validate(now);
    // Words of their own, with the Text button. None are left where nothing was typed.
    await on.go(/Four things/);
    await button("Text").click();
    await page.keyboard.type("By the sea");
    await page.keyboard.press("Escape");
    await picked("Text: By the sea, 4 of 4");
    const said = await until((now) => {
      assert.match(
        now[TEXT],
        /By hand\.<\/p>\n {2}<p style="position: absolute; left: 560px; top: 500px; width: 800px">By the sea<\/p>\n/,
      );
      return now;
    }, "Text");
    await button("Text").click();
    await page.keyboard.press("Escape");
    await on.free();
    await until((now) => assert.deepEqual(now, said), "Nothing typed");
    await undo(30);
    await until((now) => assert.deepEqual(now, was), "All of it undone");
    for (let i = 0; i < 30; i++) await page.keyboard.press("ControlOrMeta+Shift+z");
    await until((now) => assert.deepEqual(now, said), "And done again");
    // What nobody has filled is seen only here.
    await page.evaluate(() => window.app.read(true));
    for (let i = 0; i < 2; i++) await page.locator(".or-deck").press("ArrowRight");
    const read = page.locator(".or-slide section");
    await read.getByText("Boats").waitFor();
    assert.equal((await read.textContent()).trim(), "Boats");
    await on.done();
  }

  // With a finger: a tap picks or types, and one that stays on words picks those.
  async function finger() {
    const on = await slides("finger", { theme: "dark" }, { width: 390, height: 800, hasTouch: true });
    const { page, frame, until, undo, was, stage, button, words, picked } = on;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type, ...touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const pull = async (what, [dx, dy], ms = 0) => {
      const { x, y, width, height } = await what.boundingBox();
      const [left, top] = [x + Math.min(20, width / 2), y + height / 2];
      await touch("touchStart", { x: left, y: top });
      await page.waitForTimeout(ms);
      for (let i = 1; i <= 5; i++) await touch("touchMove", { x: left + (dx * i) / 5, y: top + (dy * i) / 5 });
      await touch("touchEnd");
    };
    const large = (what, wide) => forFinger(on, what, wide);
    await words("Four things").tap();
    await page.keyboard.type("x");
    await until((now) => assert.match(now[TEXT], /<h2>[^<]*x[^<]*<\/h2>/), "Typed");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await on.free();
    await undo();
    // One that stays, and then goes on.
    await pull(stage.locator("p"), [30, 20], 600);
    await picked(/^Text: Counted/);
    assert.equal(await frame.locator("[contenteditable]").count(), 0);
    await until(
      (now) => assert.match(now[TEXT], /<p style="position: relative; left: [\d.]+px; top: [\d.]+px">/),
      "Moved",
    );
    const tools = frame.getByRole("toolbar", { name: "Selected" });
    await large(tools.locator("button"));
    await tools.getByRole("button", { name: "More" }).tap();
    await large(frame.getByRole("menuitem"));
    await frame.getByRole("menuitem", { name: "Put back in its place" }).tap();
    await until((now) => assert.equal(now[TEXT], was[TEXT]), "Back in its place");

    await button("Layout").tap();
    const panel = frame.getByRole("group", { name: "Layout" });
    await large(panel.locator("button"));
    await panel.getByRole("button", { name: "Picture and text" }).tap();
    await until((now) => assert.match(now[TEXT], /data-or-layout="picture-text"/), "Laid out");
    // A tap on the picture's place asks for one, and the picture goes with the finger.
    await on.give(() => stage.locator("[data-or-box=picture]").tap(), picture(390, 440));
    await picked(/^Picture, /);
    const [x] = await on.at(stage.locator("img"));
    await pull(stage.locator("img"), [40, 0]);
    await until(async () => assert.ok((await on.at(stage.locator("img")))[0] > x + 100), "The picture");
    validate(await on.now());
    // What there's no room for on a phone is in the slide's menu.
    await button("Slide").tap();
    await large(frame.getByRole("menuitem"));
    await frame.getByRole("menuitem", { name: "New slide with a layout" }).tap();
    await large(frame.getByRole("group", { name: "New slide" }).locator("button"));
    await page.keyboard.press("Escape");
    // The narrowest there are have room for all the buttons too.
    await large(frame.locator("#bar button:visible"));
    await page.setViewportSize({ width: 320, height: 800 });
    await large(frame.locator("#bar button:visible"), 320);
    await undo(10);
    await until((now) => assert.deepEqual(now, was), "All of it undone");
    await on.done();
  }

  // Somebody else changes the slide while something on it is moved, laid out, or picked.
  async function during(name, props) {
    const on = await slides(name, props);
    const { page, frame, until, stage, button, words, picked, at } = on;
    const theirs = (from, to) =>
      page.evaluate(
        ([path, from, to]) => {
          const { files } = window.app;
          window.app.set({ ...files, [path]: files[path].replace(from, to) });
        },
        [TEXT, from, to],
      );
    // Where it saves to a server, the app hears of it as it saves, or when it looks.
    const seen = async (from, to) => {
      await theirs(from, to);
      await page.evaluate(() => window.app.see());
    };
    const text = stage.locator("p");
    const { x, y } = await text.boundingBox();
    const from = await at(text);
    await page.mouse.move(x + 20, y + 10);
    await page.mouse.down();
    await page.mouse.move(x + 60, y + 60, { steps: 4 });
    await theirs("People arrive", "People come");
    await theirs("Counted in", "We counted in");
    await page.waitForTimeout(props?.server ? 250 : 60);
    await page.mouse.move(x + 120, y + 100, { steps: 4 });
    await page.mouse.up();
    await until(async (now) => {
      assert.match(now[TEXT], /<li>People come\n/);
      assert.match(
        now[TEXT],
        /<p style="position: relative; left: [\d.]+px; top: [\d.]+px">We counted in March\.<br\/>/,
      );
      await words("We counted").waitFor();
      const to = await at(text);
      assert.ok(to[0] > from[0] + 100 && to[1] > from[1] + 60, `${from} to ${to}`);
    }, "Both");
    // What's picked stays picked, also where somebody puts something before it.
    await picked(/^Text: We counted/);
    await seen("  <h2>", "  <p>New</p>\n  <h2>");
    await picked(/^Text: We counted.*, 4 of 4$/);
    await page.keyboard.press("Delete");
    await until((now) => {
      assert.match(now[TEXT], /<p>New<\/p>\n {2}<h2>/);
      assert.doesNotMatch(now[TEXT], /counted/);
    }, "The one that was picked");
    // A layout is chosen for what was seen in it.
    await button("Layout").click();
    const panel = frame.getByRole("group", { name: "Layout" });
    await panel.waitFor();
    await seen("New", "Newer");
    await words("Newer").waitFor();
    await panel.getByRole("button", { name: "Two columns" }).click();
    await frame.getByText("Somebody else changed this slide.").waitFor();
    assert.doesNotMatch((await on.now())[TEXT], /data-or-layout/);
    await on.done();
  }

  // Slides changed at random (slide-random.mjs), each of which has to be right.
  async function random() {
    const { outputFiles } = await build({
      entryPoints: [fileURLToPath(new URL("slide-random.mjs", import.meta.url))],
      bundle: true,
      write: false,
      format: "iife",
      globalName: "slides",
    });
    const page = await browser.newPage();
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: outputFiles[0].text });
    const dot = `data:image/png;base64,${png(9, 9).toString("base64")}`;
    const alone = { "deck.json": '{ "v": 1, "order": ["s"] }\n', "media/a.png": dot };
    await page.evaluate(() => window.slides.written());
    const made = await page.evaluate(() => window.slides.random(100));
    validate(...made.map((html) => ({ ...alone, "slides/s.html": html })));
    // Each layout of each slide, there and back.
    validate(...(await page.evaluate((files) => window.slides.laid(files), deck)));
    const both = [];
    for (let seed = 1; seed <= 60; seed++) both.push(await page.evaluate((n) => window.slides.two(n), seed));
    validate(...both);
    await page.close();
  }

  await Promise.all([pages(), gone(), phone(), random()]);
  await Promise.all([parts(), given(), laid(), anew()]);
  await Promise.all([finger(), during("during"), during("during-saved", { server: true })]);
  console.log("A whiteboard's pages, and what's on a slide, passed");
}
