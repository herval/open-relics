import type { Kernel } from "./manifold.js"
import type { SceneView } from "./scene.js"

/** Where a view is seen from. Give one viewer's `camera` to the next as `look`. */
export type Camera = object
export type ModelView = {
  /** Shows a tab: "model", "scene", "tests", "build" or "tab:<id>". */
  open(tab: string): Promise<unknown>
  camera: Camera
  /** The sizes and the joints as they're set, by id. */
  values: Record<string, number>
  set: Record<string, number>
  destroy(): void
}
export type ModelOptions = {
  /** model.json, parsed. */
  model: object
  /** A file of the package, by its path there. */
  read(path: string): Promise<ArrayBuffer>
  /** Manifold, asked for once a size is changed. Without one, a part made by a recipe keeps its size. */
  kernel?: () => Promise<Kernel>
  /** The address of a tab's page, for its frame. */
  frame?(file: string): string
  /** What draws a scene, asked for once a scene is shown. By default this package's own, with an import(). */
  scene?: () => Promise<typeof import("./scene.js")>
  look?: Camera
}

/** Draws a 3D model package (model.json, a draft type) into an element, which gives the viewer its size. One without parts
 *  is only a scene, and gives what mountScene does. */
export function mountModel(root: HTMLElement, options: ModelOptions): Promise<ModelView | SceneView>
