// A ZIP of the parts an Office file is made of. The same parts always make the same bytes.
const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n;
});
function crc32(bytes: Uint8Array) {
  let crc = ~0;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return ~crc >>> 0;
}

async function deflate(bytes: Uint8Array) {
  // Every browser and Node knows "deflate". It puts 2 bytes before the data a ZIP wants and 4 after.
  const packed = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(packed).arrayBuffer()).slice(2, -4);
}

function header(signature: number, fields: [size: 2 | 4, value: number][]) {
  const view = new DataView(new ArrayBuffer(4 + fields.reduce((sum, [size]) => sum + size, 0)));
  view.setUint32(0, signature, true);
  let at = 4;
  for (const [size, value] of fields) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

export async function zip(parts: Iterable<readonly [path: string, content: string | Uint8Array]>) {
  const encoder = new TextEncoder();
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  const size = (list: Uint8Array[]) => list.reduce((sum, bytes) => sum + bytes.length, 0);
  let count = 0;
  let offset = 0;
  for (const [path, content] of parts) {
    const name = encoder.encode(path);
    const raw = typeof content === "string" ? encoder.encode(content) : content;
    // Bytes are pictures and sounds, which are packed already.
    const data = typeof content === "string" ? await deflate(raw) : raw;
    const about: [2 | 4, number][] = [
      [2, 20], // The version it needs, no flags, how it's packed, and January 1, 1980.
      [2, 0],
      [2, data === raw ? 0 : 8],
      [2, 0],
      [2, 33],
      [4, crc32(raw)],
      [4, data.length],
      [4, raw.length],
      [2, name.length],
      [2, 0],
    ];
    const start = header(0x04034b50, about);
    body.push(start, name, data);
    directory.push(header(0x02014b50, [[2, 20], ...about, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    offset += start.length + name.length + data.length;
    count++;
  }
  const end = header(0x06054b50, [
    [2, 0],
    [2, 0],
    [2, count],
    [2, count],
    [4, size(directory)],
    [4, offset],
    [2, 0],
  ]);
  const all = [...body, ...directory, end];
  const bytes = new Uint8Array(size(all));
  let at = 0;
  for (const piece of all) {
    bytes.set(piece, at);
    at += piece.length;
  }
  return bytes;
}
