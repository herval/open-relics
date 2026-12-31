// whole.mjs <rounds>: all of layout-browser.mjs, again and again.
import { createRequire } from "node:module";
process.on("unhandledRejection", (e) => console.log("  and", String(e?.stack).slice(0, 500)));
const browser = await createRequire(import.meta.url)("playwright-core").chromium.launch({ channel: "chrome" });
const { layoutTest } = await import("./layout-browser.mjs");
let bad = 0;
for (let i = 1; i <= Number(process.argv[2]); i++) {
  const t = Date.now();
  try {
    await layoutTest(browser);
    console.log(`round ${i} ok in ${Math.round((Date.now() - t) / 1000)} s`);
  } catch (e) {
    bad++;
    console.log(`round ${i} BAD in ${Math.round((Date.now() - t) / 1000)} s`, String(e.stack).slice(0, 900));
  }
}
console.log(`whole file: ${bad} bad of ${process.argv[2]}`);
process.exit(0);
