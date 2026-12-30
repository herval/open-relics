import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (name) => JSON.stringify(fileURLToPath(new URL(`../dist/editor/${name}.js`, import.meta.url)));
const script = `
import { PAGE, copied, linked, moved, removed } from ${at("page/edits")};
import { lineAt, partOf } from ${at("page/lines")};
import { pathOf, withInner } from ${at("html/source")};
Object.assign(window, { PAGE, copied, linked, moved, removed, lineAt, partOf, pathOf, withInner });
`;

// What the editor changes a file's text with, by itself in a page.
async function inPage(browser, does, arg) {
  const { outputFiles } = await build({ stdin: { contents: script, resolveDir: "." }, bundle: true, write: false, format: "iife", target: "es2022" });
  const page = await browser.newPage();
  try {
    await page.addScriptTag({ content: outputFiles[0].text });
    return await page.evaluate(does, arg);
  } finally {
    await page.close();
  }
}
/**
 * Pages as people write them, with tags left open, bare signs and no quotes: whatever is changed in one, the rest of its file
 * stays as it was, letter for letter. Return the changes that could be made, of each kind.
 */
export async function randomPages(browser, from, to) {
  const { made, wrong, refused } = await inPage(browser, changes, [from, to]);
  assert.deepEqual(wrong.slice(0, 3), []);
  assert.deepEqual(refused.slice(0, 3), []);
  return made;
}
/** Those that a browser reads as something else than they're written as: a letter typed in a line of one is all that changes. */
export async function oddPages(browser) {
  const all = ODD.map(([what, body, selector = "p", nth = 0]) => {
    const html = /^<(title|\?)/.test(body) ? body : `<!doctype html>\n<html>\n<head><title>T</title></head>\n<body>\n${body}\n</body>\n</html>\n`;
    return { what, html, selector, nth };
  });
  assert.deepEqual(await inPage(browser, typedInEach, all), []);
}
const ODD = [
  ["a script of a server's", "<p>Hello &mdash; <?php echo $name ?> there</p>"],
  ["Word's conditions", "<p class=MsoList style='text-indent:-.25in'><![if !supportLists]><span style='mso-list:Ignore'>&middot;<span>&nbsp;&nbsp;</span></span><![endif]>Text &mdash; here<o:p></o:p></p>"],
  ["CDATA", "<p>Hello &mdash; <![CDATA[ x ]]> there</p>"],
  ["an end tag of nothing", "<p>Hello &mdash; </> there</p>"],
  ["a letter that isn't one", "<p>Hello &mdash; a\0b there</p>"],
  ["a quote in an attribute without them", "<p>Hello &mdash; <b title=it's>there</b> x</p>"],
  ["one quote too many before it", '<div class="a"">One</div>\n<p>Hello &mdash; there</p>\n<p>Next "one"</p>'],
  ["an apostrophe before it", "<div data-x=it's>One</div>\n<p>Hello &mdash; there</p>\n<p>Next one</p>"],
  ["after a list in a line", "<p>Bring:\n<ul><li>Bread</li></ul></p>\n<p>Hello &mdash; there</p>\n<p>Next one</p>", "p", 2],
  ["after a box in a line", "<p><div>Bring</div></p>\n<p>Hello &mdash; there</p>", "p", 2],
  ["a line break's end tag", "<p>One</br>two</p>\n<p>Hello &mdash; there</p>"],
  ["after bold that's left open", "<p><b>One<p>two</b> three</p>\n<p>Hello <b>there</b> &mdash; x</p>", "p", 2],
  ["bold that's all of it, after that", "<p><b>One<p>two</p></b>\n<div><b>Hello &mdash; there</b></div>", "div b"],
  ["crossed tags", "<p>One &mdash; <b>two <i>three</b> four</i> five</p>"],
  ["a link in a link", "<p>One &mdash; <a href=x>two <a href=y>three</a> four</p>"],
  ["words in a table, and in no cell", "<table>Lost &mdash; words<tr><td>One</td></tr></table>", "td"],
  ["capitals and slashes", "<P ALIGN=center>One &mdash; <BR/><IMG SRC=a.png ALT=x/>two</P>"],
  ["an attribute twice", "<p>One &mdash; <b class=x class=y>two</b> three</p>"],
  ["signs without a semicolon", "<p>One &mdash two &amp three &copy 2026 &notit; AT&T &ampx</p>"],
  ["Windows' signs by number", "<p>One &#150; two &#x93;three&#x94; &#0; x</p>"],
  ["XHTML", '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml">\n<body>\n<p>One &mdash; <br /> two</p>\n</body>\n</html>'],
  ["a comment that ends at once", "<!--><p>One &mdash; two</p>"],
  ["one that ends with --!>", "<!-- a --!><p>One &mdash; two</p><!-- b -->"],
  ["an empty style in a drawing", '<svg><style/><path d=""/></svg><p>One &mdash; two</p>'],
  ["an empty title in one", '<svg><title/><path d=""/></svg><p>One &mdash; two</p>'],
  ["all of the rest as text", "<p>One &mdash; two</p><plaintext>rest <p>x"],
  ["what's there without scripts", "<noscript><p>Zero</p></noscript><p>One &mdash; two</p>", "p", 1],
  ["two bodies", "<body class=x><p>One &mdash; two</p>"],
  ["other white space", "<p>One\f&mdash;\ttwo</p>"],
  ["a script in a script", '<script><!-- document.write("<script>x</script>") --></script><p>One &mdash; two</p>'],
  ["image, for img", "<p>One &mdash; <image src=a.png> two</p>"],
  ["choices left open", "<p>One &mdash; <select><option>a<option>b</select> two</p>"],
  ["after a template", "<template><p>x</p></template><p>One &mdash; two</p>"],
  ["after a form in a form", "<form><p>x</p><form><p>One &mdash; two</p></form></form><p>After &mdash; it</p>", "p", 2],
  ["no body", "<title>T</title><h1>One &mdash; two</h1>", "h1"],
  ["all three line ends", "<p>One &mdash;\rtwo\r\nthree\nfour</p>"],
  ["Windows' in text that keeps them", "<pre>\r\nOne &mdash;\r\n  two\r\n</pre>", "pre"],
  ["a field's first line", "<p>One &mdash; <textarea>\n\na</textarea> two</p>"],
  ["a sign that starts a tag", "<p>One &mdash; a <b two</p>\n<p>x > y</p>"],
  ["a tag on three lines", "<p>One &mdash; <a\n href=\"x\"\n title='a \"b\"'>two</a> x</p>"],
];
function typedInEach(all) {
  /* global PAGE, withInner */
  return all.flatMap(({ what, html, selector, nth }) => {
    const root = PAGE.read(html);
    const el = root.querySelectorAll(selector)[nth];
    const box = el.cloneNode(true);
    const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) if (/\S/.test(texts.currentNode.data)) break;
    const { currentNode: text } = texts;
    text.insertData(Math.min(text.data.length, text.data.search(/\S/) + 2), "X");
    const now = withInner(html, root, el, box.innerHTML, PAGE, el.localName !== "pre");
    const i = now?.indexOf("X");
    return now && now.slice(0, i) + now.slice(i + 1) === html ? [] : [{ what, now }];
  });
}

function changes([first, last]) {
  /* global PAGE, copied, linked, moved, removed, lineAt, partOf, pathOf, withInner */
  function pageOf(seed) {
    let a = seed;
    const r = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const n = (k) => Math.floor(r() * k);
    const of = (list) => list[n(list.length)];
    const some = (k, make, by = "") => Array.from({ length: 1 + n(k) }, make).join(by);
    const nl = of(["\n", "\n", "\r\n"]);
    const word = () => of(["rye", "loaf", "7", "&amp;", "caf&eacute;", "&rsquo;s", "&nbsp;", "a &lt; b", "&copy2026", "Q&A", "R & D", "naïve", "🍞", "&#8212;"]);
    const words = (k) => some(k, word, of([" ", " ", "  ", `${nl}    `]));
    const says = () => of(["", "", ' class="a"', " class=a", " CLASS='a b'", ' data-x="a>b"', " hidden2", ' onclick="go(1)"', ` ID=i${n(99)}`]);
    const inline = (d) => {
      const kind = d ? n(12) : 0;
      if (kind < 5) return words(5);
      const x = inline(d - 1);
      if (kind < 7) return `<b${says()}>${x}</b>`;
      if (kind === 7) return `<I>${x}</I>`;
      if (kind === 8) return `<a href=${of(['"about.html"', "'#x'", "about.html"])}${says()}>${words(4)}</a>`;
      if (kind === 9) return `${x}${of(["<br>", "<br/>", "<BR >"])}${words(3)}`;
      if (kind === 10) return `${x}<!-- b > c -->${words(2)}`;
      return `<code>${words(2)}</code> ${x} <img src="a.png" alt='x'>`;
    };
    const line = () => some(3, () => inline(2), " ");
    const end = (tag) => (r() < 0.3 ? "" : `</${tag}>`);
    const block = (d) => {
      const [kind, pad, deeper] = [d ? n(13) : 0, nl + "  ".repeat(4 - d), nl + "  ".repeat(5 - d)];
      if (kind < 4) return `${pad}<p${says()}>${line()}${end("p")}`;
      if (kind === 4) return `${pad}<h2${says()}>${line()}</h2>`;
      if (kind < 7) return `${pad}<DIV${says()}>${some(3, () => block(d - 1))}${pad}</div>`;
      if (kind < 9) return `${pad}<ul>${some(4, () => `${deeper}<li${says()}>${line()}${end("li")}`)}${pad}</ul>`;
      const cell = () => `<td${says()}>${line()}${end("td")}`;
      if (kind < 11) return `${pad}<table>${some(3, () => `${deeper}<tr>${cell()}${cell()}${end("tr")}`)}${pad}</table>`;
      if (kind === 11) return `${pad}<pre>${of(["", nl, nl + nl])}${words(3)}${nl}  ${words(3)}</pre>`;
      return `${pad}<details><summary>${line()}</summary>${block(d - 1)} ${words(2)}</details>`;
    };
    const html = `<!doctype html>${nl}<title>A &amp; B</title><style>p > b { color: red }</style>${nl}<body${says()}>${some(4, () => block(3))}${nl}<script>a < b && "</p>"</script>${of(["", `${nl}</body>${nl}</html>${nl}`])}`;
    return { html, n, of };
  }
  const [made, wrong, refused] = [{}, [], []];
  for (let seed = first; seed < last; seed++) {
    const { html, n, of } = pageOf(seed);
    const root = PAGE.read(html);
    const body = root.querySelector("body");
    const at = of([...body.querySelectorAll("*")].filter((el) => /\S/.test(el.textContent) && el.localName !== "script"));
    if (!at) continue;
    const kind = of(["type", "type", "cut", "break", "ends", "copy", "move", "remove", "link"]);
    let now;
    let gone = 0; // how much of the text may be: signs and tags are longer there
    if (/type|cut|break|ends/.test(kind)) {
      const line = lineAt(at, body);
      if (!line) continue;
      const box = line.cloneNode(true);
      const texts = [];
      const all = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
      while (all.nextNode()) if (/\S/.test(all.currentNode.data)) texts.push(all.currentNode);
      const text = of(texts);
      const [i, k] = [n(text.length + 1), 1 + n(5)];
      if (/[\udc00-\udfff]/.test((text.data[i] ?? "") + (text.data[i + k] ?? ""))) continue;
      if (kind === "ends") {
        // Words before all of it, and after: what's between them is as it was.
        const [one, other] = [texts[0], texts.at(-1)];
        other.insertData(other.data.trimEnd().length, " IN9");
        one.insertData(one.data.search(/\S/), "IN8 ");
      } else if (kind === "type") text.insertData(i, of(["x", "new words", "<", "&", "é"]));
      else if (kind === "break") text.splitText(i).before(document.createElement("br"));
      else text.deleteData(i, ((gone = 9 * k + 8), k));
      now = withInner(html, root, line, box.innerHTML, PAGE, line.localName !== "pre");
    } else {
      const part = kind === "link" ? at.closest("a") : partOf(at);
      const next = part?.nextElementSibling;
      if (!part || part.localName === "tbody" || (kind === "move" && (!next || next.localName === "script"))) continue;
      const place = { at: pathOf(part, root), is: part.localName, of: html };
      if (kind === "link") [now, gone] = [linked(place, "new.html"), 12];
      else if (kind === "copy") now = copied(place);
      else [now, gone] = [kind === "move" ? moved(place, 1) : removed(place), Infinity];
    }
    if (now === null) {
      refused.push({ seed, kind, at: at.outerHTML, html });
      continue;
    }
    made[kind] = (made[kind] ?? 0) + 1;
    if (kind === "ends") {
      if (now.replace("IN8 ", "").replace(" IN9", "") !== html) wrong.push({ seed, kind, html, now });
      continue;
    }
    let [from, end] = [0, 0];
    while (from < html.length && html[from] === now[from]) from++;
    while (end < Math.min(html.length, now.length) - from && html.at(-1 - end) === now.at(-1 - end)) end++;
    const [was, is] = [html.slice(from, html.length - end), now.slice(from, now.length - end)];
    // A line that ends at a space goes on without it.
    if (kind === "break" && !/\S/.test(was)) continue;
    // What's gone may have been what ended the line before it, which has an end tag then.
    if (was.length > gone || (kind === "remove" && is && is !== "</p")) wrong.push({ seed, kind, was, is });
  }
  return { made, wrong, refused };
}
