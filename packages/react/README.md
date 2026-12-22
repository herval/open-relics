# @open-relics/react

Render Open Relics 1.0 packages in a React 19 app. The library ships ESM, TypeScript declarations and one stylesheet. React and React DOM come from the app. The package is unpublished.

## Try the readers

Run these commands from the repository root.

```sh
npm ci
npm test
npm run validate
npm run demo
```

Open [demo/index.html](demo/index.html) locally. Try the service filter on **Dashboard**, follow the link from Cart to Pay on **Canvas**, step through **Slides**, inspect the total in **Sheet** and vote on **Page**. [The demo host](demo/main.jsx) uses the repository's examples, synthetic error counts and memory-only progress. [Two small adapters](demo/frames.jsx) run the checked-in poll and signups examples. They have no credentials or access to app data. No server is required.

Run `npm run test:browser --workspace @open-relics/react` to exercise all nine views offline. The tests use an installed Chrome. Set `CHROME_PATH` to select another Chromium executable.

To try the built package in another app, run `npm pack --workspace @open-relics/react` from the root, then run `npm install /path/to/open-relics-react-0.0.0.tgz` in the app.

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
| `deck.json` | `Slides` | Explicit and natural file order, 16:9 or 4:3, isolated slide CSS, grouped fragments, builds and speaker notes |
| `sheet.json` | `Sheet` | Tabs, typed cells, frozen panes, paged rows and saved formula results. No formula execution |
| `board.json` | `Whiteboard` | Pages, ordered shapes, sticky notes, text, sections, connectors, tables, images, strokes and labeled unknown elements |
| `dashboard.json` | `Dashboard` | Grid widgets, filters, saved answers and the host's HTML dashboard frame |
| `doc.md` | `Doc` | CommonMark, GFM tables, tabs, callouts, toggles, chips, attachments, tasks, footnotes and draft prompts |
| `index.html` | `Page` | A host frame for interactive pages or a static preview |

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

For a single panel, import `Metric`, `Sparkline`, `BarChart` or `Table`. For a known grid, render `<Dashboard model={readGrid(text)} />`. The stylesheet accepts `--or-accent`, `--or-text`, `--or-muted`, `--or-card` and `--or-border` on an ancestor.

## Connect an app

Set `host.scope` to a stable string for the viewer, artifact and version. Changing the scope remounts the reader and cancels pending requests. Keep callbacks stable across renders. Separate stored rows by viewer and artifact in the host as well.

| Host field | Contract |
| --- | --- |
| `rows` | Supply an authorized, immutable snapshot keyed by row path. Sheets read `sheet/shape` and `<tab>/<row>`. Whiteboards read `board/meta`, `board/pages` and `elements/<id>`. Replace the object on change. Omitting the field reads the package's `rows.json`. An empty object means no rows. |
| `assetUrl(path)` | Resolve a package-relative asset from authorized files. Return `undefined` for missing or denied assets. |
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
