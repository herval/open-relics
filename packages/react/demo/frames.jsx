// These two tiny adapters are only for the poll and signups examples, as they are or edited here.
// A real host serves authorized packages from the host's own isolated runtime.
export const examples = EXAMPLES;
function poll(rows) {
  let report = () => {};
  const db = {
    doc(path) {
      return {
        onSnapshot(fn) {
          fn({ exists: !!rows[path], data: () => rows[path] });
        },
        set(value) {
          if (path !== "votes/guest") return;
          rows[path] = value;
          report();
        },
      };
    },
    collection(name) {
      return {
        onSnapshot(fn) {
          report = () =>
            fn({
              docs: Object.entries(rows)
                .filter(([key]) => key.startsWith(name + "/"))
                .map(([path, row]) => ({
                  id: path.split("/")[1],
                  data: () => row,
                })),
            });
          report();
        },
      };
    },
  };
  const user = { me: async () => ({ id: "guest" }) };
  window.relic = { use: async (name) => (name === "db" ? db : name === "user" ? user : null) };
}

function signups(csv) {
  const [headers, ...lines] = csv.trim().split(/\r?\n/);
  const columns = headers.split(",");
  const rows = lines.map((line) => Object.fromEntries(line.split(",").map((v, i) => [columns[i], v])));
  rows.columns = columns;
  let params = { plan: "all" };
  let redraw = () => {};
  window.dash = {
    data: () => ({ status: "ok", data: rows }),
    params: () => params,
    setParams(change) {
      params = { ...params, ...change };
      redraw();
    },
    draw(name, draw) {
      redraw = () =>
        document.querySelectorAll("[data-draw]").forEach((el) => {
          if (el.dataset.draw === name) draw(el);
        });
      redraw();
    },
  };
}

const policy =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'\">";
export function demoFrame({ files, kind, title }) {
  if (kind !== "page" && kind !== "dashboard") return null;
  const [setup, input] = kind === "page" ? [poll, JSON.parse(files["rows.json"])] : [signups, files["data/signups.csv"] ?? ""];
  const script =
    "<script>(" + setup.toString() + ")(" + JSON.stringify(input).replaceAll("<", "\\u003c") + ")</script>";
  // Somebody may have changed the page, its head too.
  const [, before, rest] = /^([^]*?<head>)?([^]*)$/.exec(files["index.html"]);
  const html = (before ?? "<!doctype html>") + policy + script + rest;
  return (
    <iframe title={title} sandbox="allow-scripts" referrerPolicy="no-referrer" className="sample-frame" srcDoc={html} />
  );
}
