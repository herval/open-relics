// Changing words where they are, in a slide or a page: the cursor goes where the press was, and what's typed is written to
// the same element of the file as it's typed (source.ts). Enter makes a new line, or a new item in a list, and what's pasted
// comes as plain words.

import { composes, keyOf } from "../keys.js";
import { woven } from "../weave.js";
import { unmark } from "./marks.js";
import { followed, inFile, pathOf, placed, withInner, type Reads } from "./source.js";

function textAfter(el: Element, inside: Element): boolean {
  const rest = el.ownerDocument.createRange();
  rest.selectNodeContents(inside);
  rest.setStartAfter(el);
  return !!rest.toString().trim() || !!rest.cloneContents().querySelector("img,svg,li,td");
}

/** What's drawn of a file, each of its elements where the file has it. */
export interface Drawing {
  readonly root: Element;
  /** What it's in, by itself. */
  readonly tree: Document | ShadowRoot;
  readonly as: Reads;
}
/** An element of a file, by its place under its root, with the file that it's there in. */
export interface At {
  readonly at: readonly number[];
  readonly of: string;
}
export interface Words {
  readonly box: HTMLElement;
  /** Where that or something in it is in the file, as that was with the last of what was typed. */
  at(el: Element): At | null;
  /** Something that's changed by another hand than the keyboard's, such as where a link goes: a step by itself. */
  change(make: () => void): void;
  end(): void;
}
/** Why some of what was typed isn't in the file: others changed the same words, or there's no place in its text to write it. */
export type Lost = "others" | "text";
export interface Typed {
  /** The file as it is. */
  html(): string;
  /**
   * `as`: a step back that the browser takes in what was typed, or a step by itself. `el` is what's typed in, in the `root` of
   * that. Whoever writes it may change more of those, and of the file.
   */
  write(html: string, as: "undone" | "apart" | undefined, root: Element, el: Element): boolean;
  /** `now`: what's in the file, and `at` where that is. */
  done(lost: Lost | null, now: Element, at: At): void;
  /** Whether they're typed in still, with the keyboard somewhere else: at the address of a link in them, say. */
  held?(): boolean;
  /** A key that's pressed as words are typed in, and does nothing to them here: the browser may do something with it. */
  key?(e: KeyboardEvent): void;
}
/** Null where the file has something else there. What's selected in it stays so. */
export function editWords(on: Drawing, box: HTMLElement, at: { x: number; y: number } | null, to: Typed): Words | null {
  const doc = box.ownerDocument;
  const selected = selectedIn(box);
  // Where what the file has is put together, and nothing in it does anything. It's of the document that this runs in: in one
  // without scripts, Chrome complains of each handler that's put back.
  const inert = document.implementation.createHTMLDocument("");
  // The file as it was last seen, and where in it the element is that has the words, wherever others move it.
  let had = to.html();
  let root = on.as.read(had);
  let path = pathOf(box, on.root);
  let theirs = root && placed(root, path);
  if (!root || theirs?.localName !== box.localName) return null;
  let file: Element = theirs;
  // What's in it as it was written from here: others may have changed some of that since.
  let mine = file.innerHTML;
  const holds = /<br>\s*$/.test(mine);
  const [styled, parts, ids] = [new Set<string>(), new Set<string>(), [] as string[]];
  for (const x of file.querySelectorAll("*")) {
    parts.add(x.localName);
    if (x.id) ids.push(x.id);
    if (x.matches("span,font")) styled.add(x.getAttribute("style") ?? "");
  }
  const list = box.matches("ul,ol");
  const line = box.matches("p,h1,h2,h3,h4,h5,h6,pre");
  const { display, whiteSpace } = doc.defaultView!.getComputedStyle(box);
  // A line break in its text is a space, and none at its start or its end.
  const flows = /^(normal|nowrap)$/.test(whiteSpace) && display !== "inline";

  function kept(): string {
    const copy = inert.importNode(box, true);
    unmark(copy);
    // What a browser writes as it joins two lines: the size and font that the line already has.
    for (const x of copy.querySelectorAll("span,font"))
      if (!x.className && !styled.has(x.getAttribute("style") ?? "")) x.replaceWith(...x.childNodes);
    // One that was split in two has its name twice.
    const free = [...ids];
    for (const x of copy.querySelectorAll("[id]")) {
      const i = free.indexOf(x.id);
      if (i < 0) x.removeAttribute("id");
      else free.splice(i, 1);
    }
    // What an extension of the browser puts beside the words, to check how they're spelled, say.
    for (const x of copy.querySelectorAll("*"))
      if (x.localName.includes("-") && !parts.has(x.localName)) x.replaceWith(...x.childNodes);
    // A line in a line, which isn't HTML.
    if (line)
      for (const x of copy.querySelectorAll("div,p"))
        x.replaceWith(...(x.previousSibling ? [document.createElement("br")] : []), ...x.childNodes);
    // The last one is only there to hold a line that has nothing on it yet, unless it was there before.
    const breaks = [...copy.querySelectorAll("br")];
    if (!holds && breaks.at(-1) && !textAfter(breaks.at(-1)!, copy)) breaks.pop()!.remove();
    if (box.localName === "pre" && !parts.has("br")) for (const x of breaks) x.replaceWith("\n");
    return copy.innerHTML;
  }
  let started = box.innerHTML;
  let last = started;
  let typed = false;
  // -> whether it's in the file.
  function write(as?: "undone" | "apart"): boolean {
    if (box.innerHTML === last) return open;
    last = box.innerHTML;
    typed = true;
    const html = to.html();
    if (html !== had) {
      const now = on.as.read(html);
      const there = now && followed(root!, path, now);
      if (!there) return end("others");
      [had, root, path, file] = [html, now, there, placed(now, there)!];
    }
    const words = inFile(mine, kept(), flows);
    // What somebody else wrote in it meanwhile stays, and what's typed goes with it, unless it's the same words.
    let lost = false;
    const was = file.innerHTML;
    const both = was === mine ? words : woven(mine, words, was, () => (lost = true));
    const now = withInner(html, root!, file, both, on.as, flows);
    if (now === null) return end("text");
    if (now !== html && !to.write(now, as, root!, file)) return false;
    [had, mine] = [to.html(), was === mine ? file.innerHTML : words];
    return lost ? end("others") : true;
  }
  const input = (e: Event) => void write((e as InputEvent).inputType === "historyUndo" ? "undone" : undefined);

  const go = (what: string, text = "") => doc.execCommand(what, false, text);
  const pressable = () => {
    const on = doc.getSelection()?.focusNode;
    return !!(on?.nodeType === 1 ? (on as Element) : on?.parentElement)?.closest("button,summary");
  };
  const keys = (e: KeyboardEvent) => {
    const key = (e.metaKey || e.ctrlKey) && !e.altKey ? keyOf(e) : "";
    // A step back is the browser's for as long as something's typed here, and then one of what was done before.
    if (key === "y" || (key === "z" && e.shiftKey) ? !typed : key === "z" && box.innerHTML === started) return;
    e.stopPropagation();
    if (composes(e)) return;
    // Words in a heading are bold as they are: the browser has bold be plain there.
    if (key === "b" && box.closest("h1,h2,h3,h4,h5,h6,th")) e.preventDefault();
    if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      end();
    } else if (e.key === "Enter" && (!list || e.shiftKey)) {
      e.preventDefault();
      go("insertLineBreak");
    } else if (e.key === " " && pressable()) {
      // It would press that.
      e.preventDefault();
      go("insertText", " ");
    } else to.key?.(e);
  };
  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    const lines = (e.clipboardData?.getData("text/plain") || "")
      .replace(/\r\n?/g, "\n")
      .replace(/\n+$/, "")
      .split("\n");
    lines.forEach((words, i) => {
      if (i) go(list ? "insertParagraph" : "insertLineBreak");
      if (words) go("insertText", words);
    });
  };
  const drop = (e: DragEvent) => e.preventDefault();
  const leave = () => void (to.held?.() || end());
  let open = true;
  function end(lost: Lost | null = null): false {
    if (open && !lost) write();
    if (!open) return false;
    open = false;
    box.removeEventListener("keydown", keys);
    box.removeEventListener("input", input);
    box.removeEventListener("paste", paste);
    box.removeEventListener("drop", drop);
    box.removeEventListener("blur", leave);
    box.removeAttribute("contenteditable");
    box.removeAttribute("spellcheck");
    box.blur();
    doc.getSelection()?.removeAllRanges();
    to.done(lost, file, { at: path, of: had });
    return false;
  }
  box.contentEditable = "true";
  box.spellcheck = true;
  box.focus({ preventScroll: true });
  if (selected) doc.getSelection()?.setBaseAndExtent(...selected);
  else if (at) caretAt(on.tree, at.x, at.y);
  else caretAfter(box);
  box.addEventListener("keydown", keys);
  box.addEventListener("input", input);
  box.addEventListener("paste", paste);
  box.addEventListener("drop", drop);
  box.addEventListener("blur", leave);
  return {
    box,
    at(el) {
      // Others may have put something in it that isn't here.
      const own = inert.createElement(box.localName);
      own.innerHTML = mine;
      const inside = followed(own, pathOf(el, box), file);
      return inside && { at: [...path, ...inside], of: had };
    },
    change(make) {
      write();
      if (!open) return;
      make();
      write("apart");
      // The browser knows no way back from that: the next one is a step of the file's.
      started = box.innerHTML;
      typed = false;
    },
    end,
  };
}
/** What's selected in it, from where to where. */
function selectedIn(box: Element): [Node, number, Node, number] | null {
  const on = box.ownerDocument.getSelection();
  if (!on || on.isCollapsed || !box.contains(on.anchorNode) || !box.contains(on.focusNode)) return null;
  return [on.anchorNode!, on.anchorOffset, on.focusNode!, on.focusOffset];
}
/** After its last word. */
function caretAfter(box: HTMLElement): void {
  const all = box.ownerDocument.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let last: Node = box;
  while (all.nextNode()) if (all.currentNode.textContent!.trim()) last = all.currentNode;
  const n = last === box ? 0 : last.textContent!.trimEnd().length;
  box.ownerDocument.getSelection()?.setBaseAndExtent(last, n, last, n);
}
interface Pointed {
  caretPositionFromPoint?(x: number, y: number, o?: object): { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?(x: number, y: number): Range | null;
}
function caretAt(tree: Document | ShadowRoot, x: number, y: number): void {
  const doc = tree.nodeType === 9 ? (tree as Document) : tree.ownerDocument!;
  const by: Pointed = doc;
  const p = by.caretPositionFromPoint?.(x, y, tree === doc ? {} : { shadowRoots: [tree] });
  const r = !p || !tree.contains(p.offsetNode) ? by.caretRangeFromPoint?.(x, y) : null;
  const [node, n] =
    p && tree.contains(p.offsetNode)
      ? [p.offsetNode, p.offset]
      : r && tree.contains(r.startContainer)
        ? [r.startContainer, r.startOffset]
        : [null, 0];
  if (node) doc.getSelection()?.setBaseAndExtent(node, n, node, n);
}
