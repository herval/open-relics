// What somebody does in the page editor, for its tests: a press is where the words are, whatever is over them, as it is by
// hand.

export function hand(page) {
  /** Where a text of the page is, which is scrolled to: the middle of it, or the part of its width that `at` says. At 1
   *  it's after its last letter, whatever line that is on. */
  async function place(text, at = 0.5) {
    await page.waitForFunction(() => document.querySelector(".or-still iframe")?.contentDocument?.body?.childElementCount);
    const where = await page.locator(".or-still iframe").evaluate(
      (frame, [text, at]) => {
        const doc = frame.contentDocument;
        const walk = doc.createTreeWalker(doc.body, 4);
        while (walk.nextNode()) {
          const node = walk.currentNode;
          const i = node.data.indexOf(text);
          if (i < 0 || node.parentElement.closest("script,style")) continue;
          const range = doc.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + text.length);
          const part = () => [...range.getClientRects()].at(at === 1 ? -1 : 0);
          let box = part();
          if (!box) continue;
          if (box.top < 0 || box.bottom > frame.clientHeight) {
            node.parentElement.scrollIntoView({ block: "center" });
            box = part();
          }
          const by = frame.getBoundingClientRect();
          // It may be drawn smaller than it is.
          const k = by.width / frame.offsetWidth;
          return [by.left + (frame.clientLeft + box.left + box.width * at) * k, by.top + (frame.clientTop + box.top + box.height / 2) * k];
        }
        return null;
      },
      [text, at],
    );
    if (!where) throw new Error(`"${text}" isn't on the page.`);
    return where;
  }
  const press = async (text, at, options) => page.mouse.click(...(await place(text, at)), options);
  /** The same for an element. */
  const placeOf = (selector) =>
    page.locator(".or-still iframe").evaluate((frame, selector) => {
      const el = frame.contentDocument.querySelector(selector);
      el.scrollIntoView({ block: "center" });
      const [box, by] = [el.getBoundingClientRect(), frame.getBoundingClientRect()];
      return [by.left + frame.clientLeft + box.left + box.width / 2, by.top + frame.clientTop + box.top + box.height / 2];
    }, selector);
  /** From one place to another with the button down, which selects words. */
  async function drag(from, to) {
    const steps = [0.25, 0.5, 0.75, 1].map((n) => from.map((v, i) => v + (to[i] - v) * n));
    if (page.context().browser().browserType().name() !== "chromium") {
      await page.mouse.move(...from);
      await page.mouse.down();
      for (const step of steps) await page.mouse.move(...step);
      return page.mouse.up();
    }
    // Playwright's own waits, in Chrome, for a script to run in each frame, and none does in this one.
    const by = await page.context().newCDPSession(page);
    const send = (type, [x, y], buttons) =>
      by.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
    await send("mousePressed", from, 1);
    for (const step of steps) await send("mouseMoved", step, 1);
    await send("mouseReleased", to, 0);
    await by.detach();
  }
  return { place, press, placeOf, drag };
}
