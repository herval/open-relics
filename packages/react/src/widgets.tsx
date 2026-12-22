import { HtmlPanel, TextBlock } from "./blocks.js";
import type { Panel } from "./data.js";
import { Diagram } from "./diagram.js";
import { text } from "./files.js";
import { LinkCard, List, Options, Tasks } from "./items.js";
import { Markdown } from "./markdown.js";
import type { Files, Host, PanelData } from "./registry.js";

type WidgetProps = { panel: Panel; data: PanelData; files: Files; host?: Host };

export function Widget({ panel, data, files, host }: WidgetProps) {
  switch (panel.type) {
    case "note":
    case "doc":
      return <TextBlock><Markdown source={text(data.text)} host={host} files={files} /></TextBlock>;
    case "link":
      return <LinkCard data={data} files={files} host={host} />;
    case "list":
      return <List data={data} files={files} host={host} />;
    case "tasks":
      return <Tasks data={data} files={files} host={host} />;
    case "options":
      return <Options data={data} files={files} host={host} />;
    case "diagram":
      return <Diagram data={data} host={host} title={panel.title} />;
    case "html":
      return <HtmlPanel panel={panel} data={data} files={files} host={host} />;
    default:
      return <p>Unsupported panel · {panel.type}</p>;
  }
}
