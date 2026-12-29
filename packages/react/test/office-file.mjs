// Opens an Office file that the export made and checks what Office itself refuses to open, much of which its schemas let
// through: XML that isn't well formed, a part without a type, a relation to nothing, two shapes of a slide with one number,
// a table whose rows aren't as wide as its grid, a footnote in a footnote.
import assert from "node:assert/strict";
import { posix } from "node:path";
import { crc32, inflateRawSync } from "node:zlib";

function unzip(bytes) {
  const data = Buffer.from(bytes);
  const end = data.length - 22;
  assert.equal(data.readUInt32LE(end), 0x06054b50, "The list of parts ends the file");
  const parts = new Map();
  let at = data.readUInt32LE(end + 16);
  for (let i = data.readUInt16LE(end + 10); i > 0; i--) {
    assert.equal(data.readUInt32LE(at), 0x02014b50);
    const path = data.toString("utf8", at + 46, at + 46 + data.readUInt16LE(at + 28));
    const start = data.readUInt32LE(at + 42) + 30 + data.readUInt16LE(at + 28);
    const raw = data.subarray(start, start + data.readUInt32LE(at + 20));
    const part = data.readUInt16LE(at + 10) ? inflateRawSync(raw) : raw;
    assert.equal(part.length, data.readUInt32LE(at + 24), path);
    if (crc32) assert.equal(crc32(part), data.readUInt32LE(at + 16), path);
    assert.ok(!path.endsWith("/") && !parts.has(path), path);
    parts.set(path, /\.(?:xml|rels)$/.test(path) ? part.toString("utf8") : part);
    at += 46 + data.readUInt16LE(at + 28);
  }
  return parts;
}

function wellFormed(xml, path) {
  assert.doesNotMatch(
    xml,
    /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u,
    path + " has a sign XML can't hold",
  );
  const open = [];
  const token = /<(\/?)([\w:]+)((?:\s+[\w:]+="[^"<]*")*)\s*(\/?)>|[^<&]+|&(?:amp|lt|gt|quot);/g;
  const rest = xml.replace(/^<\?xml [^>]*\?>/, "").replace(token, (all, close, name, attributes = "", empty) => {
    if (!name) return "";
    const said = [...attributes.matchAll(/([\w:]+)=/g)].map(([, key]) => key);
    assert.equal(new Set(said).size, said.length, `${path}: ${all}`);
    assert.doesNotMatch(attributes, /&(?!(?:amp|lt|gt|quot);)|"(?:NaN|undefined|null|-?Infinity)"/, `${path}: ${all}`);
    if (close) assert.equal(open.pop(), name, path);
    else if (!empty) open.push(name);
    return "";
  });
  assert.equal(rest, "", path);
  assert.deepEqual(open, [], path);
}

/** The parts of a sound file by their path. */
export function openOffice(bytes) {
  const parts = unzip(bytes);
  const types = parts.get("[Content_Types].xml");
  assert.equal([...parts.keys()][0], "[Content_Types].xml");
  for (const [path, part] of parts) {
    if (typeof part === "string") wellFormed(part, path);
    if (path === "[Content_Types].xml") continue;
    const extension = path.slice(path.lastIndexOf(".") + 1);
    assert.ok(types.includes(`PartName="/${path}"`) || types.includes(`Extension="${extension}"`), "No type: " + path);
  }
  for (const [path, part] of parts) {
    if (typeof part !== "string" || path.endsWith(".rels")) continue;
    const { dir, base } = posix.parse(path);
    const relations = parts.get(posix.join(dir, "_rels", base + ".rels")) ?? "";
    const known = new Set(Array.from(relations.matchAll(/ Id="([^"]+)"/g), ([, id]) => id));
    for (const [, id] of part.matchAll(/ r:(?:id|embed|link)="([^"]+)"/g)) assert.ok(known.has(id), `${path}: ${id}`);
    for (const [, target] of relations.matchAll(/ Target="([^"]+)"\/>/g))
      assert.ok(parts.has(posix.join(dir, target)), `${path} points at ${target}`);
    const ids = Array.from(part.matchAll(/<p:cNvPr id="(\d+)"/g), ([, id]) => id);
    assert.equal(new Set(ids).size, ids.length, path + " numbers two shapes the same");
    for (const [, id] of part.matchAll(/ spid="(\d+)"/g)) assert.ok(ids.includes(id), `${path} moves shape ${id}`);
    for (const [table] of part.matchAll(/<a:tbl>.*?<\/a:tbl>/g)) {
      const wide = table.match(/<a:gridCol /g)?.length;
      for (const [row] of table.matchAll(/<a:tr .*?<\/a:tr>/g))
        assert.equal(row.match(/<a:tc[ >]/g)?.length, wide, path);
    }
    for (const [, drawn] of part.matchAll(/<a:pathLst>(.*?)<\/a:pathLst>/g))
      assert.match(drawn, /^<a:path [^>]*><a:moveTo>/, path + " draws from nowhere");
  }
  assert.doesNotMatch(parts.get("word/footnotes.xml") ?? "", /<w:footnoteReference /, "A footnote in a footnote");
  return parts;
}
