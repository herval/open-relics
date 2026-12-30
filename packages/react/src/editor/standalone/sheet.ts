import { engineFrom } from "../engine.js";
import { sheet } from "../framed.js";
import { SheetForm } from "../workbook/codec.js";
import { opened } from "./open.js";
import type { OpenEditor, OpenProps } from "./types.js";

export * from "./types.js";

/** Opens the sheet editor in this page, which is all its own: it needs `…/standalone/sheet.css` too. */
export const openEditor = (props: OpenProps): Promise<OpenEditor> =>
  opened(
    { ...sheet, form: (files, app) => new SheetForm(files, app, props.sheet) },
    () => import("../frame/sheet/main.js"),
    props,
    ({ engineUrl = "" }) => engineFrom(engineUrl, () => import("../calculator.js")),
  );
