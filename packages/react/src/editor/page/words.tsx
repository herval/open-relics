// A page's words, typed where they are (still.ts), and what else there is to do with what's pressed: a link goes somewhere
// else, a picture is another one, and a line, a row or all of what's around it is copied, moved or taken out.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { resolvePath } from "../../paths.js";
import type { Host } from "../../registry.js";
import type { Ways } from "../live.js";
import type { Look } from "../messages.js";
import type { Link } from "../view/link.js";
import { beside, Field, Icon, keys, Menu, pickFile, Popup, stay, Tool, type At, type Choice } from "../view/ui.js";
import * as edits from "./edits.js";
import { isPage, type Place } from "./edits.js";
import { partOf } from "./lines.js";
import { IN_FILE, Still } from "./still.js";

const GONE = "Somebody else changed that part of the page just then. Pick the part again.";

export const textIn = (link: Link, path: string): string => {
  const row = link.live.rows.get(path);
  return typeof row === "string" ? row : "";
};
export interface WordsProps {
  still: RefObject<Still | null>;
  link: Link;
  host?: Host;
  look: Look;
  path: string;
  /** Opens another of its pages. */
  go: (path: string) => void;
  keyed: (e: KeyboardEvent) => void;
  /** Where the tools go for what's pressed. */
  tools: HTMLElement | null;
  title: string;
  /** Somebody went to it: the keyboard goes along. */
  takes?: boolean;
  /** Escape, where there's nothing here to leave. */
  leave?: () => void;
  /** How large it's drawn. */
  style?: CSSProperties;
  children?: ReactNode;
}
interface On {
  place: Place;
  /** Its words are typed in, it's picked to do something with, or it was pressed. */
  as: "typing" | "picked" | "pressed";
}
export function Words(props: WordsProps) {
  const { still, link, path, tools, title, style, children } = props;
  const box = useRef<HTMLDivElement>(null);
  const now = useRef(props);
  const held = useRef(false);
  const [on, press] = useState<On | null>(null);
  const some = useRef(false);
  const [form, setForm] = useState<{ is: "link" | "more"; by?: HTMLElement } | null>(null);
  const [, moved] = useState(0);
  const hold = (to: typeof form) => {
    held.current = !!to;
    setForm(to);
  };
  useEffect(() => {
    now.current = props;
    some.current = !!on;
    if (!still.current) return;
    still.current.title = title;
    still.current.draw();
  });
  useEffect(() => {
    const shut = () => {
      held.current = false;
      setForm(null);
    };
    const one = new Still(box.current!, {
      shown: () => ({ path, files: { ...link.files, [path]: textIn(link, path) }, host: now.current.host, theme: now.current.look.theme }),
      write: (html, join, undone) => link.live.edit({ [path]: { put: html } }, join, { undone }),
      down() {
        shut();
        if (!one.typing) press(null);
      },
      pressed(el, typing) {
        one.pick(null);
        press(el && { place: one.place(el), as: typing ? "typing" : "pressed" });
      },
      typed() {
        shut();
        press(null);
      },
      moved: () => moved((n) => n + 1),
      held: () => held.current,
      follow: (href) => opens(href, now.current)?.(),
      key(e) {
        if (e.key !== "Escape") return now.current.keyed(e);
        if (!some.current) return now.current.leave?.();
        one.pick(null);
        press(null);
      },
      links: () => void ((one.selects || one.caret?.closest("a")) && hold({ is: "link" })),
      say: (says) => link.say(says),
    });
    one.title = now.current.title;
    still.current = one;
    if (now.current.takes) one.take();
    return () => {
      one.close();
      still.current = null;
    };
  }, [link, still, path]);

  const one = still.current;
  const el = on && one?.at(on.place);
  const typing = on?.as === "typing";
  const way = (typing && one?.caret?.closest("a")) || el?.closest("a");
  // What's done with one of its elements, wherever that is by now. `back`: how that's undone, where it isn't as a text is.
  // -> where it is with that done.
  const change: Change = (place, make, back) => {
    const at = edits.follow(place, textIn(link, path));
    const html = at && make(at);
    if (html === null) link.say(at ? IN_FILE : GONE);
    else if (link.live.edit({ [path]: { put: html } }, "", { by: back?.(at!, html) })) return { ...at!, of: html };
    return null;
  };
  // Picked where it is now, or not any more.
  const pick = (place: Place | null) => {
    one?.end();
    one?.draw();
    one?.pick(place);
    hold(null);
    press(place && { place, as: "picked" });
  };
  // A form about what's typed in is done with: it goes on, or that's done with too.
  const back = (on: boolean) => {
    hold(null);
    if (typing) on ? one!.focus() : one!.end();
    else if (on) form?.by?.focus();
  };
  const at: At = () => (el ? one?.box(typing && way && el.contains(way) ? way : el) : undefined);
  // `back`: the keyboard goes back to it.
  const close = (back?: boolean) => {
    press(null);
    if (back && on) one?.take(on.place);
  };
  const about = { el, at, place: on?.place, change, close };
  return (
    <>
      {tools &&
        createPortal(
          <div className="or-ui-group" data-on={!!on || undefined} onMouseDown={stay}>
            {typing && !el?.closest("h1,h2,h3,h4,h5,h6,th") && <Tool icon="bold" label={`Bold (${keys("Mod+B")})`} on={one!.looks("bold")} run={() => one!.look("bold")} />}
            {typing && <Tool icon="italic" label={`Italic (${keys("Mod+I")})`} on={one!.looks("italic")} run={() => one!.look("italic")} />}
            {(typing || way) && <Tool icon="link" label={typing ? `Link (${keys("Mod+K")})` : "Link"} on={!!way} off={!way && !one!.selects} run={(by) => hold({ is: "link", by })} />}
            {el && <Tool icon="more" label="More" opens on={form?.is === "more"} run={(by) => hold(form ? null : { is: "more", by })} />}
            {on ? (
              <button type="button" className="or-ui-tool or-done" onClick={() => pick(null)}>
                Done
              </button>
            ) : (
              <span className="or-hint">Press any words to change them, or ↓ and Enter</span>
            )}
          </div>,
          tools,
        )}
      {children}
      <div ref={box} className="or-still" style={style} />
      {form?.is === "more" && el && <Menu at={beside(form.by!)} by={form.by} label="More" items={partMenu(typing, el, one!, path, change, pick)} close={back} />}
      {form?.is === "link" && el && <LinkForm {...props} {...about} still={one!} way={way ?? undefined} back={back} />}
      {!form && typing && way && (
        <Popup at={at} stays close={() => {}} label="Link" className="or-ui-tip">
          <span>{(way.getAttribute("href") ?? "").replace(/^https?:\/\//, "") || "Goes nowhere yet"}</span>
          {opens(way.getAttribute("href") ?? "", props) && <Tool icon="open" label="Open" run={() => opens(way.getAttribute("href")!, props)?.()} />}
          <Tool icon="pen" label="Change the link" run={() => hold({ is: "link" })} />
        </Popup>
      )}
      {!form && on?.as === "pressed" && el?.localName === "img" && <Picture {...props} {...about} />}
      {!form && on?.as === "pressed" && el?.matches("input,textarea") && (
        <Popup at={at} close={close} label="Words">
          <Field
            label={edits.saysBy(el) === "value" ? "Words" : "Hint"}
            value={el.getAttribute(edits.saysBy(el)) ?? ""}
            done={(says) => {
              close(true);
              change(on.place, (at) => edits.hinted(at, says.trim()));
            }}
          />
        </Popup>
      )}
      {!form && on?.as === "pressed" && el?.closest("svg") && (
        <Popup at={at} close={close} label="Words">
          <Field
            label="Words"
            value={el.textContent!.trim()}
            done={(says) => {
              close(true);
              change(on.place, (at) => edits.labeled(at, says.trim()));
            }}
          />
        </Popup>
      )}
    </>
  );
}

/* ---------- a link ---------- */

/** Opens what a link goes to: in the app, or here, where that's another page of this one. None: nothing does. */
function opens(href: string, { link, host, path, go }: WordsProps): (() => void) | undefined {
  if (/^(?:https?:|mailto:)/i.test(href)) return host?.openLink && (() => host.openLink!(href));
  const to = resolvePath(href, path);
  return to && to !== path && isPage(to) && link.live.rows.has(to) ? () => go(to) : undefined;
}
type Change = (place: Place, make: (at: Place) => string | null, back?: (was: Place, now: string) => Ways) => Place | null;
interface About {
  el: Element | null | undefined;
  at: At;
  place?: Place;
  change: Change;
  close: (back?: boolean) => void;
}
interface LinkFormProps extends Omit<WordsProps, "still">, About {
  still: Still;
  way?: Element;
  back: (on: boolean) => void;
}
function LinkForm({ link, path, at, change, back, still, way, el }: LinkFormProps) {
  const [bad, setBad] = useState(false);
  const inside = !!way && way !== el && !!el?.contains(way);
  const done = (to: string | null) => {
    back(true);
    if (inside) still.link(way, to);
    else if (way)
      still.apart(() => {
        // It isn't drawn again while its words are typed in.
        if (change(still.place(way), (at) => edits.linked(at, to ?? ""))) way.setAttribute("href", to ?? "");
      });
    else still.look("createLink", to ?? "");
  };
  return (
    <Popup at={at} label="Link" close={back}>
      <Field
        label="Address"
        hint="https://… or a page here"
        value={way?.getAttribute("href") ?? ""}
        button={way ? "Change" : "Link"}
        done={(typed) => {
          const to = edits.address(typed, path, (file) => file in link.files);
          if (to) done(to);
          else setBad(true);
        }}
      >
        {inside && (
          <button type="button" onClick={() => done(null)}>
            Remove
          </button>
        )}
        {bad && <p role="alert">Write an address, such as https://example.com, or the name of a file here.</p>}
      </Field>
    </Popup>
  );
}

/* ---------- a picture ---------- */

function Picture({ link, path, el, at, place, change, close }: WordsProps & About) {
  return (
    <Popup at={at} close={close} label="Picture">
      <Field
        label="Description"
        value={el!.getAttribute("alt") ?? ""}
        done={(says) => {
          close(true);
          change(place!, (at) => edits.described(at, says.trim()));
        }}
      >
        {link.attaches && (
          <button
            type="button"
            onClick={() =>
              pickFile("image/png,image/jpeg,image/gif,image/webp,image/avif,image/svg+xml", (file) => {
                close(true);
                link.attach(file).then(
                  (to) => change(place!, (at) => edits.pictured(at, edits.nameIn(path, to))),
                  (e: Error) => link.say(e.message),
                );
              })
            }
          >
            <Icon name="picture" size={16} /> Another picture…
          </button>
        )}
      </Field>
    </Popup>
  );
}

/* ---------- a part of the page ---------- */

/** The next one beside it that somebody sees, and how many further that is. */
function next(el: Element, step: 1 | -1): { by: number; to: "up" | "down" | "left" | "right" } | null {
  const a = el.getBoundingClientRect();
  let by = step as number;
  for (let x = step > 0 ? el.nextElementSibling : el.previousElementSibling; x; x = step > 0 ? x.nextElementSibling : x.previousElementSibling) {
    const b = x.getBoundingClientRect();
    const { position } = x.ownerDocument.defaultView!.getComputedStyle(x);
    if (b.width && b.height && !/^(absolute|fixed)$/.test(position)) {
      if (b.bottom <= a.top + 2 || b.top >= a.bottom - 2) return { by, to: b.top < a.top ? "up" : "down" };
      return { by, to: b.left < a.left ? "left" : "right" };
    }
    by += step;
  }
  return null;
}
const WAYS = { up: "up", down: "under", left: "before", right: "after" };
const NAMES: Readonly<Record<string, string>> = { tr: "row", li: "item", svg: "drawing", img: "picture" };

function partMenu(typing: boolean, el: Element, still: Still, path: string, change: Change, pick: (place: Place | null) => void): (Choice | null)[] {
  // Of a list that's typed in, the line that the caret's in.
  const line = typing && el.matches("ul,ol,menu") ? still.caret?.closest("li") : null;
  const part = typing || el.localName === "img" ? partOf(line ?? el) : el;
  const wide = edits.around(part);
  const [place, around] = [still.place(part), wide && still.place(wide)];
  const the = NAMES[part.localName] ? ` the ${NAMES[part.localName]}` : "";
  const does = (make: (at: Place) => string | null, by: number | null, back?: Parameters<Change>[2]) => () => {
    still.end();
    const now = change(place, make, back);
    if (now) pick(by === null ? null : edits.beside(now, by));
  };
  const moves = ([-1, 1] as const).flatMap((step) => {
    const at = next(part, step);
    return at ? [{ label: `Move${the} ${at.to}`, icon: <Icon name={WAYS[at.to]} />, run: does((one) => edits.moved(one, at.by), at.by, (was, now) => edits.movedBack(path, was, at.by, now)) }] : [];
  });
  return [
    { label: the ? `Copy${the}` : "Make a copy", icon: <Icon name="copy" />, run: does(edits.copied, 1) },
    ...moves,
    { label: `Delete${the}`, icon: <Icon name="trash" />, bad: true, run: does(edits.removed, null) },
    null,
    ...(around ? [{ label: "Select the part around", icon: <Icon name="size" />, run: () => pick(around) }] : []),
  ];
}
