import { field } from "./data.js";
import type { Files } from "./registry.js";

function designOf(files: Files) {
  try {
    return field(JSON.parse(files["relic.json"] ?? "{}"), "design");
  } catch {
    /* A relic.json that can't be read names none. */
  }
}

/**
 * The folder of the design system's copy that a package follows, as its relic.json says. A package is drawn from that
 * copy alone, so it looks the same whatever becomes of the system.
 */
export function followed(files: Files): string | undefined {
  const at = field(designOf(files), "files");
  if (
    typeof at === "string" &&
    /^ds\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(at) &&
    Object.hasOwn(files, at + "/tokens.css")
  )
    return at;
}

/** The theme it stays in, for one with no element of its own to say that on. */
export function themeSaid(files: Files) {
  const theme = field(designOf(files), "theme");
  return typeof theme === "string" ? theme : undefined;
}
