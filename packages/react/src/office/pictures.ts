export type Picture = {
  type: "png" | "jpeg" | "gif";
  bytes: Uint8Array;
  width: number;
  height: number;
  /** The drawing it was made from, for a version of Office that shows those. */
  svg?: Uint8Array;
};

const isSvg = (text: string) =>
  /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!doctype[^>]*>\s*)*<svg[\s>]/i.test(text);

/** What Office shows as it is: a PNG, a GIF or a JPEG that no camera has turned. With its size, from its first bytes. */
function known(bytes: Uint8Array): Picture | undefined {
  if (bytes.length < 26) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sized = (type: Picture["type"], width: number, height: number) =>
    width && height ? { type, bytes, width, height } : undefined;
  if (view.getUint32(0) === 0x89504e47) return sized("png", view.getUint32(16), view.getUint32(20));
  if (view.getUint32(0) === 0x47494638) return sized("gif", view.getUint16(6, true), view.getUint16(8, true));
  if (view.getUint16(0) !== 0xffd8) return;
  for (let at = 2; at + 9 < bytes.length;) {
    const marker = bytes[at + 1];
    if (bytes[at] !== 0xff || marker === 0xff) at++;
    else if (marker === 1 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
    else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return sized("jpeg", view.getUint16(at + 7), view.getUint16(at + 5));
    else {
      if (marker === 0xe1 && turned(view, at + 4)) return;
      at += 2 + view.getUint16(at + 2);
    }
  }
}

function turned(view: DataView, at: number) {
  if (at + 18 > view.byteLength || view.getUint32(at) !== 0x45786966) return false;
  const tiff = at + 6;
  const little = view.getUint16(tiff) === 0x4949;
  const list = tiff + view.getUint32(tiff + 4, little);
  if (list + 2 > view.byteLength) return false;
  for (let i = 0, entry = list + 2; i < view.getUint16(list, little) && entry + 12 <= view.byteLength; i++, entry += 12)
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little) > 1;
  return false;
}

function dataBytes(url: string) {
  const at = url.indexOf(",");
  if (/;base64$/i.test(url.slice(0, at))) return Uint8Array.from(atob(url.slice(at + 1)), (c) => c.charCodeAt(0));
  return new TextEncoder().encode(decodeURIComponent(url.slice(at + 1)));
}

export function dataUrl({ svg, type, bytes }: Picture) {
  const binary = Array.from(svg ?? bytes, (byte) => String.fromCharCode(byte)).join("");
  return `data:image/${svg ? "svg+xml" : type};base64,${btoa(binary)}`;
}

/** Whether this place can draw: a page can, a server can't. */
const canDraw = () => typeof document !== "undefined" && typeof Image !== "undefined";

/** Any picture a browser shows, drawn again as one that Office does. */
async function redraw(url: string, svg?: Uint8Array): Promise<Picture | undefined> {
  if (!canDraw()) return;
  const image = new Image();
  image.src = url;
  await image.decode();
  let { naturalWidth: width, naturalHeight: height } = image;
  if (svg) {
    const [open] = /<svg[^>]*>/i.exec(new TextDecoder().decode(svg)) ?? [""];
    const length = (name: string) =>
      Number(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`, "i").exec(open)?.[1]);
    const box = /\sviewBox\s*=\s*["']([^"']+)/i
      .exec(open)?.[1]
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    width = length("width") || box?.[2] || width;
    height = length("height") || (box ? (width * box[3]) / box[2] : 0) || height;
  }
  if (!width || !height) return;
  // A drawing has no pixels of its own, so it's made larger than it's likely to be shown.
  const scale = Math.min(svg ? 3 : 1, 4096 / Math.max(width, height));
  const paint = (w: number, h: number) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, context };
  };
  const small = paint(128, 128).context.getImageData(0, 0, 128, 128).data;
  let type: Picture["type"] = svg ? "png" : "jpeg";
  for (let i = 3; i < small.length; i += 4) if (small[i] < 255) type = "png";
  const { canvas } = paint(width * scale, height * scale);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/" + type, 0.92));
  return blob ? { type, bytes: new Uint8Array(await blob.arrayBuffer()), width, height, svg } : undefined;
}

/** Reads a picture from its address, its bytes or, for a drawing, its SVG. Undefined when it can't be shown here. */
export async function readPicture(source: string | Blob): Promise<Picture | undefined> {
  try {
    let bytes: Uint8Array;
    if (typeof source !== "string") bytes = new Uint8Array(await source.arrayBuffer());
    else if (isSvg(source)) bytes = new TextEncoder().encode(source);
    else if (/^data:/i.test(source)) bytes = dataBytes(source);
    else {
      const answer = await fetch(source).catch(() => undefined);
      // A page that may show a picture but not fetch it still draws it.
      if (!answer?.ok) return await redraw(source);
      bytes = new Uint8Array(await answer.arrayBuffer());
    }
    const picture = known(bytes);
    if (picture) return picture;
    const text = new TextDecoder().decode(bytes);
    if (isSvg(text)) return await redraw("data:image/svg+xml;charset=utf-8," + encodeURIComponent(text), bytes);
    if (typeof source === "string") return await redraw(source);
    const url = URL.createObjectURL(source);
    try {
      return await redraw(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return;
  }
}
