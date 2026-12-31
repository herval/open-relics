import { useState } from "react";
import { record, uniqueIds } from "./data.js";
import { Designed } from "./designed.js";
import { jsonObject, text } from "./files.js";
import { Markdown } from "./markdown.js";
import { defineReader, type Files, type Host } from "./registry.js";
import { Picker } from "./viewport.js";

export const settings = (source: string | undefined, markdown: string) =>
  settingsOf(source === undefined ? {} : jsonObject(source), markdown);
export function settingsOf(raw: Readonly<Record<string, unknown>>, markdown: string) {
  const look = record(raw.look) ? raw.look : {};
  const title = text(raw.title, /^#\s+(.+)$/m.exec(markdown)?.[1] ?? "Doc");
  const items = [{ id: "doc.md", name: title }];
  if (raw.tabs !== undefined) {
    if (!Array.isArray(raw.tabs)) throw Error("Invalid tabs.");
    uniqueIds(raw.tabs);
    for (const tab of raw.tabs) {
      if (!/^tabs\/[a-z0-9_-]{1,64}\.md$/i.test(text(tab.file))) throw Error("Invalid tab path.");
      items.push({ id: tab.file, name: text(tab.title, tab.id) });
    }
    uniqueIds(items);
  }
  return { title, items, look };
}

export function Doc({ model, files, host }: { model: string; files: Files; host?: Host }) {
  const [active, set] = useState("doc.md");
  let options;
  try {
    options = settings(files["doc.json"], model);
  } catch {
    return <p role="alert">Cannot open doc.json.</p>;
  }
  const { items, look } = options;
  const path = items.some((t) => t.id === active) ? active : "doc.md";
  const source = path === "doc.md" ? model : files[path];
  return (
    <Designed files={files} host={host}>
      <section className="or-reader or-doc" data-width={text(look.width)} data-font={text(look.font)}>
        <Picker items={items} current={path} select={set} label="Document tabs" />
        {source === undefined ? (
          <p role="alert">Missing {path}.</p>
        ) : (
          <article key={path}>
            <Markdown source={source} files={files} host={host} />
          </article>
        )}
      </section>
    </Designed>
  );
}
export const doc = defineReader({ marker: "doc.md", read: (s) => s, View: Doc });
