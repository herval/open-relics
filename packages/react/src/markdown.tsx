import { useId, useMemo } from "react";
import MarkdownIt from "markdown-it";
import footnote from "markdown-it-footnote";
import { filled, inkOn } from "./colors.js";
import { asset, resolvePath } from "./files.js";
import { contents, isTag, parseHtml, project, tags, type Tag } from "./html.js";
import { attributes } from "./markdown-attrs.js";
import { Live } from "./blocks.js";
import type { Files, Host } from "./registry.js";

// The footnote definitions reference the CommonJS copy of markdown-it's types.
const md = new MarkdownIt({ html: true }).use(footnote as unknown as (parser: MarkdownIt) => void);
const escape = md.utils.escapeHtml;
md.core.ruler.after("inline", "picture_options", (state) => {
  for (const block of state.tokens) {
    const nodes = block.children ?? [];
    nodes.forEach((node, i) => {
      const after = nodes[i + 1];
      if (node.type !== "image" || after?.type !== "text") return;
      const options = /^\{([^}]+)\}/.exec(after.content);
      if (!options) return;
      const width = /\bwidth=(\d+)\b/.exec(options[1])?.[1];
      const align = /\balign=(center|left|right)\b/.exec(options[1])?.[1];
      if (!width && !align) return;
      if (width) node.attrSet("data-width", width);
      if (align) node.attrSet("data-align", align);
      after.content = after.content.slice(options[0].length);
    });
  }
});
// Only inline marks are part of the format. Display arbitrary HTML as source.
md.renderer.rules.html_block = (tokens, i) => escape(tokens[i].content);
md.renderer.rules.html_inline = (tokens, i) => {
  const html = tokens[i].content;
  return /^<\/?(?:mark|u|sup|sub|span)>$|^<span data-c="[#\w]+">$/.test(html) ? html : escape(html);
};
md.renderer.rules.text = (tokens, i) =>
  escape(tokens[i].content)
    .replace(/^\[([ xX])\]\s/, (_, x: string) => '<or-check done="' + (x !== " ") + '"></or-check> ')
    .replace(/\[\[([^[\]\n]+)\]\]/g, "<or-chip>$1</or-chip>")
    .replace(/(^|\s)(@[\w.-]+)/g, "$1<or-person>$2</or-person>")
    .replace(/\$([^$\n]+?)\$/g, "<or-math>$1</or-math>");

export function fenced(tag: Tag) {
  const code = tag.children.find(isTag);
  const kind = code?.attribs.class?.replace(/^language-/, "");
  return { kind, body: contents(tag).trimEnd() };
}
export function choices(blocks: Tag[]) {
  const colors = new Map<string, string | undefined>();
  for (const block of blocks) {
    const { kind, body } = fenced(block);
    if (kind !== "choices") continue;
    for (const line of body.split("\n")) {
      const [group, ...tail] = line.split(":");
      for (const item of tail.join(":").split("|")) {
        const [label, hue] = item.trim().split(":");
        if (label) colors.set(group.trim() + ": " + label.trim(), hue);
      }
    }
  }
  return colors;
}
export function parse(source: string, inline: boolean) {
  if (inline) return parseHtml(md.renderInline(source));
  // Keep attribute lines separate from the preceding table or paragraph.
  let fence = "";
  const body = source
    .split("\n")
    .map((line) => {
      const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
      if (marker) fence = fence ? (marker.startsWith(fence) ? "" : fence) : marker;
      return !fence && /^\{:\s+.*\}$/.test(line) ? "\n" + line + "\n" : line;
    })
    .join("\n");
  return parseHtml(md.render(body));
}
/** What a line of it says, without the marks. */
export const unmarked = (source: string) => contents(parse(source, true));

export function Markdown({
  source,
  files,
  host,
  inline = false,
  from,
  level = 1,
  open,
}: {
  source: string;
  files: Files;
  host?: Host;
  inline?: boolean;
  /** Its own path, which its links and pictures start from. */
  from?: string;
  /** What its largest heading is, in a page with headings of its own. */
  level?: number;
  /** What a link to a file of the package does, where there's a place for that file. */
  open?: (path: string) => (() => void) | undefined;
}) {
  const id = useId();
  const nodes = useMemo(() => parse(source, inline), [source, inline]);
  const { skip, overrides } = attributes(nodes);
  const colors = choices(tags(nodes, (t) => t.name === "pre"));
  const headings = tags(nodes, (t) => /^h[1-6]$/.test(t.name));
  const urls = new Map(headings.map((tag, i) => [tag, id + "-heading-" + i]));
  const { body } = project(nodes, {
    files,
    host,
    from,
    markdown: true,
    transform(tag, children, props) {
      const { name, attribs: a } = tag;
      if (skip.has(tag)) return null;
      if (a.id) props.id = id + "-" + a.id;
      if (urls.has(tag)) props.id = urls.get(tag);
      if (name === "a" && a.href?.startsWith("#"))
        return (
          <a id={props.id as string} href={"#" + id + "-" + a.href.slice(1)}>
            {children}
          </a>
        );
      const go = name === "a" && open?.(resolvePath(a.href ?? "", from) ?? "");
      if (go)
        return (
          <button type="button" className="or-text-link" onClick={go}>
            {children}
          </button>
        );
      if (name === "td" || name === "th") {
        const align = /text-align:(center|right|left)/.exec(a.style ?? "")?.[1];
        props.style = { textAlign: align };
      }
      const extra = overrides.get(tag);
      if (extra) Object.assign(props, extra, { style: { ...(props.style as object), ...(extra.style as object) } });
      if (name === "span" && a["data-c"]) props.style = { color: inkOn(a["data-c"], "inherit") };
      if (name === "or-check")
        return (
          <input
            type="checkbox"
            disabled
            checked={a.done === "true"}
            aria-label={a.done === "true" ? "Done" : "To do"}
          />
        );
      if (name === "or-chip" || name === "or-person") {
        const value = contents(tag);
        const label = /^\d{4}-\d\d-\d\d$/.test(value) ? <time dateTime={value}>{value}</time> : value;
        return (
          <span className="or-chip" style={filled(colors.get(value))}>
            {label}
          </span>
        );
      }
      if (name === "or-math")
        return host?.renderBlock?.("inlineMath", contents(tag)) ?? <code>{"$" + contents(tag) + "$"}</code>;
      if (name === "li" && tag.children.find(isTag)?.name === "blockquote")
        return (
          <li className="or-toggle">
            <details>{children}</details>
          </li>
        );
      if (name === "blockquote" && tag.parent && isTag(tag.parent) && tag.parent.name === "li")
        return <summary>{children}</summary>;
      if (name === "blockquote" && /^\s*\p{Extended_Pictographic}/u.test(contents(tag))) props.className = "or-callout";
      if (name === "img") {
        const path = resolvePath(a.src ?? "", from);
        const align = a["data-align"];
        props.style = {
          width: Number(a["data-width"]) || undefined,
          display: align ? "block" : undefined,
          marginLeft: align === "center" || align === "right" ? "auto" : undefined,
          marginRight: align === "center" ? "auto" : undefined,
        };
        if (path?.startsWith("files/") && /\.html?$/i.test(path) && Object.hasOwn(files, path))
          return <Live host={host} frame={{ kind: "live", path, files, html: files[path], title: a.alt || path }} />;
        if (path && /\.(?:mp4|webm|mov|mp3|wav|ogg|m4a)$/i.test(path)) {
          const url = asset(a.src, files, host, from);
          const Media = /\.(?:mp4|webm|mov)$/i.test(path) ? "video" : "audio";
          return url ? <Media controls src={url} aria-label={a.alt} /> : a.alt;
        }
      }
      if (level > 1 && urls.has(tag)) {
        const Heading = `h${Math.min(6, Number(name[1]) + level - 1)}` as "h1";
        return <Heading {...props}>{children}</Heading>;
      }
      if (name !== "pre") return;
      const { kind, body } = fenced(tag);
      if (kind === "choices" && colors.size) return null;
      if (kind === "math" || kind === "mermaid")
        return (
          host?.renderBlock?.(kind, body) ?? (
            <pre data-language={kind}>
              <code>{body}</code>
            </pre>
          )
        );
      if (kind === "toc")
        return (
          <nav aria-label="Contents">
            {headings.map((h) => (
              <a key={urls.get(h)} href={"#" + urls.get(h)}>
                {contents(h)}
              </a>
            ))}
          </nav>
        );
      if (kind === "ask")
        return (
          <aside className="or-ask">
            {body}
            {host?.draftMessage && (
              <button type="button" className="or-button" onClick={() => host.draftMessage?.(body)}>
                Draft message
              </button>
            )}
          </aside>
        );
      return undefined;
    },
  });
  return <>{body}</>;
}
