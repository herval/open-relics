# @open-relics/react

Render Open Relics 1.0 packages in a React 19 app. The library ships ES modules, TypeScript declarations and CSS. The app provides React 19 and React DOM 19 as peer dependencies.

## Install

For a published version, run this command in your app.

```sh
npm install @open-relics/react
```

For local testing before publication, run `npm ci` and `npm run test:package` in the Open Relics repository root. In the app, run `npm install /path/to/open-relics-react-0.2.0.tgz` with the generated file.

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

Open [demo/index.html](demo/index.html) locally. Try the service filter on **Dashboard**, follow the link from Cart to Pay on **Canvas**, step through **Slides**, inspect the total in **Sheet** and vote on **Page**. [The demo host](demo/main.jsx) uses the repository's examples, synthetic error counts and memory-only progress. [Two small adapters](demo/frames.jsx) run the checked-in poll and signups examples. They have no credentials or access to app data. No server is required.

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
| `board.json` | `Whiteboard` | Pages, ordered shapes, sticky notes, text, sections, connectors, tables, images, strokes and labeled unknown elements |
| `dashboard.json` | `Dashboard` | Grid widgets, filters, saved answers and the host's HTML dashboard frame |
| `doc.md` | `Doc` | CommonMark, GFM tables, tabs, callouts, toggles, chips, attachments, tasks, footnotes and draft prompts |
| `index.html` | `Page` | A host frame for interactive pages or a static preview |

A deck that follows a design system, a draft, carries a copy of it in `ds/<name>/` and names that in `relic.json`. The reader puts the copy's `tokens.css` under `deck.css`, with its fonts, and `data-theme` on a slide or a part of one picks a theme. The PowerPoint file has the same colors and names the same fonts.

Fonts that a package brings are loaded by your document, since most browsers read none in a shadow tree. They go in under names that nothing else has, so a package can't change your app's text, and go out with the view. `assetUrl` is asked for font files as for pictures, and a Content Security Policy needs `font-src` for what it returns: `data:` with `decodeFiles`.

The app unpacks the archive, enforces file limits, validates the package and supplies a map of paths to UTF-8 text. For a byte map or an agentbook-style base64 upload, convert once when the artifact loads. `decodeFiles` treats every string as base64, decodes text as UTF-8 and provides a resolver for package images, fonts and media. Pass already decoded text directly as `files`.

```tsx
function openUpload(upload: Record<string, string | Uint8Array>, host: Host) {
  const { files, assetUrl } = decodeFiles(upload)
  return <RelicView files={files} host={{ ...host, assetUrl }} />
}
```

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
| Chart | `Chart`, `BarChart` | Line, grouped bar, stacked bar and scatter. Give `Chart` increasing millisecond timestamps in `data.times` and an `onZoom(from, to)` callback for drag selection. |
| Table | `Table` | Object or array rows, meters and statuses. For host sorting, pass already ordered rows and `manualSort={{ by, onSort }}`. Index `bars` by column and supply percentages in input row order. |
| List | `List` | Pass `onAction` to enable approvals. |
| Options | `Options` | Pass `onAction` to enable picks and `imageUrl` to resolve approved images. |
| Tasks | `Tasks`, `TaskList` | Render a read-only snapshot with `Tasks`. Pass `items` and `renderItem` to `TaskList` for native task rows. |
| Note and doc | `TextBlock`, `Markdown` | Wrap the app's own content in `TextBlock`, optionally with `collapseAfterRem`. `DashboardPanel` uses Open Relics Markdown. |
| Link | `LinkCard` | External links are inert until the host supplies `openLink` or a trusted `linkHref` resolver. |
| Diagram | `Diagram` | Pass nodes and edges, optional host geometry in `layout`, or a Mermaid source and `host.renderBlock`. |
| HTML | `HtmlPanel` | Executable content requires a host-owned frame through `host.renderFrame`. |
| Filter | `Filter` | Pass the active value, choices and `onChange`. Supplying `all` adds a button that selects null. |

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
| `assetUrl(path)` | Resolve a package-relative asset from authorized files. Return `undefined` for missing or denied assets. |
| `paths` | The path of every file in the package, as `decodeFiles` returns it. A design system's pictures are found by it. |
| `theme` | `"light"` or `"dark"`, as the app is now, for a design system that has both. Without it the reader goes by `--or-text`, which is light in a dark app. |
| `renderFrame(frame)` | Mount an isolated frame for a page, HTML dashboard, Canvas screen, embedded slide or live block. Return `undefined` for the default preview or `null` to hide the frame. |
| `renderPage(files)` | Earlier page callback, also used for an HTML dashboard when no frame renderer takes over. |
| `renderBlock(kind, source)` | Draw `math`, `inlineMath` or `mermaid`. The default displays source. |
| `openLink(url)`, `draftMessage(text)` | Handle a clicked link or fill the app's composer. Drafting leaves sending to the user. |
| `params`, `onParamsChange(params)` | Restore a grid's filter values from the address and update the address when the user selects another option. Supplied values are controlled by the host. |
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

The grid draws all twelve widget types. Tasks, approvals and option selections display saved state. The host shapes live results, including connector reductions and comparisons. Saved data supports `per` overrides and table `match`. Imported tool calls show the saved answer and timestamp. Unknown widgets stay in the model. Editing, syncing and archiving are host responsibilities.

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

With no frame, a component is drawn from its preview's markup and styles, with fields and buttons that can't be used, and one that only a script can draw says so. In a frame its scripts run. `frame.html` has the package's tokens, bundle, libraries, fonts and pictures inside it and a policy that lets it load nothing else, so the frame needs no origin and no server. A script there has nothing of your app's or the viewer's, but it can send its own frame to another address: `frame-src 'none'` in your page's policy stops that, and a `srcDoc` page still opens. The reader gives the frame its size and tells it the theme. To be put in, a picture or a font is fetched from the address that `assetUrl` gives, unless that's a `data:` address as `decodeFiles` makes, so a Content Security Policy needs `connect-src` for it, such as `blob:`. A `srcDoc` page is under your own page's policy too. Where that has no `'unsafe-inline'` for scripts, serve `frame.html` from an origin of its own instead.

A script in `frame.html` can't import another file of the package by its path or fetch one. If your server already serves a package in a sandbox, open `frame.path` there, with `frame.theme` in `data-theme`, and give the page what [the spec](https://github.com/herval/open-relics) says a host has to. For a frame that says no height, the reader hears `{ relic: 1, type: "size", height }` from it.

`designData(readDesignSystem(files["design-system.json"]), files, host)` gives the same facts as plain values, for a page of your own.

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

3. Register the reader with `readers={[...officialReaders, quiz, letter]}`. Stable 1.0 markers always win, even when the host lacks a renderer. Registered drafts follow in array order, then `index.html`. Omitting `quiz` lets a quiz package use the host's page fallback.
4. To share a reader across apps, export the reader and component from [src/index.ts](src/index.ts). Test a valid example, bad input, unknown fields and fallback behavior. See [the quiz parser](src/study.ts), [view](src/quiz.tsx) and [reader tests](test/readers.test.mjs). Both apps can adopt the new export on their own schedule.
