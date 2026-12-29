// The repo's examples, for tests to start from, and its validator, for what they make of them.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = new URL("../../../", import.meta.url);
/** The text of an example's files. */
export const example = (name, ...paths) =>
  Object.fromEntries(paths.map((path) => [path, readFileSync(new URL(`examples/${name}/${path}`, repo), "utf8")]));

const script = fileURLToPath(new URL("scripts/validate.mjs", repo));
/** Each a package's files by path, their text or a `data:` URL. All of them have to be valid. */
export const validate = (...packages) => validateBut(null, ...packages);
/** The same, but for what `but` finds: what somebody may do to a relic all the same. */
export function validateBut(but, ...packages) {
  const dir = mkdtempSync(join(tmpdir(), "open-relics-edited-"));
  try {
    const dirs = packages.map((files, i) => {
      const at = join(dir, String(i));
      for (const [path, value] of Object.entries(files)) {
        mkdirSync(dirname(join(at, path)), { recursive: true });
        const data = /^data:[^,]*;base64,(.*)$/s.exec(value);
        writeFileSync(join(at, path), data ? Buffer.from(data[1], "base64") : value);
      }
      return at;
    });
    const said = spawnSync(process.execPath, [script, ...dirs], { encoding: "utf8", maxBuffer: 1e8 });
    if (said.status === 0) return;
    const wrong = said.stdout.split(/^(?=[✗✓] )/m).flatMap((one) => {
      const [name, ...problems] = one
        .split("\n")
        .filter((line) => /^✗|^ {4}(?!kept, unknown)\S/.test(line) && !but?.test(line));
      return name?.startsWith("✗") && problems.length ? [[name, ...problems].join("\n")] : [];
    });
    if (!but || wrong.length || said.status !== 1)
      assert.fail(`${wrong.length} of ${packages.length} aren't valid:\n${wrong.slice(0, 5).join("\n")}${said.stderr}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
