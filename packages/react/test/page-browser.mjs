// The page's editor in a browser: typing in it where it is, what's pressed, and its files.
import assert from "node:assert/strict";
import { alone, beside, editorApp, itsOwn, LINE_END, LINE_START, lines } from "./editor-app.mjs";
import { validate } from "./packages.mjs";
import { drawn, site } from "./page-files.mjs";
import { hand } from "./page-hand.mjs";
import { oddPages, randomPages } from "./page-random.mjs";

const HOME = "index.html";
const trip = (body, head = "") => `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Trip</title>${head}</head>
<body>
${body}
</body>
</html>
`;
const dot = (color) => `<svg xmlns="http://www.w3.org/2000/svg" width="90" height="60"><rect width="90" height="60" fill="${color}"/></svg>`;

export async function pageTest(browser) {
  const app = await editorApp(browser);
  async function open(name, files = site(), props, page = {}) {
    // Safari's engine says once that a frame has no scripts, as somebody asks whether it does, and Firefox that a font isn't
    // there.
    const on = await app(name, files, { draws: true, ...props }, { height: 900, allowed: /^Blocked script execution|font load failed/, ...page });
    await on.page.waitForFunction(() => app.files);
    const { page: at } = on;
    const frame = at.locator(".or-still iframe");
    const [was, all] = [files[HOME], await on.now()];
    const shown = () => at.waitForFunction(() => document.querySelector(".or-still iframe")?.contentDocument?.body?.childElementCount);
    if (props?.shown !== false) await shown();
    return {
      ...on,
      ...hand(at),
      was,
      shown,
      // Of the page that's drawn.
      see: (what, arg) => frame.evaluate((frame, [what, arg]) => new Function("doc", "arg", `return ${what}`)(frame.contentDocument, arg), [what, arg]),
      tool: (name) => at.locator(".or-bar").getByRole("button", { name }).click(),
      row: (name) => at.locator(".or-ui-pop .or-ui-row", { hasText: new RegExp(`^${name}$`) }).click(),
      rows: async () => (await at.locator(".or-ui-pop .or-ui-row").allInnerTexts()).map((text) => text.trim()),
      change: (want, what, path = HOME) => on.until((files) => assert.deepEqual(lines(site()[path], files[path]), want), what),
      whole: (what) => on.until((now) => assert.deepEqual(now, all), what),
      // Somebody else has one text be another. The app shows both once it has what was typed here (`has`): in this one, what's
      // set last is what there is.
      async theirs(was, is, has = "", path = HOME) {
        await on.until((files) => assert.ok(files[path].includes(has)), "What was typed is in the app");
        await at.evaluate(([path, was, is]) => app.set({ ...app.files, [path]: app.files[path].replace(was, is) }), [path, was, is]);
        await on.until((files) => assert.ok(is ? files[path].includes(is) : !files[path].includes(was)), "And what somebody else changed");
      },
      line: (want, what, path = HOME) => on.until((files) => assert.ok(files[path].includes(want), files[path]), what),
      hears: (text) => at.getByRole("status").getByText(text).waitFor(),
      valid: async () => validate(await on.now()),
    };
  }

  const tests = [
    async function words() {
      const { page, press, change, whole, see, undo, until, now, valid, done } = await open("page-words");
      const type = async (text, words, line = LINE_END) => {
        await press(text);
        await page.keyboard.press(line);
        await page.keyboard.type(words);
      };
      await press("getting up for", 1);
      await page.keyboard.type(", twice");
      await type("Baked at five", "Still b", LINE_START);
      await page.keyboard.press("Delete");
      // In a button, a space is one, and Enter's a line.
      await type("See the menu", " of today");
      await page.keyboard.press("Enter");
      await page.keyboard.type("& more");
      // What's typed at the end of a link that's all of its line is in it.
      await type("About us", " all");
      await type("Tuesday", " & Friday");
      await type("One line", "!");
      await type("Do you deliver?", " And when?");
      await type("12 Mill Lane", ", <Ash>");
      await page.keyboard.press("Escape");
      const typed = {
        out: [
          '        <li><a href="about.html">About us</a></li>',
          "        getting up for</h1>",
          '      <p class="lead">Baked at five, gone by&nbsp;<b>noon</b> &mdash; six days a week.</p>',
          `      <button type="button" onclick="document.title='Clicked'">See the menu</button>`,
          "      <tr><td>Tuesday<td>7 to 2",
          "    <details><summary>Do you deliver?</summary><p>On Fridays, by bike.</p></details>",
          "    <p>One line with no end tag",
          "  <footer>&copy; 2026 Marrow &amp; Rye<br>12 Mill Lane</footer>",
        ],
        in: [
          '        <li><a href="about.html">About us all</a></li>',
          "        getting up for, twice</h1>",
          '      <p class="lead">Still baked at five, gone by&nbsp;<b>noon</b> &mdash; six days a week.</p>',
          `      <button type="button" onclick="document.title='Clicked'">See the menu of today<br>&amp; more</button>`,
          "      <tr><td>Tuesday &amp; Friday<td>7 to 2",
          "    <details><summary>Do you deliver? And when?</summary><p>On Fridays, by bike.</p></details>",
          "    <p>One line with no end tag!",
          "  <footer>&copy; 2026 Marrow &amp; Rye<br>12 Mill Lane, &lt;Ash&gt;</footer>",
        ],
      };
      await change(typed, "Each line that was typed in is another, and nothing else is");
      await valid();
      const all = await now();
      // Each is one step back.
      await undo(8);
      await whole("All undone, the files are as they were");
      assert.equal(await see(`doc.querySelector("footer").textContent`), "© 2026 Marrow & Rye12 Mill Lane");
      for (let i = 0; i < 8; i++) await page.keyboard.press("ControlOrMeta+Shift+z");
      await change(typed, "And done again");
      assert.deepEqual(await now(), all);
      // In a line that nothing has been typed in, it's what was done before that's undone.
      await press("Hours");
      await page.keyboard.press("ControlOrMeta+z");
      await until((files) => assert.doesNotMatch(files[HOME], /Ash/), "Undone from another line");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await until((files) => assert.deepEqual(files, all), "And done again from there");
      await done();
    },

    async function pressed() {
      const { page, press, place, drag, see, whole, was, now, done } = await open("page-pressed");
      const typing = () => see(`doc.querySelector("[contenteditable]")?.textContent.replace(/\\s+/g, " ")`);
      // Through what's laid over it, on the word that was pressed.
      await press("getting");
      assert.equal(await typing(), "Bread worth getting up for");
      assert.match(await see(`doc.getSelection().focusNode.data.slice(doc.getSelection().focusOffset - 3)`), /^.{0,3}ting up for$/);
      // Out of it, it's as it was.
      await press("Hours");
      assert.equal(await typing(), "Hours");
      await page.keyboard.press("Escape");
      assert.equal(await typing(), undefined);
      assert.equal((await now())[HOME], was);
      // Words that were selected first stay so.
      await drag(await place("Two days", 0), await place("Two days", 1));
      assert.equal(await see("doc.getSelection().toString()"), "Two days");
      await page.keyboard.type("Three nights");
      assert.equal(await typing(), "Three nights in the making. How it's made");
      // Selected there, and let go of outside, it's typed in still.
      const at = await place("Three nights");
      await drag(at, [at[0] - 30, at[1] + 60]);
      assert.equal(await typing(), "Three nights in the making. How it's made");
      await page.keyboard.press("Escape");
      await page.keyboard.press("ControlOrMeta+z");
      await whole("Undone");
      // What a script has come in later shows, and what's over the page and closed doesn't take a press.
      const seen = await see(`[".reveal", ".menu"].map((name) => doc.defaultView.getComputedStyle(doc.querySelector(name)).opacity)`);
      assert.deepEqual(seen, ["1", "0"]);
      // By the keyboard: Enter on a link.
      await page.locator(".or-still iframe").focus();
      await see(`doc.querySelector(".go").focus()`);
      await page.keyboard.press("Enter");
      assert.equal(await typing(), "Order a loaf");
      await done();
    },

    async function tools() {
      const { page, press, change, tool, see, undo, whole, valid, done } = await open("page-tools");
      const field = () => page.getByRole("textbox", { name: "Address" });
      const tip = page.getByRole("dialog", { name: "Link" });
      // How words look: those that are selected.
      const word = async (text) => {
        await press(text);
        await press(text, 0.5, { clickCount: 2 });
      };
      await word("crust");
      await tool(/^Bold/);
      await tool(/^Italic/);
      assert.equal(await page.getByRole("button", { name: /^Bold/ }).getAttribute("aria-pressed"), "true");
      // And go somewhere: an address as it's typed, by the keyboard, and back to the words.
      await word("Soft");
      await tool("Link");
      await field().fill("no good");
      await page.keyboard.press("Enter");
      await page.getByRole("alert").waitFor();
      await field().fill("example.com/white");
      await page.keyboard.press("Enter");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" And how.");
      await change({
        out: ["      <p>Soft, with a crust that sings.</p>"],
        in: ['      <p><a href="https://example.com/white">Soft</a>, with a <b><i>crust</i></b> that sings. And how.</p>'],
      }, "Bold, italic and a link");
      await page.keyboard.press("Escape");
      assert.equal(await page.locator(".or-bar").getByRole("button", { name: /^Bold/ }).count(), 0, "Nothing's typed in");
      await valid();
      // Where one goes is beside it, and it goes somewhere else.
      await press("How it's made");
      assert.equal((await tip.innerText()).trim(), "about.html#rye");
      await tip.getByRole("button", { name: "Change the link" }).click();
      assert.equal(await field().inputValue(), "about.html#rye");
      await field().fill("about.html");
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.querySelector(".or-ui-tip")?.innerText.trim() === "about.html");
      await change({
        out: [`      <p>Two days in the making. <a href="about.html#rye">How it's made</a></p>`, "      <p>Soft, with a crust that sings.</p>"],
        in: [
          `      <p>Two days in the making. <a href="about.html">How it's made</a></p>`,
          '      <p><a href="https://example.com/white">Soft</a>, with a <b><i>crust</i></b> that sings. And how.</p>',
        ],
      }, "Another address");
      // Or nowhere, or that of a link that's a line by itself.
      await tip.getByRole("button", { name: "Change the link" }).click();
      await page.getByRole("button", { name: "Remove" }).click();
      await page.waitForFunction(() => !document.querySelector(".or-ui-tip"));
      await press("Order");
      await tip.getByRole("button", { name: "Change the link" }).click();
      await field().fill("ana@example.com");
      await page.keyboard.press("Enter");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" now");
      await page.keyboard.press("Escape");
      await change({
        out: [
          '        <li><a href="https://example.com/order">Order</a></li>',
          `      <p>Two days in the making. <a href="about.html#rye">How it's made</a></p>`,
          "      <p>Soft, with a crust that sings.</p>",
        ],
        in: [
          '        <li><a href="mailto:ana@example.com">Order now</a></li>',
          "      <p>Two days in the making. How it's made</p>",
          '      <p><a href="https://example.com/white">Soft</a>, with a <b><i>crust</i></b> that sings. And how.</p>',
        ],
      }, "No link, and one that's all of its line");
      // Pressed with the key for it, one opens: a page of these here, and another in the app.
      const follow = async (text) => {
        await page.keyboard.down("ControlOrMeta");
        await press(text);
        await page.keyboard.up("ControlOrMeta");
      };
      await follow("Order now");
      assert.deepEqual(await page.evaluate(() => app.opened), ["mailto:ana@example.com"]);
      await follow("About us");
      await page.locator(".or-bar").getByRole("button", { name: "about.html" }).waitFor();
      await page.waitForFunction(() => /garage/.test(document.querySelector(".or-still iframe").contentDocument?.body?.textContent));
      await press("Home");
      await tip.getByRole("button", { name: "Open" }).click();
      await page.waitForFunction(() => /Bread/.test(document.querySelector(".or-still iframe").contentDocument?.body?.textContent));
      await undo(6);
      await page.locator(".or-bar").getByRole("button", { name: /^Undo/, disabled: true }).waitFor();
      await whole("All undone");
      assert.equal(await see(`doc.querySelectorAll("i, b").length`), 1);
      await done();
    },

    async function parts() {
      const { page, press, change, tool, row, rows, see, undo, whole, valid, now, done } = await open("page-parts");
      const picked = () => see(`doc.querySelector("[data-or-on]")?.outerHTML.replace(/ data-or-[^"]*"[^"]*"/g, "").slice(0, 40)`);
      const more = async (name) => {
        await tool("More");
        await row(name);
      };
      // A card: what a line of it is in.
      await press("Dark rye");
      await tool("More");
      assert.deepEqual(await rows(), ["Make a copy", "Move up", "Move down", "Delete", "Select the part around"]);
      await row("Select the part around");
      assert.match(await picked(), /^<article class="card reveal"/);
      await tool("More");
      assert.deepEqual(await rows(), ["Make a copy", "Move right", "Delete", "Select the part around"]);
      await row("Make a copy");
      const card = site()[HOME].split("\n").slice(37, 42);
      await change({ out: [], in: ['    <article class="card reveal">'] }, "The copy has no name, which is the other's");
      assert.equal((await now())[HOME].split(card.slice(1).join("\n")).length, 3);
      // The copy is picked, and goes on from there.
      await more("Move right");
      const names = () => see(`[...doc.querySelectorAll("h3")].map((x) => x.textContent)`);
      assert.deepEqual(await names(), ["Dark rye", "Country white", "Dark rye"]);
      await more("Move left");
      await more("Move left");
      assert.deepEqual(await names(), ["Dark rye", "Dark rye", "Country white"]);
      assert.match(await see(`doc.querySelector("article").id`), /^$/);
      await more("Delete");
      assert.equal(await picked(), undefined);
      await whole("One that's copied, moved and taken out leaves nothing behind");
      // A row, by a word in it, and an item, by its link.
      await press("7 to 2");
      await more("Copy the row");
      await press("About us");
      await more("Move the item left");
      await more("Delete the item");
      await press("Rest");
      await page.keyboard.press("Escape");
      await change({
        out: ['        <li><a href="about.html">About us</a></li>'],
        in: [],
      }, "Without the item");
      const cells = (x) => [...x.cells].map((cell) => cell.textContent.trim()).join(" ");
      assert.deepEqual(await see(`[...doc.querySelectorAll("tr")].map(${cells})`), ["Day Open", "Tuesday 7 to 2", "Tuesday 7 to 2", "Saturday 8 to 1"]);
      await valid();
      await press("Country white");
      await page.keyboard.press("Escape");
      await undo(8);
      await whole("All undone");
      await done();
    },

    async function emptied() {
      const { page, press, change, see, undo, whole, valid, done } = await open("page-emptied");
      const clear = async (text) => {
        await press(text);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Escape");
      };
      // A line without words is none, and neither is a button without them. A cell is one still, and what has a name.
      await clear("Soft, with");
      await clear("Order a loaf");
      await clear("7 to 2");
      await clear("7 to 2").catch(() => {});
      await change({
        out: [
          '      <a class="go" href="https://example.com/order"><span>Order a loaf</span></a>',
          "      <p>Soft, with a crust that sings.</p>",
          "      <tr><td>Tuesday<td>7 to 2",
        ],
        in: ["      <tr><td>Tuesday<td>"],
      }, "What says nothing any more is gone");
      await valid();
      await undo(3);
      await whole("All undone");
      assert.equal(await see(`doc.querySelector(".go").textContent`), "Order a loaf");
      await done();
    },

    async function pictures() {
      const files = site();
      files[HOME] = files[HOME].replace(
        '<img src="img/white.svg" alt="">',
        '<picture><source srcset="img/rye.svg" media="(min-width: 900px)"><source srcset="img/white.svg"><img src="img/white.svg" alt=""></picture>',
      ).replace("<footer>", '<form><input type="email" placeholder="Your email"><input type="submit" value="Send"></form>\n  <footer>');
      const { page, press, placeOf, until, see, undo, whole, valid, now, done } = await open("page-pictures", files);
      const on = (files, want, what) => assert.deepEqual(lines(site()[HOME], files[HOME]).in.filter((line) => want.test(line)), what);
      const field = (name) => page.getByRole("textbox", { name });
      // What one shows, for who doesn't see it.
      await page.mouse.click(...(await placeOf("#rye img")));
      assert.equal(await field("Description").inputValue(), "A dark loaf");
      await field("Description").fill('A "dark" loaf & a knife');
      await page.keyboard.press("Enter");
      await until((files) => on(files, /knife/, [
        '      <img src="img/rye.svg" alt="A &quot;dark&quot; loaf &amp; a knife" srcset="img/rye.svg 1x, img/rye.svg 2x">',
      ]), "The description");
      // Another in its place. Those it had for other screens go with it.
      const another = async (selector, name) => {
        await page.mouse.click(...(await placeOf(selector)));
        const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Another picture…" }).click()]);
        await chooser.setFiles({ name, mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>') });
      };
      await another("#rye img", "New loaf.svg");
      await until((files) => {
        const [src] = /files\/[^"]+(?=" alt="A &quot;dark)/.exec(files[HOME]) ?? [];
        assert.ok(src in files, `It's in the package: ${src}`);
        on(files, /knife/, [`      <img src="${src}" alt="A &quot;dark&quot; loaf &amp; a knife">`]);
      }, "Another picture");
      await another("#white img", "white.svg");
      await until((files) => assert.match(files[HOME], /<picture><img src="files\/[^"]+" alt=""><\/picture>/), "And it's the one on each screen");
      assert.match(await see(`doc.querySelector("#white img").src`), /^(blob|data):/);
      await valid();
      // Words in a drawing, and in a form.
      await press("Rest");
      await field("Words").fill("Rest <8 h>");
      await page.keyboard.press("Enter");
      await page.mouse.click(...(await placeOf("[type=email]")));
      await field("Hint").fill("you@example.com");
      await page.keyboard.press("Enter");
      await page.mouse.click(...(await placeOf("[type=submit]")));
      await field("Words").fill("Sign up");
      await page.keyboard.press("Enter");
      await until((files) => on(files, /Rest|<form/, [
        '      <text x="150" y="35" text-anchor="middle" font-size="14">Rest &lt;8 h&gt;</text>',
        '  <form><input type="email" placeholder="you@example.com"><input type="submit" value="Sign up"></form>',
      ]), "What they say");
      assert.equal(Object.keys(await now()).filter((path) => path.startsWith("files/")).length, 2);
      // Out of one, nothing's another.
      await press("Mix");
      await field("Words").fill("Not this");
      await page.keyboard.press("Escape");
      await press("Hours");
      await page.keyboard.press("Escape");
      await undo(6);
      await whole("All undone, and what was put in the package is out of it");
      await done();
    },

    async function itsFiles() {
      const { page, press, change, tool, until, undo, whole, now, valid, done } = await open("page-files");
      const code = page.locator(".or-text");
      const file = (name) => page.locator(".or-names").getByRole("button", { name, exact: true });
      const caret = (text, after = text.length) => code.evaluate((el, [text, after]) => {
        const at = el.value.indexOf(text) + after;
        el.focus();
        el.setSelectionRange(at, at);
      }, [text, after]);
      await tool("Files");
      assert.equal(await code.inputValue(), site()[HOME]);
      assert.deepEqual(await page.locator(".or-names > span button").allInnerTexts().then((all) => all.map((name) => name.trim())), [HOME, "about.html", "css/base.css", "css/site.css", "js/site.js"]);
      await file("css/base.css").click();
      await caret("line-height: 1.08");
      await page.keyboard.type(";");
      await page.keyboard.press("Enter");
      await page.keyboard.type("color: red");
      await change({ out: ["h1 { margin: 0 0 12px; font-size: 46px; line-height: 1.08 }"], in: ["h1 { margin: 0 0 12px; font-size: 46px; line-height: 1.08;", "color: red }"] }, "What's typed is in the file", "css/base.css");
      // Tab moves lines, and a new line starts below the last one's start.
      await file("js/site.js").click();
      await caret("classList", 0);
      await page.keyboard.press("Tab");
      await page.keyboard.press(LINE_START);
      await page.keyboard.press("Shift+ArrowDown");
      await page.keyboard.press("Tab");
      await caret('"in");');
      await page.keyboard.press("Enter");
      await page.keyboard.type("more();");
      await until((files) => assert.equal(files["js/site.js"], '  for (const el of document.querySelectorAll(".reveal")) el.  classList.add("in");\n  more();\n'), "Moved in, and one below it");
      await page.keyboard.press("Shift+Tab");
      await until((files) => assert.match(files["js/site.js"], /\nmore\(\);\n$/), "And out");
      // After Escape, Tab goes on.
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      assert.equal(await code.evaluate((el) => el === document.activeElement), false);
      // Each file is as it is on the page.
      await tool("Edit");
      await page.waitForFunction(() => {
        const doc = document.querySelector(".or-still iframe").contentDocument;
        const h1 = doc?.querySelector("h1");
        return h1 && getComputedStyle(h1).color === "rgb(255, 0, 0)";
      });
      await tool("Files");
      // One more, by a name that a file may have.
      const add = async (name) => {
        await page.getByRole("button", { name: "Add a file" }).click();
        await page.getByRole("textbox", { name: "Name" }).fill(name);
        await page.keyboard.press("Enter");
      };
      for (const [name, says] of [["a:b.css", /letters, digits/], [".env.txt", /letters, digits/], ["About.html", /about\.html already/], ["css", /End the name with/], ["css/site.css/x.css", /in the way/], ["pic.png", /Only a file of text/], ["", /letters, digits/]]) {
        await add(name);
        assert.match(await page.getByRole("alert").innerText(), says, name);
        await page.keyboard.press("Escape");
      }
      await add("/menu/bread.html");
      await file("menu/bread.html").waitFor();
      assert.match(await code.inputValue(), /<h1>New page<\/h1>/);
      await valid();
      await tool("Edit");
      await press("New page");
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Bread");
      await page.keyboard.press("Escape");
      await until((files) => assert.match(files["menu/bread.html"], /<title>New page<\/title>[^]*<h1>Bread<\/h1>/), "Typed in, as any page");
      // And without one: a step back brings it again.
      await tool("Files");
      await page.getByRole("button", { name: "Delete menu/bread.html" }).click();
      await until((files) => assert.equal("menu/bread.html" in files, false), "Gone");
      await page.getByRole("status").getByText("Deleted ").waitFor();
      assert.equal(await page.getByRole("button", { name: `Delete ${HOME}` }).count(), 0, "There's no page without it");
      await tool(/^Undo/);
      await file("menu/bread.html").waitFor();
      await until((files) => assert.match(files["menu/bread.html"], /Bread/), "There again");
      for (let i = 0; i < 30 && (await page.locator(".or-bar").getByRole("button", { name: /^Undo/ }).isEnabled()); i++) await tool(/^Undo/);
      await whole("All undone");
      assert.deepEqual(Object.keys(await now()).includes("menu/bread.html"), false);
      await done();
    },

    async function drawnByScripts() {
      const { page, tool, until, valid, done } = await open("page-drawn", drawn(), { shown: false });
      const code = page.locator(".or-text");
      // Its words are only there: it opens on its files.
      assert.match(await code.inputValue(), /Three loaves left/);
      await page.locator(".or-files iframe").waitFor();
      await tool("Edit");
      await page.getByRole("button", { name: "Change them in the files" }).click();
      await code.waitFor();
      // What a host opens it by has to be right: it's kept once it is.
      await page.locator(".or-names").getByRole("button", { name: "relic.json" }).click();
      await code.fill('{ "title": "Tally", ');
      await page.getByText("Not kept yet").waitFor();
      assert.equal(await code.getAttribute("aria-invalid"), "true");
      await until((files) => assert.equal(files["relic.json"], drawn()["relic.json"]), "It's as it was");
      // An app that saves when somebody says so hears of it.
      const held = () => page.evaluate(() => app.held);
      assert.deepEqual(Object.keys(await held()), ["relic.json"]);
      assert.match((await held())["relic.json"], /\S/);
      await page.locator(".or-names").getByRole("button", { name: HOME }).click();
      await page.locator(".or-names").getByRole("button", { name: "relic.json" }).click();
      assert.equal(await code.inputValue(), '{ "title": "Tally", ', "And what was typed is there still");
      await code.fill('{ "spec": "1.0", "title": "Count" }');
      await until((files) => assert.equal(files["relic.json"], '{ "spec": "1.0", "title": "Count" }'), "Right again");
      assert.deepEqual(await held(), {});
      await valid();
      await tool("Preview");
      await page.locator(".or-shown iframe[data-drawn=page]").waitFor();
      await done();
    },

    async function together() {
      const { page, press, change, theirs, until, see, undo, now, valid, hears, done } = await open("page-together");
      // Somebody else changes other words, and more above, while these are typed in: both stay.
      await press("getting up for", 1);
      await page.keyboard.type(" by");
      await theirs("Soft, with a crust", "Airy, with a crust", "for by<");
      await theirs('  <section class="hero">', '  <p class="news">Closed on Monday</p>\n  <section class="hero">');
      await page.keyboard.type(" five");
      // And in the same line.
      await theirs("Bread worth", "Good bread worth", "for by five<");
      await page.keyboard.type("!");
      await until((files) => assert.match(files[HOME], /<h1>Good bread worth\n        getting up for by five!<\/h1>/), "Both changes to a line");
      assert.equal(await see(`doc.querySelector(".news")`), null, "Nothing else moves while somebody types");
      await page.keyboard.press("Escape");
      assert.equal(await see(`doc.querySelector(".news").textContent`), "Closed on Monday");
      await change({
        out: ["      <h1>Bread worth", "        getting up for</h1>", "      <p>Soft, with a crust that sings.</p>"],
        in: ['  <p class="news">Closed on Monday</p>', "      <h1>Good bread worth", "        getting up for by five!</h1>", "      <p>Airy, with a crust that sings.</p>"],
      }, "All of it");
      // A step back is of what was typed here.
      await undo();
      await until((files) => {
        assert.match(files[HOME], /<h1>Good bread worth\n        getting up for<\/h1>/);
        assert.match(files[HOME], /Closed on Monday[^]*Airy/);
      }, "Undone, and theirs is there");
      // The same words: theirs are kept, and that's said.
      await press("Country white");
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Milk");
      await theirs("      <h3>Milk</h3>\n", "", "<h3>Milk</h3>");
      await page.keyboard.type(" bread");
      await hears("Somebody else changed those words.");
      assert.equal(await see(`doc.querySelector("[contenteditable]")`), null);
      assert.equal(/Milk/.test((await now())[HOME]), false);
      // Without the page that's shown, there's the first.
      await page.locator(".or-bar").getByRole("button", { name: HOME }).click();
      await page.getByRole("menuitemradio", { name: "about.html" }).click();
      await press("garage");
      await page.keyboard.type("x");
      await page.evaluate(() => {
        const { "about.html": _, ...rest } = app.files;
        app.set(rest);
      });
      await page.waitForFunction(() => /Good bread/.test(document.querySelector(".or-still iframe")?.contentDocument?.body?.textContent));
      await valid();
      await done();
    },

    async function whichOne() {
      // One of some that look the same, by hand and by its place, as others put more before it.
      const card = (day, where) => `<article>\n  <h3>${day}</h3>\n  <p>${where}</p>\n  <p>a loaf</p>\n</article>\n`;
      const all = [card("Monday", "The hills"), card("Tuesday", "The lake"), card("Wednesday", "The town")].join("");
      const files = {
        [HOME]: trip(`<h1>Trip</h1>\n<section>\n${all}</section>\n<img src="a.svg" alt="The hills">\n<img src="b.svg" alt="The lake">`),
        "a.svg": dot("red"),
        "b.svg": dot("blue"),
      };
      const { page, press, placeOf, tool, row, theirs, line, until, see, now, valid, done } = await open("page-which", files);
      const cards = (want, what) =>
        until((files) => assert.equal([...files[HOME].matchAll(/<h3>(.*)<\/h3>\s*<p>.*<\/p>\s*<p>(.*)<\/p>/g)].map(([, day, says]) => `${day}: ${says}`).join(", "), want), what);
      await page.mouse.click(...(await placeOf("article:nth-child(2) p:last-child")));
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(", or");
      await theirs("<section>\n", `<section>\n${card("Sunday", "We pack")}`, ", or<");
      await page.keyboard.type(" two");
      await cards("Sunday: a loaf, Monday: a loaf, Tuesday: a loaf, or two, Wednesday: a loaf", "Typed in the same card still");
      // The part that it's in, which is picked: gone, though there's another before it since.
      await tool("More");
      await theirs("<section>\n", `<section>\n${card("Saturday", "We shop")}`);
      await row("Select the part around");
      assert.match(await see(`doc.querySelector("[data-or-on]").textContent`), /Tuesday/);
      await tool("More");
      await theirs(card("Saturday", "We shop"), "");
      await row("Delete");
      await cards("Sunday: a loaf, Monday: a loaf, Wednesday: a loaf", "Without the one that was picked");
      // One that was moved goes back, with what others changed in it since.
      await press("Monday");
      await tool("More");
      await row("Select the part around");
      await tool("More");
      await row("Move down");
      await cards("Sunday: a loaf, Wednesday: a loaf, Monday: a loaf", "Moved");
      await theirs("Monday", "Labor Day");
      await tool(/^Undo/);
      await cards("Sunday: a loaf, Labor Day: a loaf, Wednesday: a loaf", "Back where it was");
      await tool(/^Redo/);
      await cards("Sunday: a loaf, Wednesday: a loaf, Labor Day: a loaf", "And there again");
      // What the second picture shows, as somebody puts one in before it.
      await page.keyboard.press("Escape");
      await page.mouse.click(...(await placeOf('img[alt="The lake"]')));
      await page.getByRole("textbox", { name: "Description" }).fill("The lake at dawn");
      await theirs('<img src="a.svg" alt="The hills">', '<img src="b.svg" alt="The road">\n<img src="a.svg" alt="The hills">');
      await page.keyboard.press("Enter");
      await line('<img src="b.svg" alt="The road">\n<img src="a.svg" alt="The hills">\n<img src="b.svg" alt="The lake at dawn">', "The one that was pressed");
      // One that's gone by then isn't another.
      await page.mouse.click(...(await placeOf('img[alt="The road"]')));
      await page.getByRole("textbox", { name: "Description" }).fill("Not this");
      await theirs('<img src="b.svg" alt="The road">\n', "");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(100);
      assert.doesNotMatch((await now())[HOME], /Not this/);
      await valid();
      await done();
    },

    async function sameWords() {
      // Changed by somebody else before the app has what was typed: theirs are there, and that's said, whether more is typed
      // or not.
      const { page, press, line, hears, see, done } = await open("page-same-words", { [HOME]: trip("<h1>Country white</h1>\n<p>We leave at five.</p>") }, { late: 9000 });
      await press("Country");
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Milk bread");
      await page.evaluate((path) => app.set({ ...app.files, [path]: app.files[path].replace("Country white", "Rye loaf").replace("five", "six") }), HOME);
      await hears("Somebody else changed the same words just then");
      await page.keyboard.press("Escape");
      await line("<h1>Rye loaf</h1>\n<p>We leave at six.</p>", "Theirs");
      assert.equal(await see(`doc.querySelector("h1").textContent`), "Rye loaf");
      await done();
    },

    async function odder() {
      // After a list in a paragraph, which ends that one: the browser has more of them than the file has.
      const files = {
        [HOME]: trip(`<h1>Trip <SPAN style="background: url(star.svg) no-repeat; padding-left: 2vw">to the hills</SPAN></h1>
<p>Bring:
  <ul><li>Bread</li><li>Water</li></ul>
</p>
<p>
  We leave at five&nbsp;&mdash; <A HREF=menu.html CLASS='x'>all</A> of us.
</p>
<ul><li id="a" class="k">One two</li></ul>
<pre>Rye<br>Oat</pre>`),
        "star.svg": dot("gold"),
      };
      const { page, press, line, undo, whole, valid, done } = await open("page-odder", files);
      const type = async (text, at, ...words) => {
        await press(text);
        for (const key of [at].flat()) await page.keyboard.press(key);
        for (const word of words) await page.keyboard.type(word);
        await page.keyboard.press("Escape");
      };
      await type("Trip", LINE_START, "Our t");
      await type("We leave", LINE_START, "Tomorrow ");
      await type("of us", LINE_END, " Bye.");
      await type("two", [LINE_START, ...Array(3).fill("ArrowRight"), "Enter"], "and");
      await type("Oat", LINE_END, "!");
      // Words in a heading are bold already.
      await type("Trip", "ControlOrMeta+b");
      for (const [want, what] of [
        ['<h1>Our tTrip <SPAN style="background: url(star.svg) no-repeat; padding-left: 2vw">to the hills</SPAN></h1>', "In a line with a look of its own"],
        ["<p>\n  Tomorrow We leave at five&nbsp;&mdash; <A HREF=menu.html CLASS='x'>all</A> of us. Bye.\n</p>", "At both ends of one that's on lines of its own"],
        ['<ul><li id="a" class="k">One</li><li class="k">and two</li></ul>', "An item that's two has its name once"],
        ["<pre>Rye<br>Oat!</pre>", "With the line breaks it had"],
      ])
        await line(want, what);
      await valid();
      await undo(5);
      await whole("All undone");
      await done();
    },

    async function names() {
      // A form's field or a picture that's called what the browser calls something of its own, which it takes the place of.
      const fields = ["children", "parentElement", "remove", "attributes", "childNodes", "style"].map((name) => `<input name="${name}">`);
      const pictures = ["body", "querySelectorAll", "documentElement", "defaultView", "createTreeWalker", "getSelection", "adoptedStyleSheets"].map((name) => `<img name="${name}" src="a.svg" alt="">`);
      const html = trip(
        `<h1>Trip</h1>\n<form action="/book">\n<p>How many are you?</p>\n${fields.join("\n")}\n<button id="remove">Take it back</button>\n</form>\n${pictures.join("\n")}\n<p>We leave at five.</p>`,
        "<style>#remove, [name=style] { color: rgb(200, 0, 0) }</style>",
      );
      const { page, press, line, theirs, see, undo, whole, done } = await open("page-names", { [HOME]: html, "a.svg": dot("red") });
      await press("How many");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Really?");
      await press("We leave");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Sharp.");
      await press("Take it");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" now");
      await page.keyboard.press("Escape");
      await line(html.slice(html.indexOf("<form"), html.indexOf("</body>")).replace("you?", "you? Really?").replace("five.", "five. Sharp.").replace("back<", "back now<"), "Only what was typed");
      assert.deepEqual(await see(`[...doc.querySelectorAll("button,input:last-of-type")].map((el) => doc.defaultView.getComputedStyle(el).color)`), Array(2).fill("rgb(200, 0, 0)"));
      await theirs("<h1>Trip</h1>", '<h1>Trip</h1>\n<img name="createRange" src="a.svg" alt="">\n<form><input name="firstChild"></form>');
      await press("We leave");
      await page.keyboard.type("x");
      await page.keyboard.press("Escape");
      await theirs('\n<img name="createRange" src="a.svg" alt="">\n<form><input name="firstChild"></form>', "");
      await undo(4);
      await whole("All undone");
      await done();
    },

    async function stepsBack() {
      const { page, press, line, tool, undo, whole, see, done } = await open("page-steps", {
        [HOME]: trip('<h1>Trip</h1>\n<p>We leave at <a href="https://example.com/five">five</a> sharp.</p>\n<p>Another line.</p>'),
      });
      const redo = () => page.keyboard.press("ControlOrMeta+Shift+z");
      const can = (name) => page.locator(".or-bar").getByRole("button", { name }).isEnabled();
      // By the keyboard, in words that are typed in: where a link goes is a step like any other.
      const link = page.getByRole("dialog", { name: "Link" }).getByRole("button", { name: "Change the link" });
      await press("sharp");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" Be there");
      await press("five");
      await link.click();
      await page.getByRole("button", { name: "Remove" }).click();
      await line("<p>We leave at five sharp. Be there</p>", "No link");
      await undo();
      await line('at <a href="https://example.com/five">five</a> sharp. Be there</p>', "The link is there again, and what was typed is still");
      await undo();
      await line("five</a> sharp.</p>", "And that's undone");
      await whole("All undone");
      // What the browser takes back as it's typed can be done again.
      await press("Another");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" And one more.");
      await line("<p>Another line. And one more.</p>", "Typed");
      for (let i = 0; i < 20 && (await can(/^Undo/)); i++) await undo();
      await whole("Undone as it's typed in");
      assert.equal(await can(/^Redo/), true);
      await redo();
      await line("<p>Another line. And one more.</p>", "Done again");
      assert.equal(await can(/^Redo/), false);
      await tool(/^Undo/);
      await whole("And undone");
      assert.equal(await see(`doc.querySelector("p:last-of-type").textContent`), "Another line.");
      await done();
    },

    async function halfDone() {
      // What isn't right JSON yet isn't kept, and isn't lost either: not by a look at the page, nor by a step back, nor when
      // somebody else changes the file.
      const relic = '{\n  "spec": "1.0",\n  "title": "Trip",\n  "description": "Old"\n}\n';
      const { page, press, line, theirs, tool, until, whole, now, done } = await open("page-half-done", { [HOME]: trip("<h1>Trip</h1>\n<p>We leave at five.</p>"), "relic.json": relic });
      const code = page.locator(".or-text");
      const file = (name) => page.locator(".or-names").getByRole("button", { name, exact: true }).click();
      await press("We leave");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("!");
      await page.keyboard.press("Escape");
      await tool("Files");
      await file("relic.json");
      await code.evaluate((el) => {
        el.focus();
        el.setSelectionRange(el.value.indexOf('"\n}'), el.value.indexOf('"\n}'));
      });
      await page.keyboard.type('er", "lang": ');
      const half = /to the hills[^]*"Older", "lang": "\n/;
      await theirs('"Trip"', '"Trip to the hills"', "", "relic.json");
      assert.match(await code.inputValue(), half);
      await tool("Preview");
      await tool("Files");
      await file("relic.json");
      assert.match(await code.inputValue(), half);
      await line('  "description": "Older"\n}\n', "What's kept is what was right", "relic.json");
      await code.evaluate((el) => {
        el.focus();
        el.setSelectionRange(el.value.indexOf('"\n}'), el.value.indexOf('"\n}'));
      });
      await page.keyboard.type('"en');
      await line('"title": "Trip to the hills",\n  "description": "Older", "lang": "en"\n}\n', "Right, and with both", "relic.json");
      // Back from there, one step at a time, and what was done before it last.
      for (let i = 0; i < 9 && /lang/.test(await code.inputValue()); i++) await page.keyboard.press("ControlOrMeta+z");
      assert.match(await code.inputValue(), /to the hills[^]*"Old(er)?"\n/);
      assert.match((await now())[HOME], /five\.!/);
      for (let i = 0; i < 9 && (await page.locator(".or-bar").getByRole("button", { name: /^Undo/ }).isEnabled()); i++) await tool(/^Undo/);
      await until((files) => assert.equal(files["relic.json"], relic.replace('"Trip"', '"Trip to the hills"')), "Theirs is left");
      await theirs('"Trip to the hills"', '"Trip"', "", "relic.json");
      await whole("All undone");
      await done();
    },

    async function fromWindows() {
      const css = "body { margin: 0 }\r\nh1 { color: red }\r\np { color: blue }\r\n";
      const { page, tool, line, theirs, undo, whole, done } = await open("page-from-windows", { [HOME]: trip("<h1>Trip</h1>").replaceAll("\n", "\r\n"), "site.css": css });
      const code = page.locator(".or-text");
      await tool("Files");
      await page.locator(".or-names").getByRole("button", { name: "site.css" }).click();
      await code.evaluate((el) => {
        el.focus();
        el.setSelectionRange(el.value.indexOf(" }\np"), el.value.indexOf(" }\np"));
      });
      await page.keyboard.type(";");
      // Its lines end as they did, and the caret stays where it is.
      await line(css.replace("red", "red;"), "Only what was typed", "site.css");
      await theirs("blue", "green", "", "site.css");
      await page.keyboard.press("Enter");
      await page.keyboard.type("margin: 0");
      await line("h1 { color: red;\r\nmargin: 0 }\r\np { color: green }\r\n", "With theirs", "site.css");
      await undo(3);
      await theirs("green", "blue", "", "site.css");
      await whole("All undone");
      await done();
    },

    async function byArrows() {
      const { page, see, undo, line, whole, done } = await open("page-by-arrows");
      const at = () => see(`(doc.activeElement.textContent || doc.activeElement.alt).replace(/\\s+/g, " ").trim()`);
      const go = (key, times = 1) => Array(times).fill(key).reduce((last, key) => last.then(() => page.keyboard.press(key)), Promise.resolve());
      await page.locator(".or-still iframe").focus();
      // Each line and picture of the page, one after another.
      const down = [];
      for (let last; last !== (last = await at()); ) {
        await go("ArrowDown");
        down.push(await at());
      }
      const some = ["Marrow & Rye", "Menu", "Bread worth getting up for", "Order a loaf", "A dark loaf", "Dark rye", "7 to 2", "Do you deliver?", "Rest", "One line with no end tag"];
      assert.deepEqual(down.filter((text) => some.includes(text)), some);
      while ((await at()) !== "Country white") await go("ArrowUp");
      await go("Enter");
      await go(LINE_END);
      await page.keyboard.type("!");
      await go("Escape");
      await line("<h3>Country white!</h3>", "Typed in it");
      // Out of it, it goes on from there.
      await go("ArrowDown");
      assert.equal(await at(), "Soft, with a crust that sings.");
      await go("ArrowUp", 2);
      // What a picture shows, and back to it.
      await go("Enter");
      const field = page.getByRole("textbox", { name: "Description" });
      await field.waitFor();
      await go("Escape");
      await field.waitFor({ state: "detached" });
      await go("ArrowDown");
      assert.equal(await at(), "Country white!");
      await undo();
      await whole("Undone");
      await done();
    },

    async function stopped() {
      // Something that goes wrong in it leaves the app's own page as it is, with the package in it.
      const { page, press, line, done, said } = await open("page-stopped", { [HOME]: trip("<h1>Trip</h1>\n<p>We leave at five.</p>") }, {}, { allowed: /./ });
      await press("We leave");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("!");
      await page.keyboard.press("Escape");
      await line("five.!", "Typed");
      await page.evaluate((path) => {
        const { parseFromString } = DOMParser.prototype;
        DOMParser.prototype.parseFromString = () => {
          throw new Error("Broken, for the test");
        };
        window.mend = () => (DOMParser.prototype.parseFromString = parseFromString);
        app.set({ ...app.files, [path]: app.files[path].replace("Trip</h1>", "Our trip</h1>") });
      }, HOME);
      await page.getByRole("alert").getByText("Your changes are kept").waitFor();
      await page.locator(".or-editor iframe[data-drawn=page]").waitFor();
      await page.evaluate(() => mend());
      await page.getByRole("button", { name: "Open again" }).click();
      await press("We leave");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("!");
      await line("Our trip</h1>\n<p>We leave at five.!!</p>", "Typed in again");
      // Of an error, Firefox gives no more than that it is one.
      const why = browser.browserType().name() === "firefox" ? "Error" : "Broken, for the test";
      assert.ok(said.some((text) => text.includes(why)), "And whoever keeps the app can read why");
      await done();
    },

    async function quiet() {
      // Nothing that a page would do is done here, whatever way it's asked for.
      const loud = `<!doctype html>
<html lang="en" onclick="top.did='root'">
<head><meta charset="utf-8"><title>Loud</title>
<meta http-equiv="refresh" content="0;url=https://example.com/away">
<base href="https://example.com/">
<link rel="stylesheet" href="https://example.com/a.css"><link rel="preload" as="image" href="https://example.com/b.png"><link rel="icon" href="https://example.com/c.ico">
<style>@import "https://example.com/d.css"; body { background: url(https://example.com/e.png) } @font-face { font-family: F; src: url(https://example.com/f.woff2) } p { font-family: F }</style>
<script>top.did = "script"; document.title = "ran"</script><script src="https://example.com/g.js"></script>
</head>
<body onload="top.did='load'">
<p style="background: url('https://example.com/h.png')">Words <a href="javascript:top.did='link'">here</a> and <b onmouseover="top.did='over'">there</b></p>
<img src="https://example.com/i.png" srcset="https://example.com/j.png 2x" alt="One" onerror="top.did='error'">
<img src="missing.png" alt="Two" onerror="top.did='error'">
<iframe src="https://example.com/k.html" srcdoc="<script>top.did='frame'</script>"></iframe>
<object data="https://example.com/l.swf"></object><embed src="https://example.com/m.swf">
<video src="https://example.com/n.mp4" poster="https://example.com/o.png" autoplay></video><audio src="https://example.com/p.mp3" autoplay></audio>
<svg width="40" height="40"><image href="https://example.com/q.png" width="9" height="9"/><use href="https://example.com/r.svg#a"/><a href="javascript:top.did='svg'"><text y="20" onclick="top.did='text'">Draw</text></a></svg>
<form action="https://example.com/s" onsubmit="top.did='form'"><input name="t" autofocus onfocus="top.did='focus'"><button>Send</button></form>
<math><mtext>x</mtext></math><noscript><img src="https://example.com/u.png">Turn scripts on</noscript>
<details ontoggle="top.did='toggle'"><summary>More</summary>Less</details>
<a href="https://example.com/v" ping="https://example.com/w" target="_top">Away</a>
<template><script>top.did='template'</script></template>
</body>
</html>
`;
      const { page, press, until, see, undo, now, done, was } = await open("page-quiet", { [HOME]: loud }, { draws: false });
      await press("Send");
      await page.keyboard.type("!");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Escape");
      await press("there");
      await page.keyboard.type("?");
      await press("Away");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type(" now");
      await press("Draw");
      await page.keyboard.press("Escape");
      await press("More");
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      assert.equal(await page.evaluate(() => window.did), undefined);
      assert.equal(await see("doc.title"), "Loud");
      assert.match(await page.url(), /relic\.test/);
      // What it's typed in is what its file has.
      await until((files) => {
        const { out, in: made } = lines(loud, files[HOME]);
        assert.deepEqual(out.map((line) => line.slice(0, 24)), ['<p style="background: ur', '<form action="https://ex', '<a href="https://example']);
        assert.match(made[0], /^<p style="background: url\('https:\/\/example\.com\/h\.png'\)">Words <a href="javascript:top\.did='link'">here<\/a> and <b onmouseover="top\.did='over'">.*\?.*<\/b><\/p>$/);
        assert.match(made[1], /<button>.*!.*<\/button><\/form>$/);
        assert.match(made[2], /^<a href="https:\/\/example\.com\/v" ping="https:\/\/example\.com\/w" target="_top">Away now<\/a>$/);
      }, "Only the words are others");
      await undo(3);
      await until((files) => assert.equal(files[HOME], was), "All undone");
      assert.equal(Object.keys(await now()).length, 1);
      await done();
    },

    async function inAnApp() {
      const { page, press, tool, done } = await open("page-in-an-app");
      await itsOwn(page, "A page");
      await press("getting");
      await page.keyboard.press("ControlOrMeta+a");
      await tool("Link");
      await itsOwn(page, "A link");
      await page.keyboard.press("Escape");
      await tool("Files");
      await page.locator(".or-text").waitFor();
      await itsOwn(page, "Its files");
      await done();
    },

    async function asTheAppSays() {
      // It has a doc in it, and is a page all the same, as the app knows. That shows it in its own way.
      const files = { ...site(), "doc.md": "# Notes\n" };
      const one = await open("page-as-the-app-says", files, { as: "page", where: "about.html", preview: true });
      const { page, press, tool, line } = one;
      const seen = page.locator("[data-seen]");
      assert.equal(await page.locator(".or-editor").getAttribute("data-view"), "page");
      assert.equal(await page.locator(".or-ui-turn").innerText(), "about.html");
      await tool("Files");
      assert.equal(await seen.getAttribute("data-seen"), "about.html");
      await tool("Preview");
      assert.equal(await seen.innerText(), `${Object.keys(await one.now()).length} files`);
      await tool("Edit");
      await one.shown();

      // What isn't for the words that are typed in is the app's: it saves, say.
      const heard = () => page.evaluate(() => app.keys.splice(0));
      await press("We started");
      await page.keyboard.press(LINE_END);
      await page.keyboard.type("!");
      for (const key of ["s", "a", "b", "z", "Shift+z", "j"]) await page.keyboard.press(`ControlOrMeta+${key}`);
      await line("!", "Typed", "about.html");
      assert.deepEqual(await heard(), ["s", "j"]);
      // The link's, once some of them are selected.
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("ControlOrMeta+k");
      await page.getByRole("textbox", { name: "Address" }).waitFor();
      await page.keyboard.press("Escape");
      await heard();
      // And with none that are typed in, all but the editor's own.
      await page.keyboard.press("Escape");
      for (const key of ["b", "k", "s", "z"]) await page.keyboard.press(`ControlOrMeta+${key}`);
      assert.deepEqual(await heard(), ["b", "k", "s"]);
      await one.done();

      // Nothing beside it, where the app has nothing to show.
      const bare = await open("page-with-no-preview", files, { as: "page", preview: null });
      assert.deepEqual(await bare.page.getByRole("group", { name: "What to change" }).getByRole("button").allInnerTexts(), ["Edit", "Files"]);
      await bare.tool("Files");
      await bare.page.locator(".or-text").waitFor();
      assert.equal(await bare.page.locator(".or-shown").count(), 0);
      await bare.done();
    },

    async function phone() {
      for (const width of [390, 320]) {
        const { page, press, placeOf, tool, change, undo, whole, done } = await open(`page-phone-${width}`, site(), {}, { width, hasTouch: true, isMobile: true });
        const bar = page.locator(".or-bar");
        const fits = () => bar.evaluate((el) => el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth);
        assert.ok(await fits(), `The bar fits ${width}`);
        // What's pressed has its tools in the place of the rest.
        await press("Two days");
        assert.ok(await fits(), `And with a line's tools`);
        assert.equal(await bar.getByRole("button", { name: "Files" }).count(), 0);
        await page.keyboard.press(LINE_END);
        await page.keyboard.type("!");
        await bar.getByRole("button", { name: "Done" }).tap();
        assert.equal(await page.locator(".or-still iframe").evaluate((frame) => frame.contentDocument.querySelector("[contenteditable]")), null);
        await bar.getByRole("button", { name: "Files" }).waitFor();
        // In a frame, Playwright's Safari has a tap end before the press that comes of it.
        const finger = browser.browserType().name() === "webkit" ? page.mouse.click.bind(page.mouse) : page.touchscreen.tap.bind(page.touchscreen);
        await finger(...(await placeOf("#rye img")));
        const panel = await page.locator(".or-ui-pop").boundingBox();
        assert.ok(panel.x >= 0 && panel.x + panel.width <= width, "A panel fits too");
        await page.keyboard.press("Escape");
        await tool("Files");
        assert.ok(await fits(), "So do its files");
        assert.equal(await page.locator(".or-files > .or-shown").isVisible(), false);
        assert.ok(parseFloat(await page.locator(".or-text").evaluate((el) => getComputedStyle(el).fontSize)) >= 16, "A phone doesn't zoom in on it");
        await tool("Edit");
        await tool(/^Undo/);
        await whole("Undone");
        await done();
      }
      // Of many files, the name of the one that's open is in sight: in a row on a phone, and in a column on a computer.
      const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`pages/week-${i + 1}.html`, "<p>A week</p>"]));
      for (const width of [390, 1280]) {
        const { page, done } = await open(`page-many-files-${width}`, { ...site(), ...many }, { as: "files", where: "pages/week-38.html", shown: false }, { width });
        const on = page.locator(".or-names [data-on]");
        await on.waitFor();
        assert.match(await on.innerText(), /^pages\/week-38\.html/);
        const [names, one] = [await page.locator(".or-names").boundingBox(), await on.boundingBox()];
        const isIn = (from, size) => one[from] >= names[from] - 1 && one[from] + one[size] <= names[from] + names[size] + 1;
        assert.ok(isIn("x", "width") && isIn("y", "height"), `${JSON.stringify(one)} in ${JSON.stringify(names)}`);
        assert.equal(await page.evaluate(() => scrollX + scrollY), 0, "And the page around stays where it was");
        await done();
      }
    },

    async function addresses() {
      // Pictures at the app's addresses, as an app that has a package on a server gives them, under a policy of its own.
      const { page, see, done, wrong } = await open("page-addresses", site(), { at: true, draws: false }, {
        csp: "default-src 'none'; script-src http://relic.test/app.js; style-src 'unsafe-inline'; img-src http://relic.test data:",
      });
      await page.waitForFunction(() => {
        const doc = document.querySelector(".or-still iframe").contentDocument;
        return [...doc.images].length === 2 && [...doc.images].every((img) => img.naturalWidth);
      });
      assert.match(await see("doc.images[0].src"), /^http:\/\/relic\.test\/at\/img\/rye\.svg$/);
      assert.match(await see(`doc.defaultView.getComputedStyle(doc.querySelector(".hero")).backgroundImage`), /\/at\/img\/white\.svg/);
      assert.deepEqual(wrong, []);
      await done();
      // The app's server is asked for those, and for nothing else that a file names: it would be asked as whoever is there.
      const css = `.a { background: u\\72l(/api/1) } .b { background-image: image-set("/api/2" 1x) } .c { background: url(/api/3) }
.d { list-style-image: \\75 rl("/api/4") } .e { cursor: u\\72l(/api/5), auto } .f { content: u\\72l(/api/6) } .g { background: url(/**/"/api/7") }
.h { --x: "/api/8"; background: image-set(var(--x) 1x) } @font-face { font-family: F; src: u\\72l(/api/9) } .i { font-family: F } .j { background: url(/api/half`;
      const body = `<table background="/api/10"><tr background="/api/11"><td background="/api/12">Cell</td></tr></table>
${[..."abcdefghij"].map((name) => `<p class="${name}">${name}</p>`).join("")}<p style="background: u\\72l(/api/13)">k</p>
<svg width="40" height="40"><rect width="9" height="9" fill="url(/api/14#a)" mask="url(/api/15#a)"/><use href="/api/16#a"/><image href="/api/17" width="9" height="9"/></svg>
<input type="image" src="/api/18"><video src="/api/19" poster="/api/20"></video><audio src="/api/21"></audio><img src="/api/22" srcset="/api/23 2x" alt="">
<picture><source srcset="/api/24"><img alt=""></picture><link rel="preload" as="image" href="/api/25"><object data="/api/26"></object><embed src="/api/27"><iframe src="/api/28"></iframe>`;
      const files = { [HOME]: trip(body, `<style>${css}</style>`).replace("<body>", '<body background="/api/0">'), "a.svg": dot("red") };
      for (const at of [true, false]) {
        const other = await open(`page-asks-${at ? "for-its-own" : "nothing"}`, files, { at, draws: false }, { allowed: /./ });
        await other.page.waitForTimeout(500);
        assert.deepEqual(other.asked, []);
        await other.done();
      }
      // With a picture that somebody else puts in, at an address that the page had none at, it's drawn from the start as the
      // words that are typed in are done with. What was pressed for that is open to type in then.
      const more = await open("page-new-address", { ...site(), "img/new.svg": dot("red") }, { at: true, draws: false });
      await more.press("Two days");
      await more.page.keyboard.press(LINE_END);
      await more.page.keyboard.type("!");
      await more.theirs('<section class="hours">', '<section class="hours">\n<img src="img/new.svg" alt="">', "!<");
      await more.press("Soft, with a crust");
      await more.page.waitForFunction(() => document.querySelector(".or-still iframe").contentDocument?.querySelector("[contenteditable]"));
      await more.page.keyboard.type(" Still warm.");
      await more.line("Soft, with a crust that sings. Still warm.", "What was pressed is typed in");
      assert.match(await more.see(`doc.querySelector(".hours img").src`), /\/at\/img\/new\.svg$/);
      await more.done();
    },

    async function long() {
      // A file that would take some expressions minutes to look through, and with them all of the app's page.
      const runs = ["on", "url(", "@import a ", '<a title="'].map((text) => text.repeat(200_000 / text.length));
      const { page, press, line, done } = await open("page-long", { [HOME]: trip(`<h1>Trip</h1>\n${runs.map((run) => `<!-- ${run} -->`).join("\n")}`, `<style>/* ${runs.join(" ")} */</style>`) }, { draws: false });
      await press("Trip");
      await page.keyboard.type("x");
      await line("x", "Typed");
      await done();
    },

    async function anyPage() {
      const made = await randomPages(browser, 0, 5000);
      for (const kind of ["type", "cut", "break", "ends", "copy", "move", "remove"]) assert.ok(made[kind] > 200, kind);
      await oddPages(browser);
    },
  ];
  await beside(app, tests);
  console.log("A page typed in where it is, by two people and with a finger, and its files changed, passed");
}
await alone(import.meta.url, pageTest);
