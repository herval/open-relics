// Browser test harness. Each render reuses the same root, as an app would.
import { createRoot } from "react-dom/client";
import { RelicView, officialReaders, quiz } from "@open-relics/react";

const root = createRoot(document.querySelector("main"));
const rows = new Map();
const requests = (window.requests = []);
const query = (request) => new Promise((resolve, reject) => requests.push({ request, resolve, reject }));
window.openFiles = (files, scope) => {
  const host = {
    scope,
    query,
    readRow: (key) => rows.get(scope + "/" + key),
    writeRow: (key, row) => rows.set(scope + "/" + key, row),
    renderFrame: () => undefined,
  };
  root.render(<RelicView files={files} host={host} readers={[...officialReaders, quiz]} />);
};
