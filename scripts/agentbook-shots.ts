// The screenshots in spec/shots: each package in examples/ opened in a throwaway agentbook, the reference
// implementation, through its UI tests' harness (a server of its own and a headless Chrome).
// Run from an agentbook checkout, then convert:
//   cd ~/dev/agentbook && AGENTBOOK_SHOT_DIR=/tmp/shots node ~/dev/open-relics/scripts/agentbook-shots.ts
//   for f in /tmp/shots/*.png; do cwebp -quiet -q 86 -m 6 "$f" -o spec/shots/$(basename "$f" .png).webp; done
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { start, sleep, until } = await import(path.resolve(process.cwd(), "test/harness-chrome.ts"));
const EX = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "examples");
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const filesOf = (dir: string, skip: string[] = []) => {
  const out: Record<string, string> = {};
  const walk = (d: string, pre = "") => {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n), rel = pre + n;
      if (fs.statSync(p).isDirectory()) walk(p, rel + "/");
      else if (!skip.includes(rel)) out[rel] = b64(fs.readFileSync(p));
    }
  };
  walk(path.join(EX, dir));
  return out;
};

const t = await start("relic-shots", 5460, 10, () => ({ AGENTBOOK_MACHINE: "studio" }));
const me = t.cookie;
const log = (k: string, r: any) => console.log(k, r.status, r.id || "", JSON.stringify(r.error || r.value || "").slice(0, 200));
const made: Record<string, string> = {};
const voters: [string, string][] = [];

// Page: the poll, with its rules under agentbook's file name, and its question as a row.
{
  const files = filesOf("page", ["rows.json"]);
  files["agentbook.json"] = files["relic.json"];
  const r = await t.req("POST", "/api/pages/artifact", { cookie: me, body: { files, title: "Lunch poll" } });
  log("page", r);
  made.page = `#/pages/${r.id}`;
  const rows = JSON.parse(fs.readFileSync(path.join(EX, "page/rows.json"), "utf8"));
  for (const [p, data] of Object.entries(rows)) log("row " + p, await t.req("POST", `/api/pages/${r.id}/use`, { cookie: me, body: { op: "db.set", args: { path: p, data } } }));
  for (const [who, pick] of [["ana", "Tacos"], ["ben", "Ramen"], ["cleo", "Tacos"], ["dev", "Salad"]]) {
    const c = (await t.req("POST", "/api/auth/test-person", { body: { username: who, display_name: who[0].toUpperCase() + who.slice(1) } })).cookie as string;
    await t.req("POST", `/api/people/${who}/contact`, { cookie: me, body: { act: "ask" } });
    await t.req("POST", "/api/people/oscar/contact", { cookie: c, body: { act: "yes" } });
    log("member " + who, await t.req("POST", `/api/pages/${r.id}/contributors`, { cookie: me, body: { user: who } }));
    voters.push([c, pick]);
  }
  voters.push([me, "Tacos"]);
}
for (const [id, dir, title, skip] of [["canvas", "canvas", "Checkout redesign", ["index.html"]], ["slides", "slides", "Q3 plan", []], ["sheet", "sheet", "Launch budget", []], ["whiteboard", "whiteboard", "Checkout flow", []]] as [string, string, string, string[]][]) {
  const r = await t.req("POST", "/api/pages/artifact", { cookie: me, body: { files: filesOf(dir, skip), title } });
  log(id, r);
  made[id] = `#/pages/${r.id}`;
}
// Doc: the example's doc.md with its attachment.
{
  const text = fs.readFileSync(path.join(EX, "doc/doc.md"), "utf8");
  const r = await t.req("POST", "/api/procs/box-1/notes", { body: { title: "Launch plan", text: text.replace(/^# Launch plan\n\n/, ""), files: { "budget.csv": b64(fs.readFileSync(path.join(EX, "doc/files/budget.csv"))) } } });
  log("doc", r);
  made.doc = `#/notes/${r.id}`;
}
// Dashboard: the grid example's panels as agentbook widgets, with numbers in place of its Datadog query.
{
  const widgets = [
    { id: "uptime", type: "metric", title: "Uptime", width: "third", data: { value: "99.95", unit: "%", change: "+0.02", good: "up", vs: "last week", series: [99.9, 99.92, 99.95, 99.97, 99.95, 99.96, 99.95] } },
    { id: "p95", type: "metric", title: "p95 latency", width: "third", data: { value: "212", unit: "ms", change: "-8%", good: "down", vs: "last week", series: [240, 236, 228, 230, 221, 215, 212] } },
    { id: "rate", type: "metric", title: "Error rate", width: "third", data: { value: "0.31", unit: "%", change: "+0.04", good: "down", vs: "last week", series: [0.22, 0.25, 0.27, 0.24, 0.29, 0.33, 0.31] } },
    { id: "errors", type: "chart", title: "Errors by hour", width: "two-thirds", data: { kind: "bar", x: ["09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20"], series: [{ name: "api", values: [12, 18, 15, 31, 44, 38, 27, 22, 64, 41, 19, 14] }] }, thresholds: { warn: 50, bad: 200 } },
    { id: "slow", type: "table", title: "Slowest endpoints", width: "third", data: { columns: ["Endpoint", "p95 (ms)", "Status"], rows: [["GET /cart", 412, { status: "warn", text: "slow" }], ["POST /pay", 220, { status: "ok", text: "fine" }], ["GET /orders", 188, { status: "ok", text: "fine" }], ["GET /search", 164, { status: "ok", text: "fine" }]], sort: "-p95 (ms)" } },
  ];
  const r = await t.req("POST", "/api/procs/box-1/pages", { body: { title: "API health", widgets } });
  log("dashboard", r);
  made.dashboard = `#/pages/${r.id}`;
}
// Live block: a calculator inside a doc, as a figure.
{
  const BLOCK = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;font:15px/1.5 system-ui,sans-serif;color:#10131a;background:transparent}
[data-theme=dark] body{color:#e8ebf1}
.c{padding:18px 20px;border:1px solid color-mix(in srgb,currentColor 16%,transparent);border-radius:12px;display:grid;grid-template-columns:1fr auto;gap:6px 18px;align-items:center}
label{font-weight:600}input{grid-column:1/-1;width:100%;accent-color:#e3452a}
.big{font-size:34px;font-weight:700;letter-spacing:-.02em}.m{opacity:.65;font-size:13px}
</style><div class="c"><label for="n">Seats</label><output id="out" class="m"></output><input type="range" id="n" min="1" max="60"><div><div class="big" id="cost"></div><div class="m">a month, at $12 a seat, 10% off past 20</div></div></div>
<script>
const n = document.getElementById("n");
const draw = () => { const s = (agentbook.state || { seats: 24 }).seats; n.value = s; document.getElementById("out").textContent = s + " seats"; const c = s * 12 * (s > 20 ? 0.9 : 1); document.getElementById("cost").textContent = "$" + c.toLocaleString("en-US", { maximumFractionDigits: 0 }); };
n.addEventListener("input", () => { agentbook.setState({ seats: +n.value }); draw(); });
agentbook.onState(draw); draw();
</script>`;
  const r = await t.req("POST", "/api/procs/box-1/notes", { body: { title: "Pricing", text: "How the bill grows with the team. Drag to try a size; what you set stays with the doc for everyone.\n\n![What it costs](files/cost.html)\n\nPast 20 seats, every seat is 10% off.", files: { "cost.html": b64(BLOCK) } } });
  log("live", r);
  made.live = `#/notes/${r.id}`;
}

// Each person votes in the page, as they would.
const seen: string[] = [];
for (const [c, pick] of voters) {
  const vt = await t.openTab(c, 1200, 800);
  await vt.go(made.page);
  const f = await t.frame(/api\/artifact/, seen);
  if (!f) { console.log("no frame"); continue; }
  seen.push(f.id);
  await until(() => f.js(`[...document.querySelectorAll("button")].some((b) => b.textContent.includes(${JSON.stringify(pick)}))`), 8000);
  console.log("voted", pick, await f.js(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent.includes(${JSON.stringify(pick)})); b.click(); return true; })()`));
  await sleep(700);
}
const tab = await t.openTab(undefined, 1440, 900);
await tab.go(made.doc);
await sleep(1500);
console.log("banner", await tab.js(`(() => { const el = [...document.querySelectorAll("body *")].find((e) => e.children.length < 8 && /Install agentbook as an app/.test(e.textContent || "") && e.querySelector("button")); if (!el) return "none"; const bs = [...el.querySelectorAll("button")]; bs[bs.length - 1].click(); return bs.map((b) => b.getAttribute("aria-label") || b.textContent).join("|"); })()`));
await sleep(800);
for (const [id, hash] of Object.entries(made)) {
  await tab.go(hash);
  await sleep(id === "slides" || id === "canvas" || id === "whiteboard" ? 5000 : 3500);
  await tab.shot(id);
  console.log("shot", id, hash);
}
await t.stop();
process.exit(0);
