# Open Relics

An open format for what AI agents and people make together: docs, apps, canvases, slides, sheets, whiteboards and dashboards. One package works in any host that implements the spec: a chat product, a workspace, an IDE, a phone app.

Spec 1.0 · MIT licensed · © 2026 Herval Freire. agentbook and Telepatia are its first users, and the reference implementations come from agentbook, where every type below is in use today.

- **Spec:** [`spec/index.html`](spec/index.html), an interactive page with the rules, diagrams and live examples. Open it in a browser; it needs no network.
- **Schemas:** [`schemas/`](schemas), JSON Schema 2020-12, one per file the spec defines.
- **Examples:** [`examples/`](examples), one small valid package per type.
- **Validator:** `npm install`, then `npm run validate` for every example, or `node scripts/validate.mjs [package …]` for your own. Checks packages against the schemas and the rules a schema can't say.

## Types

A package's type is its first marker file, in this order.

| Type | Marker | What it holds |
| --- | --- | --- |
| Canvas | `canvas.json` | Screens laid out side by side, each an HTML file, to pan, zoom and open one at a time |
| Slides | `deck.json` | `deck.css` and `slides/<id>.html`, one `<section>` each on a 1920×1080 canvas, notes in `<aside>` |
| Sheet | `sheet.json` | Tabs and typed columns; cells are rows (`rows.json`), formulas with their last value |
| Whiteboard | `board.json` | Shapes, notes, text, sections, arrows, tables, pictures and pen lines, one row per element |
| Dashboard | `dashboard.json` | Named datasets and filters with rules, drawn by its own HTML or on a grid of widgets |
| Doc | `doc.md` | Markdown with extensions (chips, callouts, toggles, formulas, Mermaid, files, ask blocks); tabs and files beside it |
| App | none (`index.html`) | Any HTML page, sandboxed with no network, asking the host for abilities (`relic.use("db")`) |

## Packages

- A folder, or a ZIP of one named `.relic` or `.zip`. Paths are relative and `/`-separated: no `..`, no dotfiles, no `node_modules`.
- Up to 512 files and 48 MB. A host must accept at least that much.
- No network at run time. Web pieces (a CDN script, a Google font) are fetched once when the package is written and kept under `_web/<host>/…`.
- Reserved names: `relic.json` (optional manifest: title, icon, capabilities, row rules, provenance; hosts also read a legacy `agentbook.json`), `rows.json` (initial rows), `comments.json` (optional comments module), `_blob/<id>.<ext>` (uploads), `_web/`.
- Rows: JSON objects at paths that alternate collection and id (`votes/ana`). 256 KB a row, 25,000 rows, 64 MB in all. Who reads and writes where is set by rules on four levels, `view < interact < admin < owner`, and `{self}` for each viewer's own part.

## Conformance

| Level | Does |
| --- | --- |
| Reader | Opens a package of a type and draws it as the spec says. Keeps what it doesn't understand. |
| Editor | Also changes it and saves it back, within the type's rules and limits, without losing fields it doesn't know. |
| Host | Also runs the sandbox (no network, no cookies, `localStorage` per viewer), the bridge (`relic.use`: `db`, `user`, `self`, `assets`, `downloads`), rows with their rules, live-block state and the theme. |

A host may implement some types and not others; it says which.

## License

MIT. See [LICENSE](LICENSE).
