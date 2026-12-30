// Slides as the format has them (deck.schema.json): what deck.json says, and what a slide is called. No DOM here.

import { natural } from "../../../paths.js";
import { isObj } from "../../rows.js";
import type { Row, Rows } from "../../rows.js";
import { stylesOf } from "../../styles.js";

export const DECK_JSON = "deck.json";
export const SLIDES_MAX = 500;
const SLIDE_FILE = /^slides\/([A-Za-z0-9_-]{1,64})\.html$/;
export const slideFile = (id: string): string => `slides/${id}.html`;
export const slideId = (path: string): string | null => SLIDE_FILE.exec(path)?.[1] ?? null;

export interface Face {
  family: string;
  files: { src: string; weight: string; style: string; stretch: string }[];
}
export interface Slide {
  id: string;
  html: string;
}
export interface Deck {
  title: string;
  size: [w: number, h: number];
  /** In order: those that deck.json names, then any other there is. */
  slides: Slide[];
  order: string[];
  faces: Face[];
  /** Its stylesheets, and those of the design system that it follows, which go under them. */
  css: string[];
  system: string[];
}
const said = (v: unknown, most: number) =>
  typeof v === "string" || typeof v === "number" ? String(v).slice(0, most) : "";
const only = (v: unknown, what: RegExp) => (what.test(said(v, 20)) ? said(v, 20) : "");

// The fonts it brings. One that's named by a Google Fonts address isn't loaded: nothing is, from the web.
function facesOf(deck: Row): Face[] {
  const out: Face[] = [];
  for (const f of isObj(deck.faces) ? Object.values(deck.faces) : []) {
    if (!isObj(f)) continue;
    const family = said(f.family, 60).trim();
    if (!/^[\p{L}\p{N} _-]+$/u.test(family)) continue;
    const files = (Array.isArray(f.files) ? f.files : [f])
      .filter(isObj)
      .map((x) => ({
        src: said(x.src, 400),
        weight: only(x.weight, /^[\d ]+$/),
        style: only(x.style, /^(normal|italic|oblique)$/),
        stretch: only(x.stretch, /^[\d ]+%?$/),
      }))
      .filter((x) => x.src);
    if (files.length) out.push({ family, files: files.slice(0, 24) });
  }
  return out.slice(0, 32);
}
export function deckFrom(rows: Rows): Deck {
  const file = rows.get(DECK_JSON);
  const deck = isObj(file) ? file : {};
  const texts = [...rows].filter((row): row is [string, string] => typeof row[1] === "string");
  const there = new Map<string, string>();
  for (const [path, html] of rows) {
    const id = slideId(path);
    if (id && typeof html === "string") there.set(id, html);
  }
  const order = orderOf(deck);
  const named = [...new Set(order)].filter((id) => there.has(id));
  const rest = [...there.keys()].filter((id) => !named.includes(id)).sort(natural);
  return {
    title: said(deck.title, 120).trim(),
    size: said(deck.size, 10).replace(/\s/g, "") === "4:3" ? [1440, 1080] : [1920, 1080],
    slides: [...named, ...rest].map((id) => ({ id, html: there.get(id)! })),
    order,
    faces: facesOf(deck),
    ...stylesOf(Object.fromEntries(texts)),
  };
}
export const orderOf = (deck: unknown): string[] =>
  isObj(deck) && Array.isArray(deck.order) ? deck.order.filter((id): id is string => typeof id === "string") : [];

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—" };
Object.assign(NAMED, { ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" });
const plain = (html: string) =>
  html
    .replace(/<br\b[^>]*>|<\/(p|h[1-6]|li|div|td|th|tr)>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
      if (e[0] !== "#") return Object.hasOwn(NAMED, e.toLowerCase()) ? NAMED[e.toLowerCase()] : all;
      const n = /^#x/i.test(e) ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    })
    .replace(/\s+/g, " ")
    .trim();
// What a slide is called: its first heading, else its first words, else its place.
export function slideName(html: string, n: number): string {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(aside|svg|style|script|template|x-embed)\b[\s\S]*?<\/\1>/gi, " ");
  for (const [, , words] of body.matchAll(/<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/gi))
    if (plain(words)) return plain(words).slice(0, 80);
  for (const [, words] of body.matchAll(/<(?:p|li|td|th|div|h[4-6])\b[^>]*>([^<]+)/gi))
    if (/[\p{L}\p{N}]/u.test(plain(words))) return plain(words).slice(0, 80);
  return `Slide ${n}`;
}
