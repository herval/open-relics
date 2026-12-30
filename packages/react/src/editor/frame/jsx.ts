// What JSX is made into in an editor's frame, which has no React: the drawing itself. build-editor.mjs puts this in the
// place of react/jsx-runtime, for what a reader and an editor both draw (../../drawing.tsx). It's all SVG.

interface Props {
  children?: unknown;
  [name: string]: unknown;
}
type Part = (props: Props) => Node | null;

function add(to: Node, child: unknown): void {
  if (Array.isArray(child)) for (const one of child) add(to, one);
  else if (child instanceof Node) to.appendChild(child);
  else if (typeof child === "string" || typeof child === "number") to.appendChild(new Text(String(child)));
}
const named = (name: string): string =>
  name === "className" ? "class" : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

export function Fragment({ children }: Props): Node {
  const out = document.createDocumentFragment();
  add(out, children);
  return out;
}
export function jsx(type: string | Part, props: Props): Node | null {
  if (typeof type !== "string") return type(props);
  const { children, ...rest } = props;
  const e = document.createElementNS("http://www.w3.org/2000/svg", type);
  for (const [name, value] of Object.entries(rest)) if (value != null) e.setAttribute(named(name), String(value));
  add(e, children);
  return e;
}
export { jsx as jsxs };
