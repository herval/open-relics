// What's drawn of a file isn't the file: some of it would do something, or load something. What drawing changes in an element
// says what it was, and `unmark` puts that back.

const WAS = "data-or-was-";
export function put(el: Element, name: string, value: string | null): void {
  const had = el.getAttribute(name);
  if (had === value) return;
  try {
    if (!el.hasAttribute(WAS + name)) el.setAttribute(WAS + name, had === null ? "" : `=${had}`);
  } catch {
    return; // A name that only a slip in the HTML makes ("=x"), which does nothing.
  }
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}
/** What the file has there, whatever's drawn. */
export function inFile(el: Element, name: string): string | null {
  const was = el.getAttribute(WAS + name);
  return was === null ? el.getAttribute(name) : was ? was.slice(1) : null;
}
/** As it was before that. */
export function putBack(el: Element, name: string): void {
  const was = el.getAttribute(WAS + name);
  if (was === null) return;
  el.removeAttribute(WAS + name);
  if (was) el.setAttribute(name, was.slice(1));
  else el.removeAttribute(name);
}
/**
 * What's only drawn: a picture that isn't there, what shows though its script never came, what's pointed at, and picked, and
 * a drawing whose rules are its own.
 */
export const DRAWN = ["data-or-gone", "data-or-seen", "data-or-over", "data-or-on", "data-or-apart"];
export function unmark(el: Element): void {
  for (const e of [el, ...el.querySelectorAll("*")]) {
    for (const name of DRAWN) e.removeAttribute(name);
    for (const { name } of [...e.attributes]) if (name.startsWith(WAS)) putBack(e, name.slice(WAS.length));
  }
}

/* ---------- names ---------- */

// A field of a form that's called "remove" is what `form.remove` is then, and a picture called "body" is `document.body`. So
// in an editor those are called something else, which they aren't in the file.
export const CALLED_AS = "data-or-called-";
const CALLED = "button,embed,fieldset,form,iframe,img,input,object,output,select,textarea";
let own: readonly object[] | undefined;
const isOwn = (name: string): boolean => {
  own ??= [document.implementation.createHTMLDocument(""), document.createElement("form")];
  return own.some((one) => name in one);
};
/** What was read, with no name in it that would be taken for one of the browser's own. */
export function renamed<T extends Document | DocumentFragment>(all: T): T {
  const from = all.nodeType === 9 ? Document.prototype : DocumentFragment.prototype;
  const { getAttribute, setAttribute, removeAttribute } = Element.prototype;
  for (const el of from.querySelectorAll.call(all, CALLED))
    for (const by of ["id", "name"]) {
      const name = getAttribute.call(el, by);
      if (!name || !isOwn(name)) continue;
      setAttribute.call(el, CALLED_AS + by, name);
      removeAttribute.call(el, by);
    }
  return all;
}
/** Some of its HTML as the file has it. */
export const asCalled = (html: string): string => html.replace(new RegExp(`\\b${CALLED_AS}(id|name)=`, "g"), "$1=");
/** Its rules, for those as well that are called something else in it. */
export function forCalled(css: string, root: Element): string {
  const ids = [...root.querySelectorAll(`[${CALLED_AS}id]`)].map((el) => el.getAttribute(`${CALLED_AS}id`)!);
  if (!ids.length && !root.querySelector(`[${CALLED_AS}name]`)) return css;
  const by = /\[\s*(id|name)\s*([~|^$*]?=\s*(?:"[^"\n]*"|'[^'\n]*'|[\w-]+)\s*[is]?\s*)\]/gi;
  const all = css.replace(by, `:is($&,[${CALLED_AS}$1$2])`);
  const some = new Set(ids.filter((id) => /^[a-z][\w-]*$/i.test(id)));
  if (!some.size) return all;
  const hashed = new RegExp(`(?<!url\\(\\s*["']?)#(${[...some].join("|")})(?![\\w-])`, "g");
  return all.replace(hashed, `:is($&,[${CALLED_AS}id="$1"])`);
}

/** What would do something, or show it otherwise than a reader does. */
export const ACTIVE = /^on|^(contenteditable|autofocus|popover|srcset|accesskey|inert)$/i;
