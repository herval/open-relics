# @open-relics/react

Render Open Relics 1.0 packages in a React 19 app, and let people edit them. The library ships ES modules, TypeScript declarations and CSS. The app provides React 19 and React DOM 19 as peer dependencies.

## Install

For a published version, run this command in your app.

```sh
npm install @open-relics/react
```

[CHANGELOG.md](CHANGELOG.md) has what's new in each version, and what looks different after an update.

For local testing before publication, run `npm ci` and `npm run test:package` in the Open Relics repository root. In the app, run `npm install /path/to/open-relics-react-0.3.0.tgz` with the generated file, and the same with `open-relics-formulas-0.1.0.tgz` to have [formulas](#formulas) calculated in the sheet editor.

Import one stylesheet for the views you use.

| Views | CSS import |
| --- | --- |
| All artifact types | `@open-relics/react/styles.css` |
| Dashboard widgets and metrics | `@open-relics/react/dashboard.css` |
| Metric and Sparkline | `@open-relics/react/metric.css` |
| 3D models (draft) | `@open-relics/react/model.css` |

## Try the readers from source

The examples and demo live in the repository. Run these commands from the repository root.

```sh
npm ci
npm test
npm run validate
npm run demo
```

Open [demo/index.html](demo/index.html) locally. Try the service filter on **Dashboard**, follow the link from Cart to Pay on **Canvas**, step through **Slides**, inspect the total in **Sheet** and vote on **Page**. **Edit** opens the editor of any that has one. [The demo host](demo/main.jsx) uses the repository's examples, synthetic error counts and memory-only progress. [Two small adapters](demo/frames.jsx) run the checked-in poll and signups examples. They have no credentials or access to app data. No server is required.

Run `npm run test:browser --workspace @open-relics/react` to exercise all nine views offline. The tests use an installed Chrome. Set `CHROME_PATH` to select another Chromium executable.

## Render a package

```tsx
import { RelicView, decodeFiles, type Files, type Host } from "@open-relics/react"
import "@open-relics/react/styles.css"

export function Artifact({ files, host }: { files: Files, host?: Host }) {
  return <RelicView files={files} host={host} />
}
```

The default registry follows the 1.0 marker order. Each named component is also available directly. For example, `<Sheet model={readSheet(files["sheet.json"])} files={files} host={host} />` only needs the sheet reader. Use a React key for each viewer, artifact and revision when mounting a component directly.

| Marker | Component | Reader behavior |
| --- | --- | --- |
| `canvas.json` | `Canvas` | Both board encodings, pages, notes, pan, zoom, focus and local screen links |
| `deck.json` | `Slides` | Explicit and natural file order, 16:9 or 4:3, isolated slide CSS, grouped fragments, builds and speaker notes. Also the draft design system that a deck follows |
| `sheet.json` | `Sheet` | Tabs, typed cells, frozen panes, paged rows and saved formula results. Also the draft colors, merged cells, conditional formats and charts. No formula execution |
| `board.json` | `Whiteboard` | Pages, ordered shapes, sticky notes, text, sections, connectors, tables, images, strokes and labeled unknown elements. Opens the first page, and draws a table's first 20,000 cells |
| `dashboard.json` | `Dashboard` | Grid widgets, filters, saved answers and the host's HTML dashboard frame |
| `doc.md` | `Doc` | CommonMark, GFM tables, tabs, callouts, toggles, chips, attachments, tasks, footnotes and draft prompts |
| `index.html` | `Page` | A host frame for interactive pages or a static preview |

A deck that follows a design system, a draft, carries a copy of it in `ds/<name>/` and names that in `relic.json`. The reader puts the copy's `tokens.css` under `deck.css`, with its fonts, and `data-theme` on a slide or a part of one picks a theme. The slide editor draws it the same way, and the PowerPoint file has the same colors and names the same fonts.

A doc, a sheet, a whiteboard and a dashboard's grid have no CSS, so the reader draws them in what the system names for that, in its tokens called `relic`: the ground and the words, a button that's on, a chart's colors, the fonts and the corners. None of the copy's CSS goes into your page: a value is taken only where it's a color, a font or a length. A doc, a sheet and a grid are light or dark as your app is, and a whiteboard is in the system's first theme, unless `relic.json` names one. One that follows no system, or a system without those tokens, keeps your app's own colors.

Fonts that a package brings are loaded by your document, since most browsers read none in a shadow tree. They go in under names that nothing else has, so a package can't change your app's text, and go out with the view. `assetUrl` is asked for font files as for pictures, and a Content Security Policy needs `font-src` for what it returns: `data:` with `decodeFiles`.

The app unpacks the archive, enforces file limits, validates the package and supplies a map of paths to UTF-8 text. For a byte map or an agentbook-style base64 upload, convert once when the artifact loads. `decodeFiles` treats every string as base64, decodes text as UTF-8 and provides a resolver for package images, fonts and media. Pass already decoded text directly as `files`.

```tsx
function openUpload(upload: Record<string, string | Uint8Array>, host: Host) {
  const { files, assetUrl } = decodeFiles(upload)
  return <RelicView files={files} host={{ ...host, assetUrl }} />
}
```

## Let people edit it

`RelicEditor` edits the package of a page, a doc, a canvas, a dashboard, a sheet, a whiteboard or slides, and shows any other as `RelicView` does. `editorOf(files)` names the editor a package has, for a button that opens it.

```tsx
import { useState } from "react"
import type { Files } from "@open-relics/react"
import { RelicEditor } from "@open-relics/react/editor"
import "@open-relics/react/styles.css"

export function Board({ saved }: { saved: Files }) {
  const [files, setFiles] = useState(saved)
  return <RelicEditor files={files} onChange={setFiles} user="Ana" style={{ height: "80vh" }} />
}
```

| Editor | What people can do |
| --- | --- |
| Page | Press the words of a page and type, make some bold, italic or a link, and go on to its other pages. Copy, move and delete its parts, and change its pictures and what they say of them. Change its files as text (HTML, CSS, scripts, data) with the page beside them, and add or delete files. A dashboard that draws itself is edited the same way |
| Doc | Write in it as it reads: headings, lists, to-dos, toggles, callouts, tables, code, formulas, diagrams, pictures, files, links, footnotes and chips. Type `/` or Markdown for any of them, drag a block or a table's column by its handle, and paste from Word, Google Docs or a page. Add tabs, choose the letters and the width, say what agents should know, and see the Markdown itself |
| Canvas | Open a screen and type in it as in a page, and go from it to those it links to. Move, resize, name, reorder, duplicate and delete screens, with guides that line them up, and add new ones as large as a phone, a tablet, a laptop or another screen. Write sticky notes, titles and sections around them, draw boxes and ovals, and add pictures. Add, name, order and delete pages, and choose the screen that it opens at. Change its files as text, with the screen beside them |
| Dashboard | Press a panel and type in it: numbers, charts, tables, lists, to-dos, notes, options, links, and boxes and arrows, each where its reader shows it. Drag panels to move or stack them, and their edge to make them wider. Add, duplicate and delete panels and filters, and say what a panel shows for a filter's value. Any of the 22 kinds of chart can be made, by hand or from another kind, and its marks are typed in a table under it. Say how a column shows its numbers and dates, whether a filter takes several values or a search, and what a click or a button asks. A panel that a query fills keeps its query, and its kind of chart, unit and limits can be changed. Any panel can be edited as JSON, which is where a table's `pageSize` and a time filter's `custom` are set |
| Sheet | Type words, numbers, dates and [formulas](#formulas), which are calculated as they're typed. Fill, copy, cut and paste cells, also from and to other spreadsheets. Filter by a column, or sort by it, which leaves headers and a total at the end where they are. Freeze and resize columns, and add, move and delete columns and rows. Set a column's type and format, and a dropdown's options. Color cells and their words, and merge cells or split them again. Make a chart of some cells, drag and resize it, and change its kind, title, series and colors. Find words, save a tab as CSV, and add, rename, reorder and delete tabs |
| Whiteboard | Add shapes, sticky notes, text, sections, arrows, tables, pen lines and pictures. Move, resize, align with guides, group, lock, stack, duplicate, copy and paste them. Change their words, colors and sizes, and move them to another page. Go from page to page, and add, name, duplicate, reorder and delete pages. An arrow stays on what it joins and goes round what's in its way |
| Slides | Change words where they are, and speaker notes. Add text and pictures. Move, resize, align with guides, reorder, stack, duplicate, copy, paste and delete what's on a slide. Lay a slide out in two columns, beside a picture or over one, after seeing it in each. Add, duplicate, reorder and delete slides. Present them full screen, and print them or save them as a PDF |

All undo and redo, work with a mouse or a finger, have keyboard shortcuts, and take `theme="dark"`. An editor writes what somebody changed and leaves the rest of the package as it was: other slides and screens keep their bytes, the lines of a doc and the tags of a page that nobody changed stay as they were written, and fields and elements it doesn't know stay where they are. A layout changes only the slide's own HTML, in styles and boxes marked with attributes that start with `data-or-`, and taking it off again gives the slide as it was written. What a sheet's charts, merged cells and conditional formats cover stays right when rows and columns are added, moved, sorted or deleted. On a phone, make the editor as high as what the keyboard leaves (`visualViewport.height`), and a sheet keeps its bar, its letters and the cell that's typed in in view.

What they can't change yet: a sheet's conditional formats, and the deck's own CSS. What a page's or a screen's scripts put there is changed in its files. Of [the host's fields](#connect-an-app), those of a sheet, a whiteboard and slides use `rows`, `assetUrl` and `openLink`, and those of the others use all that their readers do.

A page, a doc, a canvas and a dashboard are edited in your own page, because your app draws their previews, live blocks, formulas and diagrams, and asks for a dashboard's data. A doc and a dashboard that follow a design system look as they do in the reader, in that system's light or dark by `theme`, under a bar in your app's colors. As in the reader, a package's HTML is never put in the page: elements are made from a list of tags. The editor's bar stays at the top of what it scrolls in. Set `--or-editor-top` to the height of a bar of your own above it.

The words of a page, or of a canvas's screen, are typed in on a still copy of it, in a sandboxed frame of its own: no script in it runs, no form is sent, and all that it can load is the pictures, fonts and media that `assetUrl` gives. If your app has a content security policy, let it allow those and `style-src 'unsafe-inline'`, as the readers need too. The preview is what `renderFrame` draws.

A sheet, a whiteboard and slides are edited in a sandboxed frame without your app's origin, so nothing in a package can reach your page, cookies or storage. It makes no requests: what it needs comes with this package, 48 to 98 KB compressed for each editor, and loads when one opens, and your page hands it the pictures. If your content security policy keeps a frame from having scripts of its own, serve the default exports of `@open-relics/react/editor/sheet`, `@open-relics/react/editor/whiteboard` and `@open-relics/react/editor/slides` as HTML, from the version your app has, and give their addresses in `frameUrl(editor)`. Each page has its own policy in it. One that your server adds to it has to allow the same, which for a sheet includes `'wasm-unsafe-eval'` and `worker-src blob:`.

### Formulas

A sheet's formulas are calculated in the browser by [Formualizer](https://github.com/PSU3D0/formualizer), in WebAssembly. It's 4.5 MB compressed, so it's in a package of its own, [`@open-relics/formulas`](../formulas/README.md), for an app in which people edit sheets.

```sh
npm install @open-relics/formulas
```

```tsx
import { engineUrl } from "@open-relics/formulas"

<RelicEditor files={files} onChange={setFiles} engineUrl={engineUrl} />
```

Vite 8 and webpack put the engine beside your app's scripts by themselves. With other bundlers, and with the dev server of Vite 7 and older, [import its address](../formulas/README.md#other-bundlers). Your page fetches it once somebody opens the editor on a sheet with a formula, or types the first one, so a `connect-src` in your policy has to allow that address.

Without an `engineUrl`, formulas keep the values they have and nobody can add another, and the editor says so. It's the same where the engine can't be loaded, which the editor tries again as somebody goes on editing. A formula with a function that the calculator doesn't know, such as `IMPORTRANGE`, keeps its value too. So does one that it makes an error of where the file has a value, until something that the formula names changes. Undoing that brings the value back. `SPARKLINE` draws no line yet.

### Save it

`onChange(files, change)` gets the files you passed with each change as it's made, and what you pass back as `files` is what the editor takes as saved. If that's something else than it gave you, somebody else changed it: their change shows, and what's being typed stays.

When saving takes a while, return a promise. The editor then hands you one change at a time, the next with all that was made meanwhile, and tries again if the promise is rejected, for as long as it's on the page. Refuse a save over a version that isn't the newest, and return what's saved instead: the editor puts the person's change on top of that and hands you both.

```tsx
const [relic, setRelic] = useState(loaded) // what's saved: { files, assetUrl, version }
const newest = useRef(loaded)
const version = useRef(loaded.version) // of what the editor has

// Call it, too, when you hear that somebody else saved.
function show(saved) {
  if (saved.version > newest.current.version) setRelic(newest.current = saved)
  return newest.current
}

<RelicEditor key={id} files={relic.files} host={{ assetUrl: relic.assetUrl }} onChange={async (files, change) => {
  const written = encodeFiles(files, change.paths)
  const answer = await server.save(id, version.current, change, written)
  const saved = show(answer.saved
    ? { ...newest.current, files, version: answer.version }
    : await server.load(id))
  version.current = saved.version
  return saved
}} />
```

- Give each package a `key` of its own, without its version. Under one key, the files of another package are somebody else's change to the first.
- Set the version only as you return what's saved. One that's too old only gets the save refused, and the editor hands you both at once. One that's newer than what the editor has would write over somebody else's change. Keep it in a ref: what was typed last can come just after the editor is taken off the page, when your component doesn't render any more.
- Never go back to an older version than you have shown. An answer can come after you've heard of something newer, and somebody's change would go away for a moment.
- Write the files that `change.paths` names, and delete those of them that `files` doesn't have. `encodeFiles(files, change.paths)` gives the bytes to write. The rest of the package stays as it is: `decodeFiles` leaves pictures and fonts out of `files`. Pictures that people add are in there, each a `data:` URL: as `_blob/<id>.<ext>` from a whiteboard, and as `files/<name>-<six letters>.<ext>` from any other editor. Those letters say what's in the file, so two people may both add an `image.png`. A file that's text is there as text. Text is read as UTF-8, and a file that was changed is written so.

An app that keeps rows in a database and passes them as `host.rows` finds the changed ones in `change.rows`, by path. `mergeRow(row, change)` gives a row with its change in it, or undefined when it's gone: `null` deletes a row, `{ put }` is a whole one, and the fields in `{ set }` go into the one that's there. Objects in it merge into objects, all the way in, and `{ "__delete__": true }` takes a field out. In a sheet's row, `when` names the cells of `set` that nobody typed, each with the formula it had: one of those goes in only while that formula is still there, or, where it says `""`, while nobody has typed in that cell. `mergeRows(rows, changes)` does all that for all of them.

Save rows and files together, in one transaction and over one version, and have the rows in what's saved: `rows: mergeRows(newest.current.rows, change.rows)` beside `files` above, and in what `server.load` gives. This matters most for a sheet, where a formula, a chart or a merged cell names the cells of other rows: a change that goes into other rows than it was made of may name the wrong ones, or rows that aren't there, or leave an old value beside a formula. A whiteboard's and slides' rows stand on their own, so an app may also put those into the rows as they are by then, whatever the version. What somebody typed in a sheet and what its formulas come to are one change, which comes up to a quarter of a second later. Where formulas take longer than that, as while what calculates them is loading, their values come as a second change. A page that's closed before then leaves the old ones in the file, and they're put right with the next change that somebody makes in the editor.

The host decides who may edit: show `RelicView`, or the editor with `readOnly`, to somebody who may not, and check it again on the server.

### Use the editors in an app's own pages

An app that has pages, comments and saving of its own can have the editors fit in there. All of these are optional.

| Prop of `RelicEditor` | What it does |
| --- | --- |
| `as` | Names the editor, for an app that knows by itself what a package is: `page`, `doc`, `canvas`, `dashboard`, `sheet`, `whiteboard`, `slides`, or `files` for a package's files as text, whatever its type |
| `readOnly` | Nobody can change anything, as without `onChange`. A sheet, a whiteboard and slides stay in their editor's page. The others show as their readers have them |
| `at`, `onPlace(at)` | Where to open, and where to go once `at` is another: the id of a whiteboard's page or element, a slide, or a sheet's tab or cell (`t1/r5/b`), or the path of a file of a page or a canvas. `onPlace` says when somebody goes to another page, slide or tab |
| `onPicture(blob)` | Keeps a picture that somebody adds to a whiteboard or a slide, for an app that doesn't have them in `files`. Return a promise of the `src` it has from then on, which your `assetUrl` knows |
| `onFile(file)` | The same for a file added to a doc, a dashboard, a page or a canvas. With `null`, nobody can add one |
| `onSave(file)` | Takes a file that somebody saves, such as a sheet's tab as CSV. Without it, the browser downloads it |
| `isText(path)`, `onHeld(held)` | Which files of a page, a canvas or a dashboard can be changed as text, and which of them, such as `relic.json`, have something typed in them that isn't right yet, and so isn't in `files` |
| `preview(files, at)` | Draws a page, a canvas or files as your app shows them, beside the files being changed. With `null` there's no preview |
| `panels` | For a dashboard. `draw` shows a panel your way, `under` puts something below one, and `look` gives its card classes of yours. `theirs` names the types of panel that your app fills, so only their title and place can be changed. `without` leaves out what your app has no place for |
| `doc` | For a doc. `marks` marks words, for a comment or a suggestion. `names` says what an @ names. `tools`, `menu` and `adds` add what can be done with the words or a block, and what can be put in. `under` puts something below a block, and `bare` leaves only the words, without a bar or tabs. With `doc`, somebody who can't change the doc has the marks and tools too |

The types `PanelWays` and `DocWays` describe each part of `panels` and `doc`. Keep what you pass in them the same between renders, as each new one is drawn again.

A doc's comments, for example, can be marked in it and made from what's selected:

```tsx
import { useMemo } from "react"
import type { Files } from "@open-relics/react"
import { RelicEditor, type DocMark, type DocPart, type DocWays } from "@open-relics/react/editor"

type Comment = { id: string; words: string }

export function Doc({ files, comments, onComment }: {
  files: Files
  comments: readonly Comment[]
  onComment: (parts: readonly DocPart[]) => void
}) {
  const doc = useMemo<DocWays>(() => ({
    marks: (lines) => comments.flatMap(({ id, words }): DocMark[] => {
      const line = lines.find(({ text }) => text.includes(words))
      if (!line) return []
      const from = line.text.indexOf(words)
      return [{ key: id, id: line.id, cell: line.cell, from, to: from + words.length, className: "comment" }]
    }),
    tools: ({ parts }) => [{ label: "Comment", run: () => onComment(parts) }],
  }), [comments, onComment])
  return <RelicEditor as="doc" files={files} readOnly doc={doc} />
}
```

**Refuse a change.** Throw a `Refused` in `onChange`, or reject its promise with one, and the editor takes that change back and tells the person why: `throw new Refused("This slide is locked.")`. After any other error it tries again later.

**Save now and then.** An app that saves a whole package a while after somebody opened it can call `mergeFiles(now, was, mine)` when others saved in between. `was` is the package as it was opened, `mine` has the person's changes, and `now` is what's saved. It returns `now` with those changes in it. Where both changed the same words, those of `now` stay and `lost` is called, from the options in the fourth argument.

**Load it early.** `loadEditor("doc")` loads an editor before somebody opens it.

**Without React.** `openEditor` opens a sheet, slides or a whiteboard in the page it's called in. That page has to be all its own, such as a frame of your app's. It has none of the protection of the sandboxed frame that `RelicEditor` makes, so give it an origin and a content security policy that a stranger's file may have.

```ts
import { openEditor } from "@open-relics/react/editor/standalone/whiteboard"
import "@open-relics/react/editor/standalone/whiteboard.css"

const editor = await openEditor({ files, user: "Ana", onChange: save })
editor.update({ files: newer }) // somebody else changed it
editor.close()                  // what was typed last goes to onChange first
```

It takes what `RelicEditor` does of `files`, `host`, `onChange`, `readOnly`, `user`, `theme`, `at`, `onPlace`, `onPicture`, `onSave` and `engineUrl`. `bare` shows only the content, for a picture of it, and `url(ref)` says where a file is by what names it. `onFull` says when slides are presented over the whole page and the frame should be as large as yours. `say(text)` shows a line for a few seconds, and `broken` names a file that can't be read.

## Render a saved grid

A saved grid can render with just the following files and no host callbacks.

```ts
const files = {
  "dashboard.json": JSON.stringify({
    layout: "grid",
    params: { region: null },
    datasets: {},
    panels: [
      { id: "region", type: "filter", data: { values: ["West", "East"] } },
      { id: "orders", type: "metric", title: "Orders", data: {
        value: 30, per: { region: { West: { value: 10 }, East: { value: 20 } } }
      } },
      { id: "sites", type: "table", title: "Sites", data: {
        columns: ["Region", "Orders"], rows: [["West", 10], ["East", 20]],
        match: { region: "Region" }, sort: "-Orders"
      } }
    ]
  })
}
```

Use `<RelicView files={files} />` for an archive, or `<Dashboard model={readGrid(text)} />` when you already have a grid manifest. For a single panel, `<DashboardPanel panel={panel} />` uses its saved data. Pass `data={answer}` when your app has fetched an answer. Panel titles and menus belong to the surrounding card.

## Reuse the widgets in an existing app

Each widget below is a named export. Import `@open-relics/react/dashboard.css` once for a dashboard, or `@open-relics/react/styles.css` when the app also renders complete files. An app using only `Metric` and `Sparkline` can import `@open-relics/react/metric.css`.

| Panel | Components | Integration |
| --- | --- | --- |
| Metric | `MetricPanel`, `Metric`, `Sparkline`, `StatusBadge` | Pass display data to `MetricPanel` or explicit props to `Metric`. A null sample leaves a gap. |
| Chart | `Chart`, `BarChart` | [22 kinds](#charts), all drawn as SVG with no library. Give `Chart` increasing millisecond timestamps in `data.times` and an `onZoom(from, to)` callback for drag selection. |
| Table | `Table` | Object or array rows, meters and statuses. For host sorting, pass already ordered rows and `manualSort={{ by, onSort }}`. Index `bars` by column and supply percentages in input row order. Set `pageSize`, or `data.pageSize`, to show the rows in pages. `data.formats` says how a column shows its numbers and dates, in `host.locale` in a grid. |
| List | `List` | Pass `onAction` to enable approvals. |
| Options | `Options` | Pass `onAction` to enable picks and `imageUrl` to resolve approved images. |
| Tasks | `Tasks`, `TaskList` | Render a read-only snapshot with `Tasks`. Pass `items` and `renderItem` to `TaskList` for native task rows. |
| Note and doc | `TextBlock`, `Markdown` | Wrap the app's own content in `TextBlock`, optionally with `collapseAfterRem`. `DashboardPanel` uses Open Relics Markdown. |
| Link | `LinkCard` | External links are inert until the host supplies `openLink` or a trusted `linkHref` resolver. |
| Diagram | `Diagram` | Pass nodes and edges, optional host geometry in `layout`, or a Mermaid source and `host.renderBlock`. |
| HTML | `HtmlPanel` | Executable content requires a host-owned frame through `host.renderFrame`. |
| Filter | `Filter` | Pass the active value, choices and `onChange`. Supplying `all` adds a button that selects null. Add `DateRange` as a child for a custom period, which gives `2026-12-01/2026-12-15`. A grid shows it for a filter with `kind: "time"` and `custom: true`. `MultiFilter` takes several values, and `SearchFilter` the words somebody types. |

A host that owns the cards can compose the grid with `DashboardGrid`. The first panel in a stack determines placement and width. Use `className` and `stackClassName` to keep existing grid styles, or `groupPanels` for just the grouping logic. A `Chart` is as high as its width asks for, or takes `height`, the pixels for it and its legend, 120 or more. `formatNumber` says the numbers of the axis, and those of the series too unless `formatValue(value, series)` does. If it rounds, give the `decimals` it leaves, and the axis goes by steps it can say.

```tsx
import type { CSSProperties } from "react"
import { DashboardGrid, DashboardPanel, List, Options, type Panel, type WidgetAction } from "@open-relics/react"

export function Report({ panels, decide }: { panels: Panel[], decide?: (panelId: string) => WidgetAction }) {
  return (
    <div className="or-dashboard">
      <DashboardGrid panels={panels} renderPanel={(panel, _stacked, span) => (
        <section className="or-panel" data-type={panel.type} style={{ "--span": span } as CSSProperties}>
          {panel.title && <h3>{panel.title}</h3>}
          {panel.type === "list" ? <List data={panel.data ?? {}} onAction={decide?.(panel.id)} />
            : panel.type === "options" ? <Options data={panel.data ?? {}} onAction={decide?.(panel.id)} />
            : <DashboardPanel panel={panel} />}
        </section>
      )} />
    </div>
  )
}
```

### Charts

`data.kind` is one of `line`, `area`, `bar`, `stacked`, `combo`, `scatter`, `bubble`, `pie`, `donut`, `funnel`, `waterfall`, `histogram`, `box`, `heatmap`, `calendar`, `radar`, `multiples`, `treemap`, `sunburst`, `sankey`, `gantt` and `states`. [The schema](../../schemas/widget.schema.json) says what each has in its data, and [an example](../../examples/dashboard-charts/dashboard.json) has one of each. With no data, or a kind from a later version, a chart says so in place of a drawing.

Each is drawn for the width it has, in your theme's colors, and says its numbers in words to a screen reader. A kind with no axis takes no `onZoom`.

The optional `onAction(action, index, label)` callback receives `ok`, `no`, `pick` or `unpick` for the original item index. Bind the panel ID in a closure when several panels accept actions. The host verifies access, saves the decision and supplies refreshed data. Controls stay disabled while the callback is pending. Only supply URL resolvers for origins and schemes the app allows.

Theme an ancestor with `--or-accent`, `--or-text`, `--or-muted`, `--or-card`, `--or-border`, `--or-positive`, `--or-negative`, `--or-warning`, `--or-action` and `--or-on-action`. Named widget imports let bundlers omit the HTML and Markdown parsers when the app provides its own content.

## Save as Word or PowerPoint

A doc becomes a Word file and slides become a PowerPoint file, written to be edited there: headings are Word's headings, a table is a table, and a slide's text, shapes and drawings are PowerPoint's own rather than a picture of the slide. Each has an entry of its own, so an app that doesn't use one doesn't bundle it.

```ts
import { decodeFiles } from "@open-relics/react"
import { docToDocx } from "@open-relics/react/docx"
import { deckToPptx } from "@open-relics/react/pptx"

async function save(upload: Record<string, string | Uint8Array>) {
  const { files, assetUrl } = decodeFiles(upload)
  const { name, type, bytes, lost } = files["deck.json"] === undefined
    ? await docToDocx(files, { assetUrl })
    : await deckToPptx(files, { assetUrl })
  return { file: new File([bytes as BlobPart], name, { type }), lost }
}
```

| Function | Runs in | What the file has |
| --- | --- | --- |
| `docToDocx` | A browser or Node | Headings, lists, to-dos to tick, tables with their widths, colors and merged cells, callouts, code, footnotes, formulas, links, pictures, dates and choices as Word's own controls. Tabs follow each other, each on a new page, and toggles are open. `page` is `"a4"` or `"letter"`; without it, the computer's region decides |
| `deckToPptx` | A browser, which lays the slides out | Text with its fonts, lists and links, shapes, gradients, shadows, tables, SVG drawings, connectors, pictures, icons, page numbers, notes, steps, transitions and hidden slides. The deck's colors and fonts are the file's theme |

`lost` names what the file doesn't have, by kind and path: a `picture` that can't be read, an `icon` the reader doesn't know, `media` and an `attachment` (their name stays), a `live` part (its title stays, or a still picture), a `diagram` or `formula` that's left as its source, and a `font` that comes with the package. Office files name their fonts, so a font has to be installed where the file is opened. Comments aren't in a Word file yet. On a slide, a skewed box comes out straight, and inner shadows, blend modes, masks over pictures or text, a first line's own style and the cut where a box hides part of its text aren't kept; `lost` doesn't name these.

Pass `drawBlock(kind, source)` to have pictures in place of what neither format can hold. It's called with `"mermaid"` and a diagram's source, or `"live"` or `"embed"` and the HTML of a live part, and returns SVG text, a `Blob` or nothing.

The same as a command, which takes a package's folder or its `.relic` or `.zip`:

```sh
npx --package @open-relics/react open-relics-export path/to/package
```

It writes `<title>.docx` or `<title>.pptx` in the current folder, or the file you name after the package, and says what was left out. `--page letter` sets a Word file's paper and `--force` writes over a file that's there. Slides are laid out by the Chrome, Chromium, Edge or Brave that's installed; `CHROME_PATH` picks another. The package stays on the computer. Only a font that a deck names from Google Fonts is fetched, to measure its lines. In this repository, `npm run export -- path/to/package` builds and runs the command.

## Draw a 3D model

A 3D model (`model.json`) is a draft type, so its fields and this entry can change in any release, and `RelicView` opens its `index.html` as a page. The viewer is a function, with no React in it: it fills an element that has a size.

```tsx
import { useEffect, useRef } from "react"
import { mountModel } from "@open-relics/react/model"
import "@open-relics/react/model.css"

export function Model({ model, read }: { model: object, read: (path: string) => Promise<ArrayBuffer> }) {
  const at = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const view = mountModel(at.current!, { model, read })
    view.catch(console.error)
    return () => { view.then((v) => v.destroy(), () => {}) }
  }, [model, read])
  return <div ref={at} style={{ height: 600 }} />
}
```

`read(path)` gives a file of the package as an `ArrayBuffer`. Keep `model` and `read` the same object from one render to the next. A tab's page needs `frame(file)`, the address the host serves that page at, in the host's own sandbox.

Three.js comes in only for a scene, from `@open-relics/react/model/scene`. To let someone change a part's size, pass `kernel`, which starts [Manifold](https://github.com/elalish/manifold):

```ts
import start from "@open-relics/react/model/manifold"

const kernel = async () => {
  const wasm = await fetch(manifoldUrl) // where the app serves @open-relics/react/model/manifold.wasm
  const k = await start({ wasmBinary: new Uint8Array(await wasm.arrayBuffer()) })
  k.setup()
  return k
}
```

Manifold's loader names Node's own modules for when it runs there, so tell a browser bundler to leave `node:*` alone. The package carries three.js 0.188.0 and meshoptimizer (MIT) and Manifold 4.0.0 (Apache License 2.0), each with its license, rather than depending on them.

## Connect an app

Set `host.scope` to a stable string for the viewer, artifact and version. Changing the scope remounts the reader and cancels pending requests. Keep callbacks stable across renders. Separate stored rows by viewer and artifact in the host as well.

| Host field | Contract |
| --- | --- |
| `rows` | Supply an authorized, immutable snapshot keyed by row path. Sheets read `sheet/shape` and `<tab>/<row>`. Whiteboards read `board/meta`, `board/pages` and `elements/<id>`. Replace the object on change. Omitting the field reads the package's `rows.json`. An empty object means no rows. |
| `assetUrl(path)` | Resolve a package-relative asset from authorized files. Return `undefined` for missing or denied assets. An SVG at a `blob:` address of your app runs its scripts as your app once someone opens it in a tab of its own, so give the `data:` address that `decodeFiles` makes, or one on another origin. |
| `paths` | The path of every file in the package, as `decodeFiles` returns it. A design system's pictures are found by it. |
| `theme` | `"light"` or `"dark"`, as the app is now, for a design system that has both and for what follows one. Without it the reader goes by `--or-text`, which is light in a dark app. |
| `pictureUrl(address)` | Where your page may load a picture from that's at an address on the web: that address, or one of a proxy. Without it, or for `undefined`, the picture's description is shown. |
| `breaks` | `true` for an app where a new line in Markdown is a new line on the page, as in a chat. Otherwise the lines of a paragraph run on. |
| `renderFrame(frame)` | Mount an isolated frame for a page, HTML dashboard, Canvas screen, embedded slide or live block. Return `undefined` for the default preview or `null` to hide the frame. |
| `renderPage(files)` | Earlier page callback, also used for an HTML dashboard when no frame renderer takes over. |
| `renderBlock(kind, source)` | Draw `math`, `inlineMath` or `mermaid`. The default displays source. |
| `openLink(url)`, `draftMessage(text)` | Handle a clicked link or fill the app's composer. Drafting leaves sending to the user. |
| `params`, `onParamsChange(params)` | Restore a grid's filter values from the address and update the address when the user selects another option. Supplied values are controlled by the host. A filter with `multiple` has a list of values, and a search has text. With nothing picked or typed they're `null`, or `[]` and `""` where a query has a rule for them. |
| `ask({ text, panelId, params, about })` | Take a question from a click on a row, on a chart's mark or on a panel's button. `about` has what was clicked. Without it, `draftMessage` gets the text, and with neither there's nothing to click. See [Questions from a panel](#questions-from-a-panel). |
| `loadRows({ panelId, params, from, signal })` | Return `{ rows, more, total }`, the rows after the first `from`, for a table whose data has `more: true`. Without it, the table says how many rows aren't shown. |
| `exportRows({ panelId, title, params, data })` | Make a file of a table with `export: true` and hand it over. `data` has only the rows that are loaded, so get the rest from where they are. |
| `locale` | The language of dates, times and amounts, as in `"pt-BR"`. Default: the browser's. |
| `query({ datasetIds, panelIds, params, signal })` | Return a promise for display data keyed by **panel ID**. Named datasets are deduplicated. Optional panel IDs identify inline queries and markers. Honor the abort signal on filter changes. |
| `readRow(path)`, `writeRow(path, row)` | Read or update a synchronous local cache for `answers/{self}` and `cards/{self}`. Load saved rows before mounting. The app resolves the viewer, syncs changes and handles persistence failures. |

### Executable content

With no adapter, HTML previews project a subset of markup and styles into a shadow root. Scripts, forms and remote assets stay inactive. Slides always use that rendering path. Unsupported styling and custom slide graphics can look different from the original. Live blocks require a frame.

For interactive content the app supplies the sandbox, network restrictions, storage isolation, theme and bridge. Reuse the host's existing runtime. Keep credentials in the app and pass only authorized data into frames. A live block has stricter limits than a page and cannot read sibling files.

| Frame kind | What to open |
| --- | --- |
| `page` | The package's `index.html` and any approved `relic.use` capabilities |
| `dashboard` | `index.html` with the host's `dash` data and drawing runtime |
| `canvas` | The screen at `frame.path`. Call `frame.navigate(packagePath)` for a link to another screen |
| `embed` | The content of one slide's `x-embed` in a separate frame |
| `live` | A doc's HTML attachment or a grid widget's HTML, CSS, JS, data and height in the live-block sandbox |
| `component` | A design system's component: `frame.html`, a whole page, in an `<iframe sandbox="allow-scripts">`. See [Opt into drafts](#opt-into-drafts) |

### Dashboard data

For example, a host can bind the grid to an existing authenticated endpoint. The app chooses the route and response format.

```ts
function reports(artifactId: string, scope: string): Host {
  return {
    scope,
    async query({ datasetIds, panelIds, params, signal }) {
      const response = await fetch(`/api/artifacts/${encodeURIComponent(artifactId)}/panels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetIds, panelIds, params }),
        signal
      })
      if (!response.ok) throw new Error("Report request failed")
      return response.json()
    }
  }
}
```

The server authenticates the viewer, checks access to the artifact and revision, resolves each requested dataset from the trusted definition, validates the filter rules and shapes results for each panel. Keep connector credentials and execution on the server. A missing panel result shows an unavailable state. A rejected batch offers a retry. Saved panels stay usable in both cases.

A panel's data can say why some of it isn't there, in `state: { status, text }`: `denied` for a viewer who may not see it, `slow` for a source that took too long, and `partial` for numbers with some missing, which are drawn under a line that says so. `text` replaces the reader's own words.

`loadRows` and `exportRows` name a panel and its filters, and nothing else. Check both again on the server, as for `query`: somebody can call it with any of them.

### Questions from a panel

A panel can say what a click on it asks, as in `"ask": "Why did {label} change?"`, and have `buttons` with questions of their own.

```ts
const host: Host = {
  ask({ text, panelId, about }) {
    composer.fill(text)          // or send it, where a click may
    composer.context({ panelId, about })
  }
}
```

The words are the file's and its data's, so whoever wrote the dashboard wrote the question. Show it before it's sent, or send it as something that a stranger wrote: with the viewer's own access, and with nothing done because of it that they haven't agreed to.

The grid draws all twelve widget types. Tasks, approvals and option selections display saved state. The host shapes live results, including connector reductions and comparisons. Saved data supports `per` overrides and table `match`. Imported tool calls show the saved answer and timestamp. Unknown widgets stay in the model. [RelicEditor](#let-people-edit-it) edits a grid. Syncing and archiving are host responsibilities.

## Opt into drafts

Set `readers` to replace the default registry. Spread `officialReaders` to extend the standard set.

```tsx
import { officialReaders, quiz } from "@open-relics/react"

export function StudyView({ files, host }: { files: Files, host?: Host }) {
  return <RelicView files={files} host={host} readers={[...officialReaders, quiz]} />
}
```

The opt-in quiz reader supports single and multiple choice, true/false, text and flashcards. Grading uses the answer key in the package. Use the reader for practice where viewers may see the answers. Answers resume by question ID. Unknown question kinds remain in the model and contribute nothing to the score.

`designSystem` is the reader of a design system (`design-system.json`): its colors, type, sizes and shadows in each of its themes, its components, its pictures and its documents. A theme called light or dark follows the app, and a button picks any other. A value is what `tokens.css` says, since that's what something made with the system gets; where the tokens say something else, or can't be used, the page says so.

```tsx
import { useMemo } from "react"
import { RelicView, decodeFiles, designSystem, officialReaders, type Frame } from "@open-relics/react"

const readers = [...officialReaders, designSystem]
// Leave this out and no component runs any code.
const renderFrame = (frame: Frame) => frame.kind === "component"
  ? <iframe title={frame.title} sandbox="allow-scripts" srcDoc={frame.html} />
  : undefined

export function Brand({ upload }: { upload: Record<string, string> }) {
  const { files, assetUrl, paths } = useMemo(() => decodeFiles(upload), [upload])
  return <RelicView files={files} readers={readers} host={{ assetUrl, paths, renderFrame }} />
}
```

With no frame, a component is drawn from its preview's markup and styles, with fields and buttons that can't be used. One that only a script can draw says so, and so does one where a script draws a part of it. In a frame its scripts run. `frame.html` has the package's tokens, bundle, libraries, fonts and pictures inside it, so the frame needs no origin and no server. The reader gives the frame its size and tells it the theme. To be put in, a picture or a font is fetched from the address that `assetUrl` gives, unless that's a `data:` address as `decodeFiles` makes, so a Content Security Policy needs `connect-src` for it, such as `blob:`.

A `srcDoc` page is under your own page's policy too. What's inside it is written into the page or into `data:` addresses, so your policy has to let both through: `'unsafe-inline'` and `data:` for scripts and styles, and `data:` for fonts and pictures. If you'd rather not allow that, serve `frame.html` from an origin of its own.

A component's script can't read your app, its cookies or its storage, and the page's own policy lets it load nothing from the web, apart from the pictures of the package that couldn't be fetched to be put in. Some things no policy stops, so open frames only for packages whose makers you'd trust with these:

- It can read the address of your page, unless the page comes from an origin of its own.
- It can send its own frame to another address. `frame-src 'none'` in your page's policy stops that, and a `srcDoc` page still opens. It can also connect to others by WebRTC.
- It can take the keyboard's focus, and what's typed next goes to it. In Chrome and Safari that takes a click in the component first.
- In Firefox and Safari your app waits while it's busy.

A script in `frame.html` can't import another file of the package by its path or fetch one. If your server already serves a package in a sandbox, open `frame.path` there, with `frame.theme` in `data-theme`, and give the page what [the spec](https://github.com/herval/open-relics) says a host has to. The reader then hears how large the page is from the page itself, by `postMessage`: `{ relic: 1, type: "size", height, wide, window }`. `wide` is how wide it is where that's more than its window, else 0, and `window` how tall its window was then.

`designData(readDesignSystem(files["design-system.json"]), files, host)` gives the same facts as plain values, for a page of your own.

The reader passes [the conformance test](https://github.com/herval/open-relics/tree/main/conformance) for design systems, in frames and without. Its two misses are the script in `frame.html` that imports or fetches a file by its path.

## Add another type

1. Choose a marker and add a schema, a small example and a page fallback for older readers. For a draft, keep the 1.0 marker order unchanged.
2. Implement a parser and a component. The following local extension displays a text file beside a hypothetical `letter.json` marker.

   ```tsx
   import { defineReader } from "@open-relics/react"

   const letter = defineReader({
     marker: "letter.json",
     read(text) {
       const data = JSON.parse(text)
       if (typeof data?.body !== "string") throw new Error("Missing body path")
       return { body: data.body as string }
     },
     View: ({ model, files }) => <article>{files[model.body]}</article>
   })
   ```

   Where `read` or the view throws, the reader's place says "Cannot open letter.json." and the rest of your app goes on.

3. Register the reader with `readers={[...officialReaders, quiz, letter]}`. Stable 1.0 markers always win, even when the host lacks a renderer. Registered drafts follow in array order, then `index.html`. Omitting `quiz` lets a quiz package use the host's page fallback.
4. To share a reader across apps, export the reader and component from [src/index.ts](src/index.ts). Test a valid example, bad input, unknown fields and fallback behavior. See [the quiz parser](src/study.ts), [view](src/quiz.tsx) and [reader tests](test/readers.test.mjs). Both apps can adopt the new export on their own schedule.
