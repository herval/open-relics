import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RelicView, dashboard, quiz } from "@open-relics/react";
import "@open-relics/react/styles.css";
import grid from "../../../examples/dashboard-grid/dashboard.json";
import study from "../../../examples/quiz/quiz.json";

const readers = [dashboard, quiz];
const files = { dashboard: { "dashboard.json": JSON.stringify(grid) }, quiz: { "quiz.json": JSON.stringify(study) } };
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
  const [active, select] = useState("dashboard");
  return (
    <>
      <header>
        <strong>Open Relics</strong>
        <nav aria-label="Examples">
          <button aria-pressed={active === "dashboard"} onClick={() => select("dashboard")}>
            Dashboard
          </button>
          <button aria-pressed={active === "quiz"} onClick={() => select("quiz")}>
            Quiz
          </button>
        </nav>
      </header>
      <h1>{active === "dashboard" ? grid.title : study.title}</h1>
      <RelicView files={files[active]} readers={readers} host={host} />
      <footer>{active === "dashboard" ? "Sample data" : "Draft format · Progress clears on reload"}</footer>
    </>
  );
}
createRoot(document.getElementById("root")).render(<Demo />);
