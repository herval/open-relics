// The elements in a slide's text, by where they are in it. No DOM: a page has none for its files, nor has a server.

export interface Part {
  readonly from: number;
  readonly to: number;
  readonly name: string;
  readonly text: string;
  /** What's between its tags, and the elements in that. */
  readonly inside: string;
  readonly parts: readonly Part[];
}
export interface Read {
  /** The outermost ones, or those in the only one where that's all of the text. */
  readonly parts: readonly Part[];
  /** The start tags of a layout's boxes. */
  readonly boxes: string;
  /** Where all of their tags are, with the places that nobody has put anything in, in order. */
  readonly layout: readonly (readonly [from: number, to: number])[];
  /** How many tags have no other end. */
  readonly loose: number;
}
const TAGS = /<(\/?)([a-z][^\s/<>]*)[^<>]*>/gi;
const BOX = " data-or-box=";
const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

/** What's in a layout's box counts as in none, so that it can go from one to the other. What's left open is no element. */
export function readElements(text: string): Read {
  type Open = { name: string; tag: string; from: number; start: number; parts: Part[] };
  const open: Open[] = [{ name: "", tag: "", from: 0, start: 0, parts: [] }];
  const layout: [number, number][] = [];
  let [boxes, loose] = ["", 0];
  for (const { 0: tag, 1: ends, 2: like, index } of text.matchAll(TAGS)) {
    const [name, to] = [like.toLowerCase(), index + tag.length];
    if (!ends) open.push({ name, tag, from: index, start: to, parts: [] });
    if (!ends && tag.includes(BOX)) boxes += tag;
    if (!ends && !VOID.has(name)) continue;
    let i = open.length - 1;
    while (i && open[i].name !== name) i--;
    loose += i ? open.length - 1 - i : 1;
    if (!i) continue;
    const { tag: says, from, start, parts } = open[i];
    open.length = i;
    const inside = text.slice(start, Math.max(start, index));
    const isBox = says.includes(BOX);
    if (isBox) layout.push([from, start], [index, to]);
    else if (!inside && says.includes(' data-or-new="layout"')) layout.push([from, to]);
    open[i - 1].parts.push(...(isBox ? parts : [{ from, to, name, text: text.slice(from, to), inside, parts }]));
  }
  loose += open.length - 1;
  layout.sort(([a], [b]) => a - b);
  const [{ parts }] = open;
  return { parts: parts.length === 1 && parts[0].text === text.trim() ? parts[0].parts : parts, boxes, layout, loose };
}
/** Without the boxes of a layout, and the empty places in them. */
export function withoutBoxes(text: string, { layout }: Read): string {
  let [out, at] = ["", 0];
  for (const [from, to] of layout) {
    out += text.slice(at, from).trimEnd();
    at = to;
  }
  return out + text.slice(at);
}
