// Where you are on a whiteboard or a canvas, and how close: a wheel or two fingers move over it, a pinch or a wheel with Ctrl
// goes closer, and a drag moves it unless the drag is for something on it (`press`).

import type { Point, Rect } from "../board-route.js";

export interface Press {
  move?(e: PointerEvent): void;
  up?(e: PointerEvent): void;
  cancel?(): void;
  /** Whether what's further on comes into view while it's held near an edge. */
  along?(): boolean;
}
/** A pinch on a trackpad, in Safari. */
interface Pinch extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}
const [FAR, CLOSE] = [0.05, 4];
const NEAR = 32; // an edge
// Further out than that only as far as it takes to see all of it.
const LEAST = 1e-5;
const isMac = (): boolean => /mac|iphone|ipad/i.test(navigator.platform);
export class View {
  z = 1;
  x = 0;
  y = 0;
  // Space held: a drag moves the board, whatever's under it.
  hand = false;
  moving = false;
  #host: HTMLElement;
  #placed: () => void;
  #press: (e: PointerEvent) => Press | null | undefined;
  #down = new Map<number, PointerEvent>();
  #on: { id: number; press: Press } | null = null;
  #touched = false; // by a finger, and it isn't left to what was pressed
  /** `press`: null has a drag move all of it, and undefined leaves it to what was pressed. `signal`: until when it's there. */
  constructor(
    host: HTMLElement,
    { placed, press, signal }: { placed: () => void; press: (e: PointerEvent) => Press | null | undefined; signal?: AbortSignal },
  ) {
    this.#host = host;
    this.#placed = placed;
    this.#press = press;
    host.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const by = e.deltaMode === 1 ? 16 : 1;
        if (e.ctrlKey || e.metaKey)
          return this.zoom(Math.exp((-e.deltaY * by) / (Math.abs(e.deltaY) < 40 ? 100 : 300)), ...this.#over(e));
        const far = -by / this.#scale;
        this.pan((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * far, e.shiftKey && !e.deltaX ? 0 : e.deltaY * far);
      },
      { passive: false, signal },
    );
    let scale = 1;
    host.addEventListener("gesturestart", (e) => (e.preventDefault(), (scale = 1)), { signal });
    host.addEventListener(
      "gesturechange",
      (e) => {
        e.preventDefault();
        const pinch = e as Pinch;
        // Of two fingers on the screen, each is a pointer.
        if (!this.#down.size) this.zoom(pinch.scale / scale, ...this.#over(pinch));
        ({ scale } = pinch);
      },
      { signal },
    );
    host.addEventListener("pointerdown", (e) => this.#began(e), { signal });
    host.addEventListener("pointermove", (e) => this.#moved(e), { signal });
    // What was pressed may lose the pointer for good, with no more said of it.
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"] as const)
      host.addEventListener(t, (e) => this.#ended(e, t !== "pointerup"), { signal });
    // Taken off the page while something's dragged: that goes back.
    signal?.addEventListener("abort", () => this.stop());
    // A browser makes a press of the mouse of a tap once that's over, which would take the keyboard from what the tap opened.
    // The click that comes of it is still to be: an iPhone gives nothing in a frame its keyboard before the first one there.
    const words = () => host.querySelector<HTMLElement>("textarea:not([hidden])");
    host.addEventListener("pointerdown", () => (this.#touched = false), { capture: true, signal });
    host.addEventListener("mousedown", (e) => void (this.#touched && e.preventDefault()), { signal });
    host.addEventListener("click", () => void (this.#touched && words()?.focus({ preventScroll: true })), { signal });
  }
  // How large it's shown by the page around it, which may have scaled it.
  get #scale(): number {
    return this.#host.getBoundingClientRect().width / this.#host.offsetWidth || 1;
  }
  // From its own corner, inside its border.
  #over(e: { clientX: number; clientY: number }): Point {
    const [{ left, top }, k] = [this.#host.getBoundingClientRect(), this.#scale];
    return [(e.clientX - left) / k - this.#host.clientLeft, (e.clientY - top) / k - this.#host.clientTop];
  }
  /** Along with a finger or the mouse, from the one place to the other. */
  follow(from: { clientX: number; clientY: number }, to: { clientX: number; clientY: number }, part = 1): void {
    const k = this.#scale / part;
    this.pan((to.clientX - from.clientX) / k, (to.clientY - from.clientY) / k);
  }
  #began(e: PointerEvent): void {
    if (this.#down.size >= 2) return;
    this.#down.set(e.pointerId, e);
    // A second finger: the two of them move the board, and the first one's press is off.
    if (this.#down.size === 2) {
      this.#on?.press.cancel?.();
      this.#on = null;
      this.moving = true;
      return;
    }
    // On a Mac, one with Ctrl asks for a menu, as the other button does.
    const asks = !!e.button || (e.ctrlKey && isMac());
    const press = this.hand || e.button === 1 ? null : asks ? undefined : this.#press(e);
    this.#touched = e.pointerType === "touch" && press !== undefined;
    // What it opens in place of all this isn't pressed by it too.
    const over = (e: Event) => void (this.#host.isConnected || !e.cancelable || e.preventDefault());
    if (this.#touched) e.target!.addEventListener("touchend", over, { once: true });
    if (press === undefined) return void this.#down.delete(e.pointerId);
    this.#host.setPointerCapture(e.pointerId);
    if (press) this.#on = { id: e.pointerId, press };
    else this.moving = true;
    if (press?.along) this.#along();
    this.#host.classList.toggle("is-dragged", !press);
  }
  #moved(e: PointerEvent): void {
    const was = this.#down.get(e.pointerId);
    if (!was) return;
    // Let go of where nobody heard it.
    if (e.pointerType === "mouse" && !e.buttons) return this.#ended(was, false);
    // Hidden meanwhile, it's nowhere.
    if (!this.#host.offsetWidth) return void this.stop();
    this.#down.set(e.pointerId, e);
    if (this.#on) return void (this.#on.id === e.pointerId && this.#on.press.move?.(e));
    const other = [...this.#down.values()].find((p) => p.pointerId !== e.pointerId);
    if (!other) return this.follow(was, e);
    const apart = (p: PointerEvent) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
    this.follow(was, e, 0.5);
    const between = { clientX: (e.clientX + other.clientX) / 2, clientY: (e.clientY + other.clientY) / 2 };
    this.zoom(apart(e) / Math.max(1, apart(was)), ...this.#over(between));
  }
  #ended(e: PointerEvent, off: boolean): void {
    if (!this.#down.delete(e.pointerId)) return;
    if (this.#on?.id === e.pointerId) {
      const { press } = this.#on;
      this.#on = null;
      if (off) press.cancel?.();
      else press.up?.(e);
    }
    if (!this.#down.size) this.moving = false;
    this.#host.classList.remove("is-dragged");
  }
  #along(): void {
    const { id, press } = this.#on ?? {};
    const e = id === undefined ? undefined : this.#down.get(id);
    if (!e || !press!.along) return;
    // Hidden meanwhile, it has no edges to be near.
    if (!this.#host.offsetWidth) return void this.stop();
    if (press!.along()) {
      const [x, y] = this.#over(e);
      const by = (at: number, size: number) => Math.max(-14, Math.min(14, (at < NEAR ? NEAR - at : Math.min(0, size - NEAR - at)) / 3));
      const [dx, dy] = [by(x, this.#host.clientWidth), by(y, this.#host.clientHeight)];
      if (dx || dy) {
        this.pan(dx, dy);
        press!.move?.(e);
      }
    }
    requestAnimationFrame(() => this.#along());
  }
  // Escape, while something's dragged: it goes back, and the rest of the drag does nothing.
  stop(): boolean {
    const on = this.#on;
    if (!on) return false;
    this.#on = { id: on.id, press: {} };
    on.press.cancel?.();
    return true;
  }

  /** Has the keyboard. A tap doesn't give it to anything on its own. */
  focus(): void {
    this.#host.focus({ preventScroll: true });
  }
  at(e: { clientX: number; clientY: number }): Point {
    const [x, y] = this.#over(e);
    return [(x - this.x) / this.z, (y - this.y) / this.z];
  }
  // A place on it, on the screen.
  on(r: Rect): Rect {
    return { x: r.x * this.z + this.x, y: r.y * this.z + this.y, w: r.w * this.z, h: r.h * this.z };
  }
  get shown(): Rect {
    return {
      x: -this.x / this.z,
      y: -this.y / this.z,
      w: this.#host.clientWidth / this.z,
      h: this.#host.clientHeight / this.z,
    };
  }
  pan(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
    this.#place();
  }
  zoom(k: number, cx = this.#host.clientWidth / 2, cy = this.#host.clientHeight / 2): void {
    const z = Math.min(CLOSE, Math.max(Math.min(FAR, this.z), this.z * k));
    this.x = cx - (cx - this.x) * (z / this.z);
    this.y = cy - (cy - this.y) * (z / this.z);
    this.z = z;
    this.#place();
  }
  // All of a box in view, no closer than `most`, clear of what's over it at its top and bottom.
  fit(r: Rect | null, { most = 1, top = 24, bottom = 24 } = {}): void {
    const [w, h] = [this.#host.clientWidth, this.#host.clientHeight];
    if (!w || !h) return;
    const to = r || { x: 0, y: 0, w: 0, h: 0 };
    const edge = Math.min(32, w * 0.05);
    this.z = Math.max(LEAST, Math.min(most, (w - 2 * edge) / Math.max(1, to.w), (h - top - bottom) / Math.max(1, to.h)));
    this.x = (w - to.w * this.z) / 2 - to.x * this.z;
    this.y = top + (h - top - bottom - to.h * this.z) / 2 - to.y * this.z;
    this.#place();
  }
  // Far enough that a box shows, when none of it does.
  show(r: Rect): void {
    const s = this.shown;
    if (r.x < s.x + s.w && r.x + r.w > s.x && r.y < s.y + s.h && r.y + r.h > s.y) return;
    this.x = this.#host.clientWidth / 2 - (r.x + r.w / 2) * this.z;
    this.y = this.#host.clientHeight / 2 - (r.y + r.h / 2) * this.z;
    this.#place();
  }
  #place(): void {
    // The dots are 24 apart on it, and further where they'd run together.
    let gap = 24 * Math.max(LEAST, this.z);
    while (gap < 14) gap *= 2;
    this.#host.style.backgroundSize = `${gap}px ${gap}px`;
    this.#host.style.backgroundPosition = `${this.x - gap / 2}px ${this.y - gap / 2}px`;
    this.#placed();
  }
}
