import assert from "node:assert/strict";
import test from "node:test";
import { officialReaders, quiz } from "../dist/index.js";
import { editorOf } from "../dist/editor/index.js";
import { editors } from "../dist/editor/kinds.js";
import { Live } from "../dist/editor/live.js";
import { typedIn } from "../dist/editor/page/code.js";
import { address, badName, blank, nameIn } from "../dist/editor/page/edits.js";
import { Session } from "../dist/editor/session.js";
import { site } from "./page-files.mjs";

function open(files) {
  const queue = [];
  const session = new Session(editors.find(({ name }) => name === "page"), files, undefined, {
    change: (next) => (files = next),
    open() {},
    full() {},
    save() {},
    engine: () => new Promise(() => {}),
    url: () => undefined,
    there: () => true,
  });
  const port = { close() {}, onmessage: null, postMessage: (m) => queue.push(structuredClone(m)) };
  const live = new Live({ send: (n, patch) => port.onmessage({ data: structuredClone({ n, patch }) }), changed() {}, say() {} });
  live.start(new Map(structuredClone(session.open(port, { theme: "light", user: "" }).rows)));
  return {
    live,
    theirs(next) {
      session.given((files = next), undefined);
      for (let m = queue.shift(); m; m = queue.shift()) {
        if (!("patch" in m)) live.has(m.has);
        else {
          port.onmessage({ data: { heard: true } });
          live.take(m.patch, m.has);
        }
      }
    },
    now() {
      session.close();
      return files;
    },
  };
}

test("a page's files are what's changed in it, and what isn't text stays as it is", () => {
  const files = { ...site(), "rows.json": "{}\n", "pic.png": "data:image/png;base64,AA==" };
  const { live, now } = open(files);
  assert.deepEqual([...live.rows.keys()].sort(), ["about.html", "css/base.css", "css/site.css", "index.html", "js/site.js"]);
  live.edit({ "js/site.js": null, "css/new.css": { put: "p { color: red }\n" } });
  const { "js/site.js": _, ...rest } = files;
  assert.deepEqual(now(), { ...rest, "css/new.css": "p { color: red }\n" });
});

test("two people who change one page at once both keep what they did", () => {
  const { live, theirs, now } = open(site());
  const [was] = [live.rows.get("index.html")];
  live.edit({ "index.html": { put: was.replace("Baked at five", "Baked at four") } });
  theirs({ ...site(), "index.html": was.replace("On Fridays", "On Mondays") });
  assert.equal(live.rows.get("index.html"), was.replace("Baked at five", "Baked at four").replace("On Fridays", "On Mondays"));
  // What's undone is one's own.
  live.undo();
  assert.equal(now()["index.html"], was.replace("On Fridays", "On Mondays"));
});

test("a step back is of what was done, wherever others put it since", () => {
  const { live, theirs, now } = open({ "index.html": "<p>One</p>\n<p>Two</p>\n<p>Three</p>\n" });
  const text = () => live.rows.get("index.html").replace(/<\/?p>/g, "").trim().split("\n").join(" ");
  const put = (text) => ({ "index.html": { put: text, over: live.rows.get("index.html") } });
  // The first line is moved down. By words, that would be one put in and one taken out.
  const swap = (a, b) => (all) => {
    const lines = all.split("\n");
    const [i, k] = [a, b].map((line) => lines.findIndex((one) => one.includes(line)));
    if (i < 0 || k < 0) return null;
    [lines[i], lines[k]] = [lines[k], lines[i]];
    return lines.join("\n");
  };
  live.edit(put(swap("One", "Two")(live.rows.get("index.html"))), "", { by: { path: "index.html", back: swap("n", "T"), on: swap("n", "T") } });
  assert.equal(text(), "Two One Three");
  theirs({ "index.html": live.rows.get("index.html").replace("One", "On Monday") });
  live.undo();
  assert.equal(text(), "On Monday Two Three");
  live.redo();
  assert.equal(text(), "Two On Monday Three");
  // Where there's no place for it any more, there's nothing to undo.
  theirs({ "index.html": live.rows.get("index.html").replace("<p>On Monday</p>\n", "") });
  live.undo();
  assert.deepEqual([text(), live.undoes, live.redoes], ["Two Three", false, false]);
  assert.equal(now()["index.html"], "<p>Two</p>\n<p>Three</p>\n");
});

test("what a browser takes back of what was typed can be done again", () => {
  const { live } = open({ "index.html": "<p>One</p>" });
  const type = (text, made) => live.edit({ "index.html": { put: `<p>${text}</p>` } }, "words 1", made);
  const says = () => [live.rows.get("index.html").slice(3, -4), live.undoes, live.redoes];
  type("One two");
  type("One two three");
  type("One two", { undone: true });
  assert.deepEqual(says(), ["One two", true, false]);
  type("One", { undone: true });
  // All of it: it's no step any more, and the next one is all of it again.
  assert.deepEqual(says(), ["One", false, true]);
  live.redo();
  assert.deepEqual(says(), ["One two three", true, false]);
  live.undo();
  assert.deepEqual(says(), ["One", false, true]);
});

test("a file's lines end as they did, whatever is typed in it", () => {
  const css = "body { margin: 0 }\r\nh1 { color: red }\r\n";
  const field = css.replaceAll("\r\n", "\n");
  const type = (was, now) => typedIn(css, field.replace(was, now));
  assert.equal(type("red", "blue"), css.replace("red", "blue"));
  assert.equal(type(" }\nh1", "; padding: 0 }\n\nh1"), css.replace(" }\r\nh1", "; padding: 0 }\r\n\r\nh1"));
  assert.equal(type("}\nh1", "} h1"), css.replace("}\r\nh1", "} h1"));
  assert.equal(typedIn(css, field), css);
  // Those of a file that has both kinds.
  assert.equal(typedIn("a\nb\r\nc\r\n", "a\nb!\nc\n"), "a\nb!\r\nc\r\n");
  assert.equal(typedIn("a\nb\n", "a\n\nb\n"), "a\n\nb\n");
});

test("a page and a dashboard that draws itself have an editor, and what the app reads as another type isn't a page", () => {
  assert.equal(editorOf(site()), "page");
  assert.equal(editorOf({ ...site(), "dashboard.json": '{"layout": "html", "datasets": {}}' }), "dashboard");
  const quizzed = { ...site(), "quiz.json": "{}" };
  assert.deepEqual([editorOf(quizzed), editorOf(quizzed, [...officialReaders, quiz])], ["page", undefined]);
});

test("a new file has a name that a package can have", () => {
  const files = ["index.html", "css/site.css"];
  const isText = (path) => /\.(html|css|json|md|csv)$/.test(path);
  for (const path of ["about.html", "css/print.css", "notes/2026 plan.md", "a+b@c~d.json", "é.html", "data/x.csv"]) assert.equal(badName(path, files, isText), undefined, path);
  const bad = ["", " ", "about", "a//b.html", ".env.html", "a/.git/b.html", "node_modules/a.js", "a:b.html", 'a".html', "../a.html", "rows.json", "a.png", "Index.html", "index.html/a.css", "css", "1/2/3/4/5/6/7/8/9.html", `${"a".repeat(200)}.html`];
  for (const path of bad) assert.equal(typeof badName(path, files, isText), "string", path);
  // One that the app has another kind for.
  assert.equal(typeof badName("site.webmanifest", files, isText), "string");
  assert.equal(badName("site.webmanifest", files, (path) => path.endsWith("manifest")), undefined);
  assert.match(blank("about.html"), /^<!doctype html>/);
  assert.deepEqual([JSON.parse(blank("a.json")), blank("a.css")], [{}, ""]);
});

test("what's typed for a link is where it goes", () => {
  const there = (path) => ["about.html", "docs/a.html"].includes(path);
  const goes = (typed, from = "index.html") => address(typed, from, there);
  assert.equal(goes("example.com/menu"), "https://example.com/menu");
  assert.equal(goes(" https://example.com/a?b=c#d "), "https://example.com/a?b=c#d");
  assert.equal(goes("ana@example.com"), "mailto:ana@example.com");
  assert.equal(goes("#menu"), "#menu");
  assert.equal(goes("about.html"), "about.html");
  assert.equal(goes("../about.html#top", "docs/a.html"), "../about.html#top");
  for (const typed of ["", "javascript:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "nowhere", "a b.com", "//example.com"]) assert.equal(goes(typed), undefined, typed);
  assert.deepEqual([nameIn("index.html", "img/a.png"), nameIn("docs/deep/a.html", "img/a.png")], ["img/a.png", "../../img/a.png"]);
});
