import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RelicView } from "@open-relics/react";

const drawn = (markdown, files = {}, host = {}) =>
  renderToStaticMarkup(createElement(RelicView, { files: { "doc.md": markdown, ...files }, host })).match(/<article[^>]*>(.*)<\/article>/s)[1];
const math = { renderBlock: (kind, source) => (kind === "inlineMath" ? createElement("i", null, source) : undefined) };

test("a formula is one between two signs that touch it, and a price isn't", () => {
  const all = [
    ["It's $x^2$.", 'It&#x27;s <span class="or-own"><i>x^2</i></span>.'],
    ["Costs $5 and $6", "Costs $5 and $6"],
    ["From $10k to $20k", "From $10k to $20k"],
    ["Not \\$x$ here", "Not $x$ here"],
    ["$a \\$ b$", '<span class="or-own"><i>a \\$ b</i></span>'],
    ["$ x $", "$ x $"],
  ];
  for (const [source, html] of all) assert.match(drawn(source, {}, math), new RegExp(`<p>${html.replace(/[$^*.\\+?()[\]]/g, "\\$&")}</p>`), source);
});

test("a sign that's escaped is a sign, and a person's name ends before the period", () => {
  assert.match(drawn("\\@ana and @ana.\n"), /^<p>@ana and <span[^>]*>@ana<\/span>\.<\/p>/);
  assert.match(drawn("\\[[Status: Doing]]\n"), /^<p>\[\[Status: Doing\]\]<\/p>/);
  assert.match(drawn("one<br>two\n"), /^<p>one<br\/>two<\/p>/);
  assert.match(drawn("<b>not bold</b>\n"), /^<p>&lt;b&gt;not bold&lt;\/b&gt;<\/p>/);
});

test("a to-do that says nothing yet is one", () => {
  const html = drawn("- [ ]\n- [x] done\n");
  assert.equal([...html.matchAll(/<input/g)].length, 2);
  assert.doesNotMatch(html, /\[ \]/);
});

test("words take the colors that the format names, and keep them on a highlight", () => {
  for (const hue of ["gray", "red", "orange", "yellow", "green", "teal", "blue", "purple", "pink"]) {
    assert.match(drawn(`<span data-c="${hue}">x</span>\n`), /<span style="color:[^"]*(#[0-9a-f]{6})[^"]*;--or-ink:\1">x<\/span>/, hue);
    assert.match(
      drawn(`<mark data-c="${hue}">x</mark>\n`),
      /<mark style="background-color:#[0-9a-f]{6};color:var\(--or-ink, #1f302e\)" data-filled="">x<\/mark>/,
      hue,
    );
  }
});

test("a sound, a video and a file show before they're saved", () => {
  const data = (type) => `data:${type};base64,AAAA`;
  const files = { "files/a.mp3": data("audio/mpeg"), "files/b.mp4": data("video/mp4"), "files/c.pdf": data("application/pdf") };
  const html = drawn("![](files/a.mp3)\n\n![](files/b.mp4)\n\n[Terms](files/c.pdf)\n", files);
  for (const [path, type] of [["a", "audio/mpeg"], ["b", "video/mp4"], ["c", "application/pdf"]]) assert.ok(html.includes(`"${data(type)}"`), path);
  // It's no page of its own in any of them.
  assert.doesNotMatch(drawn("![](files/a.mp3)\n", { "files/a.mp3": data("text/html") }), /text\/html/);
});
