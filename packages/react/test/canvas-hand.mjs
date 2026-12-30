// What somebody does on a canvas while it's edited, for its tests: places are the canvas's own, wherever that's seen from.
import { boardAt, noteAt } from "../dist/editor/canvas/codec.js";

export const screen = (name) => boardAt(name.includes("/") ? name : `screens/${name}.html`);
export const note = (id) => noteAt(id);

export function hand(page) {
  const stage = page.locator(".or-stage");
  const at = (path) => page.locator(`.or-plane > [data-path="${path}"]`);
  /** How it's seen: from where, and how large. */
  const view = () =>
    page.locator(".or-plane").evaluate((el) => {
      const [, x, y, z] = /translate\((.+?)px, (.+?)px\) scale\((.+?)\)/.exec(el.style.transform).map(Number);
      const box = el.parentElement.getBoundingClientRect();
      return { x: x + box.left, y: y + box.top, z };
    });
  /** Where a place on the canvas is on the screen. */
  async function on([x, y]) {
    const from = await view();
    return [from.x + x * from.z, from.y + y * from.z];
  }
  /** The middle of a thing, or another place in it. */
  async function middle(path, [across, down] = [0.5, 0.5]) {
    const box = await at(path).boundingBox();
    return [box.x + box.width * across, box.y + box.height * down];
  }
  const press = async (path, where, options) => page.mouse.click(...(await middle(path, where)), options);
  /** From one place on the screen, by this much of the canvas. `held`: what's done before it's let go. */
  async function pull([x, y], [dx, dy], held) {
    const { z } = await view();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (dx * z) / 2, y + (dy * z) / 2, { steps: 3 });
    await page.mouse.move(x + dx * z, y + dy * z, { steps: 3 });
    await held?.();
    await page.mouse.up();
  }
  const drag = async (path, by, { where, held } = {}) => pull(await middle(path, where), by, held);
  /** The same with the key that lets it go past what it would line up with. */
  async function free(...what) {
    await page.keyboard.down("ControlOrMeta");
    await drag(...what);
    await page.keyboard.up("ControlOrMeta");
  }
  /** By one of its handles. */
  async function resize(name, by, held) {
    const box = await stage.locator(`.or-marks [data-h="${name}"] .or-pull`).boundingBox();
    await pull([box.x + box.width / 2, box.y + box.height / 2], by, held);
  }
  /** What's picked. */
  const picked = () => stage.locator(".or-plane > [data-path]").evaluateAll((all) => all.filter((el) => el.ariaLabel.endsWith(", selected")).map((el) => el.dataset.path.replace(/^canvas\.json\/(boards|notes)\//, "")));
  const float = stage.getByRole("toolbar", { name: "Selected" });
  return { stage, at, view, on, middle, press, pull, drag, free, resize, picked, float };
}
