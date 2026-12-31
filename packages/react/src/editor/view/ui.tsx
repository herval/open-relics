// What the editors in the app's own page put over it: menus, a panel beside what it's about, and a word when something
// couldn't be done. They're drawn inside the editor, so that they have its colors, and over all else by the browser's own top
// layer. One goes with Escape, or a press anywhere else.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { keyOf } from "../keys.js";

const DRAWN: Record<string, string> = {
  undo: "M9 14 4.5 9.5 9 5M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3",
  redo: "m15 14 4.5-4.5L15 5M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3",
  down: "M7.5 10.5 12 15l4.5-4.5",
  next: "M10.5 7.5 15 12l-4.5 4.5",
  back: "M13.5 7.5 9 12l4.5 4.5",
  check: "m5 12.5 4.5 4.5L19 7.5",
  x: "M6.5 6.5l11 11M17.5 6.5l-11 11",
  plus: "M12 5v14M5 12h14",
  more: "M6 12h.01M12 12h.01M18 12h.01",
  bold: "M8 5h5a3.5 3.5 0 0 1 0 7H8zM8 12h6a3.5 3.5 0 0 1 0 7H8z",
  italic: "M10 5h7M7 19h7M14 5l-4 14",
  strike: "M5 12h14M16.5 8C16 6 14.3 5 12 5 9.5 5 7.5 6.2 7.5 8.3M7.5 16c.5 2 2.2 3 4.5 3 2.5 0 4.5-1.2 4.5-3.3",
  underline: "M7 5v6a5 5 0 0 0 10 0V5M6 20h12",
  code: "m8.5 8-4 4 4 4M15.5 8l4 4-4 4",
  link: "M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7l-1.5 1.5M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5",
  ink: "M6 17 12 4l6 13M8.2 12.5h7.6M5 21h14",
  clear: "M6 5h13M12.5 5 10 15M5 20h8M15.5 15.5l5 5M20.5 15.5l-5 5",
  text: "M5 6h14M12 6v13",
  bullet: "M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01",
  number: "M10 7h10M10 12h10M10 17h10M4 5.5 5.5 5v4M4 14.5c.5-1 2.3-.8 2.3.3 0 1-2.3 1.7-2.3 2.7h2.5",
  todo: "M5 5h14v14H5zM8.5 12l2.5 2.5 4.5-5",
  toggle: "m8 6 6 6-6 6",
  quote: "M5 5v14M10 8h9M10 12h9M10 16h6",
  callout: "M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z",
  rule: "M4 12h16",
  table: "M4 5h16v14H4zM4 10h16M10 5v14",
  picture: "M4 5h16v14H4zM8.5 10h.01M4.5 17l5-4.5 3.5 3 3-2.5 3.5 3",
  file: "M18 9.5 11 16.5a3 3 0 0 1-4.2-4.2l7.5-7.5a2 2 0 0 1 2.9 2.9l-7.4 7.3a1 1 0 0 1-1.4-1.4l6.4-6.3",
  formula: "M17 6V5H7l5.5 7L7 19h10v-1",
  diagram: "M4 4h7v5H4zM13 15h7v5h-7zM7.5 9v8.5H13",
  ask: "M5 5h14v11h-7l-4 4v-4H5zM10.2 9.2c.3-1.6 3.6-1.5 3.6.3 0 1.2-1.8 1.2-1.8 2.3M12 13.8h.01",
  date: "M5 6h14v14H5zM5 10h14M9 4v3M15 4v3",
  choice: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  toc: "M5 6h14M8 10h11M8 14h11M5 18h14",
  note: "M4 7h9M4 12h9M4 17h6M18 6.5 19.5 6v6",
  left: "M5 6h14M5 10h9M5 14h14M5 18h9",
  center: "M5 6h14M7.5 10h9M5 14h14M7.5 18h9",
  right: "M5 6h14M10 10h9M5 14h14M10 18h9",
  up: "M12 19V5M6.5 10.5 12 5l5.5 5.5",
  under: "M12 5v14M6.5 13.5 12 19l5.5-5.5",
  before: "M19 12H5M10.5 6.5 5 12l5.5 5.5",
  after: "M5 12h14M13.5 6.5 19 12l-5.5 5.5",
  copy: "M9 9h10v11H9zM15 9V4H5v11h4",
  trash: "M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10.5 11v5M13.5 11v5",
  look: "M3 18 8 6l5 12M4.8 14h6.4M20.5 11.5v6.5M20.5 14.8a2.8 3.2 0 1 0-5.6 0 2.8 3.2 0 1 0 5.6 0",
  source: "M4 6h16v12H4zM7 15V9l2.5 3L12 9v6M16 9v6M14 13l2 2 2-2",
  guide: "M12 6.5C10 5 7.5 4.5 4.5 4.5V18c3 0 5.5.5 7.5 2 2-1.5 4.5-2 7.5-2V4.5c-3 0-5.5.5-7.5 2zM12 6.5V20",
  merge: "M4 5h16v14H4zM4 12h4M16 12h4M9.5 9.5 12 12l-2.5 2.5M14.5 9.5 12 12l2.5 2.5",
  size: "M4 12h16M7.5 8.5 4 12l3.5 3.5M16.5 8.5 20 12l-3.5 3.5",
  open: "M14 5h5v5M19 5l-8 8M17 13.5V19H5V7h5.5",
  pen: "M5 19l1-4L16.5 4.5l3 3L9 18z",
  tab: "M20 12v7H4V7h7l1.5 3H14M17 3.5v6M14 6.5h6",
  figure: "M9.5 5 8 19M16 5l-1.5 14M5 9.5h14M4.5 14.5h14",
  chart: "M5 19v-8M12 19V5M19 19v-6",
  doc: "M7 4h7l4 4v12H7zM14 4v4h4M10 12h5M10 15.5h5",
  filter: "M5 6.5h14M8 12h8M10.5 17.5h3",
  search: "M10.5 5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM14.5 14.5 19.5 19.5",
  screen: "M7 4h10v16H7zM10.5 17.2h3",
  sticky: "M5 5h14v9l-5 5H5zM19 14h-5v5",
  section: "M4.5 9h15v10h-15zM4.5 5.5h6",
  box: "M4 6h16v12H4z",
  oval: "M12 6c4.7 0 8 2.6 8 6s-3.3 6-8 6-8-2.6-8-6 3.3-6 8-6z",
  row: "M3.5 7.5h4.6v9H3.5zM9.7 7.5h4.6v9H9.7zM15.9 7.5h4.6v9h-4.6z",
  front: "M5 5h14M12 20V9M7.5 13.5 12 9l4.5 4.5",
  rear: "M5 19h14M12 4v11M7.5 10.5 12 15l4.5-4.5",
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  if (name === "grip")
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
        {[7, 12, 17].flatMap((y) => [9, 15].map((x) => <circle key={x + "," + y} cx={x} cy={y} r="1.6" />))}
      </svg>
    );
  if (/^h\d$/.test(name))
    return (
      <b className="or-ui-h" aria-hidden="true">
        H<sub>{name[1]}</sub>
      </b>
    );
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={DRAWN[name]} />
    </svg>
  );
}
const mac = typeof navigator !== "undefined" && /Mac|iP(?:hone|ad|od)/.test(navigator.platform);
/** A shortcut as this keyboard has it. */
export const keys = (mod: string): string => (mac ? mod.replace("Mod+", "⌘").replace("Shift+", "⇧") : mod.replace("Mod", "Ctrl"));
/** What's pressed here acts on what's selected, which stays so. */
export const stay = (e: { preventDefault(): void; target: EventTarget }): void => {
  if (!(e.target instanceof Element && e.target.closest("input,textarea,select"))) e.preventDefault();
};
export interface ToolProps {
  icon: string;
  label: string;
  run: (at: HTMLElement) => void;
  on?: boolean;
  off?: boolean;
  /** Its name beside it. */
  says?: ReactNode;
  opens?: boolean;
}
export function Tool({ icon, label, run, on, off, says, opens }: ToolProps) {
  return (
    <button
      type="button"
      className="or-ui-tool"
      title={label}
      aria-label={label}
      aria-pressed={opens ? undefined : on}
      aria-haspopup={opens ? "true" : undefined}
      aria-expanded={opens ? !!on : undefined}
      disabled={off}
      onClick={(e) => run(e.currentTarget)}
    >
      <Icon name={icon} />
      {says}
    </button>
  );
}

/* ---------- over the page ---------- */

/** Where something is on the screen now, for what's beside it. */
export type At = () => { left: number; top: number; right: number; bottom: number } | undefined;
export const beside = (el: Element): At => () => (el.isConnected ? el.getBoundingClientRect() : undefined);

export interface PopupProps {
  at: At;
  /** `back`: the keyboard goes where it was. */
  close: (back: boolean) => void;
  /** What opens it: a press there isn't one anywhere else. */
  by?: Element | null;
  label: string;
  role?: string;
  /** Over what it's about, where there's room. */
  over?: boolean;
  /** In the middle of it. */
  middle?: boolean;
  /** It stays while something else is pressed. */
  stays?: boolean;
  className?: string;
  children: ReactNode;
}
const isField = (el: EventTarget): boolean => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
export function Popup({ at, close, by, label, role = "dialog", over, middle, stays, className = "", children }: PopupProps) {
  const ref = useRef<HTMLDivElement>(null);
  const now = useRef({ at, close, by });
  useLayoutEffect(() => {
    now.current = { at, close, by };
  });
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showPopover?.();
    const place = () => {
      const near = now.current.at();
      if (!near) return;
      const { offsetWidth: width, offsetHeight: height } = el;
      const [w, h] = [document.documentElement.clientWidth - 8, window.innerHeight - 8];
      const [up, down] = [near.top - height - 6, near.bottom + 6];
      const under = over ? up < 8 && down + height <= h : down + height <= h || h - near.bottom > near.top;
      const left = middle ? (near.left + near.right - width) / 2 : near.left;
      el.style.left = `${Math.max(8, Math.min(left, w - width))}px`;
      el.style.top = `${under ? Math.max(8, Math.min(down, h - height)) : Math.max(8, up)}px`;
    };
    place();
    // Its place may come of what's drawn with it.
    const frame = requestAnimationFrame(place);
    const seen = new ResizeObserver(place);
    seen.observe(el);
    const outside = (e: Event) => {
      const on = e.composedPath();
      if (on.includes(el) || (now.current.by && on.includes(now.current.by))) return;
      now.current.close(false);
    };
    if (!stays) document.addEventListener("pointerdown", outside, true);
    // What's typed in a field of its own is undone in that, and not in the editor: here by a phone, below by a key.
    el.addEventListener("beforeinput", (e) => /^history/.test(e.inputType) && isField(e.target!) && e.stopPropagation());
    addEventListener("scroll", place, { capture: true, passive: true });
    addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      seen.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      removeEventListener("scroll", place, { capture: true });
      removeEventListener("resize", place);
    };
  }, [over, middle, stays]);
  return (
    <div
      ref={ref}
      popover="manual"
      className={"or-ui-pop " + className}
      role={role}
      aria-label={label}
      onMouseDown={stay}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && isField(e.target) && /^[zy]$/.test(keyOf(e.nativeEvent))) e.stopPropagation();
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }}
    >
      {children}
    </div>
  );
}

export interface Choice {
  label: string;
  run?: () => void;
  icon?: ReactNode;
  /** Another list, in this one's place. */
  more?: () => (Choice | null)[];
  says?: string;
  /** Ticked. */
  on?: boolean;
  /** It takes something away. */
  bad?: boolean;
  /** What it does goes on in the menu's place. */
  stays?: boolean;
  /** All that its row shows, in place of the icon and the words. */
  row?: ReactNode;
}
/** A line between two groups is null, and there's none at an end or beside another. */
const lined = (items: readonly (Choice | null)[]): (Choice | null)[] =>
  items.filter((item, i) => item || (items.slice(0, i).some(Boolean) && items[i + 1]));
export function Rows({ items, active, pick, id }: {
  items: readonly (Choice | null)[];
  active?: number;
  pick: (item: Choice) => void;
  id?: string;
}) {
  const ticks = items.some((item) => item?.on !== undefined);
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    row.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return items.map((item, i) =>
    item ? (
      <button
        key={i}
        ref={i === active ? row : undefined}
        id={id && `${id}-${i}`}
        type="button"
        className="or-ui-row"
        role={active !== undefined ? "option" : item.on === undefined ? "menuitem" : "menuitemradio"}
        aria-checked={item.on}
        aria-selected={active !== undefined ? i === active : undefined}
        aria-haspopup={item.more ? "menu" : undefined}
        data-bad={item.bad || undefined}
        tabIndex={-1}
        onClick={() => pick(item)}
      >
        {item.row ?? (
          <>
            {ticks ? <i>{item.on && <Icon name="check" size={16} />}</i> : item.icon !== undefined && <i>{item.icon}</i>}
            <span>{item.label}</span>
            {item.says && <small>{item.says}</small>}
            {item.more && <Icon name="next" size={16} />}
          </>
        )}
      </button>
    ) : (
      <hr key={i} />
    ),
  );
}
export function Menu({ items, close, ...rest }: Omit<PopupProps, "children"> & { items: readonly (Choice | null)[] }) {
  const [lists, setLists] = useState<{ title: string; items: readonly (Choice | null)[] }[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const now = lists.at(-1)?.items ?? items;
  const all = () => [...(box.current?.querySelectorAll<HTMLElement>("button") ?? [])];
  useEffect(() => {
    // Not the one that goes back, unless there's no other.
    const [first, second] = all();
    (lists.length ? (second ?? first) : first)?.focus({ preventScroll: true });
  }, [lists]);
  const up = () => setLists(lists.slice(0, -1));
  function key(e: KeyboardEvent) {
    const rows = all();
    const i = rows.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") rows[(i + 1) % rows.length]?.focus();
    else if (e.key === "ArrowUp") rows[(i - 1 + rows.length) % rows.length]?.focus();
    else if (e.key === "ArrowLeft" && lists.length) up();
    else if (e.key === "ArrowRight" && rows[i]?.getAttribute("aria-haspopup")) rows[i].click();
    else if (e.key === "Tab") close(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  return (
    <Popup role="menu" close={close} {...rest}>
      <div ref={box} className="or-ui-menu" onKeyDown={key}>
        {lists.length > 0 && (
          <button type="button" className="or-ui-row or-ui-up" onClick={up}>
            <i>
              <Icon name="back" size={16} />
            </i>
            <span>{lists.at(-1)!.title}</span>
          </button>
        )}
        <Rows
          items={lined(now)}
          pick={(item) => {
            if (item.more) return setLists([...lists, { title: item.label, items: item.more() }]);
            if (!item.stays) close(true);
            item.run?.();
          }}
        />
      </div>
    </Popup>
  );
}

/** A file of whoever edits. `accept`: which, as a file field has it. */
export function pickFile(accept: string, then: (file: File) => void): void {
  const field = document.createElement("input");
  Object.assign(field, { type: "file", accept });
  field.onchange = () => field.files?.[0] && then(field.files[0]);
  field.click();
}
/** A field and its button, in a panel. */
export function Field({ label, value, done, button = "Done", type = "text", hint, children }: {
  label: string;
  value: string;
  done: (value: string) => void;
  button?: string;
  type?: string;
  hint?: string;
  children?: ReactNode;
}) {
  const [now, set] = useState(value);
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  return (
    <form
      className="or-ui-form"
      onSubmit={(e) => {
        e.preventDefault();
        done(now);
      }}
    >
      <input ref={field} type={type} aria-label={label} placeholder={hint ?? label} value={now} spellCheck={false} onChange={(e) => set(e.target.value)} />
      <button type="submit" className="or-ui-go">
        {button}
      </button>
      {children}
    </form>
  );
}

/** Why something couldn't be done. It goes by itself. */
export function Said({ said }: { said: { text: string } | null }) {
  const [gone, setGone] = useState<unknown>(null);
  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setGone(said), 6000);
    return () => clearTimeout(timer);
  }, [said]);
  return (
    <div className="or-ui-said" role="status" hidden={!said || gone === said}>
      {said && gone !== said && said.text}
    </div>
  );
}
