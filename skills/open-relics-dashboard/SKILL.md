---
name: open-relics-dashboard
description: Build or change a dashboard as an Open Relics package (a folder with a dashboard.json of datasets, filters and panels, or with a page of its own), which any app that opens relics draws and keeps live. Covers metrics, 22 kinds of chart, tables, lists, filters, thresholds, clicks that ask a question, queries with rules on what a filter may ask, and the html layout with its dash runtime. Use it when someone asks for a dashboard, a status page, KPIs or a report of numbers as a relic, as a .relic file or for an Open Relics app such as agentbook or Telepatia, and whenever a folder or .relic file has a dashboard.json. Not for Grafana, Datadog, Looker or Metabase dashboards themselves.
license: MIT
---

# An Open Relics dashboard

A dashboard is a folder with a `dashboard.json`: its datasets, its filters and, in most of them, its panels.

```
bookings/
├─ dashboard.json      datasets, filters, panels
├─ index.html          only with the layout "html"
└─ data/bookings.csv   a dataset from a file
```

## Pick a layout

- **`"layout": "grid"`**: the host draws the `panels`, so they look and work like the rest of the app. Start here.
- **`"layout": "html"`**: your `index.html` draws everything from the datasets. It's for what the panels can't show.

## Where a panel's numbers come from

- **You have them**: write them in the panel's `data`. Every host draws that, and it's as of when you wrote it, so say when in a title or a note.
- **They should be fresh each time someone looks**: name a dataset with a query, and the host asks the source. It needs a connector that the dashboard's owner has, so ask which there is, and don't make one up.

Don't point a grid panel at a CSV file of yours: hosts differ in what they draw from one. Put its numbers in `data`, or use the html layout.

## Panels

Each is `{ "id", "type", "title", "width", "data" }`. The grid has 12 columns: `quarter` takes 3, `third` 4, `half` 6, `two-thirds` 8 and `full` 12. They're laid in order, so let the widths of a row add up to 12. Panels with the same `stack` share a place, one above the other.

| `type` | `data` |
| --- | --- |
| `metric` | `{ "value": 1240, "change": "+8%", "good": "up", "vs": "vs last week", "series": [1100, 1150, 1240] }`. `vs` is shown as it's written, after the change |
| `chart` | `{ "kind": "line", "x": ["Mon", "Tue"], "series": [{ "name": "Paid", "values": [12, 15] }] }`. There are [22 kinds](#charts). Also `target`: `{ "value": 20, "label": "Goal" }` |
| `table` | `{ "columns": ["Class", "Seats"], "rows": [["Bread", 12]], "sort": "-Seats" }`. A cell may be `{ "status": "warn", "text": "Almost full" }` or `{ "meter": 80 }`. [Numbers and dates](#tables) have formats |
| `list` | `{ "items": [{ "text": "Oven 2", "sub": "Fixed on Tuesday", "status": "ok" }] }` |
| `tasks` | `{ "items": [{ "id": "t1", "text": "Order flour", "done": false }] }` |
| `note`, `doc` | `{ "text": "Markdown" }`, short or long |
| `link` | `{ "url", "title", "text" }` |
| `options` | `{ "items": [{ "name", "text", "pros": [], "cons": [], "pick": true }] }`: a choice to make |
| `diagram` | `{ "nodes": [{ "id", "title" }], "edges": [{ "from", "to" }] }`, or `{ "mermaid": "flowchart LR…" }` |
| `html` | `{ "html", "css", "js", "data", "height" }`: a small page of its own with no network, for what the others can't draw |
| `filter` | `{ "values": ["Bread", "Pastry"], "all": "All classes" }`. With `"multiple": true` several can be picked. `{ "kind": "search", "hint": "Name or class" }` is a box to type in |

A status is `ok`, `warn`, `bad` or `idle`. `"thresholds": { "warn": 50, "bad": 200 }` colors a metric or a chart by its numbers.

A metric and a chart may have a `unit`. Some hosts put it right behind the number, so keep it to `%` or `ms`, and say anything longer in the title. Money goes in a metric's value: `"$4,200"`.

## Charts

Pick the kind by what the numbers have to say:

| To show | `kind` | Its `data` |
| --- | --- | --- |
| How something went over time | `line`, `area` | `x` and `series`. An `area` with `"stacked": true` shows what a total is made of |
| Which is larger | `bar`, `stacked` | `x` and `series`. `"horizontal": true` when the labels are long |
| An amount and a rate of it | `combo` | The same, with `"line": true` on the series that's a line, and `"right": true` when it has a unit of its own: `right_unit` |
| Shares of a whole, six at most | `donut`, `pie` | `x` and one series. A donut's `center` is `{ "value", "label" }` |
| Shares with shares in them | `treemap`, `sunburst` | `"parts": [{ "name": "Bread" }, { "name": "Rye", "in": "Bread", "value": 12 }]`. Only the innermost need a value |
| Where people stop | `funnel` | `x`, the steps, and one series |
| Why a total changed | `waterfall` | `x` and one series: where it began, then each change, with a minus for what's taken away. `total` names the last bar |
| How values spread | `histogram` | `series` with every value, or with counts and the `edges` of their bars, which are one more |
| How groups of values compare | `box` | `"boxes": [{ "name", "min", "q1", "median", "q3", "max", "far": [] }]` |
| How two numbers go together | `scatter`, `bubble` | No `x`: each series has `points` of `{ "x", "y", "label" }`, and a bubble's have a `size` |
| When it's busy | `heatmap` | `x` along the top, and a series for each row |
| Every day of months | `calendar` | `x` has the days, as `2027-01-04`, and one series |
| Several qualities of few things | `radar` | `x`, the qualities, and a series for each thing, three at most. `max` is the edge |
| The same line for many | `multiples` | `x`, and a series for each: up to 60 |
| How much goes from where to where | `sankey` | `"flows": [{ "from", "to", "value" }]`, none of which leads back |
| A plan | `gantt` | `"spans": [{ "name", "start", "end", "done": 40, "after": ["Lease"] }]`. A `markers` entry with `"x": "now"` is a line at today |
| What state each was in, and when | `states` | `"spans": [{ "name", "start", "end", "status": "ok", "text": "Running" }]`, as many for a name as it had states |

A chart has 8 series at most, but for `heatmap` and `multiples`. When a bar chart says it as well, take the bar chart: people read lengths better than angles and areas. A host from before these kinds draws them as lines, or not at all, so when you don't know the host, put the one thing it shows in the title too.

## Tables

`"formats": { "Paid": { "kind": "currency", "currency": "EUR" }, "Day": { "kind": "date" } }` says how a column shows what's in it. The kinds are `number`, `percent` (0.12 is 12%), `currency`, `date` and `datetime`, with `decimals` for how many. Keep the numbers as numbers and the days as `2027-01-04`: that's what a column is sorted by, and each person sees them the way their language writes them.

`pageSize` shows a table in pages. `"more": true` with a `total` says that there are rows beside these, and `"export": true` on the panel offers them all as a file. Both need a host that can get the rows, so use them on a table with a dataset.

## Clicks that ask

`"ask": "Why did {label} change?"` on a chart or a table makes each mark or row a question to the app that it's in, where that has somebody to answer. For a table, what's in braces is a column. For a chart it's `label`, `name` (the series) or `value`, and also `x`, `y` and `size` of a point, `from` and `to` of a flow, `start` and `end` of a span. A filter's id works in both, and is what's picked. `"buttons": [{ "label": "Explain March", "ask": "Why was March so low?" }]` puts questions under any panel but a filter.

Write one where the next question is plain, as a person would type it. A host that takes no questions shows neither, so don't say "click a bar" in a title.

## What to put first

A title says what the numbers are, and a `note` at the top what they add up to. Lead with the two or three that matter.

## Filters

A filter panel's `id` is the name of the filter, and `params` in `dashboard.json` has the value it begins with: `null` for all. Saved data follows it when it says how:

- `"match": { "class": "Class" }` in a table's data keeps the rows whose `Class` is the picked value, or one of them. For a search it keeps those with the words in them, and `"*"` in place of a column looks in all of them;
- `"per": { "class": { "Bread": { "value": 310 } } }` has what to put in place for each value.

A filter with `multiple` and a search begin as `null` too, but where a query uses them they begin as `[]` and as `""`, which its rule has to allow. `per` can't follow either of them.

A filter that nothing follows does nothing, so give one to a dashboard only when its panels do.

`params.range` is the time that queries ask for: `7d`, or two dates with `/` between.

## Datasets

`datasets` has to be there, `{}` when there are none. Each is `{ "title", "description", "source" }`, and a panel takes one by `"dataset": "errors"`. The `source` is one of:

| `kind` | Is |
| --- | --- |
| `query` | `{ "source": "postgres", "lang": "sql", "text": "select …", "rules": {} }`: asked through the owner's connector |
| `file` | `{ "path": "data/bookings.csv" }`: CSV, TSV, JSON or text among the package's files |
| `store` | `{ "path": "targets" }`: rows kept on the dashboard |
| `widget` | `{ "page", "widget" }`: a panel of another dashboard |

**Whoever sees a dashboard can ask its queries for any value its rules allow, with the owner's access.** So each `$name` in a query needs a rule that says exactly what it may be, and a first value in `params`:

```
"text": "select day, count(*) from bookings where class = $class group by day",
"rules": { "class": { "enum": ["Bread", "Pastry"], "description": "Bread or Pastry" } }
```

A rule has an `enum`, a `pattern` for the whole value, or a number's type with a `minimum` and a `maximum`. For a filter with `multiple` it's a list's, `{ "items": { "enum": ["Bread", "Pastry"] }, "maxItems": 2 }`, and the query has to take an empty list as all. For a search it's a `pattern` that allows nothing typed too, as in `"[\\p{L}\\p{N} .-]{0,60}"`. Keep it as narrow as the filter's own choices. `$from`, `$to` and `$interval` come from the range and need none. Never write a password, a key or a connection address into a package.

A panel's `shape` says how an answer becomes its data: for a metric, `{ "reduce": "sum", "unit": "ms", "decimals": 1, "compare": "previous", "spark": true }`; for a chart, `{ "kind": "bar", "top": 5 }`, and for the kinds with marks of their own, which column each field is from: `{ "kind": "sankey", "fields": { "from": "source", "to": "target", "value": "orders" } }`; for a table, `{ "columns": { "p95": "p95 (ms)" }, "sort": "-p95", "limit": 20 }`, also with `formats`; for a list, the columns that are its `text`, `sub` and `status`.

## The html layout

`index.html` is a page in a sandbox with no network, no `localStorage` and no dialogs. The host puts `dash` in it before the page's own scripts run:

| Call | Does |
| --- | --- |
| `dash.data(id)` | A dataset now: `{ status, data, message }`. `data` is a list of rows, each an object by column name. A CSV's values are text, and an empty cell is `null`. `status` is `ok`, `loading`, `connect`, `declined`, `error` or `missing`, and in all but `ok` the list is empty |
| `dash.draw(name, fn)` | Runs `fn(element)` for each element with `data-draw="name"`, and again on new data, a changed filter, or when the element gets wider or narrower |
| `dash.params()`, `dash.setParams({ class: "Bread" })`, `dash.resetParams()` | The filters: all of their values, a change to some, and back to the first ones |
| `dash.refresh(id)` | Asks again |
| `dash.colors` | The host's eight chart colors, for a `style` or an SVG. They may be CSS variables, which a canvas can't draw with |

- The page draws its own controls: a `<select>` that calls `setParams`. A filter changes what a query is asked, but a file's rows always come whole, so leave rows out in the script.
- A switch between two views is a filter too. Give each filter its first value in `params`: they go in the address, so a link opens the same view.
- Draw what each status says, not only `ok`: `message` has the words for it.
- `Number(null)` is 0. So where a number is missing, leave it out of sums and averages, and leave a gap where it would be drawn.
- Put `data-source="<dataset>"` on what's drawn from a dataset, and people can open the numbers behind it with a click. Keep your own buttons outside of it.
- A page opened outside a host has no `dash`, so check for it and say so.
- Put what comes from data in the page with `textContent`, never `innerHTML`.
- The host sets `data-theme` to `light` or `dark` on `<html>`. Draw for both.

Without a host, the page has nothing to draw. To look at it anyway, this skill's folder has a stand-in, which needs only Node.js. It writes a page that a browser opens from disk, and leaves the package as it is:

```sh
node scripts/dash-preview.mjs path/to/package look.html
```

`look.html?dark` has the dark theme, `look.html?loading` and `look.html?error` show what the page says then, and `look.html?class=Bread` sets a filter. A query has no rows there, so give it some you made up, by the dataset's name: `errors=rows.csv` at the end of the command.

## In a brand's design system

When whoever asks has a design system, an Open Relics package with a `design-system.json`, the dashboard carries a copy of what it uses and names it in `relic.json`:

```json
{
  "spec": "1.0",
  "title": "Harbor today",
  "design": { "files": "ds/harbor", "title": "Harbor", "version": "4", "at": "2026-12-30T12:00:00Z" }
}
```

- `ds/harbor/` has the system's `tokens.css`, the fonts it names and its `README.md`, which you read first. Nothing in it changes: a newer version replaces the whole folder.
- A `grid` is drawn in the system's colors and fonts by the host, light or dark as the host is, so there's nothing to link. `"theme": "dark"` beside `files` keeps it in that theme. This goes by the system's tokens called `relic`. A system that has none changes nothing in a grid. Say so to whoever asked: the people who keep the system can add them.
- With the `html` layout the page does it: link `ds/harbor/tokens.css`, and use its names, never the values: `var(--color-ink)`, `class="type-title"`. It follows the `data-theme` that the host sets.

## A small dashboard

`dashboard.json`:

```json
{
  "title": "Bookings, first week of January",
  "layout": "grid",
  "params": { "class": null },
  "datasets": {},
  "panels": [
    { "id": "summary", "type": "note", "width": "full", "data": { "text": "**Bread is full until February.** Pastry has room on weekdays. Numbers as of January 8, 2027." } },
    { "id": "class", "type": "filter", "title": "Class", "width": "full", "data": { "values": ["Bread", "Pastry"], "all": "Both classes" } },
    {
      "id": "seats",
      "type": "metric",
      "title": "Seats booked",
      "width": "third",
      "data": {
        "value": 118, "change": "+18%", "good": "up", "vs": "vs the week before",
        "per": { "class": { "Bread": { "value": 84, "change": "+31%" }, "Pastry": { "value": 34, "change": "-6%" } } }
      }
    },
    {
      "id": "days",
      "type": "chart",
      "title": "Seats by day: weekends carry the week",
      "width": "two-thirds",
      "data": {
        "kind": "stacked",
        "x": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        "series": [{ "name": "Bread", "values": [6, 8, 9, 10, 12, 21, 18] }, { "name": "Pastry", "values": [2, 2, 3, 4, 5, 10, 8] }]
      }
    },
    {
      "id": "classes",
      "type": "table",
      "title": "Next classes",
      "width": "full",
      "data": {
        "columns": ["Class", "Day", "Booked", "State"],
        "rows": [
          ["Bread", "Sat, Jan 9", { "meter": 100 }, { "status": "ok", "text": "Full" }],
          ["Pastry", "Tue, Jan 12", { "meter": 25 }, { "status": "warn", "text": "9 seats left" }]
        ],
        "match": { "class": "Class" }
      }
    }
  ]
}
```

## A small dashboard with a page of its own

Seats by day and by hour. A `heatmap` draws the same without a page, so make one only for what no panel does. This one shows how the files and `dash` fit together.

`dashboard.json`:

```json
{
  "title": "When classes fill up",
  "layout": "html",
  "params": { "class": "all" },
  "datasets": {
    "bookings": {
      "title": "Seats booked, first week of January",
      "description": "From the booking desk, as of January 8, 2027.",
      "source": { "kind": "file", "path": "data/bookings.csv" }
    }
  }
}
```

`data/bookings.csv`:

```csv
day,hour,class,seats
Thu,14:00,Bread,3
Thu,18:00,Bread,9
Fri,14:00,Bread,5
Fri,18:00,Bread,12
Sat,10:00,Bread,12
Sat,14:00,Bread,11
Fri,18:00,Pastry,5
Sat,10:00,Pastry,8
Sat,14:00,Pastry,3
```

`index.html`:

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>When classes fill up</title>
<style>
  :root { color-scheme: light dark; --ink: light-dark(#121821, #e7ecf3); --heat: light-dark(#2a78d6, #5b9ef0); }
  :root[data-theme="light"] { color-scheme: light; }
  :root[data-theme="dark"] { color-scheme: dark; }
  body { margin: 0; padding: 24px; font: 16px/1.5 system-ui, sans-serif; color: var(--ink); }
  select { font: inherit; }
  table { width: 100%; max-width: 520px; margin-top: 16px; border-spacing: 4px; text-align: center; font-variant-numeric: tabular-nums; }
  td { height: 48px; border-radius: 6px; background: color-mix(in srgb, var(--heat) var(--share), transparent); }
</style>
</head>
<body>
<h1>When classes fill up</h1>
<label>Class <select id="class"><option value="all">Both</option><option>Bread</option><option>Pastry</option></select></label>
<div data-draw="hours" data-source="bookings"></div>
<script>
  const pick = document.getElementById("class"), place = document.querySelector("[data-draw]");
  const cell = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function hours(el) {
    const { status, data, message } = dash.data("bookings"), wanted = dash.params().class;
    pick.value = wanted;
    if (status !== "ok") return void (el.textContent = status === "loading" ? "Loading…" : message || "The numbers can't be shown now.");
    const days = [...new Set(data.map((row) => row.day))], times = [...new Set(data.map((row) => row.hour))].sort();
    const seats = (day, time) => data.filter((row) => row.day === day && row.hour === time && (wanted === "all" || row.class === wanted)).reduce((sum, row) => sum + Number(row.seats), 0);
    const most = Math.max(1, ...days.flatMap((day) => times.map((time) => seats(day, time))));
    const table = document.createElement("table");
    table.createTHead().insertRow().append(cell("th", ""), ...days.map((day) => cell("th", day)));
    const body = table.createTBody();
    for (const time of times)
      body.insertRow().append(cell("th", time), ...days.map((day) => {
        const n = seats(day, time), at = cell("td", n);
        at.style.setProperty("--share", `${Math.round((60 * n) / most)}%`);
        return at;
      }));
    el.replaceChildren(table);
  }
  if (window.dash) {
    pick.addEventListener("change", () => dash.setParams({ class: pick.value }));
    dash.draw("hours", hours);
  } else place.textContent = "Open this in an app that opens relics to see the numbers.";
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
