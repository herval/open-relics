// What a doc's chips can say: the lists in its `choices` blocks, which nobody sees, and what the chips themselves say.

import { choicesIn, type Choices } from "../../markdown.js";
import { sourceOf, type Block, type Code, type Doc } from "./blocks.js";
import { coded, newCode, settled } from "./edits.js";

const isList = (block: Block): block is Code => block.kind === "code" && /^choices\b/.test(block.lang);
export const choicesOf = (doc: Doc): Choices[] => doc.blocks.flatMap((block) => (isList(block) ? choicesIn(sourceOf(block)) : []));
/** Each kind of choice with what it can be, and with what a chip says that isn't in its list. */
export function choicesFor(doc: Doc): Choices[] {
  const out = new Map(choicesOf(doc).map(({ name, options }) => [name, [...options]]));
  for (const [, said, label] of doc.text.matchAll(/\[\[([^[\]\n:]+):[ \t]*([^[\]\n]+)\]\]/g)) {
    const [name, own] = [said.trim(), label.trim()];
    if (!out.has(name)) out.set(name, []);
    const had = out.get(name)!;
    if (!had.some((one) => one.label === own)) had.push({ label: own });
  }
  return [...out].map(([name, options]) => ({ name, options }));
}
const line = ({ name, options }: Choices): string =>
  `${name}: ${options.map(({ label, hue }) => (hue ? `${label}:${hue}` : label)).join(" | ")}`;
/** What a list's name and choices may be: the signs that it's written with aren't in them. */
export const plainLabel = (text: string): string => text.replace(/[|:[\]\n`]/g, " ").replace(/\s+/g, " ").trim();
/** The doc with a list in the place of the one with its name, or beside it when there's none. */
export function withChoices(doc: Doc, now: Choices): Doc {
  const made = line(now);
  for (const block of doc.blocks) {
    if (!isList(block)) continue;
    const lines = sourceOf(block).split("\n");
    const i = lines.findIndex((one) => one.split(":")[0].trim() === now.name);
    if (i < 0) continue;
    lines[i] = made;
    const list = coded(block, lines.join("\n"));
    return settled(doc, doc.blocks.map((b) => (b === block ? list : b)));
  }
  const block = doc.blocks.filter(isList).at(-1);
  if (!block) return settled(doc, [...doc.blocks, newCode("choices", made)]);
  const list = coded(block, `${sourceOf(block).trimEnd()}\n${made}`);
  return settled(doc, doc.blocks.map((b) => (b === block ? list : b)));
}
