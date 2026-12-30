/** A TrueType font made here: every character is one box, `wide` thousandths of the size. */
export function boxFont(family, wide) {
  const u16 = (...list) => list.flatMap((n) => [(n >> 8) & 255, n & 255]);
  const u32 = (...list) => list.flatMap((n) => u16(n >>> 16, n & 0xffff));
  const none = (count) => Array(count).fill(0);
  // One contour of four corners, each a step from the one before.
  const box = [...u16(1, 0, 0, wide, 700, 3, 0), 1, 1, 1, 1, ...u16(0, 0, wide, 0, 0, 700, 0, -700)];
  const names = [family, "Regular", family + " test", family, "Version 1.0", family.replace(/\W/g, "")];
  const words = names.map((name) => Array.from(name).flatMap((letter) => u16(letter.charCodeAt(0))));
  const starts = words.map((_, i) => words.slice(0, i).flat().length);
  const tables = {
    "OS/2": [
      ...u16(3, wide, 400, 5, 0, ...none(10), 0),
      ...none(26),
      ...Array.from("test", (letter) => letter.charCodeAt(0)),
      ...u16(64, 32, 126, 800, -200, 0, 800, 200),
      ...none(8),
      ...u16(500, 700, 0, 32, 0),
    ],
    // Space to ~, each the same box.
    cmap: [...u16(0, 1, 3, 1), ...u32(12), ...u16(4, 222, 0, 4, 4, 1, 0, 126, 65535, 0, 32, 65535, 0, 1, 4, 0), ...Array(95).fill(u16(1)).flat()],
    glyf: [...box, ...none(-box.length & 3)],
    head: [...u32(65536, 65536, 0, 0x5f0f3cf5), ...u16(3, 1000), ...none(16), ...u16(0, 0, wide, 700, 0, 8, 2, 1, 0)],
    hhea: [...u32(65536), ...u16(800, -200, 0, wide, 0, 0, wide, 1, 0, 0, 0, 0, 0, 0, 0, 2)],
    hmtx: u16(wide, 0, wide, 0),
    loca: u32(0, 0, box.length + (-box.length & 3)),
    maxp: [...u32(65536), ...u16(2, 4, 1, 0, 0, 2), ...none(16)],
    name: [...u16(0, 6, 78), ...words.flatMap((bytes, i) => u16(3, 1, 0x409, i + 1, bytes.length, starts[i])), ...words.flat()],
    post: [...u32(0x30000), ...none(28)],
  };
  const list = Object.entries(tables);
  const head = [...u32(65536), ...u16(list.length, 128, 3, 16 * list.length - 128)];
  const body = [];
  for (const [tag, bytes] of list) {
    const padded = [...bytes, ...none(-bytes.length & 3)];
    let sum = 0;
    for (let i = 0; i < padded.length; i += 4) sum = (sum + Buffer.from(padded).readUInt32BE(i)) >>> 0;
    head.push(...Buffer.from(tag), ...u32(sum, 12 + 16 * list.length + body.length, bytes.length));
    body.push(...padded);
  }
  return Buffer.from([...head, ...body]);
}
