---
name: open-relics-whiteboard
description: Draw or change a whiteboard as an Open Relics package (a folder with a board.json and a rows.json of shapes, arrows, sections, notes, tables and pictures), which any app that opens relics shows on an endless page that people and agents edit together. Use it when someone asks for a diagram, flowchart, architecture sketch, mind map, process or brainstorm on a whiteboard, as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a board.json. Not for Miro, FigJam, Excalidraw or draw.io files, or for a diagram inside a doc (open-relics-doc draws Mermaid).
license: MIT
---

# An Open Relics whiteboard

A board is a folder with a `board.json`, which has its name and what lies on top of what, and a `rows.json` with everything on it, an element a row.

```
import-flow/
├─ board.json          title, and the order from back to front
├─ rows.json           elements/<id>, and board/pages
└─ _blob/shop.webp     its pictures
```

`board.json` is `{ "v": 1, "title": "Import flow", "order": ["sec", "start", "a1"] }`. `v` has to be there. Put sections first in `order`, so that they lie behind what's in them. Elements it doesn't name are drawn first, at the back.

In `rows.json` each element is at `elements/<id>`. An id is up to 40 letters, digits and `_ - . ~ : @ +`; name it for what it is, since arrows point at it.

## Elements

`x` and `y` are the top left corner, in px, and may be negative. `w` and `h` are from 8 to 8,000.

| `type` | Fields | Is |
| --- | --- | --- |
| `shape` | `x y w h kind color text size textAlign ink stroke hollow` | A box with words. `kind`: `rounded` (left out), `rect`, `ellipse`, `diamond`, `pill`, `hexagon`, `parallelogram`, `database`, `queue`, `document`, `cloud`, `person` |
| `arrow` | `from to label heads dash color weight fromSide toSide bends` | Joins two elements by id and follows them. An end may be a place instead: `[120, 80]` |
| `container` | `x y w h color text` | A section: its name, and what's in it moves along |
| `text` | `x y text size color wrap textAlign` | Words with no box. `wrap` is the width at which lines break |
| `table` | `x y cols rows head fills` | `cols` is `{ "name": { "w": 160, "at": 1 } }`, `rows` is `{ "r1": { "at": 1, "name": "Ana" } }` |
| `image` | `x y w h src alt` | `src` is `/_blob/shop` for the file `_blob/shop.webp` |
| `note` | `x y w h color text author` | A sticky note. These are people's: leave them as they are, and add a shape for what you have to say |
| `stroke` | `x y points color width` | A pen line. `points` is one flat list, each pair from its own `x` and `y`: `[0, 0, 40, 12]` |

- A fill (`color` of a box, and `fills`): `white`, `yellow`, `peach`, `pink`, `green`, `blue`, `purple` or `#rrggbb`. They're pale, so dark words read on all of them. Left out, a shape is green and a section white.
- An ink (`ink`, `stroke`, and the `color` of a text or an arrow): `ink`, `terracotta`, `blue`, `green`, `purple` or `#rrggbb`.
- A `size`: `small` 14 px, `body` 16, `large` 28, `title` 48, `huge` 96, or a number of px.
- Words are Markdown: `**bold**`, `*italic*`, `` `code` ``, links and lists. For a line break, put two spaces before the `\n`.
- `heads` is the start and the end of an arrow, each `none`, `arrow` or `circle`. Left out, `["none", "arrow"]`.
- Hosts find an arrow's route in their own way, so place boxes for straight ones: the same middle, side by side or one above the other. Where an arrow has to turn, say how: `"fromSide": "right", "toSide": "bottom", "bends": ["h", 820]` leaves to the right (`h`, or `v` for up or down), turns at x = 820, and comes in from below.
- Any element may have a `page`, `groups` (group ids, the innermost first), `turn` in degrees, and `locked`.

## Laying it out

Nothing makes room for itself: what you place on top of something else hides it. So plan the places before you write them.

- Pick one direction, left to right or top to bottom, and put the boxes on a grid. A letter is about 0.55 of its size wide and a line 1.5 of it tall: 9 and 24 px at `body`, 26 and 72 at `title`. Add 40 px for a box's sides, so 200 × 100 fits three short lines, and a diamond only one or two.
- Leave 100 px between boxes that an arrow joins, 160 px if it has a label, and 60 px between others.
- A section goes 40 px beyond what's in it, 80 px at the top for its name. Leave 100 px between two sections.
- To compare two versions, such as today and the plan, give each a section, side by side, with the same step at the same height in both.
- Let color say one thing, such as who does the step, and say which is which in a small `text`.
- Write a title at `title` size above the board, and what the board shows in a line under it.
- 40 elements are easy to read and 150 aren't. Past that use pages: the row `board/pages` is `{ "pages": { "p2": { "name": "Refunds", "at": 1 } } }`, and an element on it says `"page": "p2"`. The first page, `p1`, is always there.

## In a brand's design system

When whoever asks has a design system, an Open Relics package with a `design-system.json`, the board carries a copy of what it uses and names it in `relic.json`:

```json
{
  "spec": "1.0",
  "title": "How a ticket is sold",
  "design": { "files": "ds/harbor", "title": "Harbor", "version": "4", "at": "2026-12-30T12:00:00Z" }
}
```

- `ds/harbor/` has the system's `tokens.css`, the fonts it names and its `README.md`, which you read first. Nothing in it changes: a newer version replaces the whole folder.
- The host draws the board in the system's colors and font by itself, so there's nothing to link. It's in the system's first theme on every screen. `"theme": "dark"` beside `files` picks another.
- A shape, a section, a table, an arrow and words with no color of their own are in the system's. Give one only where the color says something, as the `#rrggbb` that `tokens.css` says.
- All this goes by the system's tokens called `relic`. A system that has none changes nothing in a board. Say so to whoever asked: the people who keep the system can add them.

## Changing a board

Change only the fields you mean to: people may be moving the same elements. Leave one that has `"locked": true` until a person unlocks it. Keep elements of a type you don't know, and rows that aren't elements, such as `comments/…`. When you take an element out, take out the arrows that end at it, and its id in `order`.

A board has up to 3,000 elements and 3.5 MB of rows, and 400 pictures.

## A small board

`board.json`:

```json
{
  "v": 1,
  "title": "Import flow",
  "order": ["sec", "title", "upload", "check", "save", "ask", "learn", "a1", "a2", "a3", "a4", "a5"]
}
```

`rows.json`:

```json
{
  "elements/title": { "type": "text", "x": 0, "y": -180, "text": "Import flow", "size": "title" },
  "elements/sec": { "type": "container", "x": -40, "y": -80, "w": 1000, "h": 420, "color": "white", "text": "On our server" },
  "elements/upload": { "type": "shape", "kind": "rounded", "x": 0, "y": 0, "w": 200, "h": 100, "color": "blue", "text": "**Upload**  \nCSV or XLSX" },
  "elements/check": { "type": "shape", "kind": "diamond", "x": 360, "y": -10, "w": 200, "h": 120, "color": "yellow", "text": "Columns match?" },
  "elements/save": { "type": "shape", "kind": "database", "x": 720, "y": 0, "w": 200, "h": 100, "color": "green", "text": "Save the rows" },
  "elements/ask": { "type": "shape", "kind": "rounded", "x": 360, "y": 210, "w": 200, "h": 100, "color": "peach", "text": "Ask which column is which" },
  "elements/learn": { "type": "shape", "kind": "rounded", "x": 720, "y": 210, "w": 200, "h": 100, "color": "blue", "text": "Keep the answer for next time" },
  "elements/a1": { "type": "arrow", "from": "upload", "to": "check" },
  "elements/a2": { "type": "arrow", "from": "check", "to": "save", "label": "yes" },
  "elements/a3": { "type": "arrow", "from": "check", "to": "ask", "label": "no" },
  "elements/a4": { "type": "arrow", "from": "ask", "to": "learn" },
  "elements/a5": { "type": "arrow", "from": "learn", "to": "save" }
}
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
