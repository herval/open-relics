import { drawingPen, split } from "./css.js";

// Fonts that only some computers have, and the one of Office's that's closest. Any other keeps its name.
const closest = new Map(
  Object.entries({
    Arial:
      "sans-serif,system-ui,ui-sans-serif,ui-rounded,-apple-system,blinkmacsystemfont,helvetica,helvetica neue,sf pro,sf pro text,sf pro display,liberation sans",
    "Times New Roman": "serif,ui-serif,times,new york,liberation serif",
    "Courier New": "monospace,ui-monospace,courier,sf mono,menlo,monaco,liberation mono",
  }).flatMap(([name, others]) => others.split(",").map((other) => [other, name])),
);
const sample = "mmmMMMwwwlli0123456789&@";

export function createFonts(declared: Iterable<string>) {
  const own = new Map(Array.from(declared, (name) => [name.toLowerCase(), name]));
  const chosen = new Map<string, string>();
  const kinds = new Map<string, "sans" | "serif" | "mono">();
  const width = (font: string, words = sample) => {
    const pen = drawingPen();
    pen.font = "72px " + font;
    return pen.measureText(words).width;
  };
  const here = (name: string) => ["monospace", "serif"].some((other) => width(`"${name}",${other}`) !== width(other));
  /** The first font of a CSS list that there is, by the name it has in Office. */
  function choose(list: string) {
    let name = chosen.get(list);
    if (name) return name;
    const names = split(list).map((each) => each.replace(/^["']|["']$/g, ""));
    for (const each of names) {
      const known = closest.get(each.toLowerCase()) ?? own.get(each.toLowerCase());
      name = known ?? (here(each) ? each : undefined);
      if (name) break;
    }
    name ??= "Times New Roman";
    chosen.set(list, name);
    if (!kinds.has(name)) {
      const last = closest.get(names[names.length - 1]?.toLowerCase());
      const even = width(`"${name}",serif`, "iiii") === width(`"${name}",serif`, "mmmm");
      kinds.set(name, even ? "mono" : last === "Times New Roman" ? "serif" : "sans");
    }
    return name;
  }
  return { choose, kind: (name: string) => kinds.get(name) ?? "sans" };
}
export type Fonts = ReturnType<typeof createFonts>;
