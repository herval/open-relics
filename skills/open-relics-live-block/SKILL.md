---
name: open-relics-live-block
description: Make or change a live block, the small interactive figure inside an Open Relics doc (a files/<name>.html that doc.md shows) or on a grid dashboard (a panel of type html), such as a chart with a slider, a calculator, a quiz question or a map. Covers its sandbox, the state it keeps for its readers and the ask button. Use it when a doc or a dashboard that is a relic needs something people can move, set or try, or when a file in a doc.md folder uses relic.state or relic.setState. Not for a whole page or app (open-relics-page) or for ordinary web components.
license: MIT
---

# An Open Relics live block

A live block is one small HTML page that runs inside something else: a figure in a doc, or a panel on a dashboard. Readers move it, and what they set is kept with the doc.

It isn't a package of its own. It goes in one of two places:

- **In a doc**: a file `files/<name>.html`, on a line of its own in `doc.md` as `![What it shows, in words](files/<name>.html)`. The words are what someone reads where the block can't run.
- **On a grid dashboard**: a panel of type `html`, with `"data": { "html": "…", "css": "…", "js": "…", "data": {}, "height": 320 }`. Each of the three is up to 200 KB. `height` is the px it starts with, from 40 to 1,600.

A page has no live blocks: it already is one.

## What it can't reach

It has no network at all, **not even the files beside it**. Everything goes into the one HTML file: styles, script, data, and pictures as `data:` addresses or inline SVG. A library has to be pasted in, so draw simple charts yourself with SVG or a canvas.

It can't read the doc around it either. A number that's in the text and in the block has to be changed in both, so say so to whoever asked for it.

## The relic object

The host puts `relic` in the block. Unlike a page's bridge, it's there at once:

| Member | Is |
| --- | --- |
| `relic.state` | What was set before, or `null`: one JSON value, 16 KB at most |
| `relic.setState(value)` | Keeps a new one. It doesn't draw it, so draw after it |
| `relic.onState(fn)` | Calls `fn` when someone else's change comes in |
| `relic.data`, `relic.on(fn)` | The panel's `data`, and each newer one |
| `relic.filters`, `relic.filter(id, value)` | On a dashboard: the filters as they are, and a way to set one |
| `relic.ask(text)` | Puts a message to an agent in front of the person, who sends it or doesn't. Tie it to a button, and write the message as they would |
| `relic.open(url)` | Opens a web page, only right after a click |

What an editor of the doc sets is what everyone sees. What a reader sets stays with that reader. So keep the choices in the state (`{ "seats": 12 }`), and work out everything else from them.

Opened by itself in a browser, it has no `relic`: start with `const relic = window.relic || { state: null, setState() {}, onState() {} }`.

## Making it fit

- The frame is as tall as what's in it and as wide as the doc: a phone's 320 px, or 700 px and more. So use no `100vh` and no fixed widths, and let nothing jump in height while someone uses it.
- Leave the background clear and add no title, border or shadow around it all: it's a figure in someone's text.
- The host sets `data-theme` to `light` or `dark` on `<html>`. Draw for both.
- Use real controls with labels (`<input type="range">`, `<button type="button">`), so that it works by keyboard and on a phone. A form's `submit` event never fires in the sandbox, so listen for `input` and `click`.
- Show the most useful view before anyone touches it. Show a number where it's set, and round what's worked out.

## A small block, in its doc

`doc.md`:

```markdown
# What the workshop costs

Bread for beginners pays for itself at five people. Move the slider to see what's left after flour and rent.

![What's left for each number of people, from 1 to 12](files/seats.html)
```

`files/seats.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>What's left</title>
<style>
  :root { color-scheme: light dark; --ink: light-dark(#1c2321, #e6ece9); --quiet: light-dark(#5c6b65, #9db0a8); --bar: light-dark(#1f6f5c, #4fb39a); --loss: light-dark(#b3412a, #f08a70); }
  :root[data-theme="light"] { color-scheme: light; }
  :root[data-theme="dark"] { color-scheme: dark; }
  body { margin: 0; padding: 4px; font: 16px/1.5 system-ui, sans-serif; color: var(--ink); }
  label { display: flex; justify-content: space-between; }
  input { width: 100%; margin: 0; accent-color: var(--bar); }
  .track { height: 28px; margin-top: 12px; border-radius: 6px; background: color-mix(in srgb, var(--ink) 10%, transparent); }
  .fill { height: 100%; border-radius: 6px; background: var(--bar); }
  .loss .fill { background: var(--loss); }
  p { margin: 8px 0 0; color: var(--quiet); font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
<label for="seats"><span>People</span><b id="count"></b></label>
<input id="seats" type="range" min="1" max="12">
<div class="track"><div class="fill" id="fill"></div></div>
<p id="line" aria-live="polite"></p>
<script>
  const relic = window.relic || { state: null, setState() {}, onState() {} };
  const PRICE = 48, FLOUR = 6, RENT = 200, most = 12 * (PRICE - FLOUR) - RENT;
  const $ = (id) => document.getElementById(id);
  let seats = relic.state?.seats ?? 8;
  function draw() {
    const left = seats * (PRICE - FLOUR) - RENT;
    $("seats").value = seats;
    $("count").textContent = seats;
    $("fill").style.width = (100 * Math.abs(left)) / most + "%";
    $("fill").parentElement.classList.toggle("loss", left < 0);
    $("line").textContent = left < 0 ? `${-left} dollars short` : `${left} dollars left`;
  }
  $("seats").addEventListener("input", (e) => {
    seats = Number(e.target.value);
    relic.setState({ seats });
    draw();
  });
  relic.onState((state) => { seats = state?.seats ?? 8; draw(); });
  draw();
</script>
</body>
</html>
```

<!-- every package -->

## Every package

- It's a folder with its files at the top. To hand it over as one file, zip what's in the folder and name it `.relic`: `cd q3-plan && zip -qr ../q3-plan.relic . -x '.*' '*/.*'`. To change a `.relic`, unzip it into a new, empty folder first.
- Paths are relative, with `/` between parts: 8 parts and 200 characters at most, of letters, digits, spaces and `_ - . ~ @ +`, and no part starts with a dot. Text files are UTF-8. A package has up to 512 files and 48 MB.
- Nothing loads from the web when it's shown. Put every picture, font, script and data file it uses among its files.
- `relic.json` is optional and says what the package is: `{ "spec": "1.0", "title": "Q3 plan", "description": "One sentence, for lists and search.", "icon": "🚀", "lang": "en" }`. Its title is the name in lists: the same as the one inside.
- The first of these files at the top names the type: `canvas.json`, `deck.json`, `sheet.json`, `board.json`, `dashboard.json`, `doc.md`, then the drafts' `quiz.json`, `motion.json`, `design-system.json` and `model.json`. With none of them it's a page, by its `index.html`. So give a package one of them, and don't use those names for anything else.
- When you change a package, keep the files, fields and rows you don't know, and leave what you weren't asked to change as it is, byte for byte. Keep ids too: comments, links and people's answers point at them. `comments.json`, if there is one, is people's comments: answer in a comment's `replies`, and don't remove any.

The small example above shows how the files fit together. Take that from it, and choose words, colors and type for the subject you were given: two packages on two subjects shouldn't look alike.

## Check it

```sh
npx --yes github:herval/open-relics path/to/package
```

It prints `✓`, or a line for each thing that's wrong. Fix them and run it again until it prints `✓`. `kept, unknown` names what the spec doesn't know: a host keeps that and doesn't draw it, so in something you just wrote it's most likely a typo. It needs Node.js 18 or later, git and GitHub. Where you can't run it, hold each file against its schema in `references/` and against the rules above, and say that the package wasn't checked.

`✓` means that the files hold together. It can't see a label that's cut off, two boxes on top of each other or a button that does nothing, so look at the result as well, on a wide screen and a narrow one: in an app that opens relics, or, when there's an `index.html`, in a browser from a local web server (`python3 -m http.server` in its folder, or `npx --yes serve path/to/package`), since a page opened from disk can't read its own files. If you couldn't look, say so.

<!-- /every package -->
