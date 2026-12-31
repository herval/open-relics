// A whiteboard's pages in a list, under the button that says which one you're on. A press goes to one, and beside each is what
// else there is to do with it: name it, copy it, move it among the others, delete it. What that changes is pages.ts's.

import { FIRST, NAME_MAX, PAGES, pagesOf } from "../../../board.js";
import type { BoardPage } from "../../../board.js";
import { undoing } from "../../rows.js";
import type { RowChanges } from "../../rows.js";
import { composes, el, icon, iconButton, MAC, panel, say, shut } from "../ui.js";
import type { Item } from "../ui.js";
import type { Hands } from "./edit.js";
import { pageAdded, pageCopied, pageMoved, pageNamed, pagePut, pageRemoved, placeOf } from "./pages.js";
import type { Made } from "./pages.js";
import type { Scene } from "./scene.js";
import type { Store } from "./store.js";

export interface Around {
  store: Store;
  hands: Hands;
  scene: () => Scene;
  page: () => string;
  goes: (page: string) => void;
  look: () => { edit: boolean; bare: boolean };
}
const withAlt = (key: string): string => (MAC ? `⌥${key}` : `Alt+${key}`);

export class PageList {
  readonly button = el("button", "bar");
  #a: Around;
  #box: HTMLElement | null = null;
  #of = ""; // the one that there's more to do with, in the list's place
  #typed: { id: string; input: HTMLInputElement; for: HTMLElement } | null = null; // the one that's being named
  #dragged = false;
  #late = 0; // draws it once a press that ended a name is over
  constructor(a: Around) {
    this.#a = a;
    this.button.id = "pages";
    this.button.type = "button";
    this.button.title = "Pages";
    this.button.setAttribute("aria-haspopup", "menu");
    this.button.innerHTML = `<span></span>${icon("down", 16)}`;
    this.button.onclick = () => this.open();
  }
  get #all(): BoardPage[] {
    return pagesOf(this.#a.store.now);
  }
  #name(id: string): string {
    return this.#all.find((p) => p.id === id)?.name ?? "";
  }
  draw(): void {
    const name = this.#name(this.#a.page());
    const { edit, bare } = this.#a.look();
    // One page is nothing to choose from, for somebody who can only look.
    this.button.hidden = bare || (!edit && this.#all.length < 2);
    this.button.firstElementChild!.textContent = name;
    this.button.setAttribute("aria-label", `Page: ${name}`);
    // A name that's being typed stays where it is, and so does a page that's being dragged.
    if (this.#box && !this.#typed && !this.#dragged) this.#show();
  }
  open(): void {
    const box = el("div", "menu pgs");
    box.setAttribute("role", "menu");
    box.setAttribute("aria-label", "Pages");
    box.oncontextmenu = (e) => e.preventDefault();
    box.onkeydown = (e) => this.#key(e);
    const { left, right, top, bottom } = this.button.getBoundingClientRect();
    panel({ left, right, top: top - 6, bottom: bottom + 6 }, box, (away) => {
      this.#named(away);
      this.#box = null;
    });
    this.#box = box;
    this.#of = "";
    this.#show(`go ${this.#a.page()}`);
  }

  /* ---------- what's in it ---------- */

  // `at`: what the keyboard goes to. It stays at what it's at, else.
  #show(at?: string): void {
    // Drawn again after this, a press on what's in it now could come to nothing.
    clearTimeout(this.#late);
    const box = this.#box!;
    const on = document.activeElement as HTMLElement | null;
    const to = at ?? (on && box.contains(on) ? on.dataset.at : undefined);
    const { edit } = this.#a.look();
    const one = edit ? this.#all.find((p) => p.id === this.#of) : undefined;
    if (!one) this.#of = "";
    const add = () => this.#item("add", "Add page", () => this.#make(pageAdded(this.#a.store.now), true), "plus");
    box.replaceChildren(...(one ? this.#about(one) : [this.#tree(""), ...(edit ? [el("hr"), add()] : [])]));
    const its = to ? box.querySelector<HTMLElement>(`[data-at="${to}"]`) : null;
    (its ?? box.querySelector<HTMLElement>(".mi:not(.is-up)"))?.focus({ preventScroll: !at });
  }
  #item(at: string, label: string, run: () => void, drawn = "", says = ""): HTMLButtonElement {
    const b = el("button", "mi");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.dataset.at = at;
    b.innerHTML = `<i>${drawn && icon(drawn, 16)}</i>`;
    b.append(el("span", "", label), ...(says ? [el("small", "", says)] : []));
    b.onclick = run;
    return b;
  }
  // The pages under one, each with those under it.
  #tree(under: string, deep = 0): HTMLElement {
    const list = el("div");
    const all = this.#all;
    for (const { id, name } of all.filter((p) => p.under === under)) {
      const on = id === this.#a.page();
      const go = this.#item(`go ${id}`, name, () => (shut(), this.#a.goes(id)), on ? "check" : "");
      go.setAttribute("role", "menuitemradio");
      go.setAttribute("aria-checked", String(on));
      go.children[1].id = `page ${id}`;
      const row = el("div", "pgs-r");
      row.style.setProperty("--deep", `${18 * deep}px`);
      row.append(go);
      const one = el("div");
      one.append(row);
      if (all.some((p) => p.under === id)) one.append(this.#tree(id, deep + 1));
      list.append(one);
      if (!this.#a.look().edit) continue;
      const more = iconButton("more", "More", () => this.#more(id));
      more.setAttribute("role", "menuitem");
      more.setAttribute("aria-haspopup", "menu");
      more.setAttribute("aria-describedby", `page ${id}`);
      more.dataset.at = `more ${id}`;
      row.append(more);
      row.oncontextmenu = () => this.#more(id);
      this.#drag(one, go, id);
    }
    return list;
  }
  #more(id: string): void {
    this.#of = id;
    this.#show();
  }
  #about({ id, name }: BoardPage): HTMLElement[] {
    const { store } = this.#a;
    const { at, of } = placeOf(store.now, id);
    const up = this.#item("up", name, () => ((this.#of = ""), this.#show(`more ${id}`)), "back");
    up.classList.add("is-up");
    const out: HTMLElement[] = [
      up,
      this.#item("name", "Rename", () => this.#type(id), "", "F2"),
      this.#item("copy", "Duplicate", () => (shut(), this.#make(pageCopied(store.now, id)))),
    ];
    if (at > 0) out.push(this.#item("earlier", "Move earlier", () => this.#move(id, at - 1), "", withAlt("↑")));
    if (at < of - 1) out.push(this.#item("later", "Move later", () => this.#move(id, at + 1), "", withAlt("↓")));
    if (id === FIRST) return out;
    const bad = this.#item("delete", "Delete", () => this.#remove(id), "", MAC ? "⌫" : "Del");
    bad.classList.add("is-bad");
    return [...out, el("hr"), bad];
  }
  #key(e: KeyboardEvent): void {
    const on = document.activeElement as HTMLElement | null;
    if (this.#typed || !on) return;
    const [what, id] = (on.dataset.at ?? "").split(" ");
    const all = [...this.#box!.querySelectorAll<HTMLElement>(".mi")];
    const i = all.indexOf(what === "more" ? (on.previousElementSibling as HTMLElement) : on);
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    const { edit } = this.#a.look();
    if (by && e.altKey) edit && id && this.#move(id, placeOf(this.#a.store.now, id).at + by, what);
    else if (by) all[(i + by + all.length) % all.length]?.focus();
    else if (e.key === "Home") all[0]?.focus();
    else if (e.key === "End") all.at(-1)?.focus();
    else if (e.key === "ArrowRight" && what === "go") (on.nextElementSibling as HTMLElement | null)?.focus();
    else if (e.key === "ArrowLeft" && what === "more") (on.previousElementSibling as HTMLElement).focus();
    else if (e.key === "ArrowLeft" && this.#of) all[0].click();
    else if (!edit) return;
    else if (e.key === "F2" && (id || this.#of)) this.#type(id || this.#of);
    else if (/^(Delete|Backspace)$/.test(e.key) && (id || this.#of)) this.#remove(id || this.#of);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  /* ---------- what's done to one ---------- */

  // On the new one, whose name is there to be typed over where it's a blank one.
  #make({ id, patch }: Made, name = false): void {
    if (!this.#a.store.edit(patch)) return;
    this.#a.goes(id);
    if (name) this.#type(id);
  }
  #move(id: string, to: number, at = "more"): void {
    this.#a.store.edit(pageMoved(this.#a.store.now, id, to));
    this.#of = "";
    this.#show(`${at} ${id}`);
  }
  #remove(id: string): void {
    const { store, hands, goes } = this.#a;
    const [name, was, patch] = [this.#name(id), store.rows, pageRemoved(store.now, id)];
    if (id === FIRST) return;
    shut();
    if (!store.edit(patch)) return;
    const [then, back] = [store.rows, undoing(was, patch)];
    // Whatever has been done since stays.
    const run = () => (store.rows === then ? hands.back("undo") : store.edit(back) && goes(id));
    say(`Deleted “${name}”.`, { label: "Undo", run });
  }
  // Its name, typed where it is.
  #type(id: string): void {
    this.#of = "";
    this.#show(`go ${id}`);
    const on = this.#box!.querySelector<HTMLElement>(`[data-at="go ${id}"]`);
    if (!on) return;
    const input = el("input");
    Object.assign(input, { value: this.#name(id), maxLength: NAME_MAX });
    input.setAttribute("aria-label", "Name of the page");
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (composes(e) || e.key !== "Enter") return;
      e.preventDefault();
      this.#named(true);
      shut();
    };
    // What ends it may be a press on something else in the list, which has to be there still.
    input.onblur = () => {
      this.#named(true);
      clearTimeout(this.#late);
      this.#late = setTimeout(() => this.#box && this.draw(), 300);
    };
    this.#typed = { id, input, for: on };
    on.replaceWith(input);
    input.focus();
    input.select();
  }
  #named(keep: boolean): void {
    if (!this.#typed) return;
    const { id, input, for: on } = this.#typed;
    if (keep) this.#a.store.edit(pageNamed(this.#a.store.now, id, input.value));
    this.#typed = null;
    on.children[1].textContent = this.#name(id);
    input.replaceWith(on);
  }
  // Dragged to another place among those beside it.
  #drag(one: HTMLElement, by: HTMLElement, id: string): void {
    by.addEventListener("pointerdown", (e) => {
      const list = one.parentElement!;
      const [from, was] = [e.clientY, [...list.children].indexOf(one)];
      if (e.button || e.pointerType === "touch" || list.childElementCount < 2) return;
      const middle = (x: Element) => {
        const { top, height } = x.getBoundingClientRect();
        return top + height / 2;
      };
      const go = ({ clientY: y }: PointerEvent) => {
        if (!this.#dragged && Math.abs(y - from) < 6) return;
        this.#dragged = true;
        one.classList.add("is-moving");
        const next = [...list.children].find((x) => x !== one && y < middle(x)) ?? null;
        if (next !== one.nextElementSibling) list.insertBefore(one, next);
        const box = this.#box?.getBoundingClientRect();
        if (box) this.#box!.scrollBy(0, y < box.top + 24 ? -8 : y > box.bottom - 24 ? 8 : 0);
      };
      const end = (m: PointerEvent) => {
        removeEventListener("pointermove", go);
        removeEventListener("pointerup", end);
        removeEventListener("pointercancel", end);
        if (!this.#dragged) return;
        // Its click, which follows, isn't one.
        addEventListener("click", stop, { capture: true, once: true });
        setTimeout(() => removeEventListener("click", stop, true));
        const to = [...list.children].indexOf(one);
        this.#dragged = false;
        if (!this.#box) return;
        if (m.type === "pointerup" && to !== was) this.#move(id, to, "go");
        else this.#show();
      };
      const stop = (c: MouseEvent) => c.detail && (c.stopPropagation(), c.preventDefault());
      addEventListener("pointermove", go);
      addEventListener("pointerup", end);
      addEventListener("pointercancel", end);
    });
  }

  /* ---------- what's picked, to another page ---------- */

  get away(): Item {
    const page = (id: string, label: string, patch: RowChanges = {}): Item => ({
      label,
      run: () => this.#put(id, label, patch),
    });
    return {
      label: "Move to page",
      more: () => {
        const others = this.#all.filter((p) => p.id !== this.#a.page()).map((p) => page(p.id, p.name));
        const { id, patch } = pageAdded(this.#a.store.now);
        return [...others, null, { ...page(id, "New page", patch) }];
      },
    };
  }
  #put(page: string, name: string, patch: RowChanges): void {
    const { store, scene, hands, goes } = this.#a;
    // While its menu was open.
    if (!patch[PAGES] && !this.#name(page)) return say(`Somebody else deleted “${name}”.`);
    const ids = [...hands.picked];
    const put = pagePut(scene(), ids, page);
    if (!Object.keys(put).length) return say("What a locked arrow joins can't be moved.");
    if (!store.edit({ ...patch, ...put })) return;
    const run = () => {
      goes(page);
      hands.pick(ids);
    };
    say(`Moved to “${this.#name(page) || name}”.`, { label: "Go there", run });
  }
}
