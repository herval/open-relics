// Which words of a page go together: what a press on some of them changes. No React.

const BLOCKS =
  "address,article,aside,blockquote,details,dialog,div,dl,dt,dd,fieldset,figcaption,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,menu,nav,ol,p,pre,section,summary,table,ul,iframe,video";
/** A line by what it is, whatever's in it. */
const LINE = "h1,h2,h3,h4,h5,h6,p,li,dt,dd,td,th,caption,figcaption,blockquote,pre,summary,legend,address";
const LISTS = "ul,ol,menu";
/** What no words can be typed in where they are. */
const NOT = "svg,math,select,textarea,input,video,audio,canvas,iframe,object,embed,img,hr,meter,progress";
/** What a change to the words around it would write as it's drawn, and not as the file has it. */
const KEPT = "script,style,link,template,noscript,[data-or-instead]";

/** Whether all there is in `line` is `el`. */
export function only(el: Element, line: Element): boolean {
  for (let at = el; at !== line; at = at.parentElement!) {
    const rest = [...at.parentElement!.childNodes].filter((n) => n !== at && n.nodeType !== 8 && (n.nodeType !== 3 || /\S/.test(n.nodeValue!)));
    if (rest.length) return false;
  }
  return true;
}
/**
 * What a copy, a move or a delete is of, for what was pressed: a cell goes with its row, a word in a drawing with that, and a
 * link that's a line with the line.
 */
export function partOf(el: Element): Element {
  const whole = el.closest("svg") ?? el.closest("tr");
  if (whole) return whole;
  const line = el.closest(LINE);
  return line && only(el, line) ? line : el;
}

/** Whether it has no words of its own: those in it are in other elements. */
export const bare = (el: Element): boolean => ![...el.childNodes].some((n) => n.nodeType === 3 && /\S/.test(n.nodeValue!));
const flows = (el: Element): boolean => !el.querySelector(BLOCKS);
const plain = (list: Element): boolean =>
  [...list.children].every((li) => li.localName === "li") &&
  ![...list.querySelectorAll(BLOCKS)].some((x) => !x.matches(`li,${LISTS}`));

/** What a press on `at` changes: the line it's in, or the whole list, where that's one of lines. Null: nothing. */
export function lineAt(at: Element, body: Element): HTMLElement | null {
  if (at.closest(NOT)) return null;
  let box = at;
  while (box !== body && bare(box)) {
    if (!box.parentElement || !body.contains(box.parentElement)) return null;
    // Words are in it, and not where the press was.
    if (box.matches(LINE) && flows(box) && box.textContent!.trim()) break;
    box = box.parentElement;
  }
  if (box === body) return null;
  // The rest of the line that a link in it is on, say.
  for (let up = box.parentElement; up && up !== body && flows(up); up = up.parentElement)
    if (!bare(up) || up.matches(LINE)) box = up;
  // A link that's all of it is typed in by itself: at its end, what's typed is in it then.
  const link = at.closest("a");
  if (link && box.contains(link) && only(link, box)) return link.querySelector(KEPT) ? null : link;
  for (let list = box.closest(LISTS); list && body.contains(list) && list !== body && plain(list); list = list.parentElement!.closest(LISTS))
    box = list;
  return box.querySelector(KEPT) ? null : (box as HTMLElement);
}

const seesIn = (doc: Document): ((el: Element) => boolean) => {
  const seen = new Map<Element, boolean>();
  const shows = (el: Element): boolean => {
    const known = seen.get(el);
    if (known !== undefined) return known;
    const is = doc.defaultView!.getComputedStyle(el).opacity !== "0" && (!el.parentElement || shows(el.parentElement));
    seen.set(el, is);
    return is;
  };
  return shows;
};
/** What's at a place, from the top down, but for what nobody sees: a menu that's closed is there too. */
export const shownAt = (doc: Document, x: number, y: number): Element[] => doc.elementsFromPoint(x, y).filter(seesIn(doc));
/** What a press can change that comes next after `from` in the page, or before it: a line, a picture, a word in a drawing. */
export function nextFrom(from: Element, body: Element, step: 1 | -1): Element | null {
  const doc = body.ownerDocument;
  const shows = seesIn(doc);
  const sees = (el: Element) => el.getClientRects().length > 0 && doc.defaultView!.getComputedStyle(el).visibility === "visible" && shows(el);
  const all = doc.createTreeWalker(body, 1);
  all.currentNode = from;
  for (;;) {
    const at = (step > 0 ? all.nextNode() : all.previousNode()) as Element | null;
    if (!at || at === body) return null;
    const words = !at.matches("script,style,template,noscript,option") && !bare(at);
    const on = at.matches("img,input,textarea") || (words && at.closest("svg")) ? at : words ? lineAt(at, body) : null;
    // A picture in a line comes after the line.
    if (on && on !== from && !(step > 0 && on.contains(from)) && sees(on)) return on;
  }
}
/** Whether it has words of its own right there. */
export function saysAt(el: Element, x: number, y: number): boolean {
  const range = el.ownerDocument.createRange();
  return [...el.childNodes].some((n) => {
    if (n.nodeType !== 3 || !/\S/.test(n.nodeValue!)) return false;
    range.selectNodeContents(n);
    return [...range.getClientRects()].some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom);
  });
}
