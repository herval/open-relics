import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RelicView, officialReaders, quiz } from "@open-relics/react";
import "@open-relics/react/styles.css";
import { demoFrame, examples } from "./frames.jsx";
import { designSystem } from "@open-relics/react";

const readers = [...officialReaders, quiz, designSystem];
const titles = {
  "dashboard-grid": ["Dashboard", "API health"],
  "dashboard-html": ["HTML dashboard", ""],
  canvas: ["Canvas", "Checkout redesign"],
  slides: ["Slides", "Q3 plan"],
  "design-system-slides": ["Slides with a brand", "A later boat home"],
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

function Demo() {
  const [active, select] = useState("dashboard-grid");
  const [draft, setDraft] = useState("");
  const frame = active === "page" || active === "dashboard-html";
  const [, title] = titles[active];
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
      {title && <h1>{title}</h1>}
      <div className="example" data-example={active}>
        <RelicView
          files={examples[active]}
          readers={readers}
          host={{ ...host, scope: active, renderFrame: frame ? demoFrame : undefined, draftMessage: setDraft }}
        />
        {active === "doc" && draft && (
          <textarea aria-label="Draft" value={draft} onChange={(e) => setDraft(e.target.value)} />
        )}
      </div>
      <footer>{notes[active] ?? "Sample data"}</footer>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
