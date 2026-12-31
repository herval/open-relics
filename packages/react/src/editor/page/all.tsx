// The editor of any package's files, as the text they are. What its readers see is beside them.

import { Live } from "../live.js";
import { useLink, type ViewProps } from "../view/link.js";
import { Pages } from "./editor.js";

export default function FilesEditor({ session, ...rest }: ViewProps) {
  return <Pages {...rest} link={useLink(session, (of) => new Live(of))} home={session.marker} />;
}
