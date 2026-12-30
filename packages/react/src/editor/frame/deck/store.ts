// A deck while it's edited: its slides in order, and what makes other ones of them.

import { Live, Refused } from "../../live.js";
import { applied, orderBack, orderMended } from "../../rows.js";
import type { RowChanges, Rows } from "../../rows.js";
import { DECK_JSON, SLIDES_MAX, deckFrom, orderOf, slideFile, slideId } from "./rules.js";
import type { Deck } from "./rules.js";

const slidesIn = (rows: Rows): number => [...rows.keys()].filter((path) => slideId(path)).length;
export class Store extends Live {
  #of: Rows | null = null;
  #deck!: Deck;
  // The slides that were added here (true) or taken out.
  #mine = new Map<string, boolean>();

  get now(): Deck {
    if (this.#of !== this.rows) [this.#of, this.#deck] = [this.rows, deckFrom(this.rows)];
    return this.#deck;
  }
  protected override fit(rows: Rows, patch: RowChanges, back: boolean): RowChanges {
    const now = applied(rows, patch);
    const [had, has] = [slidesIn(rows), slidesIn(now)];
    if (has > SLIDES_MAX && has > had) throw new Refused(`A deck holds up to ${SLIDES_MAX} slides.`);
    if (!has && had) throw new Refused("A deck has a slide at least.");
    for (const path of Object.keys(patch)) {
      const id = slideId(path);
      if (id && now.has(path) !== rows.has(path)) this.#mine.set(id, now.has(path));
    }
    if (!back || !patch[DECK_JSON]) return patch;
    const order = orderOf(rows.get(DECK_JSON));
    return { ...patch, [DECK_JSON]: orderBack(patch[DECK_JSON], order, (id) => now.has(slideFile(id))) };
  }
  protected override mend(was: Rows): RowChanges {
    const [now, had] = [this.rows, was].map((rows) => orderOf(rows.get(DECK_JSON)));
    const order = orderMended(now, had, this.#mine, (id) => this.rows.has(slideFile(id)));
    return order ? { [DECK_JSON]: { set: { order } } } : {};
  }
}

const ordered = (order: string[]): RowChanges => ({ [DECK_JSON]: { set: { order } } });
const ids = (deck: Deck) => deck.slides.map((s) => s.id);
export function added(deck: Deck, id: string, html: string, after: string): RowChanges {
  const order = ids(deck);
  order.splice(order.indexOf(after) + 1, 0, id);
  return { [slideFile(id)]: { put: html }, ...ordered(order) };
}
export function moved(deck: Deck, id: string, to: number): RowChanges {
  const order = ids(deck).filter((x) => x !== id);
  order.splice(Math.max(0, to), 0, id);
  return order.join() === ids(deck).join() ? {} : ordered(order);
}
export const removed = (deck: Deck, id: string): RowChanges => ({
  [slideFile(id)]: null,
  ...(deck.order.includes(id) ? ordered(deck.order.filter((x) => x !== id)) : {}),
});
export const rewritten = (id: string, html: string): RowChanges => ({ [slideFile(id)]: { put: html } });
