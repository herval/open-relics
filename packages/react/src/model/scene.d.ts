import type { Camera } from "./viewer.js"

export type SceneOptions = {
  /** model.json's `scene`. */
  scene: object
  title?: string
  /** The path of a picture to show until the scene is drawn. */
  poster?: string
  read(path: string): Promise<ArrayBuffer>
  at?: Camera | null
  /** Leaves the title out. */
  bare?: boolean
}

export type SceneView = {
  camera(): Camera
  /** Moves to one of the scene's views, by id. */
  go(view: string): void
  /** Lights the scene as one of its looks says, by id. */
  light(look: string): void
  destroy(): void
}

/** Draws only the scene of a 3D model, with three.js. */
export function mountScene(root: HTMLElement, options: SceneOptions): Promise<SceneView>
