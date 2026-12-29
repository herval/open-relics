import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RelicView, officialReaders, quiz } from "@open-relics/react";
import { RelicEditor, editorOf } from "@open-relics/react/editor";
import "@open-relics/react/styles.css";
import { demoFrame, examples } from "./frames.jsx";

const readers = [...officialReaders, quiz];
const titles = {
  "dashboard-grid": ["Dashboard", "API health"],
  "dashboard-html": ["HTML dashboard", ""],
  canvas: ["Canvas", "Checkout redesign"],
  slides: ["Slides", "Q3 plan"],
  sheet: ["Sheet", "Project budget"],
  "sheet-charts": ["Sheet with charts", "Harbor Coffee"],
  whiteboard: ["Whiteboard", "Checkout flow"],
  doc: ["Doc", ""],
  page: ["Page", ""],
  quiz: ["Quiz", "Open Relics in five questions"],
};
const rows = new Map();
const byService = {
  api: [19, 28, 21, 32, 16, 7],
  web: [8, 3, 6, 11, 8, 3],
  worker: [4, 7, 3, 2, 4, 9],
};

const host = {
  // The example supplies a fixed series for each service. No connector or network.
  async query({ datasetIds, params }) {
    if (!datasetIds.includes("errors") || !Object.hasOwn(byService, params.service)) return {};
    return {
      errors: {
        x: ["09h", "10h", "11h", "12h", "13h", "14h"],
        series: [{ name: params.service, values: byService[params.service] }],
      },
    };
  },
  readRow: (path) => rows.get(path),
  writeRow: (path, value) => rows.set(path, value),
};

function Demo() {
  const [active, select] = useState("dashboard-grid");
  const [draft, setDraft] = useState("");
  const [packages, keep] = useState(examples);
  const [editing, edit] = useState(false);
  const frame = active === "page" || active === "dashboard-html";
  const [, title] = titles[active];
  const files = packages[active];
  const editor = editorOf(files);
  return (
    <>
      <header>
        <strong>Open Relics</strong>
        <nav aria-label="Examples">
          {Object.entries(titles).map(([name, [label]]) => (
            <button key={name} aria-pressed={active === name} onClick={() => select(name)}>
              {label}
            </button>
          ))}
        </nav>
      </header>
      {title && (
        <div className="title">
          <h1>{title}</h1>
          {editor && (
            <button type="button" className="or-button" onClick={() => edit(!editing)}>
              {editing ? "Done" : "Edit"}
            </button>
          )}
        </div>
      )}
      <div className="example" data-example={active}>
        {editor && editing ? (
          <RelicEditor
            files={files}
            onChange={(files) => keep((all) => ({ ...all, [active]: files }))}
            host={{ scope: active, openLink: (url) => window.open(url, "_blank", "noopener") }}
            user="You"
          />
        ) : (
          <RelicView
            files={files}
            readers={readers}
            host={{ ...host, scope: active, renderFrame: frame ? demoFrame : undefined, draftMessage: setDraft }}
          />
        )}
        {active === "doc" && draft && (
          <textarea aria-label="Draft" value={draft} onChange={(e) => setDraft(e.target.value)} />
        )}
      </div>
      <footer>{active === "quiz" ? "Draft format · Progress clears on reload" : "Sample data"}</footer>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
