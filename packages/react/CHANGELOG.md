# What's new in @open-relics/react

## 0.3.0

People can edit all seven types, and save slides as PowerPoint files and docs as Word files.

### New

- **Editors.** `RelicEditor` from `@open-relics/react/editor` edits a package of any of the seven types, also while somebody else does. `editorOf(files)` says which editor a package has. The README has [what people can do in each](README.md#let-people-edit-it) and [how an app saves](README.md#save-it).
  - **Docs.** `RelicEditor` edits a doc where its reader would show it, with its tabs, its look and its Markdown, in the design system that it follows.
  - **Dashboards.** `RelicEditor` edits a dashboard's grid: what its panels say, where they are, its filters and its queries.
  - **Pages.** `RelicEditor` edits a page's words, links and pictures in place, and all of its files as text. A dashboard that draws itself is edited the same way.
  - **Canvases.** `RelicEditor` edits a canvas: its screens, what's in each, its notes and its pages.
  - **Sheets.** People can type in cells and write formulas, color cells and their words, merge cells and make charts, with buttons in the bar and in the menus. A chart is dragged and resized on the sheet, and a pane beside it changes its kind, title, series and colors.
  - **Whiteboards.** People can draw, move and change shapes, notes, text, arrows, tables and pictures. They can also add, name, duplicate, reorder and delete pages, and move what's picked to another one.
  - **Slides.** People can pick, move and resize everything on a slide, add and replace pictures, and lay a slide out in another way after seeing it in each. New slides come in eight layouts.
- **Editors in an app's own pages.** An app that has its own pages, comments and saving can use the editors there. The README says [how](README.md#use-the-editors-in-an-apps-own-pages).
  - `as` names the editor for an app that knows what a package is, and `preview` shows a page, a canvas or files as the app does.
  - `doc` adds an app's comments, suggestions, names and tools to a doc, also for somebody who can only read it. `panels` lets an app draw or fill some of a dashboard's panels itself.
  - `readOnly` shows a package that nobody can change. `at` and `onPlace` say where somebody is in it. `onPicture` and `onFile` let an app keep the pictures and files that people add.
  - An app that throws `Refused` in `onChange` has the change taken back, and the person reads why. `mergeFiles` puts somebody's changes into what others saved in between. `loadEditor` loads an editor before it's needed.
  - `openEditor` from `@open-relics/react/editor/standalone/sheet`, `…/slides` and `…/whiteboard` opens an editor in a page of its own, without React.
- **Formulas.** The sheet editor calculates them with `@open-relics/formulas`, a package of its own, since it's 4.5 MB. Without it, people can still edit a sheet, and its formulas keep the values they have.
- **Word and PowerPoint files.** `docToDocx` from `@open-relics/react/docx` and `deckToPptx` from `@open-relics/react/pptx` write files to be edited there. The command `open-relics-export` does the same without an app. The README has [what goes over and what doesn't](README.md#save-as-word-or-powerpoint).
- **Charts.** A dashboard's chart has 18 more kinds: `area`, `combo` (bars with lines), `pie`, `donut`, `funnel`, `waterfall`, `histogram`, `box`, `bubble`, `heatmap`, `calendar`, `radar`, `multiples`, `treemap`, `sunburst`, `sankey`, `gantt` and `states`. Bars can go across, with `horizontal: true`. They need no library, and the dashboard editor makes and changes all of them.
- **Questions.** A click on a table's row, on a chart's mark or on a panel's button can ask the app something, through `host.ask`. The README says [what an app does with one](README.md#questions-from-a-panel).
- **Filters** take several values with `multiple: true`, or words to search for with `kind: "search"`. `MultiFilter` and `SearchFilter` do that in an app's own filters.
- **Tables** show numbers, percentages, amounts of money and dates by `formats`, load more rows with `host.loadRows`, and offer them as a file with `host.exportRows`.
- **Missing data.** A panel says that the viewer has no access, that its source took too long or that some numbers are missing, by its data's `state`.
- **A dashboard's widgets.** `pageSize` shows a table's rows in pages. With `custom: true`, a time filter takes any two dates. `DateRange` and `readRange` do that in an app's own filters, and `Chart` takes `height`, `formatValue` and `decimals`.
- **Pictures and line breaks.** `host.pictureUrl` says where a picture that's on the web may come from, whose description is shown otherwise. With `host.breaks`, a new line in Markdown is one on the page too, as in a chat.
- **Files.** `encodeFiles` gives the bytes of a package's files, to upload or to zip. `decodeFiles` also returns `paths`, the name of every file.

These are drafts, so their fields can change in any release:

- **Sheets** show charts, merged cells, colors and conditional formats.
- **Design systems** (`design-system.json`) have a reader, `designSystem`, which an app registers as it does the quiz. `designData` gives the same as plain values. Once it's registered, `host.renderFrame` can be asked for a frame of the kind `component`. A component's scripts run there and can load nothing from the web. The README has [what they can still do, and what your own policy has to allow](README.md#opt-into-drafts). The reader passes [the conformance test](https://github.com/herval/open-relics/tree/main/conformance) but for one thing: a script in a component's `frame.html` can't import or fetch another file by its path.
- **Slides that follow a design system** have its colors, type, themes and fonts.
- **Docs, sheets, whiteboards and dashboards that follow one** are drawn in its colors, fonts and corners. The system says which are for what in its tokens, under `relic`. None of its CSS goes into your page, and `host.theme` says whether your app is light or dark. A design system's own page lists what it gives them.

### What looks different from 0.2.0

Everything that 0.2.0 exports is still there and takes what it took. These look different:

- **A file that breaks its reader** doesn't take the app down with it. "Cannot open sheet.json." shows in the reader's place, so an error boundary that your app has around it doesn't get that error any more. On a server, your app still does.
- **Fonts that a deck brings** load in every browser, where only Safari had them. With a Content Security Policy, allow what `assetUrl` returns in `font-src`: `data:` with `decodeFiles`. Without that, text shows in the next font of its list, as before.
- **A sheet's numbers** are written in the sheet's language, such as `1234,5` in Portuguese. An amount below zero is `-$310`, where it was `$-310`, and a number without a format has at most 10 decimals. Formats such as `0" kg"` and `#,##0;(#,##0)` are read, and a number in a date's format shows as a date.
- **A whiteboard** opens on the first page of its list, where it always opened Page 1. Its words stay as they're written, so `$10k to $20k` isn't a formula any more. Arrows, pen lines, shapes and colors are drawn as the format says, and SVG pictures show.
- **Markdown** says a few things in docs that it didn't. `\$` and `\@` are plain signs, `$5 and $6` are two prices, `<br>` starts a new line, an empty `- [ ]` is a to-do, and `@ana.` is a person and a period. A to-do's box is where another item has its dot.
- **A chart of a kind that this version doesn't know** says so. It was drawn as a line.
- **A dashboard's lists** show a line that's only words. What's to do has its note, and who it's for.
- **Slides** take the rules of `deck.css` that have a `>` in them or are for `:root`, and each connecting line is where it belongs.
- **A hidden slide**, whose file has `<section hidden>`, isn't in the show, unless all of them are hidden.
- **A page that's drawn without a frame** keeps what its `<html>` says, such as `dir` or `class="dark"`, and leaves out styles that are only for print. Colors with `light-dark()` show, and a line in an SVG is as wide as it says, also with `0` or `2px`.
- **Links of a page that's drawn without a frame** look as the page says they do.
- **A page's background** fills all of what shows it, also in a canvas's screens.
- **A canvas's title** that doesn't say its size is 72 px, where it was 48. A note is as tall as its words take.
- **Words on a color that the file gives** read there: dark on a light fill, and white on a dark one. A doc's labels and a whiteboard's notes and shapes had dark words on any fill. A doc's cells had your app's text color, so in a dark app their words were light on pale fills.
- **A dropdown with broken options** doesn't keep its sheet from opening.

## 0.2.0

- The viewer of 3D models, a draft type: `mountModel` from `@open-relics/react/model`, with `mountScene`, Manifold and a stylesheet beside it.

## 0.1.0

- The first version: readers of all seven Open Relics 1.0 types, a dashboard's widgets for an app's own pages, and a reader of quizzes, a draft type.
