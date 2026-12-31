// What's put over an editor: menus, a panel beside what it's about, and a word when something couldn't be done. One at a time
// is open, and it goes with Escape, a press anywhere else, or the window losing the keyboard.

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const DRAWN: Record<string, string> = {
  undo: '<path d="M9 14 4.5 9.5 9 5"/><path d="M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3"/>',
  redo: '<path d="m15 14 4.5-4.5L15 5"/><path d="M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3"/>',
  down: '<path d="M7.5 10.5 12 15l4.5-4.5"/>',
  next: '<path d="M10.5 7.5 15 12l-4.5 4.5"/>',
  back: '<path d="M13.5 7.5 9 12l4.5 4.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  filter: '<path d="M4 6h16M7.5 12h9M10.5 18h3"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
// More of them, a frame's own.
export const draws = (more: Record<string, string>): void => void Object.assign(DRAWN, more);
export const icon = (name: string, size = 18): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DRAWN[name]}</svg>`;
export function iconButton(name: string, label: string, run: () => void): HTMLButtonElement {
  const b = el("button", "ib");
  b.type = "button";
  b.title = label;
  b.setAttribute("aria-label", label);
  b.innerHTML = icon(name);
  b.onclick = run;
  return b;
}

// The key of a shortcut: the letter on it, or where that's of another alphabet (Russian, Greek) the one that's there on a
// keyboard with Latin letters.
const THERE: Record<string, string> = { BracketLeft: "[", BracketRight: "]" };
export const keyOf = (e: KeyboardEvent): string =>
  (
    (/^\p{L}$/u.test(e.key) && !/\p{Script=Latin}/u.test(e.key) && (/^Key(.)$/.exec(e.code)?.[1] ?? THERE[e.code])) ||
    e.key
  ).toLowerCase();
export const MAC = /mac|iphone|ipad/i.test(navigator.platform);
/** A shortcut, as a menu says it. */
export const shortcut = (k: string, shift = false): string =>
  MAC ? `${shift ? "⇧" : ""}⌘${k}` : `Ctrl+${shift ? "Shift+" : ""}${k}`;
// One that's for what a keyboard is putting together (Japanese, Chinese), Safari's last one too, which says it's over.
export const composes = (e: KeyboardEvent): boolean => e.isComposing || e.keyCode === 229;

// Whether a finger pressed last. A click doesn't say so itself in Safari.
let finger = false;
addEventListener("pointerdown", (e) => (finger = e.pointerType === "touch"), true);
export const byFinger = (): boolean => finger;

/* ---------- a panel ---------- */

export interface At {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
let open: { box: HTMLElement; close: () => void } | null = null;
let home: () => void = () => {};
// Where the keyboard goes once one is closed.
export const homeBy = (f: () => void): void => void (home = f);
export const shut = (): void => open?.close();
export const isOpen = (): boolean => !!open;
// `box` beside a place on the screen: under it, or over it where there's more room. It has the keyboard while it's open.
// `closes`: it's about to go, `away` where that's because something else was pressed, and not with Escape or by what's in it.
export function panel(at: At, box: HTMLElement, closes?: (away: boolean) => void): void {
  shut();
  box.classList.add("pop");
  box.tabIndex = -1;
  document.body.append(box);
  const place = () => {
    const { width, height } = box.getBoundingClientRect();
    const [w, h] = [innerWidth - 8, innerHeight - 8];
    const under = at.bottom + height <= h || at.bottom < h - at.top;
    box.style.left = `${Math.max(8, Math.min(at.left, w - width))}px`;
    box.style.top = `${under ? Math.min(at.bottom, Math.max(8, h - height)) : Math.max(8, at.top - height)}px`;
  };
  const outside = (e: Event) => !box.contains(e.target as Node) && close(false);
  // Escape closes it wherever the keyboard is by then: what had it may be gone. Tab goes round in it.
  const key = (e: KeyboardEvent) => {
    if (composes(e)) return;
    if (e.key === "Tab") {
      const all = [...box.querySelectorAll<HTMLElement>("button,input")].filter((x) => x.offsetParent);
      const [first, last] = [all[0], all.at(-1)];
      const at = document.activeElement;
      if (at !== (e.shiftKey ? first : last) && at !== box && box.contains(at)) return;
      (e.shiftKey ? last : first)?.focus();
    } else if (e.key === "Escape") close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const away = () => close(false);
  const me = { box, close: (): void => close() };
  function close(back = true): void {
    if (open !== me) return;
    open = null;
    closes?.(!back);
    box.remove();
    document.removeEventListener("pointerdown", outside, true);
    removeEventListener("blur", away);
    removeEventListener("keydown", key, true);
    if (back) home();
  }
  open = me;
  box.style.maxHeight = `${innerHeight - 16}px`;
  place();
  new ResizeObserver(() => open === me && place()).observe(box);
  document.addEventListener("pointerdown", outside, true);
  addEventListener("blur", away);
  addEventListener("keydown", key, true);
  box.focus({ preventScroll: true });
}

/* ---------- a menu ---------- */

export interface Item {
  label: string;
  run?: () => void;
  // Another list, in this one's place.
  more?: () => (Item | null)[];
  says?: string; // at its right
  on?: boolean; // ticked
  bad?: boolean; // takes something away
}
export function menu(at: At, items: (Item | null)[]): void {
  const box = el("div", "menu");
  box.setAttribute("role", "menu");
  // The key that opened it may ask for the browser's own as it's let go of.
  box.oncontextmenu = (e) => e.preventDefault();
  // `at`: the one that the keyboard goes to, by its label.
  const fill = (list: (Item | null)[], title?: string, up?: () => void, at?: string) => {
    const out: HTMLElement[] = [];
    if (title && up) {
      const b = el("button", "mi is-up");
      b.type = "button";
      b.innerHTML = icon("back");
      b.append(title);
      b.onclick = up;
      out.push(b);
    }
    const ticks = list.some((i) => i?.on != null);
    list.forEach((i, n) => {
      if (!i) return void (n && n < list.length - 1 && out.at(-1)?.tagName !== "HR" && out.push(el("hr")));
      const b = el("button", `mi${i.bad ? " is-bad" : ""}`);
      b.type = "button";
      b.setAttribute("role", i.on == null ? "menuitem" : "menuitemradio");
      if (ticks) {
        const t = el("i");
        if (i.on) t.innerHTML = icon("check", 16);
        if (i.on != null) b.setAttribute("aria-checked", String(i.on));
        b.append(t);
      }
      b.append(el("span", "", i.label));
      if (i.says) b.append(el("small", "", i.says));
      if (i.more) b.insertAdjacentHTML("beforeend", icon("next", 16));
      b.onclick = () => {
        if (i.more) return fill(i.more(), i.label, () => fill(list, title, up, i.label));
        shut();
        i.run?.();
      };
      out.push(b);
    });
    box.replaceChildren(...out);
    const all = [...box.querySelectorAll<HTMLElement>(".mi")];
    const to = all.find((b) => at && b.querySelector("span")?.textContent === at);
    (to ?? all.find((b) => !b.classList.contains("is-up")) ?? all[0])?.focus({ preventScroll: true });
  };
  box.addEventListener("keydown", (e) => {
    const all = [...box.querySelectorAll<HTMLElement>(".mi")];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key === "Home") all[0]?.focus();
    else if (e.key === "End") all.at(-1)?.focus();
    else if (e.key === "ArrowLeft") box.querySelector<HTMLElement>(".is-up")?.click();
    else if (
      e.key === "ArrowRight" &&
      document.activeElement?.lastElementChild?.tagName === "svg" &&
      !document.activeElement.classList.contains("is-up")
    )
      (document.activeElement as HTMLElement).click();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  panel(at, box);
  fill(items);
}

/* ---------- a word ---------- */

let gone = 0;
export const unsaid = (): void => void document.getElementById("say")?.setAttribute("hidden", "");
export function say(text: string, does?: { label: string; run: () => void }): void {
  let t = document.getElementById("say");
  if (!t) {
    t = el("div");
    t.id = "say";
    t.setAttribute("role", "status");
    document.body.append(t);
  }
  t.replaceChildren(el("span", "", text));
  if (does) {
    const b = el("button", "", does.label);
    b.type = "button";
    b.onclick = () => {
      t.hidden = true;
      does.run();
    };
    t.append(b);
  }
  t.hidden = false;
  clearTimeout(gone);
  gone = window.setTimeout(() => (t.hidden = true), 6000);
}
