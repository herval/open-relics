# @open-relics/react

Embed a dashboard grid or a draft practice quiz in a React 19 app. The library ships ESM, TypeScript declarations and one stylesheet. React comes from the app. The package is unpublished.

## Try both readers

Run these commands from the repository root.

```sh
npm ci
npm test
npm run validate
npm run demo
```

Open [demo/index.html](demo/index.html) locally. The build bundles the repository's [grid](../../examples/dashboard-grid) and [quiz](../../examples/quiz) examples. Change the service to redraw the error chart, or click **p95 (ms)** to sort the saved table. Under **Quiz**, answer a question, review a card, switch to the dashboard and return. Progress lasts until reload. [The demo host](demo/main.jsx) supplies synthetic chart values and keeps rows in memory. No server is required.

To try the built package in another app, run `npm pack --workspace @open-relics/react` from the root, then run `npm install /path/to/open-relics-react-0.0.0.tgz` in the app.

## Render a package

```tsx
import { RelicView, dashboard, quiz, type Files, type Host } from "@open-relics/react"
import "@open-relics/react/styles.css"

const readers = [dashboard, quiz]

export function Artifact({ files, host }: { files: Files, host?: Host }) {
  return <RelicView files={files} readers={readers} host={host} />
}
```

The app unpacks the archive, enforces file limits, validates the package and supplies a map of paths to UTF-8 text. For example, a saved grid can render with just the following files and no host callbacks.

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

For a single panel, import `Metric`, `Sparkline`, `BarChart` or `Table`. For a known package type, render `<Dashboard model={readGrid(text)} />` or `<Quiz model={readQuiz(text)} />` directly. Give direct views a React key per viewer, artifact and revision. The stylesheet accepts `--or-accent`, `--or-text`, `--or-muted`, `--or-card` and `--or-border` on an ancestor.

## Connect an app

Set `host.scope` to a stable string for the viewer, artifact and version. Changing the scope remounts the reader and cancels pending requests. Keep callbacks stable across renders. Separate stored rows by viewer and artifact in the host as well.

| Callback | Contract |
| --- | --- |
| `query({ datasetIds, params, signal })` | Return a promise for display data keyed by **panel ID**. The request deduplicates dataset IDs. One dataset can feed several panels. Honor the abort signal on filter changes. |
| `readRow(path)`, `writeRow(path, row)` | Read or update a synchronous local cache for `answers/{self}` and `cards/{self}`. Load saved rows before mounting. The app resolves the viewer, syncs changes and handles persistence failures. |
| `renderPage(files)` | Optionally return the host's sandboxed page viewer for an `index.html` fallback. The library never evaluates package HTML. |

For example, a host can bind the grid to an existing authenticated endpoint. The app chooses the route and response format.

```ts
function reports(artifactId: string, scope: string): Host {
  return {
    scope,
    async query({ datasetIds, params, signal }) {
      const response = await fetch(`/api/artifacts/${encodeURIComponent(artifactId)}/panels`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ datasetIds, params }),
        signal
      })
      if (!response.ok) throw new Error("Report request failed")
      return response.json()
    }
  }
}
```

The server authenticates the viewer, checks access to the artifact and revision, resolves each requested dataset from the trusted definition, validates the filter rules and shapes results for each panel. Keep connector credentials and execution on the server. A missing panel result shows an unavailable state. A rejected batch offers a retry. Saved panels stay usable in both cases.

The first grid reader supports string choices, metrics with sparklines, grouped bars and sortable tables. Saved data supports `per` overrides and table `match`. Other widget types remain in the parsed model. Inline queries, HTML dashboards, advanced shapes, thresholds and editing are outside this release.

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

3. Register the reader with `readers={[dashboard, quiz, letter]}`. Stable 1.0 markers always win, even when the host lacks a renderer. Registered drafts follow in array order, then `index.html`. Omitting `quiz` lets a quiz package use the host's page fallback.
4. To share a reader across apps, export the reader and component from [src/index.ts](src/index.ts). Test a valid example, bad input, unknown fields and fallback behavior. See [the quiz parser](src/study.ts), [view](src/quiz.tsx) and [reader tests](test/readers.test.mjs). Both apps can adopt the new export on their own schedule.
