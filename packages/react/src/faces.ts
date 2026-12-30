// The fonts that a package brings. Only Safari reads @font-face inside a shadow tree, so the document loads them. It's the
// host's document: there, each has a name that no one else uses, or a package could change the host's own words.

/** What the package calls a font, where its file is if it's here, and which of its family it is. */
export type Face = { family: string; url?: string; weight: string; style: string; range?: string };

const generic =
  /^(?:serif|sans-serif|monospace|cursive|fantasy|math|emoji|system-ui|ui-[a-z-]+|inherit|initial|unset|revert|revert-layer)$/i;

function hash(text: string) {
  let n = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 0x01000193);
  return (n >>> 0).toString(36);
}
// A data: address has the whole file in it. Its start, its end and its length tell it from any other.
const brief = (url: string) => (url.length < 4096 ? url : url.slice(0, 2048) + url.length + url.slice(-2048));
/** What each family is called in the document. The same files come to the same name. */
export function faceNames(faces: readonly Face[]) {
  const families = new Map<string, Face[]>();
  for (const face of faces) {
    const key = face.family.toLowerCase();
    if (face.url) families.set(key, [...(families.get(key) ?? []), face]);
  }
  const said = (list: Face[]) => JSON.stringify(list.map((face) => ({ ...face, url: brief(face.url!) })));
  return new Map(Array.from(families, ([family, list]) => [family, "or-font-" + hash(said(list))]));
}

/** Styles that ask for those fonts as the document has them, then by the name they gave. */
export function withFaces(css: string, names: ReadonlyMap<string, string>) {
  if (!names.size) return css;
  const families = Array.from(names.keys(), (name) => name.replace(/[$()*+./?[\\\]^{|}]/g, "\\$&"));
  const each = families.sort((a, b) => b.length - a.length).join("|");
  const spot = new RegExp(`"(${each})"|(^|[,\\s])(${each})(?=\\s*(?:[,!]|$))`, "giu");
  // A font is named in font, in font-family, or in a variable for one of them. An address may have a semicolon in it.
  return css.replace(
    /([{;](?:font|font-family|--[^:;{}]+):)((?:url\([^()]*\)|[^;}])*)/gi,
    (_, property: string, value: string) =>
      property +
      value.replace(spot, (whole, quoted?: string, before = "", bare = "") => {
        if (quoted === undefined && generic.test(bare)) return whole;
        const family: string = quoted ?? bare;
        return `${before}"${names.get(family.toLowerCase())}","${family}"`;
      }),
  );
}

/** The fonts as a stylesheet of the document's, by the names the package gave them. */
export const faceCss = (faces: readonly Face[]) =>
  faces
    .filter((face) => face.url)
    .map(
      ({ family, url, weight, style, range }) =>
        `@font-face{font-family:"${family}";font-weight:${weight};font-style:${style};` +
        `${range ? `unicode-range:${range};` : ""}src:url("${url}")}`,
    )
    .join("");

// What each document has loaded, and how many shadow trees use it.
const loaded = new WeakMap<Document, Map<string, { font: FontFace; uses: number }>>();

/** Has the document load them, until what's returned is called. */
export function loadFaces(doc: Document, faces: readonly Face[]) {
  const Font = (doc.defaultView as (Window & typeof globalThis) | null)?.FontFace;
  if (!Font || !doc.fonts) return () => {};
  const names = faceNames(faces);
  const here = loaded.get(doc) ?? new Map<string, { font: FontFace; uses: number }>();
  loaded.set(doc, here);
  const used = new Set<string>();
  for (const face of faces) {
    const name = names.get(face.family.toLowerCase());
    const key = name + JSON.stringify(face);
    if (!name || used.has(key)) continue;
    used.add(key);
    const known = here.get(key);
    if (known) known.uses++;
    else {
      const { weight, style, range } = face;
      const font = new Font(name, `url("${face.url}")`, { weight, style, unicodeRange: range, display: "swap" });
      doc.fonts.add(font);
      here.set(key, { font, uses: 1 });
    }
  }
  return () => {
    for (const key of used) {
      const known = here.get(key)!;
      if (--known.uses) continue;
      doc.fonts.delete(known.font);
      here.delete(key);
    }
  };
}
