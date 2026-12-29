/** Something of the package that its Office file doesn't have, by its name in the package. */
export type Lost = {
  kind: "font" | "picture" | "icon" | "media" | "attachment" | "live" | "diagram" | "formula";
  name: string;
};
export type OfficeFile = { name: string; type: string; bytes: Uint8Array; lost: Lost[] };

export interface ExportOptions {
  /** The host's own: where a file of the package can be read from. */
  assetUrl?: (path: string) => string | undefined;
  /**
   * A picture of what an Office file can't hold: a Mermaid diagram from its source, a live block or an embed from its
   * HTML. SVG as text, or the bytes of any picture. Without one, a diagram shows its source and a live part its title.
   */
  drawBlock?: (kind: "mermaid" | "live" | "embed", source: string) => DrawnBlock | Promise<DrawnBlock>;
}
export type DrawnBlock = string | Blob | null | undefined;

export function lostList() {
  const list = new Map<string, Lost>();
  return {
    add: (kind: Lost["kind"], name: string) => void list.set(kind + "\n" + name, { kind, name }),
    all: () => [...list.values()],
  };
}

/** A file's name that every system takes. */
export const fileName = (title: string, extension: string) =>
  (title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .slice(0, 100)
    .trim() || "Untitled") + extension;
