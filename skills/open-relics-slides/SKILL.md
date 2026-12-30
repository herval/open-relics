---
name: open-relics-slides
description: Write or change slides as an Open Relics package (a folder with a deck.json and an HTML file for each slide), which any app that opens relics draws, presents and edits. Covers the 1920 × 1080 canvas, shared styles, fonts, charts as inline SVG, steps, transitions and speaker notes. Use it when someone asks for slides, a deck, a talk or a pitch as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a deck.json. Not for PowerPoint, Keynote or Google Slides files.
license: MIT
---

# Open Relics slides

A deck is a folder with a `deck.json` and one HTML file for each slide. A slide is a single `<section>` on a canvas of a fixed size. The host draws the slides, shows them full screen with the speaker notes, and lets people change the words in place.

```
spring-menu/
├─ deck.json             title, order, size, fonts
├─ deck.css              what the slides share
├─ slides/cover.html     holds <section id="cover">
├─ slides/numbers.html
└─ files/                pictures and fonts
```

There's no `index.html` to write: hosts have a viewer of their own.

## deck.json

| Field | Is |
| --- | --- |
| `title` | The deck's name |
| `order` | The slides' ids, in order: `["cover", "numbers"]`. An id is letters, digits, `_` and `-`, and is the name of its file |
| `size` | `"16:9"` is 1920 × 1080 px and `"4:3"` is 1440 × 1080. Left out, 16:9 |
| `format` | `1`. It says that the looks are in `deck.css` and the steps are `fragment`s, as here |
| `faces` | Fonts, by a name of yours: `{ "body": { "family": "Inter", "files": [{ "src": "files/inter.woff2", "weight": "100 900" }] } }`. Or a Google Fonts address in place of `files`, which the host fetches when it saves the deck: `"href": "https://fonts.googleapis.com/css2?family=Inter:wght@400;700"` |

## A slide

`slides/<id>.html` holds exactly one `<section id="<id>">` and nothing round it: no `<html>`, no `<body>`, no script.

- **Size.** Lay it out in px on 1920 × 1080. The host scales the whole slide, so there's nothing to make responsive, and what goes past the edge is cut. Keep 100 px free at the edges and no text under 28 px. That leaves 880 px of height: a heading of one line and eight lines at 36 px, or a heading, a chart 400 px tall and three lines.
- **Looks.** Rules for all the slides go in `deck.css`, one-off ones in a `style` attribute. Give the section its own padding, font, color and background, and headings and lists their sizes, because each host starts from its own. Some readers drop what begins with an `@`, so use no `@import`, `@media`, `@keyframes` or `@font-face`: fonts go in `faces`.
- **Paths** start at the deck's top, in a slide and in `deck.css`: `files/shop.webp`.
- **Notes** go in the section's `<aside>`: what to say, which the slide itself doesn't.
- **Steps.** Elements with `class="fragment"` show one click at a time, in their order in the file. To show two at once, give every step of the slide a `data-fragment-index`, and those two the same one.
- **How it comes in.** `data-transition="fade"` on the section, or `push`. `magic` moves whatever has the same `id` on both slides to its new place.
- **Left out** when a slide is drawn: `iframe`, `form`, `select`, `textarea`, `audio`, `video` and `template`.

## In a brand's design system

When whoever asks has a design system, an Open Relics package with a `design-system.json`, the deck carries a copy of what it uses and names it in `relic.json`:

```json
{
  "spec": "1.0",
  "title": "A later boat home",
  "design": { "files": "ds/harbor", "title": "Harbor", "version": "3", "at": "2026-12-21T12:00:00Z" }
}
```

- `ds/harbor/` has the system's `tokens.css`, the fonts it names, its `README.md`, which you read first, and the logos you use. Nothing in it changes: a newer version replaces the whole folder.
- The host puts that `tokens.css` under `deck.css` because `relic.json` names it. Don't import or copy it.
- In `deck.css` and on the slides use its names, never the values: `var(--color-ink)`, `class="type-title"`.
- Its type is sized for a screen at arm's length. Give each style its size for a slide in `deck.css`, and keep the font and the weight: `section .type-title { font-size: 128px }`.
- A slide is in the system's first theme. `data-theme="dark"` on its `<section>` picks another, and on a part of the slide, for that part.

## Charts and drawings

Draw them as inline `<svg>` with a `viewBox`, from `g`, `path`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `text` and `tspan`. Readers know no `defs`, gradients, markers or `use`, so an arrowhead is a small `polygon`. Put `stroke-width`, `stroke-linecap`, `font-size` and `text-anchor` in a `style` attribute, where every reader keeps them. `<x-shape>`, `<x-icon>` and `<x-connector>`, which a deck you change may have, look different from host to host: leave them, and don't add any.

Work out a chart's shapes from its numbers, with one scale for all of them (here 2 px a cup), and write the numbers beside the shapes. What goes past the `viewBox` is cut, so leave room for the longest label: about 20 px a letter at 36 px.

## What makes a deck work

One idea a slide, with a heading that says it: "Tea now outsells coffee", not "Sales". Few words on the slide and the rest in the notes. The same places for headings and the same few sizes and colors from slide to slide, which is what `deck.css` is for. Look at every slide once it's drawn if you can: most mistakes are text that runs over its box or off the edge.

Nothing hides a slide, so slides kept for questions go after the last one, each with a small "Backup" over its heading.

## Changing a deck

Change the slide's own HTML where the change is, and leave the rest of the file as it's written. A new slide needs its file and its id in `order`. When you take one out, take both out. Keep `deck.css`, or `"format": 1`: without either, a deck is read by the rules of an older kind.

## A small deck

`deck.json`:

```json
{
  "title": "Spring menu",
  "order": ["cover", "numbers"],
  "size": "16:9",
  "format": 1
}
```

`deck.css`:

```css
section { box-sizing: border-box; width: 1920px; height: 1080px; padding: 110px 140px; font: 400 36px/1.45 system-ui, sans-serif; color: #1d2a26; background: #fbf8f1; }
section h1 { margin: 0 0 32px; font-size: 128px; line-height: 1.02; letter-spacing: -0.02em; }
section h2 { margin: 0 0 56px; font-size: 72px; line-height: 1.1; letter-spacing: -0.01em; }
section p { margin: 0 0 24px; max-width: 1200px; }
section li { margin: 0 0 20px; }
.quiet { color: #5c6b65; }
```

`slides/cover.html`:

```html
<section id="cover" style="padding-top:380px">
  <h1>Spring menu</h1>
  <p class="quiet">What to keep, what to drop, and one thing to try</p>
  <aside>Two minutes. The decision we need today is on the next slide.</aside>
</section>
```

`slides/numbers.html`:

```html
<section id="numbers" data-transition="fade">
  <h2>Tea now outsells coffee</h2>
  <svg viewBox="0 0 1600 260" width="1600" height="260" role="img" aria-label="Cups a week: tea 460, coffee 380">
    <text x="0" y="82" fill="#1d2a26" style="font-size:36px">Tea</text>
    <rect x="180" y="30" width="920" height="76" rx="6" fill="#1f6f5c"></rect>
    <text x="1124" y="82" fill="#1d2a26" style="font-size:36px;font-weight:700">460 cups a week</text>
    <text x="0" y="222" fill="#1d2a26" style="font-size:36px">Coffee</text>
    <rect x="180" y="170" width="760" height="76" rx="6" fill="#b9b19e"></rect>
    <text x="964" y="222" fill="#1d2a26" style="font-size:36px;font-weight:700">380 cups a week</text>
  </svg>
  <ul>
    <li class="fragment">Keep both green teas.</li>
    <li class="fragment">Drop the flat white, 12 cups a week.</li>
  </ul>
  <aside>Counts are from March. Ask who'd miss the flat white before the second step.</aside>
</section>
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
