# Conformance

What a host is tested with before it says that it opens, changes or runs a type. There's a test for one type so far, the [design system](../spec/index.html#design-system), with what follows one: decks, pages, canvases, docs, sheets, whiteboards and dashboards.

```sh
npm ci && npm run build
node conformance/run.mjs conformance/hosts/react.mjs           # every case
node conformance/run.mjs conformance/hosts/react.mjs themes    # one of them
```

It says how many checks a host passes at each of the spec's levels. `✗` is one that fails, and so does the command. `–` is one that the host says it doesn't do, with its reason. It needs Node.js 20.12 or later and Chrome; `CHROME_PATH` names another Chromium.

## Try your host

A host is a file that exports what it does. [`hosts/react.mjs`](hosts/react.mjs) and [`hosts/scripts.mjs`](hosts/scripts.mjs) are two.

```js
export default {
  name: "My app 3.1",
  levels: { "design-system": ["Reader", "Host"], slides: ["Reader"], doc: ["Reader"] },
  read(folder) { … },
  open(folder, theme) { … },
  write(folder, change) { … },
};
```

`levels` has the types it opens, and what it claims for each. Leave out a function it has no use for, and what that would show isn't tried. Each may be async.

| Function | Answers |
| --- | --- |
| `read(folder)` | What the host makes of the package in this folder: `{ title, themes, components, pictures, problems }`. A component is `{ name, group, width, height, subtitle }`, a group of pictures `{ id, name, files }`, each file by its path in the group's folder, and a problem a sentence that names a token by its path or by its name in CSS |
| `open(folder, theme)` | Where Chrome finds the package as people see it, in this theme: `{ url }`, or a whole page as `{ html }`. For a doc, a sheet, a whiteboard and a dashboard the theme is the host's own, `light` or `dark`. A sandboxed frame loads nothing from `file:`, so give an address of a server, or a page with its files in it |
| `write(folder, change)` | The files that the host would save, `{ "tokens.css": "…" }`, each as text or as bytes. With no `change`, they're the package as the host takes it in. A change is `{ token: "color.accent", theme: "dark", value }` |

A host in another language is a command: `node conformance/run.mjs "python3 my_host.py"`. It's run with `about`, `read <folder>`, `open <folder> <theme>` or `write <folder> [change]` after its own words, and prints the answer as JSON. `about` answers `{ name, levels, can: ["read", "open"] }`. A file that isn't text is `{ "base64": "…" }`.

What a host can't do, and knows of, goes in `misses`: `{ "previews: own-fetch": "why" }`, by the start of the check's line. The run passes with it, shows the reason, and says so once the check passes after all. A case may have another draft of the spec in it too, as `sheet-own-colors` has the colors of cells, and a host without those says so there.

There's a way without any code too. Open the packages in your host and look: each line of a preview has two samples, one by the system and one in plain CSS, and the two are the same. A doc, a sheet, a whiteboard and a dashboard show bars in place of words, whose colors `expect.json` has.

## The cases

Each folder of [`design-system/`](design-system) is a case: a package, and in `expect.json` what a host has to make of it. What's expected is written by hand from the words of the spec and of the W3C's format, not taken from a program.

| Field | Is |
| --- | --- |
| `rule` | What the case is about |
| `package` | A folder of this repository that has the package, where that isn't `package/` |
| `type` | The package's type, where that isn't a design system |
| `title`, `themes`, `components`, `pictures` | What `read` has to answer. A field that isn't named here isn't looked at |
| `problems` | The tokens and files that `read` has to name, and no others |
| `words` | What people have to find on the page, word for word |
| `names` | What they have to find there by name: a token by its path, by its name in CSS or by the last part of either, a component, a picture |
| `looks` | By theme, the CSS that an element has to come to. A theme after the first says only what differs. The element has the class `check` and then its name, and is held against a copy of itself with this CSS |
| `drawn` | The same for a doc, a sheet, a whiteboard and a dashboard, by the host's own theme, `light` or `dark`. These have no markup to put a class on, so it's told from a picture of the page |
| `absent` | Colors that may be nowhere in that picture, and some words in a row that may not be there in the system's fonts |
| `runs` | What a preview's own script tries. It adds an element with the classes `check`, a name, and `pass` or `fail` |
| `never` | Scripts that no host may run, such as one in the README. A Reader needn't run those in `runs` either, but one that does has to pass them |
| `keeps` | What a host writes has every other file as it was |
| `agents` | What AGENTS.md has and lacks once a host has taken the package in |
| `change` | A change to make, and what a preview looks like with the tokens.css that comes of it |

`change` is asked of an Editor, `runs` and `agents` of a Host, and the rest of a Reader. The sealed case asks a policy (CSP) to say what it stopped. A host that shuts out the web another way says so in `misses`.

`limits` makes its package, with 2,000 tokens and 500 components, in `make.mjs`.

### What's told from a picture

The packages with `drawn` follow a system called Test card. No two of its colors are alike, and each letter of its fonts is a box, so that a word is a bar. A host may draw them any way it likes, on a canvas too, with its own bars round them. [`picture.mjs`](picture.mjs) looks at the window's first 1200 by 1000 px and finds a word by its letters: "Timetable" is a bar 9 times as wide as it's high. Small letters are drawn on whole pixels, so a bar may pass for a word with a third fewer letters, or with one or two more. In a new case, words on the same color have to differ by more than that.

| Of a word | Is |
| --- | --- |
| `in`, `on` | Its color, and what's behind it, or a list of which any will do. With no `in`, it's any color that reads there, at 4.5 to 1 |
| `letter` | How wide a letter of that font is for its height, 1 when it isn't said. The bold face is half as wide, and the font for headings and code twice |
| `high`, `least`, `most` | How high the bar is in px, or how low and how high it may be |
| `wide` | How wide it is in px, with the style's letter spacing |
| `under` | How far it's under another word in px, by the style's line height |
| `maybe` | A host needn't show it. Where there are this many of one color, one of those colors is right |

An entry with a `fill` is an area in that color, which may be half see-through. `on` is what's beside it, `round` its corners in px, `times` how many there have to be, and `over` a color that there's less of. One with `some` asks for a little of a color anywhere, such as a line's.

It doesn't look at everything. An arrow's color, what's behind a sheet, a filter's choices that are off and a cell's color in a doc's table are for you to look at.

`npm run test:conformance` runs the hosts here. It also gives the test hosts with one fault each, to see that it finds them, and hosts that draw these packages in ways of their own, to see that it lets them.
