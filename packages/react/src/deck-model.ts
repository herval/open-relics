import { jsonObject, text } from "./data.js";
import { natural } from "./paths.js";
import type { Files } from "./registry.js";

export function readDeck(source: string) {
  const raw = jsonObject(source);
  const order = raw.order ?? [];
  if (
    !Array.isArray(order) ||
    !order.every((s): s is string => typeof s === "string" && /^[a-z0-9_-]{1,64}$/i.test(s)) ||
    new Set(order).size !== order.length
  )
    throw Error("Invalid slide order.");
  if (raw.size !== undefined && raw.size !== "4:3" && raw.size !== "16:9") throw Error("Invalid slide size.");
  return { raw, order, width: raw.size === "4:3" ? 1440 : 1920, title: text(raw.title, "Slides") };
}
export type Deck = ReturnType<typeof readDeck>;
/** Whether a slide is kept out of the show, as its file says it (`<section hidden>`). It's asked of all of them at once. */
export function isHidden(html: string): boolean {
  const [, says = ""] = /<section(?=[\s/>])((?:"[^"]*"|'[^']*'|[^'">])*>)/i.exec(html.replace(/<!--[\s\S]*?-->/g, "")) ?? [];
  return /[\s/]hidden(?=[\s=/>])/i.test(says.replace(/"[^"]*"|'[^']*'/g, '""'));
}
export function slideOrder(deck: Deck, files: Files) {
  const known = new Set(deck.order);
  const rest = Object.keys(files).flatMap((path) => {
    const id = /^slides\/([a-zA-Z0-9_-]{1,64})\.html$/.exec(path)?.[1];
    return id && !known.has(id) ? [id] : [];
  });
  return [...deck.order, ...rest.sort(natural)];
}
