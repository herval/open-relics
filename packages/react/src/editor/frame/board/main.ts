// A whiteboard's page, in its frame: all of one page of it as one drawing (draw.ts), moved over and brought closer (view.ts).
// Whoever may change it has tools (bars.ts), and changes it by hand (edit.ts) and by typing (type.ts). What changes outside it
// shows as it does.

import { boardFrom, pageOf, pagesOf } from "../../../board.js";
import type { Board, BoardPage } from "../../../board.js";
import { settled } from "./rules.js";
import { isAt, openLink, send } from "../page.js";
import type { Hears } from "../page.js";
import { View } from "../../plane.js";
import { applied } from "../../rows.js";
import type { RowChanges } from "../../rows.js";
import { homeBy, isOpen, say, shut } from "../ui.js";
import { Bars } from "./bars.js";
import { LIGHT } from "./colors.js";
import { Drawing } from "./draw.js";
import { Hands } from "./edit.js";
import { overSvg } from "./over.js";
import { pageNext } from "./pages.js";
import { forgetPictures } from "./picture.js";
import { boundsOf, hit, sceneOf, shownBox } from "./scene.js";
import type { Scene } from "./scene.js";
import { Store } from "./store.js";
import { Typing } from "./type.js";

document.head.insertAdjacentHTML("beforeend", `<style>${LIGHT}</style>`);
document.body.insertAdjacentHTML(
  "beforeend",
  `<div id="app"><div id="board" tabindex="0" role="application" aria-label="Whiteboard"><svg id="draw"><g id="stage"></g></svg><svg id="over"></svg></div></div>`,
);
const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T;
const [app, host, over] = [$("app"), $("board"), $<SVGSVGElement>("over")];
const drawing = new Drawing($<SVGGElement>("stage"));

let look = { user: "", edit: false, bare: false };
let here = ""; // the page you're on
let trial: RowChanges = {}; // what a drag would make
let scene: Scene = { page: "", items: [], by: new Map() };
const places = new Map<string, { x: number; y: number; z: number }>(); // where you were on each
let pages: BoardPage[] = [];
let theirs = false; // it's somebody else's change that's drawn

const store = new Store({ send, say, changed: draw });
const view = new View(host, { placed, press: (e) => hands.press(e) });
const typing: Typing = new Typing(host, view, () => {
  for (const g of host.querySelectorAll(".is-typed")) g.classList.remove("is-typed");
  const t = typing.on;
  if (t && !t.steps) drawing.of(t.id)?.classList.add("is-typed");
  if (!t) host.focus({ preventScroll: true });
  drawOver();
});
const hands: Hands = new Hands({
  store,
  view,
  typing: () => typing,
  scene: () => scene,
  page: () => here,
  goes: open,
  user: () => look.user,
  edits: () => look.edit,
  show(patch, now) {
    if (!some(patch) && !some(trial)) return drawOver();
    trial = patch;
    if (now) draw();
    else later();
  },
  drawn: () => drawOver(),
  open: follow,
  browse() {
    const pick = document.createElement("input");
    Object.assign(pick, { type: "file", accept: "image/*", multiple: true, hidden: true });
    pick.onchange = () => {
      void hands.give(pick.files || []);
      pick.remove();
    };
    document.getElementById("pictures")?.remove();
    pick.id = "pictures";
    document.body.append(pick);
    pick.click();
  },
});
const bars = new Bars(app, { hands, store, view, scene: () => scene, page: () => here, goes: open, fit, look: () => look });
homeBy(() => host.focus({ preventScroll: true }));

const some = (patch: RowChanges): boolean => Object.keys(patch).length > 0;
const shown = (): Board => (some(trial) ? boardFrom(applied(store.rows, settled(store.now, trial))) : store.now);
let wait = 0;
// A drag draws once a frame. Off the drag, at once: what's there is what's kept.
function later(): void {
  if (!some(trial)) return draw();
  wait ||= requestAnimationFrame(() => draw());
}
function draw(): void {
  cancelAnimationFrame(wait);
  wait = 0;
  const [had, all] = [pages, pagesOf(store.now)];
  pages = all;
  if (!all.some((p) => p.id === here)) {
    const was = had.find((p) => p.id === here);
    if (was && theirs) say(`Somebody else deleted “${was.name}”.`);
    if (was) return open(pageNext(had, all, here));
    here = all[0].id;
  }
  scene = sceneOf(shown(), here, scene.page === here ? scene : null);
  drawing.show(scene);
  for (const id of hands.picked) if (!scene.by.has(id)) hands.picked.delete(id);
  app.classList.toggle("is-empty", !scene.items.length && !look.edit && !look.bare);
  // Taken out by somebody else while it was typed in.
  if (typing.on && !scene.by.has(typing.on.id)) typing.end();
  drawOver();
  typing.place();
}
function drawOver(): void {
  hands.settle();
  host.classList.toggle("can-edit", look.edit);
  host.classList.toggle("is-making", hands.tool !== "select");
  bars.quiet(!!typing.on);
  bars.draw();
  drawPicked();
}
function drawPicked(): void {
  const { items: picked, dragging, guides, sweep, target, cell } = hands;
  over.innerHTML = overSvg({ picked, quiet: dragging || !!typing.on, guides, sweep, target, cell }, view);
}
function placed(): void {
  $("stage").setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.z})`);
  drawPicked();
  bars.placed();
  typing.place();
}
function fit(): void {
  view.fit(boundsOf(scene), bars.room);
}
function open(page: string): void {
  if (page === here) return;
  const from = here;
  typing.end();
  places.set(from, { x: view.x, y: view.y, z: view.z });
  here = page;
  view.stop(); // a drag on the one before
  hands.picked = new Set();
  draw();
  const was = look.bare ? undefined : places.get(page);
  if (was) {
    view.z = was.z;
    view.x = view.y = 0;
    view.pan(was.x, was.y);
  } else fit();
  isAt(page);
}
// A link on the board: to one of its elements or pages, or away.
function follow(link: string): void {
  if (!link.startsWith("#")) return openLink(link);
  if (!go(decodeURIComponent(link.slice(1)).replace(/^(page-|element=)/, ""))) say("That element isn't on the board.");
}
let aim = "";
function go(name: string): boolean {
  aim = name;
  const all = pagesOf(store.now);
  if (!name) name = all[0].id;
  const page = all.some((p) => p.id === name)
    ? name
    : store.now.elements.has(name)
      ? pageOf(store.now, name)
      : null;
  if (!page) return false;
  open(page);
  const i = scene.by.get(name);
  if (i) view.fit(shownBox(i), { most: 1, top: innerHeight * 0.25, bottom: innerHeight * 0.25 });
  return true;
}

/* ---------- keys, the mouse and the clipboard ---------- */

addEventListener("keydown", (e) => {
  if (isOpen() || typing.on || e.defaultPrevented) return;
  const far = e.metaKey || e.ctrlKey;
  if (e.key === "Escape" && view.stop()) return e.preventDefault();
  if ((e.target as Element).closest?.("button") && ["Enter", " "].includes(e.key)) return;
  if (e.key === " ") view.hand = true;
  else if (hands.key(e)) {
  } else if (e.key === "PageUp" || e.key === "PageDown") {
    const next = pages[pages.findIndex((p) => p.id === here) + (e.key === "PageUp" ? -1 : 1)];
    if (next) open(next.id);
  } else if (e.key === "0" || (e.key === "1" && e.shiftKey)) fit();
  else if (e.key === "+" || e.key === "=") view.zoom(1.25);
  else if (e.key === "-" || e.key === "_") view.zoom(0.8);
  else if (!far && e.key.startsWith("Arrow"))
    view.pan(
      e.key === "ArrowLeft" ? 80 : e.key === "ArrowRight" ? -80 : 0,
      e.key === "ArrowUp" ? 80 : e.key === "ArrowDown" ? -80 : 0,
    );
  else return;
  host.classList.toggle("is-hand", view.hand);
  e.preventDefault();
});
const handOff = () => {
  view.hand = false;
  host.classList.remove("is-hand");
};
addEventListener("keyup", (e) => e.key === " " && handOff());
addEventListener("blur", handOff);
for (const t of ["copy", "cut", "paste"] as const)
  document.addEventListener(t, (e) => {
    if (typing.on || isOpen()) return;
    if (t === "paste") hands.paste(e);
    else hands.copy(e, t === "cut");
  });
// Pictures dropped on it, where they're let go.
const given = (e: DragEvent) => look.edit && !!e.dataTransfer?.types.includes("Files");
addEventListener("dragover", (e) => {
  if (!given(e)) return;
  e.preventDefault();
  e.dataTransfer!.dropEffect = "copy";
  host.classList.add("is-given");
});
addEventListener("dragleave", (e) => e.relatedTarget || host.classList.remove("is-given"));
addEventListener("drop", (e) => {
  host.classList.remove("is-given");
  if (!given(e)) return;
  e.preventDefault();
  void hands.give(e.dataTransfer!.files, view.at(e));
});
host.addEventListener(
  "pointerdown",
  (e) => {
    if ((e.target as Element).closest("#words")) return;
    typing.end();
    host.focus({ preventScroll: true });
  },
  true,
);
host.addEventListener("contextmenu", (e) => {
  if ((e.target as Element).closest("#words")) return;
  e.preventDefault();
  // A finger that's held on it asks for this, and lets go of nothing else afterwards.
  view.stop();
  const i = look.edit && hit(scene, view.at(e), 6 / view.z);
  if (!i) return;
  if (!hands.picked.has(i.id)) hands.pick([i.id]);
  bars.more({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY });
});
// What's under the pointer, by its cursor.
host.addEventListener("pointermove", (e) => {
  if (e.buttons || hands.tool !== "select" || !look.edit || e.pointerType === "touch") return;
  host.classList.toggle("is-over", !!hit(scene, view.at(e), 6 / view.z));
});
let size = host.clientWidth;
new ResizeObserver(() => {
  const now = host.clientWidth;
  // One opened out of sight, or turned round: shown whole, or where it was meant to open.
  if (!size && aim) go(aim);
  else if (!size || Math.abs(now - size) > size * 0.3) fit();
  else placed();
  size = now;
}).observe(host);

export const hears: Hears = {
  start(rows) {
    store.start(rows);
    fit();
  },
  take(patch, n) {
    theirs = true;
    store.take(patch, n);
    theirs = false;
  },
  has: (n) => store.has(n),
  files(refs) {
    forgetPictures(refs);
    drawing.pictures();
  },
  look({ user, edit, bare = false }) {
    const [could, was] = [look.edit, look.bare];
    look = { user, edit, bare };
    if (could && !edit) {
      typing.end();
      shut();
      host.classList.remove("is-over");
      hands.use("select");
      hands.pick([]);
    }
    if (could !== edit || was !== bare) draw();
    if (was !== bare) fit();
  },
  go,
};
