// Present: a deck's slides one at a time, over everything, with their motion, their steps, their clips and how each one comes
// in. It takes the whole screen where the browser gives one to a frame, and else the whole page (page.ts).
//
// →, space, a click or a swipe go on (a step of the slide first), ← goes back, N shows what the speaker says, Esc ends it.

import { inFile } from "../../html/marks.js";
import { located } from "../files.js";
import { overPage } from "../page.js";
import { byFinger, el } from "../ui.js";
import { drawSlide } from "./slide.js";
import type { Drawn, Look } from "./slide.js";
import { notesOf } from "./source.js";

export interface Shown {
  id: string;
  name: string;
  section: HTMLElement | null;
}
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- a slide's steps ---------- */

interface Steps {
  n: number;
  to(k: number, moving: boolean): void;
}
interface Step {
  el: HTMLElement;
  // A fragment, whose looks are css's (a class each), or a build, which comes in or goes out this way.
  how: string;
  out: boolean;
  order: number;
  // With the one before it: fragments of one index, and a build that goes by itself.
  joins: boolean;
  // Off, while it's on its way.
  stop?: () => void;
}
const FROM: Record<string, Keyframe> = {
  fade: {},
  rise: { transform: "translateY(60px)" },
  drop: { transform: "translateY(-60px)" },
  left: { transform: "translateX(-90px)" },
  right: { transform: "translateX(90px)" },
  scale: { transform: "scale(.8)" },
  pop: { transform: "scale(.4)" },
};
function stepsOf(section: HTMLElement): Steps {
  const all: Step[] = [];
  for (const x of section.querySelectorAll<HTMLElement>(".fragment,[data-build-in],[data-build-out]")) {
    if (x.closest("aside,x-embed")) continue;
    if (x.classList.contains("fragment")) {
      const i = Number.parseInt(x.dataset.fragmentIndex || "", 10);
      const order = Number.isFinite(i) ? i : Infinity;
      all.push({ el: x, how: "", out: false, order, joins: all.some((s) => !s.how && s.order === i) });
    }
    for (const out of [false, true]) {
      const said = (x.getAttribute(out ? "data-build-out" : "data-build-in") || "").trim().split(/\s+/);
      if (!said[0]) continue;
      const order = Number(said.find((w) => /^\d+$/.test(w)) ?? 51);
      all.push({ el: x, how: FROM[said[0]] ? said[0] : "fade", out, order, joins: said.includes("auto") });
    }
  }
  all.sort((a, b) => a.order - b.order);
  // One that goes by itself at the start comes with the slide.
  const groups: Step[][] = [[]];
  for (const s of all) s.joins ? groups.at(-1)!.push(s) : groups.push([s]);
  const there = (x: HTMLElement, on: boolean) => (x.style.visibility = on ? "" : "hidden");
  return {
    n: groups.length - 1,
    to(k, moving) {
      for (const s of all) s.stop?.();
      const first = new Map<HTMLElement, boolean>();
      for (const s of all) if (s.how && !first.has(s.el)) first.set(s.el, s.out);
      for (const [x, on] of first) there(x, on);
      groups.forEach((g, i) => {
        let wait = i ? 0 : 600;
        for (const s of g) {
          if (!s.how) {
            s.el.classList.toggle("visible", i <= k);
            s.el.classList.toggle("current-fragment", i === k);
          } else if (i > k) continue;
          else if (i < k || !moving || still()) there(s.el, !s.out);
          else {
            build(s, wait, there);
            wait += 520;
          }
        }
      });
    },
  };
}
function build(s: Step, wait: number, there: (x: HTMLElement, on: boolean) => void): void {
  const far = { ...FROM[s.how], opacity: 0 };
  const easing = s.out ? "ease-in" : s.how === "pop" ? "cubic-bezier(.3,1.5,.5,1)" : "ease-out";
  let move: Animation | undefined;
  const timer = setTimeout(() => {
    if (!s.out) there(s.el, true);
    move = s.el.animate(s.out ? [{ opacity: 1 }, far] : [far, {}], { duration: 420, easing });
    if (s.out) move.onfinish = () => there(s.el, false);
  }, wait);
  s.stop = () => {
    clearTimeout(timer);
    if (move) move.onfinish = null;
    move?.cancel();
  };
}

/* ---------- a slide's clips ---------- */

// A clip is a picture (`data-video` on it) until it's presented. A click plays it, or stops it.
const LIKE = ["id", "class", "style", "width", "height", "data-fragment-index", "data-build-in", "data-build-out"];
function clipsIn(section: HTMLElement): void {
  for (const img of section.querySelectorAll<HTMLImageElement>("img[data-video]")) {
    const { video, videoSound, videoLoop, videoStart, videoDelay } = img.dataset;
    if (!video || img.closest("x-embed")) continue;
    const clip = document.createElement("video");
    for (const name of LIKE) if (img.hasAttribute(name)) clip.setAttribute(name, img.getAttribute(name)!);
    located(inFile(img, "src") ?? "", (url) => url && (clip.poster = url));
    clip.muted = videoSound !== "on";
    clip.loop = videoLoop !== "off";
    clip.playsInline = true;
    clip.setAttribute("aria-label", img.alt);
    const play = () => clip.isConnected && void clip.play().catch(() => {});
    clip.onclick = () => (clip.paused ? play() : clip.pause());
    const wait = Math.max(0, Math.min(60, Number(videoDelay) || 0)) * 1000;
    located(video, (url) => {
      if (!url) return;
      clip.src = url;
      if (videoStart !== "click") setTimeout(play, wait);
    });
    img.replaceWith(clip);
  }
}

/* ---------- from one slide to the next ---------- */

function swap(was: Drawn, now: Drawn, how: string, back: boolean): void {
  const gone = () => was.host.remove();
  const t = { duration: 480, easing: "cubic-bezier(.4,0,.2,1)" };
  if (still() || !how || how === "none") return gone();
  if (how === "push" || how === "slide") {
    const [a, b] = back ? ["100%", "-100%"] : ["-100%", "100%"];
    now.host.animate([{ transform: `translateX(${b})` }, { transform: "none" }], t);
    was.host.animate([{ transform: "none" }, { transform: `translateX(${a})` }], t).onfinish = gone;
    return;
  }
  if (how !== "magic") {
    now.host.animate([{ opacity: 0 }, { opacity: 1 }], t).onfinish = gone;
    return;
  }
  // What both slides have by one id goes from where it was to where it is. The rest fades.
  const z = now.host.getBoundingClientRect().width / now.host.offsetWidth || 1;
  const old = new Map([...was.section.querySelectorAll<HTMLElement>("[id]")].map((x) => [x.id, x]));
  const pairs = [...now.section.querySelectorAll<HTMLElement>("[id]")]
    .filter((x) => old.has(x.id))
    .map((x) => [old.get(x.id)!, x] as const);
  const slow = { ...t, duration: 640 };
  const at = new Map(pairs.map(([a, b]) => [b, [a.getBoundingClientRect(), b.getBoundingClientRect()]]));
  for (const [a, b] of pairs) {
    const [r, q] = at.get(b)!;
    if (!q.width || !q.height) continue;
    const own = getComputedStyle(b);
    const rest = own.transform === "none" ? "" : own.transform;
    b.animate(
      [
        {
          transformOrigin: "0 0",
          transform: `translate(${(r.left - q.left) / z}px,${(r.top - q.top) / z}px) scale(${r.width / q.width},${r.height / q.height}) ${rest}`,
          opacity: getComputedStyle(a).opacity,
        },
        { transformOrigin: "0 0", transform: rest || "none", opacity: own.opacity },
      ],
      slow,
    );
    a.style.visibility = "hidden";
  }
  const has = (x: Element, id: (y: Element) => boolean) => id(x) || [...x.querySelectorAll("[id]")].some(id);
  for (const x of now.section.children) if (!has(x, (y) => old.has(y.id))) x.animate([{ opacity: 0 }, {}], slow);
  now.section.animate([{ backgroundColor: getComputedStyle(was.section).backgroundColor }, {}], slow);
  was.host.style.zIndex = "1";
  was.section.style.background = "none";
  was.section.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" }).onfinish = gone;
}

/* ---------- the show ---------- */

// The slide that a link goes to: by its id, or by its place ("#slide-3").
export function linked(href: string, ids: readonly string[]): number {
  const name = href.slice(1);
  const at = ids.indexOf(name);
  return at < 0 ? Number(/^slide-(\d+)$/.exec(name)?.[1] ?? 0) - 1 : at;
}
let on = false;
export const presenting = (): boolean => on;
// `end` hears which one it ended at, and `open` of a link to somewhere else.
export function present(
  look: Look,
  slides: Shown[],
  first: number,
  { end, open }: { end(at: number): void; open(href: string): void },
): void {
  if (on || !slides.length) return;
  on = true;
  const [box, stage, bar, count, notes] = [
    el("div", "show"),
    el("div", "show-s"),
    el("div", "show-b"),
    el("span", "show-n"),
    el("p", "show-t"),
  ];
  notes.hidden = true;
  const button = (label: string, text: string, run: () => void) => {
    const b = el("button", "", text);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.onclick = (e) => {
      e.stopPropagation();
      run();
    };
    return b;
  };
  bar.append(
    button("Back (←)", "‹", () => go(-1)),
    count,
    button("Next (→)", "›", () => go(1)),
    button("Notes (N)", "☰", () => say(notes.hidden)),
    button("End (Esc)", "✕", () => done()),
  );
  box.append(stage, notes, bar);
  document.body.append(box);
  const [w, h] = look.size;
  const fit = () => {
    const z = Math.min(box.clientWidth / w, box.clientHeight / h);
    stage.style.cssText = `width:${w}px;height:${h}px;transform:translate(-50%,-50%) scale(${z})`;
  };
  fit();
  const sized = new ResizeObserver(fit);
  sized.observe(box);

  let at = first;
  let k = 0;
  let now: Drawn;
  let steps: Steps;
  const draw = (i: number, how: string, back: boolean) => {
    const was = now;
    at = i;
    now = drawSlide(look, slides[i].section, i + 1, { live: !still() });
    clipsIn(now.section);
    stage.append(now.host);
    steps = stepsOf(now.section);
    k = back ? steps.n : 0;
    steps.to(k, !back);
    if (was) swap(was, now, how, back);
    count.textContent = `${i + 1} / ${slides.length}`;
    notes.textContent = (slides[i].section && notesOf(slides[i].section!)) || "No notes.";
    now.host.setAttribute("role", "img");
    now.host.setAttribute("aria-label", slides[i].name);
  };
  const go = (by: number) => {
    if (by > 0 && k < steps.n) return steps.to(++k, true);
    if (by < 0 && k > 0) return steps.to(--k, false);
    const i = at + by;
    if (i < 0 || i >= slides.length) return;
    // A slide says how it comes in, or how it's left, and going back takes that back.
    const says = look.ways.leaves ? Math.min(at, i) : Math.max(at, i);
    draw(i, slides[says].section?.dataset.transition || "", by < 0);
  };
  const say = (show: boolean) => void (notes.hidden = !show);
  const jump = (i: number) => i >= 0 && i < slides.length && i !== at && draw(i, "", false);

  const keys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if ([" ", "Enter"].includes(e.key) && (e.target as Element).closest?.(".show-b button")) return;
    const back = ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key);
    if (back || ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key)) go(back ? -1 : 1);
    else if (e.key === "Home") jump(0);
    else if (e.key === "End") jump(slides.length - 1);
    else if (e.key === "n" || e.key === "N") say(notes.hidden);
    else if (e.key === "Escape") done();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  let from: { x: number; y: number } | null = null;
  let swiped = false;
  const down = (e: PointerEvent) => {
    from = { x: e.clientX, y: e.clientY };
    swiped = false;
    wake();
  };
  const up = (e: PointerEvent) => {
    const [dx, dy] = from ? [e.clientX - from.x, e.clientY - from.y] : [0, 0];
    if (e.pointerType === "mouse" || Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return;
    swiped = true;
    go(dx < 0 ? 1 : -1);
  };
  const click = (e: MouseEvent) => {
    e.preventDefault();
    if (swiped) return void (swiped = false);
    const path = e.composedPath();
    if (path.includes(bar) || path.includes(notes)) return;
    const link = path.find((x): x is Element => x instanceof Element && x.localName === "a" && x.hasAttribute("href"));
    if (link) {
      const href = link.getAttribute("href")!;
      if (!href.startsWith("#")) open(href);
      else
        jump(
          linked(
            href,
            slides.map((s) => s.id),
          ),
        );
      return;
    }
    if (path.some((x) => x instanceof HTMLMediaElement)) return;
    // With a finger, the left of the screen goes back.
    go(byFinger() && e.clientX < innerWidth * 0.3 ? -1 : 1);
  };
  let idle = 0;
  const wake = () => {
    box.classList.add("is-awake");
    clearTimeout(idle);
    idle = window.setTimeout(() => box.classList.remove("is-awake"), 2200);
  };

  let whole = false;
  const full = async () => {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      whole = true;
      if (!on) void document.exitFullscreen().catch(() => {});
    } catch {
      if (on) overPage(true);
    }
  };
  const left = () => whole && !document.fullscreenElement && done();
  const done = () => {
    if (!on) return;
    on = false;
    clearTimeout(idle);
    sized.disconnect();
    document.removeEventListener("keydown", keys, true);
    document.removeEventListener("fullscreenchange", left);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    if (!whole) overPage(false);
    box.remove();
    end(at);
  };
  document.addEventListener("keydown", keys, true);
  document.addEventListener("fullscreenchange", left);
  box.addEventListener("pointerdown", down);
  box.addEventListener("pointerup", up);
  box.addEventListener("click", click);
  box.addEventListener("pointermove", wake);
  draw(first, "", false);
  wake();
  (document.activeElement as HTMLElement | null)?.blur();
  if (document.fullscreenEnabled) void full();
  else overPage(true);
}
