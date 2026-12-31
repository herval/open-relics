// run.mjs <root> <file> <rounds> <rate> <at once> [scenario…]: scenarios of a browser test again and again in slowed pages, and
// what the frame heard before one fails.
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { createRequire } from "node:module";
const [root, file, rounds, rate, once, ...names] = process.argv.slice(2);
const T = new URL(`file://${root}/packages/react/test/`);
const require = createRequire(new URL("browser.mjs", T));
const pw = require("playwright-core");
const browser = await pw.chromium.launch({ channel: "chrome" });
const logs = new Map(); // of each page
const open = browser.newPage.bind(browser);
const watch = () => {
  const of = (x) => (x === window ? "window" : x === document ? "document" : `${x?.localName ?? x?.nodeName}${x?.id ? "#" + x.id : ""}${x?.getAttribute?.("aria-label") ? `[${x.getAttribute("aria-label").slice(0, 24)}]` : ""}`);
  const where = window === top ? "page" : "frame";
  const say = (what) => console.debug(`~${where} ${Math.round(performance.now())} ${what}`);
  for (const type of ["pointerdown", "pointerup", "pointercancel", "click", "contextmenu", "touchstart", "touchend", "touchcancel", "keydown", "mousedown", "mouseup", "gotpointercapture", "lostpointercapture", "selectionchange"])
    addEventListener(type, (e) => say(`${type} ${of(e.composedPath()[0])}${e.key ? " " + e.key : ""}${e.pointerType ? " " + e.pointerType : ""} late ${Math.round(performance.now() - e.timeStamp)}${e.clientX === undefined ? "" : ` at ${Math.round(e.clientX)},${Math.round(e.clientY)}`}${type === "selectionchange" ? ` "${String(getSelection()).slice(0, 30)}"` : ""}`), true);
  addEventListener("click", (e) => setTimeout(() => say(`${e.defaultPrevented ? "prevented " : ""}click over, has the keyboard: ${document.hasFocus()} ${of(document.activeElement)}`)), true);
  for (const type of ["focus", "blur"]) addEventListener(type, (e) => say(`${type} ${of(e.target)}`), true);
  new MutationObserver((all) => {
    for (const m of all) {
      for (const n of m.addedNodes) if (n.classList?.contains("pop")) say(`+ ${n.className}`);
      for (const n of m.removedNodes) if (n.classList?.contains("pop")) say(`- ${n.className}`);
      if (m.target.id === "pick" && m.type === "childList") say(`bar's buttons are new`);
      if (m.target.id === "pick" && m.type === "attributes") say(`bar ${m.target.hidden ? "hidden" : m.target.style.cssText}`);
      if (m.target.id === "stage" && m.type === "childList") say("slide drawn");
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "style"] });
};
browser.newPage = async (options) => {
  const page = await open(options);
  const log = [];
  if (process.env.ALL) page.on("close", () => console.log(`=== a page\n${log.join("\n")}`));
  logs.set(page, log);
  page.on("console", (m) => m.text().startsWith("~") && log.push(m.text().slice(1)));
  await page.addInitScript(watch);
  if (Number(rate) > 1) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(rate) });
    page.on("frameattached", async (frame) => {
      try {
        const own = await page.context().newCDPSession(frame);
        await own.send("Emulation.setCPUThrottlingRate", { rate: Number(rate) });
      } catch {}
    });
  }
  return page;
};
let text = readFileSync(new URL(file, T), "utf8");
for (const [from, to] of JSON.parse(process.env.EDIT ?? "[]")) {
  if (!text.includes(from)) throw new Error(`Not in it: ${from}`);
  text = text.replace(from, () => to);
}
const cut = text.indexOf("  await Promise.all([", text.lastIndexOf("\n  }\n", text.indexOf("  console.log(", text.lastIndexOf("Promise.all"))));
const own = new URL(file, T).href;
const url = new URL(`scratch-${process.pid}.mjs`, import.meta.url);
writeFileSync(
  url,
  text.slice(0, cut).replaceAll("import.meta.url", JSON.stringify(own)).replace(/from "esbuild"/, () => `from ${JSON.stringify("file://" + require.resolve("esbuild"))}`).replace(/"(\.\.?\/[\w/-]+\.(?:mjs|js))"/g, (_, f) => JSON.stringify(new URL(f, T).href)) +
    `\n  return { ${names.map((n, i) => `s${i}: () => ${n}`).join(", ")} };\n}\n`,
);
const m = await import(url);
unlinkSync(url);
const all = Object.values(await Object.values(m).find((f) => typeof f === "function")(browser));
const count = names.map(() => ({ ok: 0, bad: 0 }));
const [say, shown] = [[], new Set()];
let left = Number(rounds);
const lane = async () => {
  while (left-- > 0)
    await Promise.all(
      all.map(async (run, i) => {
        const before = new Set(logs.keys());
        try {
          await run();
          count[i].ok++;
        } catch (e) {
          count[i].bad++;
          const line = String(e.stack).split("\n").find((l) => l.includes("scratch-") && /at async (finger|\w+) /.test(l)) ?? "";
          say.push([names[i], String(e.message).slice(0, 160).replace(/\n/g, " "), line.trim().replace(/^.*scratch-\d+\.mjs/, "")]);
          for (const [page, log] of logs) {
            if (before.has(page) || page.isClosed() || shown.size > 5) continue;
            const id = `${names[i]} ${say.length}`;
            shown.add(id);
            console.log(`--- ${id}: ${say.at(-1).slice(1).join(" ")}\n${log.slice(-45).join("\n")}`);
          }
        }
        for (const page of [...logs.keys()]) if (!before.has(page) && page.isClosed()) logs.delete(page);
      }),
    );
};
const start = Date.now();
await Promise.race([Promise.all(Array.from({ length: Number(once) }, lane)), new Promise((late) => setTimeout(late, 520_000))]);
console.log(names.map((n, i) => `${n}: ${count[i].ok} ok, ${count[i].bad} bad`).join("; "), `in ${Math.round((Date.now() - start) / 1000)} s at ${rate}x`);
for (const one of say) console.log("  ", one.join(" | "));
await browser.close();
process.exit(0);
