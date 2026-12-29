---
name: open-relics-page
description: Make or change an interactive page as an Open Relics package (a folder with an index.html and no other type's marker file), such as a tool, poll, tracker, game, calculator or explainer that runs in any app that opens relics, keeps what people put in it and knows who's looking. Covers the sandbox with no network, the relic.use bridge, shared rows and the rules on who reads and writes them. Use it when someone asks for a page, small app or tool as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a page calls relic.use or sits beside a relic.json. Not for a website with a server of its own.
license: MIT
---

# An Open Relics page

A page is a folder with an `index.html` and none of the other types' marker files: HTML, CSS and JavaScript of its own, which a host runs in a sandbox. Through the bridge it keeps what people put in it, knows who's looking and saves files.

```
lunch-poll/
├─ index.html          the page
├─ app.js, style.css
├─ relic.json          its name, and who may read and write its rows
└─ rows.json           the rows it starts with; optional
```

## What the sandbox leaves out

The page runs in a frame with no network and no origin, so its code can't send what it's shown anywhere.

- Everything it loads is among its files. Copy a library into the package and load that copy. An `import` from a web address never works. `fetch("data.json")` reads the page's own files and nothing else.
- **A form's `submit` event never fires.** Use a `<button type="button">` with a `click` listener, and listen for Enter on the field.
- `alert`, `confirm` and `prompt` do nothing: build them with `<dialog>`. There are no popups, no clipboard, no IndexedDB, no workers and no `eval` either.
- `localStorage` is one person's, in one browser, and throws where a host has none, so keep it in a `try`. What should stay, or be seen by others, goes in rows.
- A link to the web opens in a new tab, after a click.

## Rows

A row is a JSON object the host keeps outside the files: a vote, a task, a high score. When one changes, everyone who's looking gets it, and the package's files stay as they were. On a row's path, collections and ids take turns: `votes/ana`, `boards/b1/cards/c2`. An id is letters, digits and `_ - . ~ : @ +`. A row is up to 256 KB, and a page has up to 25,000 of them.

`rows.json` gives the rows a page starts with, by path. Leave it out when it starts with none.

### Who may read and write them

Each viewer has a level: `view` (sees the page), `interact` (uses it), `admin` (can edit it) or `owner`. With no rules, whoever sees the page reads every row, and whoever may interact writes every row, other people's too. So a page with rows says who may do what, in `relic.json`:

```json
{
  "spec": "1.0",
  "title": "Team lunch",
  "capabilities": {
    "db": {
      "rules": [
        { "path": "config", "read": "view", "write": "admin" },
        { "path": "votes", "read": "view", "write": "admin" },
        { "path": "votes/{self}", "read": "view", "write": "interact" },
        { "path": "drafts", "read": "self", "write": "self" },
        { "path": "drafts/{self}", "read": "view", "write": "interact" }
      ]
    }
  }
}
```

A rule holds at its path and below, and a deeper one takes its place there. `{self}` is each viewer's own part: with Ana's id, `votes/<id>`.

- **Votes everyone sees.** People read all of `votes` and write only `votes/{self}`, their own.
- **Drafts nobody else sees.** The level `self` on `drafts` shuts everyone out of what's under it but their own part, and `drafts/{self}` says what they may do there. That level goes only on a path with a `{self}` rule under it.

`write` is never `view`. The host checks every call against these on its server: a page that only hides a button protects nothing.

A rule knows levels and `{self}`, not names, and not what a row says. So for one person's part use `owner` or `admin`, and to close a poll have the page follow a row that only they write, such as `config/poll`, with the result in it: a rule can't refuse votes because it's closed.

## The bridge

`await relic.use(name)` gives an ability, or `null`: in a host without it, in an old version, or when the page is open by itself in a tab. So a page asks, and keeps working without.

```js
const use = (name) => (window.relic ? window.relic.use(name) : null);
const db = await use("db");
const user = await use("user");
```

| Name | Gives |
| --- | --- |
| `db` | `doc(path)` has `get()`, `set(row)`, `update(fields)`, `delete()` and `onSnapshot(fn)`. `collection(path)` has `where(field, "==", value)`, `orderBy(field, "desc")`, `limit(n)`, `get()`, `onSnapshot(fn)`, `doc(id)` and `add(row)`. 64 listeners at most |
| `user` | `me()` gives `{ id, name, avatarUrl }`. `isOwner()` and `canEdit()` give true or false, `profiles(ids)` an object of such people by id, and `search(text)` a list of them |
| `assets` | `upload(blob)`, `list()`, `delete(id)`: pictures people add, 1,000 and 256 MB at most |
| `downloads` | `save({ filename, data })`: a file to the viewer's device |
| `self` | `publish(html)`, or files by path: the page saves itself as a new version. `"self": { "publish": false }` under `capabilities` turns it off |

Each of these calls gives a promise, but `onSnapshot`, which calls `fn` now and after every change, whoever makes it. So write a row and let the listener draw it.

- A row comes as `{ id, exists, data() }`, and a collection as `{ docs, size, empty }`, with rows in `docs`. Copy what `data()` gives before you change it.
- `set` replaces a row. `update` merges objects into objects; `{ "__delete__": true }` in place of a value takes a field out.
- A call that's refused throws an error with a `code`: `not_granted` when the viewer's level or the rules don't allow it, `invalid_argument` for a bad path, `too_large`, `conflict`, `unavailable`. Someone at `view` gets `not_granted` for every write: tell them, rather than fail in silence.
- Keep people in rows by `id` and ask `profiles` for their names, which change and may be a first name alone. No call lists everyone who can open the page, so a page that says who hasn't answered needs the list of names in a row.
- Other people write rows, so put their words in the page with `textContent`, never `innerHTML`.

## Light and dark

The host sets `data-theme` to `light` or `dark` on `<html>`. A page should read well in both, and follow the device when there's neither:

```css
:root { color-scheme: light dark; --ink: light-dark(#121821, #e7ecf3); --line: light-dark(#e5e8ec, #2b3441); }
:root[data-theme="light"] { color-scheme: light; }
:root[data-theme="dark"] { color-scheme: dark; }
```

It's also read on a phone, so let it narrow to 320 px. Its `#name` becomes part of the host's address, so a link opens the page there.

## A small page

`index.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Lunch poll</title>
<style>
  :root { color-scheme: light dark; --ink: light-dark(#121821, #e7ecf3); --line: light-dark(#d3d8de, #3d4959); --accent: light-dark(#2a78d6, #5b9ef0); }
  :root[data-theme="light"] { color-scheme: light; }
  :root[data-theme="dark"] { color-scheme: dark; }
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, sans-serif; color: var(--ink); }
  #options { display: grid; gap: 8px; max-width: 420px; }
  button { display: flex; justify-content: space-between; padding: 10px 14px; border: 1px solid var(--line); border-radius: 10px; background: none; color: inherit; font: inherit; cursor: pointer; }
  button[aria-pressed="true"] { border-color: var(--accent); }
</style>
</head>
<body>
<h1 id="question">Lunch poll</h1>
<div id="options"></div>
<p id="note" role="status"></p>
<script type="module">
  const $ = (id) => document.getElementById(id);
  const use = (name) => (window.relic ? window.relic.use(name) : null);
  const db = await use("db"), user = await use("user");
  if (!db || !user) $("note").textContent = "Open this in an app that opens relics to vote.";
  else {
    const me = await user.me();
    let poll = { text: "", options: [] }, votes = {};
    const vote = async (pick) => {
      try {
        await db.doc(`votes/${me.id}`).set({ pick });
        $("note").textContent = "";
      } catch (e) {
        $("note").textContent = e.code === "not_granted" ? "You can see this poll, but not vote in it." : "Your vote wasn't saved. Try again.";
      }
    };
    const draw = () => {
      $("question").textContent = poll.text;
      $("options").replaceChildren(...poll.options.map((option) => {
        const button = document.createElement("button"), count = document.createElement("b");
        count.textContent = Object.values(votes).filter((v) => v.pick === option).length;
        button.type = "button";
        button.append(option, count);
        button.setAttribute("aria-pressed", String(votes[me.id]?.pick === option));
        button.addEventListener("click", () => vote(option));
        return button;
      }));
    };
    db.doc("poll/question").onSnapshot((row) => { if (row.exists) poll = row.data(); draw(); });
    db.collection("votes").onSnapshot((list) => { votes = Object.fromEntries(list.docs.map((d) => [d.id, d.data()])); draw(); });
  }
</script>
</body>
</html>
```

`relic.json`:

```json
{
  "spec": "1.0",
  "title": "Lunch poll",
  "description": "One question, one vote each, results for everyone.",
  "icon": "🌮",
  "capabilities": {
    "db": {
      "rules": [
        { "path": "poll", "read": "view", "write": "admin" },
        { "path": "votes", "read": "view", "write": "admin" },
        { "path": "votes/{self}", "read": "view", "write": "interact" }
      ]
    },
    "self": { "publish": false }
  }
}
```

`rows.json`:

```json
{
  "poll/question": { "text": "Where do we eat on Friday?", "options": ["Tacos", "Ramen", "Salad"] }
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
