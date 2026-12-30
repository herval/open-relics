// The canvas's editor in a browser: moving, naming and resizing what's on it, typing in its notes and its screens, its pages
// and its files.
import assert from "node:assert/strict";
import { alone, beside, editorApp, itsOwn, LINE_END, lines } from "./editor-app.mjs";
import { exported, orders } from "./canvas-files.mjs";
import { hand, note, screen } from "./canvas-hand.mjs";
import { validate } from "./packages.mjs";
import { hand as typing } from "./page-hand.mjs";

const HOME = "canvas.json";
const [CART, PAY, DONE, BOARD] = ["cart", "pay", "done", "board"].map((name) => `screens/${name}.html`);

export async function canvasTest(browser) {
  const app = await editorApp(browser);
  const engine = browser.browserType().name();
  const chrome = engine === "chromium";
  // Elsewhere the mouse is at whole pixels, of which a canvas that's drawn small has fewer: what's dragged is nearly at its
  // place. And Safari's Tab leaves out buttons, but for with Option.
  const near = (now, want) => {
    if (typeof now === "number" && typeof want === "number") return Math.abs(now - want) <= 3 ? want : now;
    if (Array.isArray(now) && Array.isArray(want)) return now.map((one, i) => near(one, want[i]));
    if (now && want && typeof now === "object") return Object.fromEntries(Object.entries(now).map(([key, one]) => [key, near(one, want[key])]));
    if (typeof now !== "string" || typeof want !== "string") return now;
    const numbers = want.match(/-?\d+/g) ?? [];
    return now.replace(/-?\d+/g, (n) => near(Number(n), Number(numbers.shift())));
  };
  const same = (now, want) => assert.deepEqual(chrome ? now : near(now, want), want);
  const TAB = engine === "webkit" ? "Alt+Tab" : "Tab";
  async function open(name, files = orders(), props, page = {}) {
    const on = await app(name, files, props, { height: 900, allowed: /^Blocked script execution|font load failed/, ...page });
    await on.page.waitForFunction(() => app.files);
    const { page: at } = on;
    await at.waitForSelector(".or-plane > [data-path]");
    const all = await on.now();
    const read = async () => JSON.parse((await on.now())[HOME]);
    return {
      ...on,
      ...hand(at),
      words: typing(at),
      read,
      tool: (name) => at.locator(".or-bar").getByRole("button", { name }).click(),
      row: (name) => at.locator(".or-ui-pop .or-ui-row", { hasText: new RegExp(`^${name}`) }).click(),
      rows: async () => (await at.locator(".or-ui-pop .or-ui-row").allInnerTexts()).map((text) => text.trim()),
      /** The lines of canvas.json that are other ones. */
      change: (want, what) => on.until((now) => same(lines(files[HOME], now[HOME]), want), what),
      whole: (what) => on.until((now) => assert.deepEqual(now, all), what),
      /** Somebody else makes something else of canvas.json, and of other files. */
      theirs: (make, others = {}) =>
        at.evaluate(
          ([make, others, home]) => {
            const raw = JSON.parse(app.files[home]);
            new Function("raw", make)(raw);
            const files = { ...app.files, ...others, [home]: JSON.stringify(raw) };
            for (const [path, text] of Object.entries(others)) if (text === null) delete files[path];
            app.set(files);
          },
          [make, others, HOME],
        ),
      valid: async () => validate(await on.now()),
    };
  }

  const tests = [
    async function moves() {
      const { page, drag, free, press, picked, at, read, change, whole, until, undo, stage, on, pull, valid, done } = await open("canvas-moves");
      await free(note("why"), [37, 53]);
      await change(
        {
          out: ['    "why":  { "x": 0, "y": 700, "w": 260, "text": "The total stays in view.", "fill": "yellow" },'],
          in: ['    "why":  { "x": 37, "y": 753, "w": 260, "text": "The total stays in view.", "fill": "yellow" },'],
        },
        "A note that's dragged is one line",
      );
      assert.deepEqual(await picked(), ["why"]);
      await undo();
      await whole("Undone, the file is as it was");
      // As far from the one beside it as that is from the next, once it's near that.
      let guides = 0;
      await drag(screen("done"), [-12, 8], { held: async () => (guides = await stage.locator(".or-guide").count()) });
      assert.ok(guides > 0, "Lines show what it's lined up with");
      await page.waitForTimeout(400);
      assert.deepEqual((await read()).boards[DONE], { w: 390, h: 640, title: "Done", radius: 24 }, "It's back where it was, which is no change");
      // Held, the keys leave it where it's put, or on one line.
      await free(screen("done"), [-12, 8]);
      await until(async () => same((await read()).boards[DONE], { w: 390, h: 640, title: "Done", radius: 24, x: 928, y: 8 }), "With the key, it's free");
      await undo();
      await whole("And back");
      // A press on what's behind a hollow one goes to that; a section takes what's on it along.
      await press(note("flow"), [0.5, 0.9]);
      assert.deepEqual(await picked(), []);
      await free(note("flow"), [-31, 47], { where: [0.5, 0] });
      await until(async () => {
        const { notes } = await read();
        same([notes.flow, notes.box, notes.ring, notes.why].map(({ x, y }) => [x, y]), [[-91, 1047], [-31, 1127], [269, 1127], [0, 700]]);
      }, "What's on a section goes along with it");
      await undo();
      await whole("All of it is one step");
      // Round some of them, and with a key more.
      await pull(await on([-200, 1500]), [900, -520]);
      assert.deepEqual((await picked()).sort(), ["box", "flow", "ring"]);
      await page.keyboard.down("Shift");
      await press(note("ring"));
      await press(note("why"));
      await page.keyboard.up("Shift");
      assert.deepEqual((await picked()).sort(), ["box", "flow", "why"]);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Shift+ArrowRight");
      await until(async () => {
        const { notes } = await read();
        assert.deepEqual([notes.flow, notes.box, notes.ring, notes.why].map(({ x, y }) => [x, y]), [[-50, 1001], [10, 1081], [310, 1081], [10, 701]]);
      }, "The arrows move them");
      await valid();
      await undo(2);
      await whole("Each by itself");
      // Out of a drag, it's where it was.
      await drag(screen("cart"), [120, 90], { held: () => page.keyboard.press("Escape") });
      await page.waitForTimeout(400);
      await whole("Nothing came of it");
      assert.ok(await at(screen("cart")).isVisible());
      await done();
    },

    async function sizes() {
      const { page, press, resize, stage, read, until, undo, whole, row, rows, float, valid, done } = await open("canvas-sizes");
      const boxes = async () => {
        const { boards, notes } = await read();
        return (of) => {
          const { x, y, w, h } = boards[`screens/${of}.html`] ?? notes[of];
          return [x, y, w, h];
        };
      };
      await press(screen("cart"));
      let says;
      await page.keyboard.down("ControlOrMeta");
      await resize("se", [44, 60], async () => (says = await stage.locator(".or-marks text").textContent()));
      await page.keyboard.up("ControlOrMeta");
      assert.equal(says, "434 × 700");
      await until(async () => assert.deepEqual((await boxes())("cart"), [0, 0, 434, 700]), "Pulled by its corner");
      // The third has no place of its own, and stays there.
      assert.equal((await read()).boards[DONE].x, undefined);
      await undo();
      // By a side that's lined up with another's.
      await resize("e", [104, 0]);
      await until(async () => assert.deepEqual((await boxes())("cart"), [0, 0, 500, 640]), "Pulled by a side, up to where another ends");
      await undo();
      await whole("Undone");
      // A picture stays in shape, and so do a title's letters.
      await press(note("loaf"));
      assert.equal(await stage.locator("[data-h]").count(), 4);
      await resize("se", [160, 20]);
      await until(async () => assert.deepEqual((await boxes())("loaf"), [940, 700, 480, 300]), "A picture is as wide as it's tall, still");
      await press(note("t"));
      await resize("se", [240, 0]);
      await until(async () => {
        const { size, x, y, w } = (await read()).notes.t;
        assert.deepEqual([x, y, w], [0, -180, undefined]);
        assert.ok(size > 66 && size < 100, `Its letters are larger: ${size}`);
      }, "A title's letters are as large as it's pulled");
      await undo(2);
      await whole("And as they were");
      // By its size: as a device, as another screen, or as somebody types it.
      await press(screen("cart"));
      const size = float.getByRole("button", { name: /^Size/ });
      assert.equal(await size.innerText().then((text) => text.trim()), "390 × 640");
      await size.click();
      assert.deepEqual((await rows()).map((text) => text.replace(/\s+/g, " ")), ["Phone 390 × 844", "Tablet 820 × 1180", "Laptop 1440 × 900", "As Cart 390 × 640", "As Board 900 × 600", "Another size…", "Fill the window when opened", "No shadow"]);
      assert.equal(await page.locator('.or-ui-pop .or-ui-row[aria-checked="true"]').innerText().then((text) => text.replace(/\s+/g, " ").trim()), "As Cart 390 × 640");
      await row("Phone");
      await until(async () => assert.deepEqual((await boxes())("cart"), [0, 0, 390, 844]), "As large as a phone");
      await size.click();
      await row("Another size");
      const field = (name) => page.getByRole("dialog", { name: "Size" }).getByLabel(name);
      await field("Width").fill("1");
      assert.equal(await field("Width").getAttribute("aria-invalid"), "true", "One that's too small isn't");
      await field("Width").fill("1000");
      await field("Height").fill("700");
      await field("Corners").fill("0");
      await page.keyboard.press("Escape");
      await until(async () => {
        assert.deepEqual((await boxes())("cart"), [0, 0, 1000, 700]);
        assert.equal((await read()).boards[CART].radius, 0);
      }, "As large as it's typed");
      await size.click();
      await row("Fill the window");
      await until(async () => assert.equal((await read()).boards[CART].expand, "fill"), "It fills the window");
      await valid();
      // What was typed in one panel is one step.
      await undo(3);
      await whole("Three steps back");
      await done();
    },

    async function notes() {
      const { page, stage, press, picked, at, read, until, undo, whole, row, rows, float, view, middle, valid, done } = await open("canvas-notes");
      const add = async (name) => {
        await stage.getByRole("button", { name: "Add to the canvas" }).click();
        await row(name);
      };
      const field = stage.locator(".or-plane textarea");
      await add("Sticky note");
      assert.ok(await field.evaluate((el) => el === document.activeElement), "It's typed in at once");
      // Large enough to be read.
      assert.ok((await view()).z * 18 >= 13);
      await page.keyboard.type("A new one");
      await page.keyboard.press("Enter");
      await page.keyboard.type("on two lines");
      const made = async () => Object.entries((await read()).notes).filter(([id]) => id.startsWith("n-"));
      await until(async () => {
        const [[, { x, y, ...rest }]] = await made();
        assert.deepEqual(rest, { w: 240, text: "A new one\non two lines", fill: "yellow" });
        assert.ok(Number.isInteger(x) && Number.isInteger(y));
      }, "It says what was typed");
      await page.keyboard.press("Escape");
      assert.equal(await field.count(), 0);
      const [[id]] = await made();
      assert.deepEqual(await picked(), [id]);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.path), note(id), "The keyboard's on it");
      await undo();
      await whole("With what was typed in it, it's one step");
      // One that says nothing is none.
      await add("Sticky note");
      await page.keyboard.press("Escape");
      await whole("Nothing was typed");
      // Pressed once more, one that's picked is typed in where it's pressed.
      await press(note("why"));
      assert.equal(await field.count(), 0);
      await page.waitForTimeout(450);
      const where = await at(note("why")).locator("span").evaluate((el) => {
        const range = document.createRange();
        range.setStart(el.firstChild, 9);
        range.setEnd(el.firstChild, 10);
        const { left, top, height } = range.getBoundingClientRect();
        return [left, top + height / 2];
      });
      await page.mouse.click(...where);
      await field.waitFor();
      assert.equal(await field.evaluate((el) => el.selectionStart), 9);
      await page.keyboard.type(", which it shows,");
      await page.keyboard.press("Enter");
      await until(async () => assert.equal((await read()).notes.why.text, "The total, which it shows,\n stays in view."), "Typed in where it was pressed");
      // It's taller where it has to be.
      for (let i = 0; i < 6; i++) await page.keyboard.press("Enter");
      await until(async () => assert.ok((await at(note("why")).evaluate((el) => el.offsetHeight)) > 200), "It's as tall as what it says");
      assert.equal((await read()).notes.why.h, undefined, "Which its file needn't say");
      // It came closer to be typed in, and goes back.
      await page.mouse.click(...(await middle(screen("cart"), [0.5, 0.95])));
      assert.deepEqual(await picked(), [CART], "A press on another picks that");
      assert.ok((await view()).z < 0.5);
      await undo();
      await whole("Its words are one step");
      // What it's like: it's picked, as it was changed.
      assert.deepEqual(await picked(), ["why"]);
      await float.getByRole("button", { name: "Colors" }).click();
      const colors = page.getByRole("dialog", { name: "Colors" });
      await colors.getByRole("button", { name: "Fill: green" }).click();
      await colors.getByRole("button", { name: "Words: red" }).click();
      await page.keyboard.press("Escape");
      await float.getByRole("button", { name: "Bold" }).click();
      await float.getByRole("button", { name: "Italic" }).click();
      await float.getByRole("button", { name: "Size of the letters" }).click();
      await row("Large");
      await until(async () => assert.deepEqual((await read()).notes.why, { x: 0, y: 700, w: 260, text: "The total stays in view.", fill: "green", color: "red", bold: true, italic: true, size: "l" }), "Colors, letters and their size");
      assert.equal(await at(note("why")).evaluate((el) => getComputedStyle(el).fontSize), "24px");
      await undo(5);
      await whole("Each a step");
      // Several at once.
      await page.keyboard.down("Shift");
      await press(note("box"));
      await press(note("ring"));
      await page.keyboard.up("Shift");
      await float.getByRole("button", { name: "Bold" }).click();
      await until(async () => {
        const { notes } = await read();
        assert.deepEqual([notes.why.bold, notes.box.bold, notes.ring.bold], [true, true, true]);
      }, "All of them");
      await float.getByRole("button", { name: "Put in a row" }).click();
      await until(async () => {
        const { notes } = await read();
        assert.deepEqual([notes.why, notes.box, notes.ring].map(({ x, y }) => [x, y]), [[0, 700], [340, 700], [620, 700]]);
      }, "In a row");
      await float.getByRole("button", { name: "More" }).click();
      const offered = async () => (await rows()).map((text) => text.replace(/\s+(⌘|Ctrl\+)?[\w[\]]$/, ""));
      assert.deepEqual(await offered(), ["Duplicate", "Put a section around", "Bring to front", "Send to back", "Move to another page", "Delete"]);
      // In front of the others, and behind them. Those on the other page stay between them.
      const were = Object.keys((await read()).notes);
      await row("Bring to front");
      const order = async () => Object.keys((await read()).notes);
      const mine = ["why", "box", "ring"];
      const rest = were.filter((id) => !mine.includes(id));
      await until(async () => assert.deepEqual((await order()).filter((id) => id !== "ask"), [...rest.filter((id) => id !== "ask"), ...mine]), "In front");
      await page.keyboard.press("[");
      await until(async () => assert.deepEqual((await order()).filter((id) => id !== "ask"), [...mine, ...rest.filter((id) => id !== "ask")]), "Behind, by a key");
      assert.equal((await order()).indexOf("ask"), were.indexOf("ask"));
      await float.getByRole("button", { name: "More" }).click();
      assert.ok(!(await offered()).includes("Send to back"), "They're there");
      await page.keyboard.press("Escape");
      await undo(2);
      await until(async () => assert.deepEqual(await order(), were), "Two steps");
      await float.getByRole("button", { name: "More" }).click();
      await row("Put a section around");
      await page.keyboard.type("These");
      await page.keyboard.press("Escape");
      await until(async () => {
        const { notes } = await read();
        const [first] = Object.entries(notes);
        assert.match(first[0], /^n-/, "It's under them");
        assert.deepEqual(first[1], { kind: "section", w: 900, h: 220, text: "These", x: -40, y: 640 });
      }, "And a section around them");
      await valid();
      await undo(3);
      await whole("Three steps back");
      // The others, each as it's made.
      for (const [name, kind] of [["Title", "title1"], ["Section", "section"], ["Box", "rect"], ["Oval", "oval"]]) {
        await page.keyboard.press("Escape");
        await add(name);
        await page.keyboard.type(`My ${name}`);
        await page.keyboard.press("Escape");
        await until(async () => assert.ok(Object.values((await read()).notes).some((note) => note.kind === kind && note.text === `My ${name}`)), name);
      }
      await valid();
      await undo(4);
      await whole("None of them");
      await done();
    },

    async function screens() {
      const { page, stage, press, picked, at, read, until, now, undo, whole, row, rows, float, middle, valid, done } = await open("canvas-screens");
      const add = async (...names) => {
        await stage.getByRole("button", { name: "Add to the canvas" }).click();
        for (const name of names) await row(name);
      };
      await press(screen("cart"));
      await add("Screen", "As Cart");
      // What it's called is typed at once.
      await page.keyboard.type("Gift card");
      await page.keyboard.press("Enter");
      let NEW;
      await until(async () => {
        const { boards, order } = await read();
        NEW = order[1];
        assert.match(NEW, /^screens\/screen-5-[a-z\d]{6}\.html$/);
        assert.deepEqual(boards[NEW], { x: 1410, y: 0, w: 390, h: 640, title: "Gift card" });
        assert.deepEqual(order, [CART, NEW, PAY, DONE, BOARD]);
      }, "A screen that's as large as the first, after it, where there's room");
      const html = (await now())[NEW];
      assert.match(html, /<link rel="stylesheet" href="\.\.\/css\/app\.css">/);
      assert.match(html, /<h1>Screen 5<\/h1>/);
      assert.deepEqual(await picked(), [NEW]);
      await at(screen(NEW)).getByText("Screen 5", { exact: true }).waitFor();
      await valid();
      await undo();
      await whole("It's one step, and its file goes too");
      // Its name, by a double press on that, or by a key.
      await page.mouse.dblclick(...(await at(screen("pay")).locator(".or-name").boundingBox().then(({ x, y, height }) => [x + 6, y + height / 2])));
      const field = stage.locator(".or-name textarea");
      await field.waitFor();
      assert.deepEqual(await field.evaluate((el) => [el.value, el.selectionStart, el.selectionEnd]), ["Pay", 0, 3]);
      await page.keyboard.type("Pay here");
      await page.keyboard.press("Enter");
      await until(async () => assert.equal((await read()).boards[PAY].title, "Pay here"), "It's called what was typed");
      await page.keyboard.press("F2");
      await page.keyboard.press("Backspace");
      await until(async () => assert.equal((await read()).boards[PAY].title, undefined), "With nothing there, it goes by its file");
      await page.keyboard.press("Escape");
      assert.equal(await at(screen("pay")).locator(".or-name").innerText(), "Pay");
      await undo(2);
      await whole("Two steps back");
      // A copy under it, with a file of its own.
      await page.keyboard.press("ControlOrMeta+d");
      await until(async (files) => {
        const { boards, order } = await read();
        const copy = order[2];
        assert.deepEqual(boards[copy], { x: 470, y: 1520, w: 390, h: 640, title: "Pay 2" });
        assert.deepEqual(order, [CART, PAY, copy, DONE, BOARD]);
        assert.equal(files[copy], files[PAY]);
      }, "A copy, under all that's there");
      await undo();
      // More of what can be done.
      await stage.getByRole("button", { name: "Fit" }).click();
      await press(screen("pay"));
      await float.getByRole("button", { name: "More" }).click();
      await row("Earlier in the order");
      await until(async () => assert.deepEqual((await read()).order, [PAY, CART, DONE, BOARD]), "Earlier in the order");
      await float.getByRole("button", { name: "More" }).click();
      assert.ok(!(await rows()).includes("Earlier in the order"));
      await row("Open the canvas with all screens");
      await until(async () => assert.deepEqual((await read()).launch, { view: "canvas" }), "It opens with all of them");
      await undo(2);
      // Deleted, with its file, which Undo has back.
      await page.keyboard.press("Delete");
      await until(async (files) => {
        assert.equal(files[PAY], undefined);
        assert.equal((await read()).boards[PAY], undefined);
        assert.equal((await read()).boards[DONE].x, 940, "What went by its place stays there");
      }, "Gone, with its file");
      await undo();
      await whole("It's back");
      assert.deepEqual(await picked(), [PAY]);
      // One that's in the package, and not on the canvas yet.
      await add("Screen", "drafts/old.html");
      await until(async () => assert.deepEqual((await read()).boards["drafts/old.html"], { x: 1410, y: 0, w: 390, h: 640 }), "A page that was there is a screen");
      await valid();
      await undo();
      await whole("And isn't any more");
      // Where somebody asks for it.
      const place = await middle(note("flow"), [0.5, 0.8]);
      await page.mouse.click(...place, { button: "right" });
      await row("Box");
      await page.keyboard.type("Here");
      await page.keyboard.press("Escape");
      await until(async () => {
        const box = Object.values((await read()).notes).find(({ text }) => text === "Here");
        assert.ok(Math.abs(box.x - 290) < 3 && Math.abs(box.y - 1288) < 3, `${box.x}, ${box.y}`);
      }, "Its corner is where that was");
      await done();
    },

    async function alone() {
      const { page, press, picked, at, read, until, now, undo, whole, tool, row, rows, words, stage, valid, done } = await open("canvas-alone");
      const see = (what) => page.locator(".or-still iframe").evaluate((frame, what) => new Function("doc", `return ${what}`)(frame.contentDocument), what);
      // Pressed twice, a screen is alone, as large as it says.
      await press(screen("cart"), [0.5, 0.8], { clickCount: 2 });
      await page.locator(".or-still iframe").waitFor();
      assert.deepEqual(await see("[doc.defaultView.innerWidth, doc.defaultView.innerHeight]"), [390, 640]);
      assert.equal(await see(`doc.title`), "Cart", "Its scripts don't run");
      await words.press("Dark rye");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", sliced");
      await until((files) => assert.deepEqual(lines(orders()[CART], files[CART]), {
        out: ['<div class="row"><span>Dark rye</span><b>$9</b></div>'],
        in: ['<div class="row"><span>Dark rye, sliced</span><b>$9</b></div>'],
      }), "One line of its file is another one");
      assert.deepEqual(lines(orders()[HOME], (await now())[HOME]), { out: [], in: [] });
      // By a link, to the screen that it goes to.
      await words.press("Pay $16");
      await page.locator(".or-ui-tip").getByRole("button", { name: "Open" }).click();
      await words.place("How would you like");
      assert.equal(await page.locator(".or-bar .or-ui-turn").innerText().then((text) => text.trim()), "Pay");
      await page.locator(".or-bar .or-ui-turn").click();
      assert.deepEqual(await rows(), ["Cart", "Pay", "Done", "Board"]);
      await row("Board");
      await words.place("Twelve so far");
      assert.deepEqual(await see("[doc.defaultView.innerWidth > 1100, doc.defaultView.innerHeight > 600]"), [true, true], "One that fills the window does here");
      // An undo is where it changes something.
      await tool(/^Undo/);
      await words.place("Your loaves");
      await whole("Undone");
      assert.equal(await page.locator(".or-bar .or-ui-turn").innerText().then((text) => text.trim()), "Cart");
      // Out of its words, and then out of it.
      await words.press("Your loaves");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".or-still").count(), 1);
      await page.keyboard.press("Escape");
      await at(screen("cart")).waitFor();
      assert.deepEqual(await picked(), [CART]);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.path), screen("cart"), "The keyboard's on it");
      // Smaller where there's no room for it, it's typed in where it's pressed still.
      await page.setViewportSize({ width: 1200, height: 500 });
      await page.keyboard.press("Enter");
      const k = async () => page.locator(".or-still iframe").evaluate((el) => el.getBoundingClientRect().width / el.offsetWidth);
      await until(async () => assert.ok((await k()) === 0.6), "As small as it can be read");
      await words.press("Country white", 0.99);
      await page.keyboard.type(" loaf");
      await until((files) => assert.match(files[CART], /<span>Country white loaf<\/span>/), "Typed in, where it's pressed");
      await words.press("Pay $16");
      const [tip, link] = [await page.locator(".or-ui-tip").boundingBox(), await words.place("Pay $16")];
      assert.ok(Math.abs(tip.y - link[1]) < 90, "What's about a link is beside that");
      await valid();
      await page.setViewportSize({ width: 1200, height: 900 });
      await undo();
      await whole("Undone");
      // One whose scripts put its words there says so, and goes to where they are.
      await tool("All screens");
      await stage.waitFor();
      await page.evaluate((file) => app.set({ ...app.files, [file]: '<div id="all"></div>\n<script>all.textContent = "Drawn by a script, all of it"</script>\n' }), DONE);
      await press(screen("done"), undefined, { clickCount: 2 });
      await page.getByRole("button", { name: "Change them in the file" }).click();
      assert.match(await page.locator(".or-text").inputValue(), /Drawn by a script/);
      await tool("Edit");
      await page.getByText("Scripts put the words there.").waitFor();
      await done();
    },

    async function where() {
      // Where the app says: a screen alone, and a file that's none, in the files.
      const at = (name, where) => app(name, orders(), { where }, { height: 900, allowed: /^Blocked script execution|font load failed/ });
      const one = await at("canvas-at-a-screen", PAY);
      await one.page.locator(".or-alone").waitFor();
      assert.match(await one.page.locator(".or-bar").innerText(), /Pay/i);
      assert.deepEqual(await one.page.evaluate(() => app.changes), []);
      await one.done();
      const other = await at("canvas-at-a-file", "css/app.css");
      await other.page.locator(".or-files .or-text").waitFor();
      assert.equal(await other.page.locator(".or-names [data-on]").innerText(), "css/app.css");
      await other.done();
    },

    async function pages() {
      const { page, press, picked, read, until, undo, whole, row, rows, stage, float, valid, done } = await open("canvas-pages");
      const turn = page.locator(".or-bar .or-ui-turn");
      const menu = async (...names) => {
        await turn.click();
        for (const name of names) await row(name);
      };
      await turn.click();
      assert.deepEqual(await rows(), ["The app", "In the shop", "Add a page", "Rename this page", "Move later", "Rename the canvas", "Delete this page"]);
      await row("In the shop");
      await stage.locator(`[data-path="${note("ask")}"]`).waitFor();
      assert.equal(await stage.locator(".or-plane > [data-path]").count(), 2);
      await press(screen("board"));
      await float.getByRole("button", { name: "More" }).click();
      await row("Move to another page");
      await row("The app");
      await until(async () => assert.deepEqual((await read()).boards[BOARD], { page: "app", w: 900, h: 600, title: "Board", expand: "fill", x: 1410, y: 0 }), "It's on the other page, beside what's there");
      assert.deepEqual(await picked(), [BOARD]);
      assert.equal(await turn.innerText().then((text) => text.trim()), "The app");
      await undo();
      await whole("Back on its own");
      assert.equal(await turn.innerText().then((text) => text.trim()), "In the shop", "Which is shown");
      // A new one gets its name, and what's added there is on it.
      await menu("Add a page");
      const called = page.getByRole("dialog", { name: "What the page is called" }).getByRole("textbox");
      await called.fill("Later on");
      await page.keyboard.press("Enter");
      await stage.getByText("Nothing's here yet").waitFor();
      await stage.getByRole("button", { name: "Add to the canvas" }).click();
      await row("Sticky note");
      await page.keyboard.type("First");
      await page.keyboard.press("Escape");
      let id;
      await until(async () => {
        const { pages, notes } = await read();
        id = pages[2].id;
        assert.match(id, /^p-/);
        assert.deepEqual(pages[2], { id, name: "Later on" });
        assert.equal(Object.values(notes).find(({ text }) => text === "First").page, id);
      }, "A page, and a note on it");
      await menu("Move earlier");
      await until(async () => assert.deepEqual((await read()).pages.map(({ id }) => id), ["app", id, "shop"]), "It's earlier");
      await valid();
      await menu("Delete this page");
      await until(async () => {
        const { pages, notes } = await read();
        assert.deepEqual([pages.length, Object.values(notes).some(({ text }) => text === "First")], [2, false]);
      }, "Gone with what was on it");
      await page.getByText("Deleted Later on, with everything there.").waitFor();
      await undo();
      await until(async () => assert.equal((await read()).pages.length, 3), "It's back");
      assert.equal(await turn.innerText().then((text) => text.trim()), "Later on");
      // Making it, its name, the note and moving it.
      await undo(4);
      await whole("As it was");
      await menu("Rename the canvas");
      await page.getByRole("dialog", { name: "What the canvas is called" }).getByRole("textbox").fill("Orders & more");
      await page.keyboard.press("Enter");
      await until(async () => assert.equal((await read()).title, "Orders & more"), "It's called something else");
      await done();
      // One that has no pages is one, which there's a name for once there are two.
      const one = await open("canvas-one-page", exported());
      assert.equal(await one.page.locator(".or-bar .or-ui-turn").innerText().then((text) => text.trim()), "Orders");
      await one.page.locator(".or-bar .or-ui-turn").click();
      assert.deepEqual(await one.rows(), ["Add a page", "Rename the canvas"]);
      await one.row("Add a page");
      await one.page.keyboard.press("Escape");
      await one.until(async () => {
        const { pages, artboards } = await one.read();
        assert.deepEqual([pages.length, pages[0], pages[1].name], [2, { id: "p1", name: "Page 1" }, "Page 2"]);
        assert.deepEqual(artboards, JSON.parse(exported()[HOME]).artboards);
      }, "Two pages, and all is on the first");
      await one.valid();
      await one.done();
    },

    async function clipboard() {
      const { page, press, picked, read, until, now, undo, whole, stage, tool, valid, done } = await open("canvas-clipboard");
      const both = async (one, two) => {
        await press(one);
        await page.keyboard.down("Shift");
        await press(two);
        await page.keyboard.up("Shift");
      };
      await both(screen("done"), note("loaf"));
      await page.keyboard.press("ControlOrMeta+c");
      await page.keyboard.press("ControlOrMeta+v");
      await until(async (files) => {
        const { boards, notes } = await read();
        const [id] = Object.keys(notes).filter((id) => id.startsWith("n-"));
        const copy = (await read()).order[3];
        const [a, b, c, d] = [{ x: 940, y: 0 }, notes.loaf, boards[copy], notes[id]];
        assert.deepEqual([d.x - c.x, d.y - c.y], [b.x - a.x, b.y - a.y], "As far apart as they were");
        assert.deepEqual([c.title, c.radius, d.src], ["Done 2", 24, "img/loaf.svg"]);
        assert.equal(files[copy], files[DONE]);
      }, "Copies of both");
      await valid();
      await undo();
      // Cut, and put on another page.
      await stage.getByRole("button", { name: "Fit" }).click();
      await both(screen("pay"), note("why"));
      await page.keyboard.press("ControlOrMeta+x");
      await until(async (files) => assert.deepEqual([files[PAY], (await read()).notes.why], [undefined, undefined]), "Cut, they're gone");
      await page.locator(".or-bar .or-ui-turn").click();
      await page.locator(".or-ui-pop .or-ui-row", { hasText: "In the shop" }).click();
      await stage.locator(".or-space").focus();
      await page.keyboard.press("ControlOrMeta+v");
      await until(async (files) => {
        const { boards, notes } = await read();
        assert.equal(files[PAY], orders()[PAY], "It has the file that it had");
        assert.deepEqual([boards[PAY].page, boards[PAY].title], ["shop", "Pay"]);
        assert.equal(Object.values(notes).find(({ text }) => text === "The total stays in view.").page, "shop");
      }, "They're on the other page");
      await valid();
      await undo(2);
      await whole("Two steps back");
      // Cut, and put back after another was looked at: it's what's there now that has to have been copied, not that it's seen.
      await page.locator(".or-bar .or-ui-turn").click();
      await page.locator(".or-ui-pop .or-ui-row", { hasText: "The app" }).click();
      await press(screen("pay"));
      await page.keyboard.press("ControlOrMeta+x");
      await until((files) => assert.equal(files[PAY], undefined), "Gone");
      await press(screen("cart"), undefined, { clickCount: 2 });
      await page.locator(".or-still iframe").waitFor();
      await tool("All screens");
      await stage.locator(".or-space").focus();
      await page.keyboard.press("ControlOrMeta+v");
      await until(async (files) => {
        assert.equal(files[PAY], orders()[PAY], "It has the file that it had");
        assert.deepEqual((await read()).launch, { view: "focused", file: PAY }, "And the canvas opens at it");
      }, "It's back");
      await undo(2);
      await whole("As it was");
      // From somewhere else: words are a note, and a picture is one.
      const gives = (type, text, picture) =>
        page.locator(".or-space").evaluate(
          (el, [type, text, picture]) => {
            const data = new DataTransfer();
            if (text) data.setData("text/plain", text);
            if (picture) data.items.add(new File([picture], "Loaf & co.svg", { type: "image/svg+xml" }));
            const box = el.getBoundingClientRect();
            const at = { clientX: box.left + 40, clientY: box.top + 60 };
            const event = type === "paste" ? new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }) : new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true, ...at });
            el.dispatchEvent(event);
            return event.defaultPrevented;
          },
          [type, text, picture],
        );
      // Firefox has nothing in one that's made up.
      if (engine !== "firefox") {
        assert.ok(await gives("paste", "  From a mail\n"));
        await page.keyboard.press("Escape");
        await until(async () => assert.ok(Object.values((await read()).notes).some(({ text, fill }) => text === "From a mail" && fill === "yellow")), "Words are a sticky note");
        await undo();
        await whole("One step");
      }
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="480"><rect width="960" height="480" fill="#a74932"/></svg>';
      assert.ok(await gives("dragover", "", svg));
      assert.equal(await stage.getAttribute("data-over"), "true");
      assert.ok(await gives("drop", "", svg));
      await until(async () => {
        const [, made] = Object.entries((await read()).notes).find(([id]) => id.startsWith("n-"));
        const src = Object.keys(await now()).find((path) => path.startsWith("files/"));
        assert.deepEqual([made.kind, made.src, made.w, made.h], ["image", src, 480, 240]);
        assert.match(src, /^files\/loaf-.*co.*-[a-z\d]{6}\.svg$/i);
      }, "A picture that's dropped is on it, no larger than it has to be");
      await valid();
      await page.waitForFunction(() => [...document.querySelectorAll(".or-annotation img")].every((img) => img.naturalWidth));
      await undo();
      await whole("And its file goes with it");
      await done();
    },

    async function keyboard() {
      const { page, picked, read, until, undo, whole, stage, view, float, at, words, done } = await open("canvas-keyboard");
      await stage.locator(".or-space").focus();
      const from = await view();
      await page.keyboard.press("ArrowRight");
      assert.ok(Math.abs((await view()).x + 80 - from.x) < 0.01, "With nothing picked, the arrows move it");
      await page.keyboard.press("0");
      await page.keyboard.press("+");
      assert.ok(Math.abs((await view()).z / from.z - 1.25) < 0.01);
      await page.keyboard.press("0");
      // One after another, in the order they're in.
      const all = [];
      for (let i = 0; i < 9; i++) {
        await page.keyboard.press("Tab");
        all.push(...(await picked()));
      }
      assert.deepEqual(all, ["t", "why", "flow", "box", "ring", "loaf", CART, PAY, DONE]);
      assert.equal(await at(screen("done")).getAttribute("aria-label"), "Done, screen, selected");
      await page.keyboard.press("Shift+Tab");
      assert.deepEqual(await picked(), [PAY]);
      // Held, an arrow is one step.
      const cdp = async () => {
        for (let i = 0; i < 5; i++) await page.keyboard.down("ArrowDown");
        await page.keyboard.up("ArrowDown");
      };
      await cdp();
      await until(async () => {
        const { boards } = await read();
        assert.deepEqual([boards[PAY].y, boards[DONE].x], [5, undefined]);
      }, "It's five lower");
      await page.keyboard.press("ArrowRight");
      await until(async () => assert.deepEqual([(await read()).boards[PAY].x, (await read()).boards[DONE].x], [471, 940]), "What goes by its place stays there");
      await undo(2);
      await whole("Two steps");
      // Into it, and out again.
      await page.keyboard.press("F2");
      await page.keyboard.type("Paid");
      await page.keyboard.press("Enter");
      await until(async () => assert.equal((await read()).boards[PAY].title, "Paid"), "Its name's typed");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.path), screen("pay"));
      await undo();
      await page.keyboard.press("Enter");
      await words.place("How would you like");
      await page.keyboard.press("Escape");
      await at(screen("pay")).waitFor();
      // What's over it is reached from there too.
      await page.keyboard.press("Tab");
      assert.deepEqual(await picked(), [DONE]);
      await float.getByRole("button", { name: "Edit Done" }).focus();
      await page.keyboard.press(TAB);
      await page.keyboard.press("Enter");
      await page.locator(".or-ui-pop .or-ui-row").first().waitFor();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await until(async () => assert.deepEqual([(await read()).boards[DONE].w, (await read()).boards[DONE].h], [820, 1180]), "A size by the keyboard");
      await page.keyboard.press("ControlOrMeta+a");
      assert.equal((await picked()).length, 9);
      await page.keyboard.press("Escape");
      assert.deepEqual(await picked(), []);
      await undo();
      await whole("Back");
      await done();
    },

    async function together() {
      const { page, press, picked, at, read, until, now, undo, view, middle, words, stage, theirs, valid, done } = await open("canvas-together");
      await press(note("why"));
      await page.waitForTimeout(450);
      await press(note("why"));
      const field = stage.locator(".or-plane textarea");
      await field.waitFor();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Mine");
      await theirs(`raw.notes.why.x = 300; raw.notes.box.text = "Theirs"; raw.boards["${PAY}"].title = "Theirs too"`);
      await until(async () => assert.equal((await at(note("box")).innerText()).trim(), "Theirs"), "What they did shows");
      assert.ok(await field.evaluate((el) => el === document.activeElement), "It's typed in still");
      await page.keyboard.type(", still");
      await until(async () => {
        const { notes, boards } = await read();
        assert.deepEqual([notes.why.x, notes.why.text, notes.box.text, boards[PAY].title], [300, "The total stays in view. Mine, still", "Theirs", "Theirs too"]);
      }, "Both are there");
      // In the same note, both type: the caret stays where it was among the words.
      await theirs(`raw.notes.why.text = "THEIRS. " + raw.notes.why.text`);
      await until(async () => assert.equal(await field.inputValue(), "THEIRS. The total stays in view. Mine, still"), "Theirs is in the field");
      await page.keyboard.type(", and more");
      await until(async () => assert.equal((await read()).notes.why.text, "THEIRS. The total stays in view. Mine, still, and more"), "And mine goes on");
      await undo();
      await until(async () => assert.equal((await read()).notes.why.text, "THEIRS. The total stays in view. Mine, still"), "What's typed since is a step");
      await theirs(`raw.notes.why.text = raw.notes.why.text.slice(8)`);
      await page.keyboard.press("Escape");
      // While it's dragged, another is put on it.
      const { z } = await view();
      const [x, y] = await middle(screen("cart"));
      await page.keyboard.down("ControlOrMeta");
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 50 * z, y - 30 * z, { steps: 3 });
      await theirs(`raw.boards["screens/new.html"] = { x: 1410, y: 0, w: 390, h: 640 }; raw.order.push("screens/new.html"); raw.boards["${CART}"].title = "Basket"`, { "screens/new.html": "<h1>New</h1>" });
      await page.waitForTimeout(150);
      await page.mouse.move(x - 100 * z, y - 60 * z, { steps: 3 });
      await page.mouse.up();
      await page.keyboard.up("ControlOrMeta");
      await until(async () => {
        const { boards } = await read();
        same([boards[CART].x, boards[CART].y, boards[CART].title, boards["screens/new.html"].x], [-100, -60, "Basket", 1410]);
      }, "It's where it was dragged, and theirs is there");
      // What was typed since somebody else changed the note is a step of its own.
      await undo(3);
      await until(async () => {
        const { notes, boards } = await read();
        assert.deepEqual([notes.why.text, notes.why.x, boards[CART].x, boards[CART].title], ["The total stays in view.", 300, 0, "Basket"]);
      }, "What's undone is one's own");
      // The screen that's open goes: all of them are there again, without it.
      await press(screen("done"), undefined, { clickCount: 2 });
      await words.press("Bring a bag.");
      await page.keyboard.type("Also ");
      await until((files) => assert.match(files[DONE], /Also/), "Typed in");
      await theirs(`delete raw.boards["${DONE}"]; raw.order = raw.order.filter((file) => file !== "${DONE}")`, { [DONE]: null });
      await at(screen("cart")).waitFor();
      assert.equal(await at(screen("done")).count(), 0);
      assert.deepEqual(await picked(), []);
      assert.equal((await now())[DONE], undefined);
      await valid();
      await done();
    },

    async function lists() {
      const { page, press, free, at, read, change, until, undo, whole, stage, row, words, valid, done } = await open("canvas-lists", exported());
      const by = (text) => stage.locator(".or-annotation", { hasText: text });
      const path = async (text) => by(text).getAttribute("data-path");
      await free(await path("Two"), [40, 30]);
      await change({ out: ['    {"x": 300, "y": 700, "text": "Two"}'], in: ['    {"x": 340, "y": 730, "text": "Two"}'] }, "One line of a list");
      await press(await path("One"));
      await page.keyboard.press("Enter");
      await page.keyboard.type("!");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Delete");
      await until(async () => assert.deepEqual((await read()).annotations.map(({ text }) => text), ["Three steps", "Two"]), "One's gone");
      await stage.getByRole("button", { name: "Add to the canvas" }).click();
      await row("Screen");
      await row("Phone");
      await page.keyboard.type("Fourth");
      await page.keyboard.press("Enter");
      await until(async () => {
        const { artboards, boards } = await read();
        assert.equal(boards, undefined);
        assert.deepEqual(artboards.map(({ file, title }) => title ?? file), ["Cart", "Pay", DONE, "Fourth"]);
      }, "And a screen's in the other");
      await press(screen("done"), undefined, { clickCount: 2 });
      await words.press("Bring a bag.", 0.01);
      await page.keyboard.type("Please b");
      await page.keyboard.press("Delete");
      await until((files) => assert.match(files[DONE], /<p>Please bring a bag\.<\/p>/), "Typed in");
      await valid();
      await page.keyboard.press("Escape");
      await undo();
      await words.place("Bring a bag.");
      await page.keyboard.press("Escape");
      await at(screen("cart")).waitFor();
      await undo(4);
      await whole("As it was");
      await done();
    },

    async function itsFiles() {
      const { page, press, read, until, undo, whole, tool, at, stage, valid, done } = await open("canvas-files");
      await press(screen("pay"));
      await tool("Files");
      const list = page.locator(".or-files");
      const names = async () => (await list.locator("nav button, [role=listbox] button, ul button").allInnerTexts()).map((text) => text.trim());
      assert.ok(!(await names()).some((name) => name.startsWith(HOME)), "Its rows aren't files");
      // Those of what was looked at, in what's typed and what's seen.
      const field = page.locator(".or-text textarea, textarea.or-text");
      assert.match(await field.first().inputValue(), /How would you like to pay\?/);
      await list.locator(".or-canvas strong", { hasText: "Pay" }).waitFor();
      await field.first().evaluate((el) => {
        const at = el.value.indexOf("Card, or");
        el.focus();
        el.setSelectionRange(at, at);
      });
      // At once: letters that are far apart, as they are on a machine that's busy, are more than one step.
      await page.keyboard.insertText("Any ");
      await until((files) => assert.match(files[PAY], /<p>Any Card, or cash/), "Typed in its file");
      await list.locator(".or-canvas").getByText("Any Card, or cash").waitFor();
      assert.ok(await field.first().evaluate((el) => el === document.activeElement), "And the keyboard stays where it was");
      await undo();
      // A screen goes with its file.
      await list.getByRole("button", { name: /^(Delete|Remove)/ }).first().click();
      await until(async (files) => {
        const { boards, order } = await read();
        assert.deepEqual([files[PAY], boards[PAY], order.includes(PAY)], [undefined, undefined, false]);
      }, "Gone from the canvas too");
      await tool(/^Undo/);
      await whole("And back with it");
      await valid();
      // As its readers have it, from where it was looked at.
      await tool("Edit");
      await at(screen("done")).waitFor();
      await press(screen("done"), undefined, { clickCount: 2 });
      await page.locator(".or-still iframe").waitFor();
      await tool("Preview");
      await page.locator(".or-canvas strong", { hasText: "Done" }).waitFor();
      assert.equal(await stage.count(), 0);
      await tool("Edit");
      await page.locator(".or-still iframe").waitFor();
      await done();
    },

    async function phone() {
      for (const width of [390, 320]) {
        const { page, press, picked, at, read, until, undo, whole, view, middle, on, float, stage, row, words, done } = await open(`canvas-phone-${width}`, orders(), {}, { width, height: 780, hasTouch: true, isMobile: true });
        const tap = async (where) => page.touchscreen.tap(...(await where));
        const fits = (what) => what.evaluate((el) => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth);
        assert.ok(await page.locator(".or-bar").evaluate((el) => el.scrollWidth <= el.clientWidth), `The bar fits ${width}`);
        // Fingers, each at its place, from there to there. Only Chrome can be told to have some.
        const fingers = async (...from) => {
          const cdp = await page.context().newCDPSession(page);
          const send = (type, all) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: all.map(([x, y], id) => ({ x, y, id })) });
          await send("touchStart", from.map(([a]) => a));
          for (const n of [0.25, 0.5, 0.75, 1]) await send("touchMove", from.map(([a, b]) => a.map((v, i) => v + (b[i] - v) * n)));
          await send("touchEnd", []);
          await cdp.detach();
        };
        if (chrome) {
          const was = await view();
          const [x, y] = await middle(screen("pay"));
          await fingers([[x, y], [x - 40, y + 70]]);
          const now = await view();
          assert.ok(Math.abs(now.x - was.x + 40) < 12 && Math.abs(now.y - was.y - 70) < 12, `One finger moves the canvas: ${now.x - was.x}, ${now.y - was.y}`);
          await whole("And nothing on it");
          await fingers([[x - 20, y], [x - 60, y]], [[x + 20, y], [x + 60, y]]);
          assert.ok((await view()).z / now.z > 2, "Two of them bring it closer");
          await stage.getByRole("button", { name: "Fit" }).tap();
        }
        // A tap picks, and one more types or opens.
        await tap(middle(note("why")));
        assert.deepEqual(await picked(), ["why"]);
        assert.ok(await fits(float), "What can be done to it fits");
        await page.waitForTimeout(450);
        await tap(middle(note("why")));
        const field = stage.locator(".or-plane textarea");
        await field.waitFor();
        assert.ok((await field.evaluate((el) => el.getBoundingClientRect().height / el.offsetHeight * parseFloat(getComputedStyle(el).fontSize))) >= 13, "Close enough to be read");
        await page.keyboard.type("Now ");
        await until(async () => assert.match((await read()).notes.why.text, /Now /), "Typed in");
        // On nothing, under it.
        await tap(on([100, 930]));
        assert.equal(await field.count(), 0);
        await undo();
        await whole("Undone");
        // What's picked goes along with a finger.
        await stage.getByRole("button", { name: "Fit" }).tap();
        if (chrome) {
          const { z } = await view();
          const from = await middle(note("why"));
          if (!(await picked()).includes("why")) await tap(from);
          await fingers([from, [from[0] + 60 * z + 30, from[1] + 90 * z + 20]]);
          await until(async () => assert.notDeepEqual([(await read()).notes.why.x, (await read()).notes.why.y], [0, 700]), "It's moved");
          await undo();
          await whole("Undone too");
        }
        await stage.getByRole("button", { name: "Add to the canvas" }).tap();
        assert.ok(await fits(page.locator(".or-ui-pop")), "A menu fits");
        await page.keyboard.press("Escape");
        await tap(middle(screen("cart")));
        await float.getByRole("button", { name: "Edit Cart" }).tap();
        await words.place("Dark rye");
        // On the narrowest, the last of the tools is scrolled to. None is on another.
        const bar = await page.locator(".or-bar").evaluate((el) => {
          const all = [...el.querySelectorAll("button")].map((one) => one.getBoundingClientRect());
          return [el.scrollWidth <= el.clientWidth, all.slice(1).every(({ left }, i) => left >= all[i].right - 1)];
        });
        assert.deepEqual(bar, [width === 390, true], "The bar, with one alone");
        await words.press("Dark rye");
        await page.keyboard.press(LINE_END);
        await page.keyboard.type("!");
        await until((files) => assert.match(files[CART], /Dark rye!/), "A screen is typed in");
        await done();
      }
    },

    async function opened() {
      // By a tap, which presses nothing of what comes there: here it's a button, where the finger was. Only Chrome has a phone
      // with a wheel, to move the screen there.
      if (!chrome) return;
      const files = orders();
      files[CART] = files[CART].replace("<script>", '<div id="list"></div>$&');
      const { page, stage, middle, float, words, until, done } = await open("canvas-opened", files, {}, { width: 390, height: 780, hasTouch: true, isMobile: true });
      const says = page.locator(".or-by-scripts button");
      await page.touchscreen.tap(...(await middle(screen("cart"))));
      await float.getByRole("button", { name: "Edit Cart" }).tap();
      const { x, y, width, height } = await says.boundingBox();
      const there = [x + width / 2, y + height / 2];
      await page.getByRole("button", { name: "All screens" }).tap();
      await stage.waitFor();
      const from = await middle(screen("cart"));
      await page.mouse.move(200, 500);
      await page.mouse.wheel(from[0] - there[0], from[1] - there[1]);
      await until(async () => assert.ok(Math.abs((await middle(screen("cart")))[1] - there[1]) < 2), "It's under the finger");
      await page.touchscreen.tap(...there);
      await says.waitFor();
      await words.place("Dark rye");
      await page.waitForTimeout(200);
      assert.ok(await says.isVisible(), "It's open still");
      await done();
    },

    async function kept() {
      // In the dark, drawn by the app, hidden by it and shown again.
      const { page, press, at, stage, read, until, undo, whole, tool, wrong, done } = await open("canvas-dark", orders(), { theme: "dark", draws: true });
      const light = (el) => {
        const [r, g, b] = getComputedStyle(el).color.startsWith("oklab") ? [255 * parseFloat(/oklab\(([\d.]+)/.exec(getComputedStyle(el).color)[1]), 0, 0].map((v, _, all) => all[0]) : getComputedStyle(el).color.match(/[\d.]+/g).map(Number);
        return 0.3 * r + 0.6 * g + 0.1 * b;
      };
      for (const id of ["t", "box"]) assert.ok((await at(note(id)).evaluate(light)) > 120, `${id} can be read`);
      for (const id of ["why", "ring"]) assert.ok((await at(note(id)).evaluate(light)) < 110, `${id} is on a ground of its own`);
      assert.equal(await stage.locator(".or-screen iframe[data-drawn=canvas]").count(), 3);
      // Through what the app draws.
      await press(screen("pay"), [0.5, 0.02]);
      await until(async () => assert.equal(await at(screen("pay")).getAttribute("aria-label"), "Pay, screen, selected"), "Picked");
      await page.keyboard.press("ArrowDown");
      await until(async () => assert.equal((await read()).boards[PAY].y, 1), "Moved");
      await page.evaluate(() => app.setHidden(true));
      await page.waitForTimeout(1300); // longer than it stays there for once it's off the page
      await page.evaluate(() => app.setHidden(false));
      await at(screen("pay")).waitFor();
      await press(screen("cart"), [0.5, 0.02]);
      await page.keyboard.press("ArrowDown");
      await until(async () => assert.equal((await read()).boards[CART].y, 1), "It goes on");
      await undo(2);
      await whole("With all of its steps");
      await tool("Preview");
      await page.locator(".or-canvas iframe[data-drawn=canvas]").first().waitFor();
      assert.deepEqual(wrong, []);
      await done();
    },

    async function odd() {
      // Somebody else makes something of it that no program would, while it's open: the app is still there, and it can be put
      // right.
      const { page, press, read, theirs, until, stage, at, valid, done } = await open("canvas-odd");
      const was = await read();
      for (const notes of [5, false, "words"]) {
        await theirs(`raw.notes = ${JSON.stringify(notes)}`);
        await until(async () => assert.equal(await stage.locator(".or-annotation").count(), 0), "None that anybody can see");
        assert.equal(await stage.locator(".or-screen").count(), 3);
      }
      const deep = `${'{"a":'.repeat(3000)}1${"}".repeat(3000)}`;
      await page.evaluate(([home, deep]) => app.set({ ...app.files, [home]: app.files[home].replace(/^\{/, `{"x":${deep},`) }), [HOME, deep]);
      await stage.waitFor({ state: "detached" });
      await page.getByText("canvas.json").first().waitFor();
      await theirs(`for (const key of Object.keys(raw)) delete raw[key]; Object.assign(raw, ${JSON.stringify(was)}); raw.notes.why.size = -20; raw.notes.box.w = 0`);
      await at(note("why")).waitFor();
      // Letters that are smaller than nothing are as large as any other.
      await press(note("why"));
      await page.waitForTimeout(450);
      await press(note("why"));
      await stage.locator(".or-plane textarea").waitFor();
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Yes.");
      await until(async () => assert.equal((await read()).notes.why.text, "The total stays in view. Yes."), "Typed in");
      await theirs(`delete raw.notes.why.size; delete raw.notes.box.w`);
      await valid();
      await done();
      // One that's only its rows has no file to change.
      const none = await app("canvas-no-files", { [HOME]: '{"boards":{}}' }, {}, { height: 900 });
      await none.page.locator(".or-stage").waitFor();
      await none.page.locator(".or-bar").getByRole("button", { name: "Files" }).click();
      await none.page.getByText("There's no file here to change yet.").waitFor();
      assert.equal(await none.page.locator(".or-files textarea").count(), 0);
      await none.done();
      // Nor has a screen whose file isn't there.
      const files = orders();
      delete files[PAY];
      const gone = await open("canvas-gone", files);
      await gone.press(screen("pay"), [0.5, 0.8]);
      await gone.float.getByRole("button", { name: "More" }).click();
      const rows = await gone.rows();
      assert.ok(rows.includes("Delete") && !rows.includes("Edit the file"), rows.join(", "));
      await gone.done();
    },

    async function pictures() {
      const { page, press, read, stage, until, undo, whole, middle, done } = await open("canvas-pictures");
      // They take a while to read, and somebody goes on typing.
      await page.evaluate(() => {
        const { arrayBuffer } = Blob.prototype;
        Blob.prototype.arrayBuffer = async function () {
          await new Promise((done) => setTimeout(done, 250));
          return arrayBuffer.call(this);
        };
      });
      const [x, y] = await middle(screen("done"), [0.2, 1.05]);
      await press(note("why"));
      await page.waitForTimeout(450);
      await press(note("why"));
      await stage.locator(".or-plane textarea").waitFor();
      await page.keyboard.press(LINE_END);
      await page.evaluate(
        ([x, y]) => {
          const data = new DataTransfer();
          const picture = (fill) => `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="${fill}"/></svg>`;
          for (const fill of ["red", "green", "blue"]) data.items.add(new File([picture(fill)], "image.svg", { type: "image/svg+xml" }));
          document.querySelector(".or-space").dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: x, clientY: y }));
        },
        [x, y],
      );
      const typed = " and here is what I go on to say";
      await page.keyboard.type(typed, { delay: 45 });
      let made;
      await until(async (files) => {
        const { notes } = await read();
        assert.equal(notes.why.text, `The total stays in view.${typed}`);
        made = Object.values(notes).filter(({ src }) => src?.startsWith("files/"));
        assert.equal(made.length, 3);
        assert.deepEqual(made.map(({ x }) => x - made[0].x), [0, 124, 248], "Beside one another");
        // They're all called the same, and each is there.
        assert.equal(new Set(made.map(({ src }) => files[src])).size, 3);
      }, "All that was typed is there, and the pictures are too");
      assert.ok(await stage.locator(".or-plane textarea").evaluate((el) => el === document.activeElement), "It's typed in still");
      // The same one once more is the same file.
      await page.keyboard.press("Escape");
      const [src] = made.map(({ src }) => src);
      await stage.locator('input[type="file"]').setInputFiles({ name: "image.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="red"/></svg>') });
      await until(async (files) => {
        assert.equal(Object.values((await read()).notes).filter((note) => note.src === src).length, 2);
        assert.equal(Object.keys(files).filter((path) => path.startsWith("files/")).length, 3);
      }, "And one file for both");
      // What was typed until they were there, they, what's typed since, and the last.
      await undo(4);
      await whole("As it was");
      await done();
    },

    async function cutShort() {
      const { page, middle, at, read, view, until, undo, whole, tool, wrong, done } = await open("canvas-cut-short");
      // What's shown of it is what the file says.
      const isThere = async (what) => {
        await until(async () => {
          const { x, y } = (await read()).boards[CART];
          const shown = await at(screen("cart")).evaluate((el) => [parseFloat(el.style.left), parseFloat(el.style.top)]);
          same(shown, [x, y]);
        }, what);
      };
      const begin = async () => {
        const [x, y] = await middle(screen("cart"));
        const { z } = await view();
        await page.keyboard.down("ControlOrMeta");
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 60 * z, y + 40 * z, { steps: 3 });
        await page.keyboard.up("ControlOrMeta");
        return [x, y, z];
      };
      // Another key does nothing to what's dragged.
      for (const key of ["Enter", "F2", "Delete"]) {
        const [x, y, z] = await begin();
        await page.keyboard.press(key);
        await page.mouse.move(x + 90 * z, y + 60 * z, { steps: 2 });
        await page.mouse.up();
        await isThere(key);
        assert.ok((await read()).boards[CART].x > 0, "It went along with the mouse");
        await undo();
        await whole(key);
      }
      // Hidden by the app, while it's dragged: it's seen from where it was afterwards, too.
      const from = await view();
      for (const [off, on] of [["app.setHidden(true)", "app.setHidden(false)"], ['document.body.style.display = "none"', 'document.body.style.display = ""']]) {
        const [x, y] = await begin();
        await page.evaluate(off);
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
        await page.mouse.move(x + 5, y + 5);
        await page.mouse.up();
        await page.evaluate(on);
        await at(screen("cart")).waitFor();
        await isThere(off);
        await whole("Nothing came of it");
        assert.deepEqual(await view(), from, off);
      }
      // The mouse is let go of where nobody hears it. Each browser has a number of its own for a mouse.
      await page.evaluate(() => addEventListener("pointerdown", ({ pointerId }) => (app.mouse = pointerId), true));
      const [x, y, z] = await begin();
      await at(screen("cart")).evaluate((el) => el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: app.mouse, pointerType: "mouse", buttons: 0, clientX: 700, clientY: 700 })));
      await page.mouse.move(x + 200 * z, y + 200 * z, { steps: 2 });
      await isThere("It stays where it was then");
      same((await read()).boards[CART].x, 60);
      await page.mouse.up();
      await undo();
      await whole("One step");
      // Another page is turned to: the one that's gone from isn't changed.
      await tool("Preview");
      await tool("Edit");
      assert.deepEqual(wrong, []);
      await done();
    },

    async function asked() {
      // The menu of a thing: with Ctrl on a Mac, and by a finger that's held on it.
      const { page, press, at, picked, rows, middle, float, whole, done } = await open("canvas-asked");
      await page.evaluate(() => Object.defineProperty(navigator, "platform", { value: "MacIntel" }));
      const menu = page.locator(".or-ui-pop .or-ui-row");
      const ask = (path, type) =>
        at(path).evaluate(
          (el, type) => {
            const { left, top, width, height } = el.getBoundingClientRect();
            const at = { bubbles: true, cancelable: true, composed: true, clientX: left + width / 2, clientY: top + height / 2, pointerId: 7, pointerType: type, ctrlKey: type === "mouse", button: 0, buttons: 1, isPrimary: true };
            // No pointer that a browser knows of has this number.
            Element.prototype.setPointerCapture = () => {};
            el.dispatchEvent(new PointerEvent("pointerdown", at));
            el.dispatchEvent(new PointerEvent("contextmenu", at));
            const menu = !!document.querySelector(".or-ui-pop");
            el.dispatchEvent(new PointerEvent("pointerup", { ...at, buttons: 0 }));
            return menu;
          },
          type,
        );
      for (const type of ["mouse", "touch"]) {
        // On one that isn't picked, and on the one that is by now: a tap would open it.
        for (let i = 0; i < 2; i++) {
          await ask(screen("cart"), type);
          await menu.first().waitFor();
          assert.ok((await rows()).includes("Edit the file"), type);
          assert.deepEqual(await picked(), [CART]);
          assert.equal(await page.locator(".or-still").count(), 0, `${type}: it isn't opened too`);
          await page.keyboard.press("Escape");
          await menu.first().waitFor({ state: "detached" });
        }
        await press(await at(note("why")).getAttribute("data-path"));
        assert.deepEqual(await picked(), ["why"]);
      }
      await float.waitFor();
      assert.ok(await middle(note("why")));
      await whole("Nothing's changed");
      await done();
    },

    async function larger() {
      // In something that the app draws larger, or smaller: what's dragged stays under the mouse.
      const { page, middle, press, picked, stage, at, undo, whole, view, done } = await open("canvas-larger");
      for (const css of ["transform: scale(.6); transform-origin: 0 0", "transform: scale(1.4); transform-origin: 0 0", "zoom: .7"]) {
        await page.evaluate((css) => (document.querySelector(".or-editor").parentElement.style.cssText = css), css);
        await page.waitForTimeout(150);
        const [x, y] = await middle(screen("cart"), [0.5, 0.2]);
        await page.keyboard.down("ControlOrMeta");
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 30, y + 20, { steps: 3 });
        await page.mouse.move(x + 60, y + 40, { steps: 3 });
        const [nx, ny] = await middle(screen("cart"), [0.5, 0.2]);
        await page.mouse.up();
        await page.keyboard.up("ControlOrMeta");
        assert.ok(Math.abs(nx - x - 60) < 3 && Math.abs(ny - y - 40) < 3, `${css}: it went ${nx - x}, ${ny - y}`);
        await undo();
        await whole(css);
        // Round one of them: it's drawn where the mouse goes, and picks that.
        await page.keyboard.press("Escape");
        const box = await at(note("why")).boundingBox();
        await page.mouse.move(box.x - 6, box.y - 6);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width + 6, box.y + box.height + 6, { steps: 4 });
        const swept = await stage.locator(".or-sweep").boundingBox();
        await page.mouse.up();
        assert.ok(Math.abs(swept.width - box.width - 12) < 4 && Math.abs(swept.height - box.height - 12) < 4, `${css}: ${swept.width} x ${swept.height}`);
        assert.deepEqual(await picked(), ["why"], css);
        // And the wheel moves it as far as it's turned.
        const was = await middle(screen("cart"));
        await page.mouse.wheel(0, 24);
        await page.waitForTimeout(100);
        assert.ok(Math.abs((await middle(screen("cart")))[1] - was[1] + 24) < 3, css);
        await press(screen("cart"), [0.5, 0.2]);
        assert.deepEqual(await picked(), [CART]);
        await page.keyboard.press("0");
      }
      assert.ok((await view()).z > 0);
      await done();
    },

    async function seen() {
      const isSeen = (page) =>
        page.locator(".or-plane").evaluate((el) => {
          const [space, all] = [el.parentElement.getBoundingClientRect(), [...el.querySelectorAll(":scope > [data-path]")]];
          const inside = all.filter((one) => {
            const { left, right, top, bottom } = one.getBoundingClientRect();
            return left > space.left - 1 && right < space.right + 1 && top > space.top - 1 && bottom < space.bottom + 1;
          });
          return [inside.length, all.length];
        });
      // A long row of screens is all there, however small.
      const row = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`s${i}.html`, "<h1>A</h1>"]));
      const wide = await open("canvas-wide", { [HOME]: JSON.stringify({ boards: Object.fromEntries(Object.keys(row).map((path) => [path, { w: 1440, h: 900 }])) }), ...row });
      assert.deepEqual(await isSeen(wide.page), [24, 24]);
      await wide.done();
      // Far from where a page starts that has nothing on it yet, which goes again.
      const files = orders();
      files[HOME] = files[HOME].replace(/"x": (-?\d+)/g, (_, x) => `"x": ${Number(x) + 8000}`);
      const { page, until, undo, theirs, row: pick, done } = await open("canvas-far", files);
      const all = await isSeen(page);
      assert.equal(all[0], all[1]);
      await page.locator(".or-bar .or-ui-turn").click();
      await pick("Add a page");
      await page.keyboard.press("Escape");
      await undo();
      await until(async () => assert.deepEqual(await isSeen(page), all), "All of the page that's there is seen");
      // Or somebody else takes it out.
      await page.locator(".or-bar .or-ui-turn").click();
      await pick("In the shop");
      await theirs(`raw.pages.pop(); delete raw.boards["${BOARD}"]; raw.order.pop(); delete raw.notes.ask`);
      await until(async () => assert.deepEqual(await isSeen(page), all), "And then");
      await done();
    },

    async function ground() {
      // Its readers see a page's ground on all of a screen, and what's on it where a browser has that.
      const looks = {
        // One that doesn't say where its body is has one.
        "a.html": "<style>body{margin:40px;background:rgb(255,221,238)}</style><h1>Hello</h1><p>One line.</p>",
        "b.html": "<html><head><style>html{background:rgb(34,51,68)}body{margin:30px;background:rgb(255,238,221)}</style></head><body><h1>Hello</h1></body></html>",
        "c.html": "<style>body{margin:0;display:grid;gap:12px;background:rgba(0,0,0,.5);transition:background 9s}</style><body><p>One</p><h1>Two</h1></body>",
        "d.html": '<body style="display:flex;align-items:center;background:linear-gradient(rgb(1,2,3),rgb(1,2,3))"><h1>Hello</h1></body>',
      };
      const grounds = { "a.html": "rgb(255, 221, 238)", "b.html": "rgb(34, 51, 68)", "c.html": "rgb(128, 128, 128)", "d.html": "linear-gradient(rgb(1, 2, 3), rgb(1, 2, 3))" };
      for (const [file, html] of Object.entries(looks)) {
        const { page, done } = await open(`canvas-ground-${file[0]}`, { [HOME]: JSON.stringify({ boards: { [file]: { w: 390, h: 640 } }, launch: { view: "focused", file } }), [file]: html });
        await page.evaluate(() => app.read(true));
        const shown = page.locator(".or-focused .or-shadow");
        await shown.locator("h1").waitFor();
        const now = () =>
          shown.evaluate((el) => {
            const { backgroundColor, backgroundImage } = getComputedStyle(el);
            const [one] = el.shadowRoot.querySelectorAll("h1");
            return { ground: backgroundImage === "none" ? backgroundColor : backgroundImage, scrolls: el.scrollHeight - el.clientHeight, top: one.getBoundingClientRect().top - el.getBoundingClientRect().top };
          });
        const { ground, scrolls, top } = await now();
        assert.equal(ground, grounds[file], file);
        assert.equal(scrolls, 0, `${file}: there's nothing to scroll to`);
        assert.ok(top < 120, `${file}: its words are at the top, and not at ${top}`);
        // It's another one once the page is.
        await page.evaluate((file) => app.set({ ...app.files, [file]: "<style>body{background:rgb(9,8,7)}</style><h1>Hello</h1>" }), file);
        await page.waitForFunction(() => getComputedStyle(document.querySelector(".or-focused .or-shadow")).backgroundColor === "rgb(9, 8, 7)");
        await page.evaluate((file) => app.set({ ...app.files, [file]: "<h1>Hello</h1>" }), file);
        await page.waitForFunction(() => getComputedStyle(document.querySelector(".or-focused .or-shadow")).backgroundColor === "rgb(255, 255, 255)");
        await done();
      }
    },

    async function inAnApp() {
      const { page, stage, press, at, float, row, tool, words, done } = await open("canvas-in-an-app");
      await itsOwn(page, "The canvas");
      await press(note("why"));
      await itsOwn(page, "A note that's picked");
      await page.keyboard.press("Enter");
      await stage.locator(".or-plane textarea").waitFor();
      await itsOwn(page, "A note that's typed in");
      await page.keyboard.press("Escape");
      await float.getByRole("button", { name: "Colors" }).click();
      await itsOwn(page, "Its colors");
      await page.keyboard.press("Escape");
      await press(screen("pay"));
      await page.keyboard.press("F2");
      await at(screen("pay")).locator("textarea").waitFor();
      await itsOwn(page, "A name that's typed");
      await page.keyboard.press("Escape");
      await float.getByRole("button", { name: /^Size/ }).click();
      await row("Another size");
      await page.locator(".or-sizes input").first().waitFor();
      await itsOwn(page, "A size in numbers");
      await page.keyboard.press("Escape");
      await press(screen("pay"), undefined, { clickCount: 2 });
      await words.press("Pay now");
      await itsOwn(page, "A screen that's open");
      await tool("Files");
      await page.locator(".or-text").waitFor();
      await itsOwn(page, "Its files");
      await done();
    },
  ];
  await beside(app, tests);
  console.log("A canvas's screens and notes moved, typed in and added, by two people and with a finger, passed");
}
await alone(import.meta.url, canvasTest);
