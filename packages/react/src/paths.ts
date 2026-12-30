// Names in order, with the numbers in them as numbers: e9 before e10.
export const natural = new Intl.Collator("en", { numeric: true }).compare;

// Paths passed to host code are always package relative. ../ is allowed in a
// link only while resolving from a nested file and cannot escape the package.
export function resolvePath(ref: string, from = ""): string | undefined {
  let path;
  try {
    path = decodeURIComponent(ref.split(/[?#]/, 1)[0]);
  } catch {
    return;
  }
  if (!path || /[\\:\u0000-\u001f]/.test(path) || path.startsWith("//")) return;
  const parts = path.startsWith("/") ? [] : from.split("/").slice(0, -1);
  for (const name of path.split("/")) {
    if (!name || name === ".") continue;
    if (name === "..") {
      if (!parts.length) return;
      parts.pop();
      continue;
    }
    if (name.startsWith(".") || name === "node_modules") return;
    parts.push(name);
  }
  return parts.join("/") || undefined;
}
