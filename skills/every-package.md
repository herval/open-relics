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
