---
name: open-relics-sheet
description: Write or change a spreadsheet as an Open Relics package (a folder with a sheet.json and a rows.json), which any app that opens relics shows as a grid people and agents edit together. Covers typed columns, dropdowns, formulas, frozen rows, colors, merged cells, conditional formats and charts. Use it when someone asks for a sheet, spreadsheet, budget, tracker or table of data as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a sheet.json. Not for Excel (.xlsx), CSV or Google Sheets files.
license: MIT
---

# An Open Relics sheet

A sheet is a folder with two files. `sheet.json` has the tabs and their columns, and `rows.json` has the cells. The host draws the grid. A picture or a page has no place here.

```
stall/
├─ sheet.json     tabs, columns, charts, conditional formats
├─ rows.json      each tab's rows, in order
└─ relic.json     the sheet's name
```

`sheet.json` has no title, so give every sheet its name in `relic.json`. Without one it goes by its first tab's.

## sheet.json

`locale` (`en-US`) and `timeZone` (`America/New_York`) say how numbers and dates are read. Each of the `tabs` has:

| Field | Is |
| --- | --- |
| `id`, `name` | The id is for `rows.json`, and never `sheet`. The name is what people see and formulas say: `Costs!B2` |
| `columns` | In order, so the first is A |
| `frozen` | `{ "rows": 1, "columns": 1 }`: what stays in view. Freeze the header |

A column is `{ "id": "hours", "width": 90, "type": "number", "format": "#,##0" }`. Give it an id that says what it holds: cells go by it, so a column can move without anything being written again. Make it as wide as its longest cell, the header included: about 9 px a letter, and 20 more.

| `type` | A cell holds |
| --- | --- |
| `text` | `"Paint the sign"` |
| `number` | `12.5`, shown by the column's `format`: `#,##0`, `€#,##0`, `$#,##0.00`, `0%` (0.25 is 25%) |
| `checkbox` | `true` or `false` |
| `dropdown` | One of the labels in `options`: `[{ "label": "Done", "color": "green" }]`. With `"several": true`, some of them: `"Red, Blue"` |
| `date`, `time`, `dateTime` | `{ "date": "2027-01-08" }`, `{ "time": "09:30" }`, `{ "dateTime": "2027-01-08T09:30" }`, with a `format` such as `d mmm yyyy` |
| `person` | `{ "user": "ana", "name": "Ana" }`, or a list of them. `user` is their id in the host: where you don't have it, use a dropdown of names, or `text` |

A cell of any type may also be `{ "markdown": "**bold**" }`, or a formula.

## rows.json

It has a list of rows for each tab, by the tab's id: `{ "head": true, "cells": { "task": "Task" } }`. `head` marks a header row. `cells` goes by column id, and an empty cell is left out: `""` isn't allowed, nor is `null`.

**A formula carries its value**, `{ "formula": "=SUM(B2:B5)", "value": 14800 }`, because many readers draw a sheet without calculating it. A wrong value shows as it is. So work each one out, with a short script when there are more than a few, and don't write what you haven't worked out. Where the answer is an empty cell, the value is `null`.

In a formula a cell is named by where it stands, as in any spreadsheet: the letter of its column's place and the number of its row, with header rows counted. The second row of `rows.json` is row 2. Use functions that Excel and Google Sheets both have.

## Colors, merged cells and charts

These are a draft, not yet part of Open Relics 1.0: their fields may change, and an app that doesn't know them shows the cells without them. So let a color or a chart stress what the cells already say, and never be the only place that says it.

**A color** is `gray`, `red`, `orange`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink` or `#rrggbb`. A style is `{ "fill": "gray", "color": "red" }`, for what's behind the cell and for its text. With a fill alone, the reader picks a text color that reads on it. It goes on:

- a column, as `style`, for its cells but not its headers;
- a row, as `style`, for all its cells, or as `styles` for some: `"styles": { "profit": { "color": "green" } }`.

**A merged cell** is on its first row: `"merged": { "month": { "columns": 5 } }`, or `"rows": 2`, or both. The cells it covers are left out of `cells`, or what they say would be hidden. A formula finds the value in the first of them and nothing in the rest, so where numbers are added up or looked up, repeat the value in each row and don't merge.

**A conditional format** colors cells by what they hold. They're in the tab's `conditionalFormats`:

```
{ "range": "D2:D5", "when": { "<": 0 }, "style": { "fill": "red" } }
{ "range": "A2:E5", "when": { "column": "state", "=": "Late" }, "style": { "fill": "yellow" } }
{ "range": "C2:C5", "when": { ">": { "column": "planned" } }, "style": { "color": "red" } }
{ "range": "B2:G9", "scale": [{ "color": "#ffffff" }, { "color": "teal" }] }
```

- The tests are `=`, `<>`, `<`, `<=`, `>`, `>=`, `contains`, `starts`, `ends` and `empty`. What's in one `when` must all hold, and a list of them must too.
- `column` tests another cell of the same row, which is how a whole row gets a color.
- Compare with a number, words, `true`, `{ "date": "2027-01-08" }`, `{ "today": 0 }` (`-7` is a week ago) or another `{ "column": "planned" }`. There are no formulas here: put one in a column of its own and test that.
- An empty cell passes `empty` and no other test. A date is compared by its day, whatever time it has.
- Where two color the same cell, the first in the list wins.
- `scale` has two or three colors, from the least number in the range to the greatest. A color's `at` sets the number it stands at, and a number past the last one has its color.

**A chart** takes its numbers from cells. They're in the tab's `charts`:

| Field | Is |
| --- | --- |
| `id`, `title` | The title says what the chart shows: "February lost money", not "Sales and costs" |
| `kind` | `line`, `bar`, `stacked` or `scatter` |
| `x` | The labels, one a value: `A2:A5` |
| `series` | Up to 8 of `{ "values": "B2:B5", "color": "teal" }`. Its name is the cell above the values (left of them, in a row), or a `name` you give |
| `at` | The cells it lies over: `G1:L12`. They have to be empty, and may be past the last column or row. Five columns by twelve rows is a good size. One smaller than two by six is drawn after the cells, and on a narrow screen all of them are |

Values are one row or one column with no header or total in it, up to 1,000 cells. They may be on another tab, `Costs!B2:B9`, and `B2:B` goes on to the last row, for a list that grows.

## In a brand's design system

When whoever asks has a design system, an Open Relics package with a `design-system.json`, the sheet carries a copy of what it uses and names it in `relic.json`:

```json
{
  "spec": "1.0",
  "title": "Sailings in January",
  "design": { "files": "ds/harbor", "title": "Harbor", "version": "4", "at": "2026-12-30T12:00:00Z" }
}
```

- `ds/harbor/` has the system's `tokens.css`, the fonts it names and its `README.md`, which you read first. Nothing in it changes: a newer version replaces the whole folder.
- The host draws the sheet in the system's colors and font by itself, light or dark as the host is, so there's nothing to link. `"theme": "dark"` beside `files` keeps it in that theme.
- So leave out colors that only decorate, such as a gray header row. Where something has to stand out, give it one of the system's, as the `#rrggbb` that `tokens.css` says. A text color is the same in light and in dark, so pick one that reads in both.
- All this goes by the system's tokens called `relic`. A system that has none changes nothing in a sheet. Say so to whoever asked: the people who keep the system can add them.

## Changing a sheet

Read both files first. When a row or a column goes in or out, every address after it moves: change the formulas, ranges and charts that name them, and work the values out again. Keep `"kept": true` on a formula, and the ids of tabs and columns.

A sheet has up to 25,000 rows over 200 tabs, 702 columns a tab, and 20 charts and 100 conditional formats a tab.

## A small sheet

`relic.json`:

```json
{ "spec": "1.0", "title": "Market stall, January to April", "description": "Sales, costs and profit a month.", "icon": "🥖" }
```

`sheet.json`:

```json
{
  "locale": "en-US",
  "timeZone": "America/New_York",
  "tabs": [
    {
      "id": "months",
      "name": "Months",
      "frozen": { "rows": 1 },
      "columns": [
        { "id": "month", "width": 110 },
        { "id": "sales", "width": 100, "type": "number", "format": "$#,##0" },
        { "id": "costs", "width": 100, "type": "number", "format": "$#,##0" },
        { "id": "profit", "width": 100, "type": "number", "format": "$#,##0" },
        { "id": "books", "width": 100, "type": "dropdown", "options": [{ "label": "Open", "color": "blue" }, { "label": "Closed", "color": "green" }] }
      ],
      "conditionalFormats": [{ "range": "D2:D5", "when": { "<": 0 }, "style": { "fill": "red", "color": "red" } }],
      "charts": [
        {
          "id": "profit",
          "kind": "bar",
          "title": "Only February lost money",
          "x": "A2:A5",
          "series": [{ "values": "B2:B5", "color": "teal" }, { "values": "C2:C5", "color": "gray" }],
          "at": "G1:L12"
        }
      ]
    }
  ]
}
```

`rows.json`:

```json
{
  "months": [
    { "head": true, "cells": { "month": "Month", "sales": "Sales", "costs": "Costs", "profit": "Profit", "books": "Books" } },
    { "cells": { "month": "January", "sales": 3200, "costs": 2900, "profit": { "formula": "=B2-C2", "value": 300 }, "books": "Closed" } },
    { "cells": { "month": "February", "sales": 2800, "costs": 3100, "profit": { "formula": "=B3-C3", "value": -300 }, "books": "Closed" } },
    { "cells": { "month": "March", "sales": 4100, "costs": 3000, "profit": { "formula": "=B4-C4", "value": 1100 }, "books": "Closed" } },
    { "cells": { "month": "April", "sales": 4700, "costs": 3350, "profit": { "formula": "=B5-C5", "value": 1350 }, "books": "Open" } },
    {
      "style": { "fill": "gray" },
      "cells": {
        "month": "Total",
        "sales": { "formula": "=SUM(B2:B5)", "value": 14800 },
        "costs": { "formula": "=SUM(C2:C5)", "value": 12350 },
        "profit": { "formula": "=SUM(D2:D5)", "value": 2450 }
      }
    }
  ]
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
