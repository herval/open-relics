// How large a component's preview is drawn, by what it says it needs. Only the preview knows that: it's a page in a frame,
// or a picture of one.

export type Size = { height: number; wide: number };
/**
 * What it says. `wide` is how wide it is where it doesn't fit, else 0, and `window` how tall its window was then, which a
 * page that a host serves itself needn't say.
 */
export type Asked = Size & { window?: number };

const [tallest, widest] = [6000, 2400];

/**
 * It gets the height it asks for. One that's made of its window's height, such as a body of 100vh with a padding, asks for
 * more each time it gets what it asked for, and would grow for ever. One that's opening asks often too, but that ends. So
 * one that asked three times and still doesn't fit has to wait until it's quiet, for `quiet` ms, and gets what it asks for
 * then. If that isn't enough either, it's back to what it asked for first, and stays there.
 *
 * `set` hears of each new size.
 */
export function sizer(set: (size: Size) => void, quiet = 400) {
  let size: Size = { height: 0, wide: 0 };
  let [asks, first, widened] = [0, 0, 0];
  let state: "open" | "last" | "shut" = "open";
  let timer: ReturnType<typeof setTimeout> | undefined;
  function give(next: Partial<Size>) {
    size = { ...size, ...next };
    set(size);
  }
  return {
    /** `boxOf` is how tall its box is once it has said a height. */
    hear({ height: said, wide, window }: Asked, boxOf: (height: number) => number) {
      // A header of 100% and a padding is always a little wider than its window. It's made wider three times at most.
      if (wide > size.wide && widened++ < 3) give({ wide: Math.min(widest, Math.round(wide)) });
      const height = Math.min(tallest, Math.round(said));
      if (height <= 0 || state === "shut") return;
      clearTimeout(timer);
      const box = boxOf(size.height);
      if (height > box + 1) {
        if (state === "last") {
          state = "shut";
          give({ height: first });
        } else if (asks++ < 3) {
          if (asks === 1) first = height;
          give({ height });
        } else
          timer = setTimeout(() => {
            state = "last";
            give({ height });
          }, quiet);
        return;
      }
      // It was told before its box had grown.
      if (window === undefined ? height >= box - 1 : height > window + 1) return;
      [asks, state] = [0, "open"];
      if (Math.abs(height - size.height) > 1) give({ height });
    },
    /** For another page, or more or less room. It keeps its height until it says another, if that was one that did. */
    again() {
      clearTimeout(timer);
      if (size.wide || asks || state !== "open") give({ height: asks || state !== "open" ? 0 : size.height, wide: 0 });
      [asks, widened, state] = [0, 0, "open"];
    },
    stop: () => clearTimeout(timer),
  };
}
