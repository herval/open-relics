import { useMemo, useState } from "react";
import { record } from "./data.js";
import { designStyles } from "./design.js";
import type { Face } from "./faces.js";
import { jsonObject, natural, text } from "./files.js";
import { contents, inner, isTag, parseHtml, project, Shadow, tags, type Tag } from "./html.js";
import { Live } from "./blocks.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { cssAsset } from "./style.js";
import { Fit } from "./viewport.js";

export function readDeck(source: string) {
  const raw = jsonObject(source);
  const order = raw.order ?? [];
  if (
    !Array.isArray(order) ||
    !order.every((s): s is string => typeof s === "string" && /^[a-z0-9_-]{1,64}$/i.test(s)) ||
    new Set(order).size !== order.length
  )
    throw Error("Invalid slide order.");
  if (raw.size !== undefined && raw.size !== "4:3" && raw.size !== "16:9") throw Error("Invalid slide size.");
  return { raw, order, width: raw.size === "4:3" ? 1440 : 1920, title: text(raw.title, "Slides") };
}
type Deck = ReturnType<typeof readDeck>;
export function slideOrder(deck: Deck, files: Files) {
  const known = new Set(deck.order);
  const rest = Object.keys(files).flatMap((path) => {
    const id = /^slides\/([a-zA-Z0-9_-]{1,64})\.html$/.exec(path)?.[1];
    return id && !known.has(id) ? [id] : [];
  });
  return [...deck.order, ...rest.sort(natural)];
}

type Event = { tag: Tag; out: boolean; order: number; group: boolean };
function steps(section: Tag) {
  const events: Event[] = [];
  const visit = (tag: Tag) => {
    if (tag.name === "aside" || tag.name === "x-embed") return;
    const a = tag.attribs;
    if (a.class?.split(/\s+/).includes("fragment")) {
      const order = parseInt(a["data-fragment-index"], 10);
      events.push({ tag, out: false, order: Number.isFinite(order) ? order : Infinity, group: Number.isFinite(order) });
    }
    for (const key of ["data-build-in", "data-build-out"]) {
      const spec = a[key];
      if (spec)
        events.push({ tag, out: key.endsWith("out"), order: Number(spec.match(/\b\d+\b/)?.[0] ?? 51), group: false });
    }
    for (const child of tag.children) if (isTag(child)) visit(child);
  };
  visit(section);
  const groups: Event[][] = [];
  for (const event of events.sort((a, b) => a.order - b.order)) {
    const last = groups.at(-1);
    if (last && event.group && last[0].group && last[0].order === event.order) last.push(event);
    else groups.push([event]);
  }
  return groups;
}
function slide(id: string, files: Files) {
  const path = "slides/" + id + ".html";
  const roots = parseHtml(files[path] ?? "").filter(
    (n) => n.type !== "comment" && (n.type !== "text" || n.data.trim()),
  );
  const section = roots[0];
  if (roots.length !== 1 || !isTag(section) || section.name !== "section" || section.attribs.id !== id) return;
  return {
    path,
    section,
    groups: steps(section),
    notes: tags(roots, (t) => t.name === "aside")
      .map(contents)
      .join("\n"),
  };
}
function deckFaces(deck: Deck, files: Files, host?: Host) {
  const faces: Face[] = [];
  if (!record(deck.raw.faces)) return faces;
  for (const face of Object.values(deck.raw.faces)) {
    if (!record(face)) continue;
    const family = text(face.family);
    if (!/^[^"\\;{}<>()\n]{1,100}$/.test(family)) continue;
    const fonts = Array.isArray(face.files) ? face.files : [face];
    for (const font of fonts) {
      if (!record(font)) continue;
      const url = cssAsset(text(font.src), { files, host });
      const weight = /^[\d ]+$/.exec(text(font.weight))?.[0] ?? "normal";
      faces.push({ family, url, weight, style: font.style === "italic" ? "italic" : "normal" });
    }
  }
  return faces;
}
const icons = new Map([
  ["check", "✓"],
  ["arrow-right", "→"],
  ["star", "★"],
  ["heart", "♥"],
  ["plus", "+"],
  ["x", "×"],
  ["circle", "○"],
  ["square", "□"],
]);
const baseCss =
  ".or-body{display:contents}section{position:relative;overflow:hidden;width:100%;height:100%;background:white} .or-connector{position:absolute;inset:0;border:0!important;overflow:visible;pointer-events:none}.or-shape{display:block;width:64px;height:32px;background:currentColor}.or-shape[data-kind=rounded]{border-radius:12px}.or-shape[data-kind=ellipse]{border-radius:50%}.or-shape[data-kind=diamond]{clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%)}.or-shape[data-kind=line]{height:4px}";

export function Slides({ model, files, host }: { model: Deck; files: Files; host?: Host }) {
  const ids = useMemo(() => slideOrder(model, files), [model, files]);
  const [at, select] = useState(0);
  const [step, setStep] = useState(0);
  const [notes, toggle] = useState(false);
  const index = Math.min(at, ids.length - 1);
  const id = ids[index];
  const current = useMemo(() => (id ? slide(id, files) : undefined), [id, files]);
  const design = useMemo(() => designStyles(files, host), [files, host]);
  const count = current?.groups.length ?? 0;
  const position = Math.min(step, count);
  const first = index === 0 && !position,
    last = index === ids.length - 1 && position === count;
  function go(delta: number) {
    if (position + delta >= 0 && position + delta <= count) {
      setStep(position + delta);
      return;
    }
    if (!ids[index + delta]) return;
    select(index + delta);
    setStep(delta < 0 ? Infinity : 0);
  }
  if (!ids.length) return <p>No slides.</p>;
  function content() {
    if (!current) return <p role="alert">Cannot open slide {id}.</p>;
    const { section, path, groups } = current;
    const visible = new Map<Tag, boolean>();
    groups.forEach((group, i) =>
      group.forEach(({ tag, out }) => {
        if (!visible.has(tag)) visible.set(tag, out);
        if (i < position) visible.set(tag, !out);
      }),
    );
    const { body, styles, faces } = project([section], {
      files,
      host,
      css: files["deck.css"],
      transform(tag, children, props) {
        if (tag.name === "aside") return null;
        if (visible.get(tag) === false) {
          props.style = { visibility: "hidden" };
          props["aria-hidden"] = true;
        }
        if (visible.get(tag)) props.className = (props.className ?? "") + " visible";
        const attrs = tag.attribs;
        if (tag.name === "x-embed")
          return (
            <div {...props}>
              <Live frame={{ kind: "embed", path, html: inner(tag), files, title: attrs.title || id }} host={host} />
            </div>
          );
        if (tag.name === "x-icon") return <span {...props}>{icons.get(attrs.name) ?? attrs.name ?? children}</span>;
        if (tag.name === "x-shape")
          return (
            <div {...props} className={"or-shape " + (props.className ?? "")} data-kind={attrs.kind}>
              {children}
            </div>
          );
        if (tag.name === "x-connector") {
          // Over its box, not after what came before it. Its border is the line's, not a frame.
          const at = (value = "") => (/^-?[\d.]+(?:px|%)?$/.test(value) ? value : 0);
          return (
            <svg
              {...props}
              className={"or-connector " + (props.className ?? "")}
              width="100%"
              height="100%"
              aria-hidden="true"
            >
              <line
                x1={at(attrs.x1)}
                y1={at(attrs.y1)}
                x2={at(attrs.x2)}
                y2={at(attrs.y2)}
                stroke="currentColor"
                strokeWidth={3}
              />
            </svg>
          );
        }
        return undefined;
      },
    });
    return (
      <Fit width={model.width} height={1080}>
        <Shadow
          css={baseCss + design.css + styles}
          faces={[...deckFaces(model, files, host), ...design.faces, ...faces]}
        >
          <div className="or-body">{body}</div>
        </Shadow>
      </Fit>
    );
  }
  return (
    <section
      className="or-reader or-deck"
      tabIndex={0}
      aria-label={model.title}
      onKeyDown={(e) => {
        if (e.target instanceof Element && e.target.closest("input,select,textarea")) return;
        if (e.key === " " && e.target instanceof Element && e.target.closest("button")) return;
        if (e.key === "ArrowRight" || e.key === " ") go(1);
        else if (e.key === "ArrowLeft") go(-1);
        else if (e.key.toLowerCase() === "n") toggle(!notes);
        else return;
        e.preventDefault();
      }}
    >
      <div
        key={id}
        className="or-slide"
        data-transition={current?.section.attribs["data-transition"]}
        style={{ aspectRatio: model.width + "/1080" }}
        onClick={(e) => {
          if (
            !e.nativeEvent
              .composedPath()
              .some((el) => el instanceof Element && el.matches("a,button,input,summary,iframe"))
          )
            go(1);
        }}
      >
        {content()}
      </div>
      <div className="or-tools">
        <button type="button" disabled={first} onClick={() => go(-1)} aria-label="Previous step" title="Previous step">
          ←
        </button>
        <output aria-live="polite">
          Slide {index + 1} of {ids.length}
          {count > 0 && " · " + position + "/" + count}
        </output>
        <button type="button" disabled={last} onClick={() => go(1)} aria-label="Next step" title="Next step">
          →
        </button>
        {current?.notes && (
          <button type="button" aria-expanded={notes} onClick={() => toggle(!notes)}>
            Notes
          </button>
        )}
      </div>
      {notes && current?.notes && <aside className="or-notes">{current.notes}</aside>}
    </section>
  );
}

export const slides = defineReader({ marker: "deck.json", read: readDeck, View: Slides });
// What a deck is drawn with, for the PowerPoint export.
export { baseCss, deckFaces, icons, slide as openSlide };
