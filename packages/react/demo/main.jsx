import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { RelicView, officialReaders, quiz } from "@open-relics/react";
import { RelicEditor, editorOf } from "@open-relics/react/editor";
import "@open-relics/react/styles.css";
import { demoFrame, examples } from "./frames.jsx";
import { designSystem } from "@open-relics/react";

const readers = [...officialReaders, quiz, designSystem];
const titles = {
  "dashboard-grid": ["Dashboard", "API health"],
  "dashboard-charts": ["Every chart", "Harbor Coffee, 2026"],
  "dashboard-html": ["HTML dashboard", ""],
  canvas: ["Canvas", "Checkout redesign"],
  slides: ["Slides", "Q3 plan"],
  "design-system-slides": ["Slides with a brand", "A later boat home"],
  "design-system-doc": ["Doc with a brand", "Winter timetable"],
  "design-system-dashboard": ["Dashboard with a brand", "Harbor today"],
  sheet: ["Sheet", "Project budget"],
  "sheet-charts": ["Sheet with charts", "Harbor Coffee"],
  whiteboard: ["Whiteboard", "Checkout flow"],
  doc: ["Doc", ""],
  page: ["Page", ""],
  quiz: ["Quiz", "Open Relics in five questions"],
  "design-system": ["Design system", "Harbor"],
};
const notes = { quiz: "Draft format · Progress clears on reload", "design-system": "Draft format" };
const rows = new Map();
const byService = {
  api: [19, 28, 21, 32, 16, 7],
  web: [8, 3, 6, 11, 8, 3],
  worker: [4, 7, 3, 2, 4, 9],
};

// Every file here is text, so the one kind of picture is a drawing.
const packed = Object.assign({}, ...Object.values(examples));
const host = {
  assetUrl: (path) => (/\.svg$/.test(path) && packed[path] ? "data:image/svg+xml," + encodeURIComponent(packed[path]) : undefined),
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

// What the sheet editor calculates formulas with (build.mjs).
let engine;
const loadEngine = () =>
  (engine ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "./build/engine.js";
    script.onload = () => resolve(window.ENGINE);
    script.onerror = () => reject(new Error("engine.js is missing: build the demo again."));
    document.head.append(script);
  }));

function Demo() {
  const [active, select] = useState("dashboard-grid");
  const [draft, setDraft] = useState("");
  const [packages, keep] = useState(examples);
  const [editing, edit] = useState(false);
  const [engineUrl, setEngine] = useState();
  const frame = active === "page" || active === "dashboard-html";
  const [, title] = titles[active];
  const files = packages[active];
  const editor = editorOf(files);
  const sheet = editor === "sheet";
  useEffect(() => {
    if (editing && sheet) loadEngine().then(setEngine);
  }, [editing, sheet]);
  const shown = { ...host, scope: active, renderFrame: frame ? demoFrame : undefined, draftMessage: setDraft };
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
      {(title || editor) && (
        <div className="title">
          {title ? <h1>{title}</h1> : <span />}
          {editor && (
            <button type="button" className="or-button" onClick={() => edit(!editing)}>
              {editing ? "Done" : "Edit"}
            </button>
          )}
        </div>
      )}
      <div className="example" data-example={active}>
        {editor && editing && (!sheet || engineUrl) ? (
          <RelicEditor
            key={active}
            engineUrl={engineUrl}
            files={files}
            onChange={(files) => keep((all) => ({ ...all, [active]: files }))}
            host={{ ...shown, openLink: (url) => window.open(url, "_blank", "noopener") }}
            user="You"
          />
        ) : (
          <RelicView files={files} readers={readers} host={shown} />
        )}
        {(active === "doc" || active === "dashboard-charts") && draft && (
          <textarea aria-label="Draft" value={draft} onChange={(e) => setDraft(e.target.value)} style={active === "doc" ? undefined : { position: "sticky", bottom: 12, zIndex: 1 }} />
        )}
      </div>
      <footer>{notes[active] ?? "Sample data"}</footer>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
