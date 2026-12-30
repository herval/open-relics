// What a design system's files say, worked out before any of it is drawn. Plain values, no page.

import { record } from "./data.js";
import { asset, jsonObject, natural, text } from "./files.js";
import { unmarked } from "./markdown.js";
import type { Files, Host } from "./registry.js";
import { cssSays, tokensCss, type TokensCss } from "./tokens-css.js";

const tokensFile = "design.tokens.json";
const resolverFile = "design.resolver.json";

export interface PictureGroup {
  name: string;
  /** How large its pictures are shown: xs, s, m, l or xl. */
  tile: string;
  order: string[];
  /** Uploads, each a file of _blob/. */
  files: { name: string; blob: string }[];
}
/** design-system.json: the system's name, and the order of its parts. */
export interface DesignSystemFile {
  title: string;
  components: string[];
  groups: string[];
  assetGroups: ReadonlyMap<string, PictureGroup>;
  fonts: Record<string, unknown>[];
  libraries: { name: string; version: string; global: string; file: string }[];
}
export interface DesignToken {
  id: string;
  path: string[];
  /** Its name in CSS: a variable's, or a class's for a type style. */
  name: string;
  type: string;
  about: string;
  /** What it comes to in each theme, in their order. */
  is: string[];
  sample?: string;
  /** Not to be used any more: why, or "" where it doesn't say. */
  old?: string;
}
export interface DesignPart {
  name: string;
  group: string;
  about: string;
  /** Its preview's size, 0 where it says none. */
  width: number;
  height: number;
  preview: boolean;
  readme: string;
}
export interface DesignPictures {
  id: string;
  name: string;
  tile: string;
  readme: string;
  files: { name: string; path: string }[];
}
export interface DesignData {
  title: string;
  /** The first is the default. */
  themes: string[];
  tokens: DesignToken[];
  components: DesignPart[];
  pictures: DesignPictures[];
  /** README.md, then the other documents beside it. */
  guides: { path: string; text: string }[];
  /** tokens.css, or what the tokens come to where there's none. */
  css: string;
  /** What can't be used of its tokens, and where tokens.css says something else. */
  problems: string[];
}

const strings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const records = (value: unknown) => (Array.isArray(value) ? value.filter(record) : []);
const word = (value: unknown) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

export function readDesignSystem(source: string): DesignSystemFile {
  const raw = jsonObject(source);
  const title = text(raw.title).replace(/\s+/g, " ").trim().slice(0, 120);
  if (!title) throw Error("Missing title.");
  const groups = Object.entries(record(raw.assetGroups) ? raw.assetGroups : {});
  return {
    title,
    components: strings(raw.components),
    groups: strings(raw.groups),
    assetGroups: new Map(
      groups.flatMap(([id, group]): [string, PictureGroup][] => {
        if (!record(group)) return [];
        const files = records(Object.values(record(group.files) ? group.files : {}));
        const uploads = files.map((file) => ({ name: text(file.name), blob: text(file.blob) }));
        return [
          [
            id,
            {
              name: word(group.name) || id,
              tile: word(group.tile),
              order: strings(group.order),
              files: uploads.filter((file) => file.name && file.blob),
            },
          ],
        ];
      }),
    ),
    fonts: records(raw.fonts),
    libraries: records(raw.libraries)
      .map((lib) => ({ name: word(lib.name), version: word(lib.version), global: word(lib.global), file: word(lib.file) }))
      .filter((lib) => lib.name),
  };
}

/** Its tokens as CSS, or nothing where it has none. */
function tokensOf(system: DesignSystemFile, files: Files): TokensCss | undefined {
  if (!Object.hasOwn(files, tokensFile)) return;
  const json = (path: string): unknown => {
    try {
      return Object.hasOwn(files, path) ? JSON.parse(files[path]) : undefined;
    } catch {
      return undefined;
    }
  };
  const { fonts, title } = system;
  try {
    const resolver = json(resolverFile);
    const made = tokensCss({ tokens: json(tokensFile), resolver, read: json, fonts, title });
    if (Object.hasOwn(files, resolverFile) && !record(resolver))
      made.problems.unshift(`${resolverFile} isn't a JSON object`);
    return made;
  } catch {
    return { css: "", problems: [`${tokensFile} can't be read`], themes: ["light"], tokens: [] };
  }
}

// What tokens.css says that the tokens don't. It's what draws, so this is said rather than put right.
function apart(css: string, made: TokensCss) {
  const [said, due] = [cssSays(css), cssSays(made.css)];
  return Object.keys(due)
    .filter((name) => said[name] !== due[name])
    .map((name) =>
      name.startsWith("@font-face")
        ? `tokens.css lacks a font of design-system.json's: ${name.slice(11, 80)}`
        : `tokens.css ${said[name] === undefined ? `lacks ${name}` : `says ${name} is ${said[name]}`}; the tokens say ${due[name]}`,
    );
}

/** The ones that are listed, as they're listed, then the others by name. */
const inOrder = (listed: readonly string[], all: readonly string[]) => [
  ...new Set([...listed.filter((name) => all.includes(name)), ...[...all].sort(natural)]),
];

// The first line of a preview may say where it's shown and how large it is.
function card(html: string) {
  const said = /<!--\s*@dsCard\b([^]*?)-->/.exec(html.slice(0, 2000))?.[1] ?? "";
  const words = (key: string) => new RegExp(`\\b${key}="([^"]*)"`).exec(said)?.[1].trim() ?? "";
  const size = (key: string) => Math.min(8000, Number(new RegExp(`\\b${key}="?(\\d+)`).exec(said)?.[1] ?? 0));
  return {
    group: words("group").slice(0, 80),
    about: words("subtitle").slice(0, 200),
    width: size("width"),
    height: size("height"),
  };
}

// Files of assets/<Group>/, and the uploads that the marker names. A host needn't list its files: then the ones that the
// marker names are asked for.
function picturesIn(system: DesignSystemFile, paths: readonly string[], has: (path: string) => boolean) {
  const groups = new Map<string, Map<string, string>>();
  function put(id: string, name: string, path: string) {
    groups.set(id, (groups.get(id) ?? new Map<string, string>()).set(name, path));
  }
  for (const path of paths) {
    const [, id, name] = /^assets\/([^/]+)\/(.+)$/.exec(path) ?? [];
    if (id && !/\.(?:md|json|txt)$/i.test(name)) put(id, name, path);
  }
  for (const [id, group] of system.assetGroups) {
    for (const name of group.order) {
      const path = `assets/${id}/${name}`;
      if (!groups.get(id)?.has(name) && has(path)) put(id, name, path);
    }
    for (const { name, blob } of group.files) {
      const at = "_blob/" + blob;
      const path = paths.find((file) => file === at || file.startsWith(at + ".")) ?? (has(at) ? at : undefined);
      if (path) put(id, name, path);
    }
  }
  return inOrder(system.groups, [...groups.keys()]).map((id) => {
    const [group, files] = [system.assetGroups.get(id), groups.get(id)!];
    return {
      id,
      name: group?.name ?? id,
      tile: group?.tile ?? "",
      files: inOrder(group?.order ?? [], [...files.keys()]).map((name) => ({ name, path: files.get(name)! })),
    };
  });
}

/**
 * All that a design system says: its themes, tokens, components, pictures and documents, each in the order it gives, and
 * what's wrong with them. `host.paths` has the names of the files that aren't text.
 */
export function designData(system: DesignSystemFile, files: Files, host?: Pick<Host, "paths" | "assetUrl">): DesignData {
  const paths = [...new Set([...Object.keys(files), ...(host?.paths ?? [])])];
  const read = (path: string) => (Object.hasOwn(files, path) ? files[path] : "");
  const made = tokensOf(system, files);
  const css = read("tokens.css") || made?.css || "";
  const named = [...css.matchAll(/\[data-theme=["']?([A-Za-z0-9_-]{1,64})/g)].map((found) => found[1]);
  const themes = made?.themes ?? [...new Set(["light", ...named])];
  const parts = paths.flatMap((path) => /^components\/([^/]+)\/(?:preview\.html|README\.md)$/.exec(path)?.[1] ?? []);
  const beside = paths.filter((path) => /^[^/]+\.md$/.test(path) && !["README.md", "AGENTS.md"].includes(path));
  const problems = [...(made?.problems ?? []), ...(made ? apart(css, made) : [])];
  if (made?.css && !read("tokens.css")) problems.push("tokens.css isn't here, so this is what the tokens come to");
  return {
    title: system.title,
    themes,
    tokens: (made?.tokens ?? []).flatMap(({ id, path, name, type, about, says, comes, more, deprecated }) => {
      if (says === undefined || !type) return [];
      const token: DesignToken = { id, path, name, type, about, is: [] };
      token.is = themes.map((theme) => made?.by?.[theme]?.get(id)?.comes ?? comes ?? "");
      if (typeof more?.sample === "string") token.sample = more.sample.slice(0, 200);
      if (deprecated) token.old = text(deprecated);
      return [token];
    }),
    components: inOrder(system.components, parts).map((name) => {
      const html = read(`components/${name}/preview.html`);
      return { name, ...card(html), preview: !!html, readme: read(`components/${name}/README.md`) };
    }),
    pictures: picturesIn(system, paths, (path) => asset(address(path), files, host) !== undefined).map((group) => ({
      ...group,
      readme: read(`assets/${group.id}/README.md`),
    })),
    css,
    guides: ["README.md", ...beside.sort(natural)].flatMap((path) => (read(path).trim() ? { path, text: read(path) } : [])),
    problems: problems.map((problem) => problem + "."),
  };
}

/** A file's path as a page would link to it: its name may have a % or a # in it. */
export const address = (path: string) =>
  // Half of a sign of two halves can't be in an address.
  path.replace(/[\ud800-\udfff]/gu, "\ufffd").split("/").map(encodeURIComponent).join("/");

/** The theme it's shown in: the one picked, or the app's own where the system has one called that, or its first. */
export const shownTheme = (themes: readonly string[], picked: string, app: string) =>
  themes.includes(picked) ? picked : (themes.find((theme) => theme.toLowerCase() === app) ?? themes[0]);

/** "TabBar" is "Tab bar" and "surface-raised" is "Surface raised". A name in capitals stays. */
export function inWords(name: string) {
  const apart = name.replace(/([a-z])([A-Z][a-z])/g, (_, end: string, start: string) => `${end} ${start.toLowerCase()}`);
  const said = apart.replace(/[-_\s]+/g, " ").trim();
  return said.slice(0, 1).toUpperCase() + said.slice(1);
}

/** A list by a key, in the order the keys first come. */
export function grouped<T>(list: readonly T[], key: (item: T) => string): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of list) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return [...groups];
}

/** The first paragraph of a README as plain words, and whether it says more than that. */
export function firstWords(readme: string): [string, boolean] {
  const top = readme.slice(0, 4000);
  const said = top.replace(/^\s*(?:#[^\n]*(?:\n+|$))+/, "").trim();
  const [first, ...more] = said.split(/\n\s*\n/);
  if (!first || /^\s*(?:[-*|>#]|\d+\.|```)/.test(first)) return ["", !!said];
  return [unmarked(first).replace(/\s+/g, " ").trim(), more.length > 0 || top !== readme];
}

/**
 * What a component is drawn on where its preview has no ground of its own: what the system says is behind everything, or
 * its page color by the names that systems give one.
 */
export function groundOf(tokens: readonly DesignToken[], is: (token: DesignToken) => string, theme: string) {
  const colors = tokens.filter((token) => token.type === "color");
  const names = [
    /^relic-ground$/,
    /^(?:bg|background|page|canvas|ground|paper)$/i,
    /^(?:surface|base)$/i,
    // Under other names for the whole, and not a part's own: button.bg is no page.
    /^(?:(?:colou?rs?|semantic|sys|system|theme|brand|global|app|site|body|page|surface|base|neutral|ui)[-. ])*(?:bg|background|page|canvas|ground|paper)(?:[-. ](?:base|default|primary|page|1|0))?$/i,
  ];
  for (const name of names) {
    const found = colors.find(({ path, name: said }) => {
      const own = path.slice(1).filter((key) => key !== "$root").join("-");
      return name.test(own || path[0]) || name.test(said);
    });
    if (found && is(found)) return is(found);
  }
  return /dark|night|black/i.test(theme) ? "#16181d" : "#fff";
}
