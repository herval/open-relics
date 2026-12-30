---
name: open-relics-canvas
description: Lay out screens side by side as an Open Relics package (a folder with a canvas.json and an HTML file for each screen), which any app that opens relics shows on a canvas to pan, zoom and open one at a time. Use it when someone asks for mockups, wireframes, app screens, a redesign, a user flow or a few directions to compare as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a canvas.json. Not for Figma files, a working app (open-relics-page) or shapes and sticky notes (open-relics-whiteboard).
license: MIT
---

# An Open Relics canvas

A canvas is a folder with a `canvas.json`, which says where each screen sits, and an HTML file for each screen. The host draws the canvas itself: it pans, zooms, opens one screen alone, and goes to the next with ← and →.

```
checkout/
├─ canvas.json         where each screen sits
└─ screens/
   ├─ cart.html        a whole page each
   ├─ pay.html
   └─ base.css         what they share
```

There's no `index.html` to write: hosts have a viewer of their own.

## canvas.json

| Field | Is |
| --- | --- |
| `title` | The canvas's name |
| `boards` | Each screen by its file: `{ "screens/cart.html": { "x": 0, "y": 0, "w": 390, "h": 844, "title": "Cart" } }`, in px |
| `order` | The files in the order ← and → go through them |
| `notes` | Words, boxes and pictures around the screens, by an id of yours |
| `pages` | `[{ "id": "p1", "name": "Mobile" }]`, when the screens don't belong on one canvas. A screen or a note says which with `page` |
| `launch` | What opens first: `{ "view": "canvas" }`, or `{ "view": "focused", "file": "screens/cart.html" }` |

A screen can also have `"expand": "fill"` (alone, it fills the window), `radius` for its corners in px, and `frameless`.

An older file may have lists called `artboards` and `annotations` instead of `boards` and `notes`. Hosts read both. Keep the one that's there, and write `boards` in a new canvas.

A note is `{ "x", "y", "text" }`, with `w` and `h` if it needs them, and a `kind`:

| `kind` | Is |
| --- | --- |
| Left out | A sticky note, with a `fill` such as `yellow` or `#fff1ab`: 220 px wide unless `w` says more, and at least 120 tall |
| `title1` | A title on one line, with its `size` in px |
| `section` | A dashed box behind the screens it goes round |
| `rect`, `oval` | A box, with its border in `color` |
| `image` | A picture: `src` is a file, and `alt` says what's in it |

## Placing screens

- Use the size of a real device: 390 × 844 for a phone, 820 × 1180 for a tablet, 1440 × 900 for a laptop. A canvas shows a screen at its `w` × `h`, so what's below `h` isn't seen until someone opens it. Make a longer screen as tall as what's in it.
- Leave 80 px between screens. Put one flow in one row, from left to right in the order people go through it. A second idea for a screen, or another state of it, goes right under it, 160 px below, so the two are easy to compare; a whole other direction gets a row of its own.
- Leave notes a place of their own: a title 140 px above the first screen, a sticky note to the right of the last one or under the screen it's about. One laid over a screen hides it.
- When the screens are choices, name each by what it does differently ("A: wallet first"), and say in a note what you'd pick and why.

## A screen

Each is a whole HTML document in a frame of its own, with no network. Its paths start at its own file, as on any website: `base.css` beside it, `../img/logo.svg` from the folder above.

- A link to another screen's file opens that screen, so `<a href="pay.html">` makes the flow one to click through.
- Give each state people should see (empty, an error, a menu open) a screen of its own.
- Some readers draw a screen as a still picture, without its scripts, and may leave out a link's own `class` and `style`. So what a screen shows belongs in its HTML and CSS, and a link that looks like a button takes its look from its place: `.pay a { … }` around it, or `a { … }`.
- Give `body` the screen's height as its `min-height`, so its background reaches the bottom.
- Write real words and real amounts, the same ones from screen to screen: the total in the cart is the total to pay.
- Nothing is kept here. When people should use what you make, rather than look at it, make a page.

## A small canvas

`canvas.json`:

```json
{
  "title": "Book a class in two screens",
  "boards": {
    "screens/pick.html": { "x": 0, "y": 0, "w": 390, "h": 720, "title": "Pick a class" },
    "screens/booked.html": { "x": 470, "y": 0, "w": 390, "h": 720, "title": "Booked" }
  },
  "order": ["screens/pick.html", "screens/booked.html"],
  "notes": {
    "title": { "kind": "title1", "x": 0, "y": -140, "text": "Book a class in two screens", "size": 48 },
    "why": { "x": 940, "y": 0, "w": 240, "text": "No sign-in before booking: that's where most people leave today.", "fill": "yellow" }
  },
  "launch": { "view": "canvas" }
}
```

`screens/base.css`:

```css
body { box-sizing: border-box; min-height: 720px; margin: 0; padding: 32px 24px; font: 16px/1.5 system-ui, sans-serif; color: #1c2321; background: #fff; }
h1 { margin: 0 0 24px; font-size: 30px; line-height: 1.15; }
.row { display: flex; justify-content: space-between; padding: 14px 0; border-top: 1px solid #dfe4e2; }
a { display: block; margin-top: 28px; padding: 14px; border-radius: 12px; background: #1f6f5c; color: #fff; text-align: center; text-decoration: none; }
```

`screens/pick.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pick a class</title>
<link rel="stylesheet" href="base.css">
</head>
<body>
<h1>Thursday, January 14</h1>
<div class="row"><b>Bread for beginners</b><span>$48</span></div>
<div class="row"><b>Laminated doughs</b><span>Full</span></div>
<a href="booked.html">Book Bread for beginners</a>
</body>
</html>
```

`screens/booked.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Booked</title>
<link rel="stylesheet" href="base.css">
</head>
<body>
<h1>You're in</h1>
<p>Bread for beginners, Thursday, January 14 at 6 pm. Bring an apron.</p>
<div class="row"><b>Paid</b><span>$48</span></div>
<a href="pick.html">See other classes</a>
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
