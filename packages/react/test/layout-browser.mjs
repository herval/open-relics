// A whiteboard's pages, and what's on a slide and how that's laid out, changed by hand in Chrome.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { build } from "esbuild";
import { pagesOf, boardFrom } from "../dist/board.js";
import { drag, editorApp, LINE_END, lines, rowsOf } from "./editor-app.mjs";
import { boxFont } from "./font.mjs";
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
    await page.keyboard.press("Escape");

    // And the page that something is about to go to.
    await frame.locator('[data-id="a"]').click();
    await frame.getByRole("toolbar", { name: "Selected" }).getByRole("button", { name: "More" }).click();
    await frame.getByRole("menuitem", { name: "Move to page" }).click();
    await theirs("p2", { gone: true });
    await until((now) => assert.deepEqual(namesIn(now), ["Page 1"]), "Gone");
    await frame.getByRole("menuitem", { name: "Two again" }).click();
    await frame.getByText("Somebody else deleted “Two again”.").waitFor();
    assert.equal(await frame.locator('[data-id="a"]').count(), 1);
    assert.equal(rowsOf(await on.now())["elements/a"].page, undefined);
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
    // The name typed before has it drawn again only where nothing else did, or a tap could come to nothing.
    const earlier = await list.getByRole("menuitem", { name: "Move earlier" }).elementHandle();
    await page.waitForTimeout(350);
    assert.ok(await earlier.evaluate((el) => el.isConnected), "The list was drawn again");
    await list.getByRole("menuitem", { name: "Move earlier" }).tap();
    await until((now) => assert.deepEqual(namesIn(now), ["Refunds", "Page 1"]), "Moved");
    await page.keyboard.press("Escape");
    await undo(3);
    await until((now) => assert.deepEqual(now, was), "Undone");
    await on.done();
  }

  // One with that deck in it, or another one.
  async function slides(name, props, context, files = deck) {
    const on = await open(name, files, props, context);
    const { page, frame } = on;
    const stage = frame.locator("#stage");
    const choosers = [];
    page.on("filechooser", (chooser) => choosers.push(chooser));
    await stage.locator("h2").waitFor();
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
      /** Somebody else has `to` there instead of `from`. */
      theirs: (path, from, to) =>
        page.evaluate(
          ([path, from, to]) => {
            const { files } = window.app;
            if (!files[path].includes(from)) throw new Error(`There's no ${from}`);
            window.app.set({ ...files, [path]: files[path].replace(from, () => to) });
          },
          [path, from, to],
        ),
      layout: async (name) => {
        const panel = frame.getByRole("group", { name: "Layout" });
        await button("Layout").click();
        await panel.getByRole("button", { name, exact: true }).click();
        await panel.waitFor({ state: "detached" });
      },
      /** Whatever is given to it isn't taken until `go`. */
      hold: () =>
        page.evaluate(() => {
          const read = Blob.prototype.arrayBuffer;
          const wait = new Promise((resolve) => (window.go = resolve));
          Blob.prototype.arrayBuffer = async function () {
            await wait;
            Blob.prototype.arrayBuffer = read;
            return read.call(this);
          };
        }),
      letGo: () => page.evaluate(() => window.go()),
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

  // What's picked is that one and no other, whichever slide comes next, and whoever changes this one meanwhile.
  async function between() {
    const on = await slides("between");
    const { page, frame, until, undo, was, stage, button, words, picked, theirs } = on;
    // Keys that would take out what's picked, or move it.
    const nothing = async (path, now) => {
      await on.free();
      for (const key of ["Alt+ArrowDown", "Delete"]) await page.keyboard.press(key);
      await page.waitForTimeout(60);
      assert.equal((await on.now())[path], now);
    };
    const pickHeading = async () => {
      await stage.locator("h2").click();
      await page.keyboard.press("Escape");
      await picked(/^Heading/);
    };

    // The slide that it's on is deleted, or the one that was added goes again, or somebody else takes it out.
    await pickHeading();
    await button("Slide").click();
    await frame.getByRole("menuitem", { name: "Delete" }).click();
    await words("What it costs").waitFor();
    await nothing(CARDS, was[CARDS]);
    await undo();
    await words("Four things").waitFor();
    await until((now) => assert.deepEqual(now, was), "It's back");
    await button("Add slide").click();
    await pickHeading();
    await undo();
    await words("What it costs").waitFor();
    await nothing(CARDS, was[CARDS]);
    await pickHeading();
    await page.evaluate((path) => {
      const { [path]: _, ...files } = window.app.files;
      window.app.set({ ...files, "deck.json": files["deck.json"].replace(', "cards"', "") });
    }, CARDS);
    await words("Four things").waitFor();
    await nothing(TEXT, was[TEXT]);
    await page.evaluate((files) => window.app.set(files), was);

    // Somebody else takes out what's picked: the next one is there then, and isn't.
    await on.go(/What it costs/);
    const card = stage.locator(".cards > div").first();
    const { x, y, width, height } = await card.boundingBox();
    await page.mouse.click(x + width / 2, y + height - 6);
    await picked("Box: One boat 120 a day, 1 of 3");
    await theirs(CARDS, "    <div><h3>One boat</h3><p>120 a day</p></div>\n", "");
    await words("One boat").waitFor({ state: "detached" });
    await nothing(CARDS, (await on.now())[CARDS]);
    // One that they only changed is still that one.
    await page.mouse.click(x + width / 2, y + height - 6);
    await picked("Box: Two boats 210 a day, 1 of 2");
    await theirs(CARDS, "<div><h3>Two boats</h3>", '<div class="two"><h3>Two of them</h3>');
    await picked("Box: Two of them 210 a day, 1 of 2");

    // A drag that comes to nothing: what they changed meanwhile is there as it's over.
    await on.go(/Four things/);
    const text = stage.locator("p");
    const press = async () => {
      const { x, y } = await text.boundingBox();
      await page.mouse.move(x + 20, y + 10);
      await page.mouse.down();
      await page.mouse.move(x + 60, y + 60, { steps: 4 });
      await page.waitForTimeout(40);
    };
    await press();
    await theirs(TEXT, "People arrive", "People come");
    await page.waitForTimeout(60);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await words("People come").waitFor();
    await picked(/^Text: Counted/);
    await press();
    await theirs(TEXT, "  <p>Counted in March.<br/>By hand.</p>\n", "");
    await page.waitForTimeout(60);
    await page.mouse.up();
    await text.waitFor({ state: "detached" });
    await nothing(TEXT, (await on.now())[TEXT]);
    await on.done();
  }

  // A picture that takes a while to come, and what's done until then.
  async function late() {
    const on = await slides("late");
    const { page, frame, until, stage, button, words, picked, at, give, theirs, hold, letGo } = on;
    const img = stage.locator("img");
    const styles = (now) => [...now[TEXT].matchAll(/<img [^>]* style="([^"]*)"/g)].map(([, style]) => style);
    const sources = (now) => [...now[TEXT].matchAll(/<img src="([^"]*)"/g)].map(([, src]) => src);

    // Words that are typed go on, and all of the pictures are there as large as they should be.
    await hold();
    await give(() => button("Picture").click(), picture(900, 300), picture(900, 300, "b.png"));
    await words("Four things").click();
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" a");
    await letGo();
    await until((now) => assert.equal(sources(now).length, 2), "Two pictures");
    await page.keyboard.type("nd one");
    await page.keyboard.press("Backspace");
    await until((now) => {
      assert.match(now[TEXT], /<h2>Four things and on<\/h2>/);
      assert.equal(sources(now).length, 2);
    }, "What's typed goes on");
    await page.keyboard.press("Escape");
    await img.nth(1).waitFor();
    near(await at(img.nth(0)), [100, 400, 840, 280]);
    near(await at(img.nth(1)), [980, 400, 840, 280]);

    // Another one for it, though the slide has been drawn anew since, and is another one by then.
    await img.nth(1).click();
    await picked("Picture, 5 of 5");
    const [one, two] = sources(await on.now());
    await hold();
    await give(() => button("Another picture").click(), picture(400, 400));
    await theirs(TEXT, "People arrive", "People come");
    await words("People come").waitFor();
    await letGo();
    await until((now) => {
      const [first, second] = sources(now);
      assert.ok(first === one && second && second !== two, `${second} in the place of ${two}`);
      assert.match(styles(now)[1], /object-fit: cover/);
    }, "Another one");
    near(await at(img.nth(1)), [980, 400, 840, 280]);
    const three = sources(await on.now())[1];
    await img.nth(1).click();
    await hold();
    await give(() => button("Another picture").click(), picture(500, 400));
    await on.go(/What it costs/);
    await letGo();
    await until((now) => assert.notEqual(sources(now)[1], three), "From another slide");
    await on.go(/Four things/);
    // One that somebody has taken out can't have another one, and says so.
    await img.nth(1).click();
    await picked("Picture, 5 of 5");
    await hold();
    await give(() => button("Another picture").click(), picture(400, 400));
    const [tag] = /\n *<img [^>]*>(?=\n *<!-- kept)/.exec((await on.now())[TEXT]);
    await theirs(TEXT, tag, "");
    await until(async () => assert.equal(await img.count(), 1), "Taken out");
    await letGo();
    await frame.getByText("That picture isn't there any more.").waitFor();
    assert.deepEqual(sources(await on.now()), [one]);

    // In a layout too, it's no other shape once that's off again.
    await img.click();
    await picked("Picture, 4 of 4");
    await drag(page, img, [-60, 60]);
    const own = await until((now) => {
      assert.match(styles(now)[0], /left: (?!100px)/);
      return now;
    }, "Moved");
    const box = await at(img);
    await on.layout("Text and picture");
    await img.click();
    await picked(/^Picture, /);
    await give(() => button("Another picture").click(), picture(300, 300));
    await until((now) => assert.notEqual(sources(now)[0], sources(own)[0]), "Another one in a layout");
    await on.layout("Original");
    await until(async (now) => {
      assert.doesNotMatch(now[TEXT], /data-or-/);
      assert.match(styles(now)[0], /object-fit: cover/);
      near(await at(img), box);
    }, "Out of the layout");
    // One that's given to a layout keeps its shape too, whatever the deck says of its pictures.
    await page.keyboard.press("Escape");
    await stage.locator("img").click();
    await page.keyboard.press("Delete");
    await on.layout("Full picture");
    await give(() => stage.locator("[data-or-box=picture]").click({ position: { x: 20, y: 20 } }), picture(1600, 800));
    await img.waitFor();
    near(await at(img), [0, 0, 1920, 1080]);
    await on.layout("Original");
    await until(async () => near(await at(img), [480, 300, 960, 480]), "As large as it was given");
    validate(await on.now());
    await on.done();
  }

  // What a deck has behind a box is the package's file in every layout, and what's in a line of words has its own style back.
  async function kept() {
    const files = {
      "deck.json": '{ "v": 1, "order": ["words"] }\n',
      "deck.css": `section { box-sizing: border-box; width: 1920px; height: 1080px; padding: 100px 140px; font: 36px/1.4 sans-serif }
section > .card { padding: 40px; background: #eef url("media/dot.png") 20px 30px / 90px 60px no-repeat }
`,
      "slides/words.html": `<section id="words">
  <h2>In a line</h2>
  <p>Before <img src="media/dot.png" alt="A dot" style="width: 90px"> after</p>
  <div class="card"><p>On a card</p></div>
</section>
`,
      "media/dot.png": png(90, 60),
    };
    const on = await slides("kept", {}, {}, files);
    const { page, until, stage, words, picked } = on;
    const path = "slides/words.html";
    const looks = (what) =>
      what.evaluate((el) => {
        const { backgroundImage, backgroundSize, backgroundPosition, backgroundRepeat } = getComputedStyle(el);
        return [/^url\("(blob|data):/.test(backgroundImage), backgroundSize, backgroundPosition, backgroundRepeat];
      });
    const card = stage.locator(".card");
    await until(
      async () => assert.deepEqual(await looks(card), [true, "90px 60px", "20px 30px", "no-repeat"]),
      "Its own",
    );
    await on.layout("Two columns");
    const two = await until((now) => {
      assert.match(now[path], /data-or-layout="columns"/);
      return now;
    }, "Two columns");
    assert.doesNotMatch(two[path], /blob:|data:/);
    validate(two);
    await until(
      async () => assert.deepEqual(await looks(card), [true, "90px 60px", "20px 30px", "no-repeat"]),
      "In a layout",
    );
    await page.evaluate(() => window.app.read(true));
    const read = page.locator(".or-slide .card");
    await until(async () => assert.deepEqual(await looks(read), [true, "90px 60px", "20px 30px", "no-repeat"]), "Read");
    await page.evaluate(() => window.app.read(false));

    // Moved in the layout, and then somebody types in the words round it.
    await stage.locator("p img").click();
    await picked("Picture: A dot, 1 of 1");
    await page.keyboard.press("Shift+ArrowDown");
    await until((now) => assert.match(now[path], /<img [^>]*data-or-was="width: 90px"[^>]*top: 10px/), "Moved");
    await words("after").click({ position: { x: 20, y: 10 } });
    await page.keyboard.press(LINE_END);
    await page.keyboard.type(" that");
    await until((now) => assert.match(now[path], /after that<\/p>/), "Typed");
    await page.keyboard.press("Escape");
    await on.layout("Original");
    await until(
      (now) => assert.equal(now[path], files[path].replace("after", "after that")),
      "Its own again, with what was typed",
    );
    await on.done();
  }

  // A deck that follows a design system is drawn as the reader draws it, in a layout too: with the system's colors, type, fonts
  // and pictures, in the theme that a slide says, and with what a stylesheet imports.
  async function followed() {
    const files = {
      "relic.json": '{ "spec": "1.0", "design": { "files": "ds/harbor", "title": "Harbor" } }\n',
      "ds/harbor/tokens.css": `:root { --font-sans: "Harbor Sans", monospace; --space-4: 16px }
:root, [data-theme="light"] { --color-ground: #e8efe9; --color-ink: #0f2a2e; --color-line: #c2cfc7 }
[data-theme="dark"] { --color-ground: #0c1a1c; --color-ink: #e6f0ec; --color-line: #2f4a4c }
@media (min-width: 1px) { :root, [data-theme] { --color-ink: #ff0000 } }
.type-title { font: 700 34px/1.2 var(--font-sans) }
.type-body { font: 400 16px/1.5 var(--font-sans); color: var(--color-ink) }
.wave { background: url(assets/wave.png) 0 0 / 80px 60px }
@font-face { font-family: "Harbor Sans"; src: url("fonts/harbor%20sans.ttf") format("truetype"); font-weight: 400 700 }
`,
      "ds/harbor/fonts/harbor sans.ttf": boxFont("Harbor Sans", 700),
      "ds/harbor/assets/wave.png": png(40, 30),
      "ds/other/tokens.css": ":root, [data-theme] { --color-ink: #00ff00 }",
      "deck.json":
        '{ "v": 1, "order": ["day", "night"], "faces": { "own": { "family": "Own", "src": "files/own.ttf" } } }\n',
      "files/own.ttf": boxFont("Own", 400),
      "deck.css": `@import "looks/cards.css"; @import url("https://example.org/web.css");
section { box-sizing: border-box; width: 1920px; height: 1080px; padding: 100px 140px; font: 40px/1.5 var(--font-sans);
  background: var(--color-ground); color: var(--color-ink) }
section .type-title { font-size: 90px }
section .type-body { font-size: 40px }
section > .type-body { margin: 40px 0; padding-left: var(--space-4); border-left: 6px solid var(--color-line) }
`,
      "looks/cards.css": `.cards { display: flex; gap: 40px }
.cards > div { flex: 1; padding: calc(2 * var(--space-4)); border: 3px solid var(--color-line); background: url("../media/dot.png") }
`,
      "media/dot.png": png(9, 9),
      "slides/day.html": `<section id="day">
  <h2 class="type-title">Boats</h2>
  <p class="type-body">Eight a day in summer, and four in the rest of the year</p>
  <p class="type-body wave">From the mill</p>
  <p class="type-body" style="font-family: Own, monospace">To the town</p>
</section>
`,
      "slides/night.html": `<section id="night" data-theme="dark">
  <h2 class="type-title">At night</h2>
  <div class="cards"><div class="type-body">One</div><div class="type-body">Two</div><div class="type-body" data-theme="light">Three</div></div>
</section>
`,
    };
    const on = await slides("followed", {}, {}, files);
    const { page, until, stage } = on;
    // Each element of a slide: where it is on one of 1920 px, and how it looks. Only here there's something to see in a place
    // that a layout has for a picture.
    const drawn = (section) =>
      section.evaluate(async (section) => {
        section.getBoundingClientRect();
        await section.ownerDocument.fonts.ready;
        const all = section.getBoundingClientRect();
        const k = 1920 / all.width;
        const sides = ["left", "bottom"].flatMap((side) =>
          ["width", "style", "color"].map((x) => `border-${side}-${x}`),
        );
        const looks = [
          "font-size",
          "font-weight",
          "line-height",
          "color",
          "background-color",
          "background-size",
          ...sides,
        ];
        return [section, ...section.querySelectorAll(":not(div:empty)")].map((el) => {
          const [at, css] = [el.getBoundingClientRect(), getComputedStyle(el)];
          return {
            is: `${el.localName} ${el.className}`.replace(/ ?or-\S+/g, ""),
            at: [at.x - all.x, at.y - all.y, at.width, at.height].map((n) => Math.round(n * k)),
            picture: /^url\("(blob|data):/.test(css.backgroundImage),
            looks: looks.map((name) => css.getPropertyValue(name)).join(" "),
          };
        });
      });
    const read = async (id) => {
      await page.evaluate(() => window.app.read(true));
      if (id === "night") await page.getByRole("button", { name: "Next step" }).click();
      const says = await drawn(page.locator(`.or-slide section#${id}`));
      await page.evaluate(() => window.app.read(false));
      await stage.locator("h2").waitFor();
      return says;
    };
    // How it looks to somebody who reads it, whatever is chosen.
    for (const id of ["day", "night"]) {
      const should = await read(id);
      assert.equal(should.length, id === "day" ? 5 : 6);
      for (const name of ["", "Two columns", "Text and picture"]) {
        if (id === "night") await on.go(/At night/);
        if (name) await on.layout(name);
        const now = await until((now) => {
          assert.equal(/data-or-layout/.test(now[`slides/${id}.html`]), !!name);
          return now;
        }, name);
        const shown = name ? await read(id) : should;
        if (id === "night") await on.go(/At night/);
        await until(async () => assert.deepEqual(await drawn(stage.locator("section")), shown), `${id} ${name}`);
        validate(now);
      }
    }
    // Somebody else brings in a newer copy of the system.
    await on.theirs("ds/harbor/tokens.css", "--color-ground: #0c1a1c", "--color-ground: #101820");
    const ground = () => stage.locator("section").evaluate((el) => getComputedStyle(el).backgroundColor);
    await until(async () => assert.equal(await ground(), "rgb(16, 24, 32)"), "A newer copy");
    await on.done();
  }

  // Somebody else moves the paragraph that one types in, after every word: it's there once, with all of them, and the typing
  // goes on where it is.
  async function moved() {
    const path = "slides/s.html";
    const slide = (...parts) => `<section id="s">\n${parts.map((part) => `  ${part}\n`).join("")}</section>\n`;
    const [head, mine, theirs] = ["<h2>Boats</h2>", "<p>The last one leaves</p>", "<p>Bring a coat</p>"];
    const files = { "deck.json": '{ "v": 1, "order": ["s"] }\n', [path]: slide(head, mine, theirs) };
    const on = await open("moved", files);
    const { page, frame, until } = on;
    await frame.locator("#stage p").first().click();
    await page.keyboard.press(LINE_END);
    for (const word of "at ten in the evening".split(" ")) {
      await page.keyboard.type(` ${word}`);
      await page.evaluate((path) => {
        const { files } = window.app;
        const other = files[path].replace(/(\n  <p>.*<\/p>)(\n  <p>.*<\/p>)/, "$2$1");
        window.app.set({ ...files, [path]: other });
      }, path);
    }
    const typed = mine.replace("</p>", " at ten in the evening</p>");
    await until((now) => assert.equal(now[path], slide(head, theirs, typed)), "Moved while it's typed in");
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
    await page.evaluate(() => window.slides.copied());
    await page.evaluate(() => window.slides.dragged());
    await page.evaluate(() => window.slides.rooms());
    await page.evaluate(() => window.slides.pulls());
    const made = await page.evaluate(() => window.slides.random(100));
    validate(...made.map((html) => ({ ...alone, "slides/s.html": html })));
    // Each layout of each slide, there and back.
    validate(...(await page.evaluate((files) => window.slides.laid(files), deck)));
    // The last two are ones where typed words got lost, with a layout and without.
    const both = [];
    for (const seed of [...Array(60).keys(), 138, 820])
      both.push(await page.evaluate((n) => window.slides.two(n), seed));
    for (let seed = 0; seed < 60; seed++) both.push(await page.evaluate((n) => window.slides.moved(n), seed));
    validate(...both);
    await page.close();
  }

  await Promise.all([pages(), gone(), phone(), random()]);
  await Promise.all([parts(), given(), laid(), anew()]);
  await Promise.all([finger(), during("during"), during("during-saved", { server: true })]);
  await Promise.all([between(), late(), kept(), followed(), moved()]);
  console.log("A whiteboard's pages, and what's on a slide, passed");
}
