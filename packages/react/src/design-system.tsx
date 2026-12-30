// A design system (a draft): its colors, type and sizes, its components, its pictures, and how it's used, in words.
//
// Two looks meet on this page and don't mix. What's around is the app's. A sample is the system's, in a shadow root or in
// a frame, and what a value comes to is read from its tokens.css, so it's what something made with the system gets.

import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useAppTheme } from "./app-theme.js";
import { Preview, type Kit } from "./component.js";
import {
  address,
  designData,
  firstWords,
  grouped,
  groundOf,
  inWords,
  readDesignSystem,
  shownTheme,
  type DesignPart,
  type DesignPictures,
  type DesignSystemFile,
  type DesignToken,
} from "./design-data.js";
import type { Face } from "./faces.js";
import { asset } from "./files.js";
import { Shadow } from "./html.js";
import { Markdown } from "./markdown.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { filesInBox, type Look } from "./still.js";
import { safeCss } from "./style.js";
import { Picker } from "./viewport.js";

function lookOf(path: string, files: Files, host?: Host): Look {
  const faces: Face[] = [];
  return { css: safeCss(files[path] ?? "", { files, host, from: path, faces }), faces };
}

// What each name comes to in a theme, by tokens.css, or by the tokens until that has been read.
function useValues(css: string, theme: string, tokens: readonly DesignToken[], at: number) {
  const [values, setValues] = useState<ReadonlyMap<string, string>>();
  useLayoutEffect(() => {
    const el = document.createElement("div");
    el.hidden = true;
    const style = document.createElement("style");
    style.textContent = css;
    const root = document.createElement("div");
    root.className = "or-root";
    root.dataset.theme = theme;
    el.attachShadow({ mode: "open" }).append(style, root);
    document.body.append(el);
    const now = getComputedStyle(root);
    // It's read by people too, and safeCss takes the spaces out.
    const read = (name: string) => now.getPropertyValue("--" + name).trim().replace(/url\([^)]*\)|,(?!\s)/g, (all) => (all === "," ? ", " : all));
    setValues(new Map(tokens.map(({ name }) => [name, read(name)])));
    el.remove();
  }, [css, theme, tokens]);
  return (token: DesignToken) => values?.get(token.name) || token.is[at] || "";
}

type SampleProps = { look: Look; theme: string; className?: string; style?: CSSProperties; children: string };
/** Words in the system's own type. */
const Sample = ({ look, theme, className, style, children }: SampleProps) => (
  <div className="or-ds-sample">
    <Shadow css={look.css} faces={look.faces} page={{ "data-theme": theme }}>
      <div className={className} style={{ overflowWrap: "anywhere", ...style }}>
        {children}
      </div>
    </Shadow>
  </div>
);

type Is = (token: DesignToken) => string;
type Of = { tokens: readonly DesignToken[]; is: Is };
const inPath = (path: readonly string[]) => inWords(path.filter((key) => key !== "$root").join(" "));
const short = ({ path, name }: DesignToken) => inPath(path.slice(path.length > 1 ? 1 : 0)) || name;
const Name = ({ token, children = short(token) }: { token: DesignToken; children?: string }) => (
  <span className="or-ds-name" data-old={token.old} title={token.about || undefined}>
    {children}
  </span>
);

const Colors = ({ tokens, is }: Of) => {
  const groups = grouped(tokens, (token) => inPath(token.path.slice(1, -1)));
  return groups.map(([name, list]) => (
    <div key={name}>
      {name && groups.length > 1 && <h3 className="or-ds-sub">{name}</h3>}
      <ul className="or-ds-colors">
        {list.map((token) => (
          <li key={token.id}>
            <i style={{ background: is(token) }} />
            <Name token={token}>{name && groups.length > 1 ? inPath(token.path.slice(-1)) || name : undefined}</Name>
            <code>{is(token)}</code>
          </li>
        ))}
      </ul>
    </div>
  ));
};

const Type = ({ tokens, look, theme, at }: Omit<Of, "is"> & { look: Look; theme: string; at: number }) => (
  <ul className="or-ds-type">
    {tokens.map((token) => {
      const says = (key: string) => new RegExp(`(?:^|; )${key}: ([^;]+)`).exec(token.is[at] ?? "")?.[1] ?? "";
      const size = says("font-size") && `${says("font-size")} / ${Number(Number(says("line-height")).toFixed(2))}`;
      const family = says("font-family").split(",")[0].replace(/"/g, "");
      return (
        <li key={token.id}>
          <Sample look={look} theme={theme} className={token.name}>
            {token.sample || short(token)}
          </Sample>
          <div className="or-ds-row">
            <Name token={token} />
            <code>{[family, says("font-weight"), size].filter(Boolean).join(" · ")}</code>
          </div>
        </li>
      );
    })}
  </ul>
);

const Sizes = ({ tokens, is }: Of) => (
  <ul className="or-ds-sizes">
    {tokens.map((token) => (
      <li key={token.id}>
        <Name token={token} />
        <code>{is(token)}</code>
        <i style={{ width: is(token) }} />
      </li>
    ))}
  </ul>
);

const Shapes = ({ corners, shadows, ground, is }: { corners: DesignToken[]; shadows: DesignToken[]; ground: string; is: Is }) => (
  <ul className="or-ds-shapes">
    {corners.map((token) => (
      <li key={token.id}>
        <i data-shape="corner" style={{ borderTopLeftRadius: is(token) }} />
        <Name token={token} />
        <code>{is(token)}</code>
      </li>
    ))}
    {shadows.map((token) => (
      <li key={token.id}>
        <i data-shape="shadow" style={{ background: ground }}>
          <b style={{ background: `color-mix(in srgb, ${ground} 86%, #fff)`, boxShadow: is(token) }} />
        </i>
        <Name token={token} />
      </li>
    ))}
  </ul>
);

const Others = ({ tokens, look, theme, is }: Of & { look: Look; theme: string }) => (
  <ul className="or-ds-others">
    {tokens.map((token) => (
      <li key={token.id}>
        <Name token={token}>{inPath(token.path)}</Name>
        {token.type === "gradient" && <i style={{ background: `linear-gradient(90deg, ${is(token)})` }} />}
        {token.type === "fontFamily" && (
          <Sample look={look} theme={theme} style={{ font: `20px/1.3 var(--${token.name.replace(/\./g, "\\.")})` }}>
            Aa Bb Cc 0123
          </Sample>
        )}
        <code>{is(token)}</code>
      </li>
    ))}
  </ul>
);

const drawn = /\.(?:svg|png|jpe?g|gif|webp|avif|ico)$/i;
const tiles: Record<string, number> = { xs: 72, s: 112, m: 160, l: 240, xl: 340 };
// A picture that a light ground would hide has a dark one. Nothing can be read of one from another site.
function isPale(img: HTMLImageElement) {
  const size = 32;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  try {
    const at = canvas.getContext("2d", { willReadFrequently: true })!;
    at.drawImage(img, 0, 0, size, size);
    const { data } = at.getImageData(0, 0, size, size);
    let [solid, light] = [0, 0];
    for (let i = 0; i < data.length; i += 4) {
      solid += data[i + 3] / 255;
      light += ((0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255) * (data[i + 3] / 255);
    }
    return solid > 0 && solid < size * size * 0.95 && light / solid > 0.75;
  } catch {
    return false;
  }
}
function Picture({ name, src }: { name: string; src?: string }) {
  const [pale, setPale] = useState(false);
  return (
    <figure>
      <div className="or-ds-picture" data-pale={pale || undefined}>
        {src && drawn.test(name) ? (
          <img loading="lazy" src={src} alt={name} onLoad={(e) => setPale(isPale(e.currentTarget))} />
        ) : (
          <code>{name.split(".").at(-1)}</code>
        )}
      </div>
      <figcaption>{name}</figcaption>
    </figure>
  );
}

type Section = { id: string; name: string; body: ReactNode; parts?: { id: string; name: string }[] };
const isCorner = ({ id }: DesignToken) => /radius|radii|rounded|corner/i.test(id);
// One that says its whole size, such as a poster or a slide, goes beside others: one under the other would be a long way.
const span = ({ width, height }: DesignPart) =>
  width < 700 || height < 500 ? undefined : height > width * 0.9 ? "third" : "half";

type DesignSystemProps = { model: DesignSystemFile; files: Files; host?: Host };
export function DesignSystem({ model, files: own, host }: DesignSystemProps) {
  const root = useRef<HTMLElement>(null);
  const data = useMemo(() => designData(model, own, host), [model, own, host?.paths, host?.assetUrl]);
  const files = useMemo(() => (own["tokens.css"] ? own : { ...own, "tokens.css": data.css }), [own, data.css]);
  const look = useMemo(() => lookOf("tokens.css", files, host), [files, host?.assetUrl]);
  const kit = useMemo((): Kit => {
    const stills = filesInBox(files);
    return {
      files,
      stills,
      host,
      tokens: lookOf("tokens.css", stills, host),
      bundle: lookOf("components/bundle.css", stills, host),
      libraries: model.libraries.map((lib) => lib.file).filter(Boolean),
      kept: new Map(),
    };
  }, [model, files, host?.assetUrl, host?.renderFrame]);
  const [picked, pick] = useState("");
  const theme = shownTheme(data.themes, picked, useAppTheme(root, host));
  const at = data.themes.indexOf(theme);
  const is = useValues(look.css, theme, data.tokens, at);
  const ground = groundOf(data.tokens, is, theme);

  function go(id: string) {
    const place = [...root.current!.querySelectorAll<HTMLElement>("[data-at]")].find((el) => el.dataset.at === id);
    place?.scrollIntoView();
    place?.focus({ preventScroll: true });
  }
  const place = (id: string) => ({ "data-at": id, tabIndex: -1 });
  const partId = (name: string) => "component " + name;
  // Its documents link to a component by a file of it.
  function open(path: string) {
    const [, name] = /^components\/([^/]+)\//.exec(path) ?? [];
    if (data.components.some((part) => part.name === name)) return () => go(partId(name));
  }
  const words = (source: string, from: string, level: number) => (
    <div className="or-prose">
      <Markdown source={source} files={files} host={host} from={from} level={level} open={open} />
    </div>
  );
  function component(part: DesignPart) {
    const [line, more] = firstWords(part.readme);
    const about = part.about || line;
    const usage = more || (!!line && about !== line);
    return (
      <article key={part.name} className="or-ds-part" data-span={span(part)} {...place(partId(part.name))}>
        <h3>{inWords(part.name)}</h3>
        {about && <p>{about}</p>}
        {part.preview && <Preview part={part} theme={theme} ground={ground} kit={kit} />}
        {usage && (
          <details>
            <summary>Usage</summary>
            {words(part.readme, `components/${part.name}/README.md`, 4)}
          </details>
        )}
      </article>
    );
  }
  const pictures = (group: DesignPictures) => (
    <div key={group.id}>
      <h3>{inWords(group.name)}</h3>
      {group.readme.trim() && words(group.readme.replace(/^\s*#[^\n]*\n+/, ""), `assets/${group.id}/README.md`, 4)}
      <div className="or-ds-pictures" style={{ "--tile": `${tiles[group.tile] ?? tiles.m}px` } as CSSProperties}>
        {group.files.map(({ name, path }) => (
          <Picture key={path} name={name} src={asset(address(path), files, host)} />
        ))}
      </div>
    </div>
  );

  const { tokens } = data;
  const of = (type: string) => tokens.filter((token) => token.type === type);
  const [colors, styles, lengths, shadows] = ["color", "typography", "dimension", "shadow"].map(of);
  const corners = lengths.filter(isCorner);
  const others = tokens.filter((token) => !["color", "typography", "dimension", "shadow"].includes(token.type));
  const cover = data.components.find((part) => /^cover$/i.test(part.name) && part.preview);
  const parts = grouped(
    data.components.filter((part) => part !== cover),
    (part) => part.group,
  );
  const sections: Section[] = [
    { id: "color", name: "Color", body: colors.length > 0 && <Colors tokens={colors} is={is} /> },
    { id: "type", name: "Type", body: styles.length > 0 && <Type tokens={styles} look={look} theme={theme} at={at} /> },
    ...grouped(
      lengths.filter((token) => !isCorner(token)),
      (token) => token.path[0],
    ).map(([name, list]) => ({ id: "size " + name, name: inWords(name), body: <Sizes tokens={list} is={is} /> })),
    {
      id: "shape",
      name: !shadows.length ? "Radius" : corners.length ? "Radius and shadow" : "Shadow",
      body: corners.length + shadows.length > 0 && <Shapes corners={corners} shadows={shadows} ground={ground} is={is} />,
    },
    {
      id: "other",
      name: "Other values",
      body: others.length > 0 && <Others tokens={others} look={look} theme={theme} is={is} />,
    },
    ...parts.map(([name, list]) => ({
      id: "group " + name,
      name: inWords(name) || "Components",
      body: <div className="or-ds-parts">{list.map(component)}</div>,
      parts: list.map((part) => ({ id: partId(part.name), name: inWords(part.name) })),
    })),
    { id: "pictures", name: "Pictures", body: data.pictures.length > 0 && data.pictures.map(pictures) },
    {
      id: "guide",
      name: "Guide",
      body: data.guides.length > 0 && data.guides.map(({ path, text }) => <div key={path}>{words(text, path, 3)}</div>),
    },
  ].filter((section) => section.body);
  const { problems } = data;
  return (
    <section className="or-reader or-ds" aria-label={data.title} ref={root}>
      <div className="or-ds-page">
        <div className="or-ds-top">
          <Picker
            items={data.themes.map((name) => ({ id: name, name: inWords(name) }))}
            current={theme}
            select={pick}
            label="Theme"
          />
          <nav aria-label="Sections">
            {sections.map(({ id, name, parts: inside }) => (
              <div key={id}>
                <button type="button" onClick={() => go(id)}>
                  {name}
                </button>
                {inside?.map((part) => (
                  <button key={part.id} type="button" data-part onClick={() => go(part.id)}>
                    {part.name}
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </div>
        <div className="or-ds-main">
          {problems.length > 0 && (
            <details className="or-ds-problems">
              <summary>{problems.length === 1 ? "1 problem" : problems.length + " problems"}</summary>
              <ul>
                {problems.slice(0, 50).map((problem, i) => (
                  <li key={i}>{problem}</li>
                ))}
              </ul>
            </details>
          )}
          {cover && (
            <div className="or-ds-cover" {...place(partId(cover.name))}>
              <Preview part={cover} theme={theme} ground={ground} kit={kit} />
            </div>
          )}
          {sections.map(({ id, name, body }) => (
            <section key={id} {...place(id)}>
              <h2>{name}</h2>
              {body}
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}

export const designSystem = defineReader({ marker: "design-system.json", read: readDesignSystem, View: DesignSystem });
