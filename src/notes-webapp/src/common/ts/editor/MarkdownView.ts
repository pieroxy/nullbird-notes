import m from "mithril";
import { cutAtMatches, MAX_MATCHES, Range } from "../utils/Search";
import { figure, inlineImage } from "./ImageViewer";
import { Block, Inline, ListItem, parseMarkdown } from "./MarkdownTree";

/** While a search is active, for the view and the editor. */
export interface ViewFind {
  /** In the text; one more than {@link MAX_MATCHES} when there are more. */
  matches: Range[];
  /** The one selected, -1 before stepping to any. */
  current: number;
  /** Changed to select the current match. */
  jump: number;
}

/** A source offset shown at {@code offset} pixels below the top (negative: partly scrolled off). */
export interface ScrollAnchor {
  pos: number;
  offset: number;
}

export interface MarkdownViewAttrs {
  text: string;
  find?: ViewFind;
  /** Where to scroll to when it shows: what the editor had at its top. */
  anchor?: ScrollAnchor;
  monospace: boolean;
  /** A task's box clicked: {@code marker} is the offset of its "[ ]" or "[x]". None: read-only, the boxes don't change. */
  onToggleTask?: (marker: number) => void;
  /** A merge mark's remove button clicked: {@code lineStart}, its line's offset. None: read-only, no button. */
  onRemoveMergeMark?: (lineStart: number) => void;
  /** Alt-clicked with a mouse, double-tapped with a finger: the source offset nearest to where. */
  onEditAt?: (pos: number) => void;
  /** A plain click or tap edits too, or Enter: but on a link, a box or an image, or to select text. */
  editOnClick?: boolean;
  /** Said when there's no text. */
  empty?: string;
}

interface Context {
  attrs: MarkdownViewAttrs;
  matches: Range[];
  current: number;
}

/**
 * A note's Markdown, rendered: elements built from the parsed tree, never HTML from the text.
 * Blocks carry their source offset ({@code data-pos}), and texts that are the source verbatim
 * theirs ({@code data-text-pos}): for a click to edit to find where it was in the source, and for
 * search matches to be marked. A match in what doesn't show as typed (a link's URL, an entity)
 * isn't marked; stepping to it scrolls to its block.
 */
export class MarkdownView implements m.ClassComponent<MarkdownViewAttrs> {
  private text?: string;
  private blocks: Block[] = [];
  private lastJump?: number;
  /** The kind of the last pointer pressed: a double-click edits only from a finger, a mouse's selects a word. */
  private pointerType = "mouse";

  /** At the editor's place, rather than on the current match, during a search too. */
  oncreate({ attrs, dom }: m.VnodeDOM<MarkdownViewAttrs>) {
    if (attrs.anchor) {
      scrollToAnchor(dom as HTMLElement, attrs.anchor);
      this.lastJump = attrs.find?.jump;
    }
    this.showCurrent(attrs, dom as HTMLElement);
  }

  onupdate({ attrs, dom }: m.VnodeDOM<MarkdownViewAttrs>) {
    this.showCurrent(attrs, dom as HTMLElement);
  }

  private showCurrent(attrs: MarkdownViewAttrs, dom: HTMLElement) {
    if (!attrs.find || attrs.find.jump === this.lastJump) return;
    this.lastJump = attrs.find.jump;
    const match = attrs.find.matches[attrs.find.current];
    if (!match) return;
    let target = dom.querySelector("mark.current");
    if (!target) {
      // The innermost block starting at or before the match.
      for (const block of dom.querySelectorAll<HTMLElement>("[data-pos]")) {
        if (Number(block.dataset.pos) <= match.start) target = block;
      }
    }
    target?.scrollIntoView({ block: "center" });
  }

  view({ attrs }: m.Vnode<MarkdownViewAttrs>): m.Children {
    if (attrs.text !== this.text) {
      this.text = attrs.text;
      this.blocks = parseMarkdown(attrs.text);
    }
    const ctx: Context = { attrs, matches: attrs.find?.matches.slice(0, MAX_MATCHES) ?? [], current: attrs.find?.current ?? -1 };
    const onEditAt = attrs.onEditAt;
    return m(".mdview" + (attrs.monospace ? ".monospace" : ""), onEditAt ? {
      // In the note's pane, which it scrolls: with the focus, the keyboard scrolls it.
      tabindex: 0,
      onpointerdown: (e: PointerEvent & { redraw?: boolean }) => {
        this.pointerType = e.pointerType;
        e.redraw = false;
      },
      // Not followed, a link: Safari would download it on Option-click.
      onclick: (e: MouseEvent) => {
        const plain = attrs.editOnClick && !(e.target as Element).closest("a, input, button, img") && !getSelection()?.toString();
        if (!plain && (!e.altKey || this.pointerType !== "mouse" || (e.target as Element).closest("input"))) return;
        e.preventDefault();
        editAt(e, attrs.text, onEditAt);
      },
      ondblclick: (e: MouseEvent) => {
        if (attrs.editOnClick || this.pointerType === "mouse" || (e.target as Element).closest("a, input")) return;
        editAt(e, attrs.text, onEditAt);
      },
      onkeydown: (e: KeyboardEvent) => {
        if (!attrs.editOnClick || e.key !== "Enter" || e.target !== e.currentTarget) return;
        e.preventDefault();
        onEditAt(attrs.text.length);
      },
    } : {}, this.blocks.length ? this.blocks.map((block) => renderBlock(block, ctx)) : m("p.muted", attrs.empty ?? "Empty note."));
  }
}

const POSITIONED = "[data-pos], [data-text-pos]";

function posOf(element: HTMLElement): number {
  return Number(element.dataset.textPos ?? element.dataset.pos);
}

/** The innermost element at the top of the view in {@code editor} (its .mdview), if it shows. */
export function viewTop(editor: HTMLElement): ScrollAnchor | undefined {
  const view = editor.querySelector<HTMLElement>(".mdview");
  if (!view) return undefined;
  const top = view.getBoundingClientRect().top;
  let best: HTMLElement | undefined;
  let bestTop = 0;
  // In document order, an element's descendants come right after it.
  for (const element of view.querySelectorAll<HTMLElement>(POSITIONED)) {
    const rect = element.getBoundingClientRect();
    if (rect.bottom <= top) continue;
    if (best && !best.contains(element)) break;
    best = element;
    bestTop = rect.top;
  }
  return best ? { pos: posOf(best), offset: bestTop - top } : undefined;
}

/** The last element starting at or before the anchor's offset (offsets grow in document order), placed as it was. */
function scrollToAnchor(view: HTMLElement, anchor: ScrollAnchor) {
  let target: HTMLElement | undefined;
  for (const element of view.querySelectorAll<HTMLElement>(POSITIONED)) {
    if (posOf(element) > anchor.pos) break;
    target = element;
  }
  if (target) view.scrollTop += target.getBoundingClientRect().top - view.getBoundingClientRect().top - anchor.offset;
}

/** Below the last block, or in an empty note: at the end. */
function editAt(e: MouseEvent, text: string, onEditAt: (pos: number) => void) {
  const caret = caretAt(e.clientX, e.clientY);
  if (caret && caret.node.nodeType === Node.TEXT_NODE) {
    const piece = caret.node.parentElement?.closest<HTMLElement>("[data-text-pos]");
    if (piece && piece.firstChild === caret.node) {
      onEditAt(Number(piece.dataset.textPos) + caret.offset);
      return;
    }
  }
  const block = (e.target as Element).closest<HTMLElement>("[data-pos]");
  onEditAt(block ? Number(block.dataset.pos) : text.length);
}

/** The text position under a point: caretPositionFromPoint is the standard one, caretRangeFromPoint older Safaris'. */
function caretAt(x: number, y: number): { node: Node; offset: number } | undefined {
  if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(x, y);
    return position ? { node: position.offsetNode, offset: position.offset } : undefined;
  }
  const range = document.caretRangeFromPoint?.(x, y);
  return range ? { node: range.startContainer, offset: range.startOffset } : undefined;
}

function renderBlock(block: Block, ctx: Context): m.Children {
  const pos = { "data-pos": block.pos };
  switch (block.t) {
    case "p":
      return renderParagraph(block.children, block.pos, ctx);
    case "h":
      return m("h" + block.level, pos, renderInline(block.children, ctx));
    case "quote":
      return m("blockquote", pos, block.children.map((child) => renderBlock(child, ctx)));
    case "list":
      return m(block.ordered ? "ol" : "ul", { ...pos, start: block.ordered && block.start !== 1 ? block.start : undefined },
        block.items.map((item) => renderItem(item, ctx)));
    case "code":
      // Its text is the source's, but for the quote marks and indentation taken out: not marked.
      return m("pre", pos, m("code", block.text));
    case "hr":
      return m("hr", pos);
    case "merge": {
      const remove = ctx.attrs.onRemoveMergeMark;
      return m(".mergemark", { ...pos, role: "note" }, [
        m("span.mergeicon", { "aria-hidden": "true" }, "⚠"),
        m("span.mergetext", block.text),
        remove ? m("button.mergeremove", { type: "button", title: "Remove this mark, once the text below is checked",
          "aria-label": "Remove this mark, once the text below is checked", onclick: () => remove(block.pos) }, "×") : null,
      ]);
    }
    case "table":
      return m(".tablewrap", pos, m("table", [
        m("thead", m("tr", block.head.map((cell, i) => m("th", { class: alignClass(block.align[i]) }, renderInline(cell, ctx))))),
        m("tbody", block.rows.map((row) => m("tr", row.map((cell, i) => m("td", { class: alignClass(block.align[i]) }, renderInline(cell, ctx)))))),
      ]));
  }
}

type ImageNode = Extract<Inline, { t: "image" }>;

/**
 * A line of images only (spaces aside) is a block of its own, even within a paragraph; consecutive
 * ones make a row. The lines of text around it stay paragraphs, and an image among words stays
 * in the line (see inlineImage).
 */
function renderParagraph(nodes: Inline[], pos: number, ctx: Context): m.Children {
  const lines: Inline[][] = [[]];
  for (const node of nodes) {
    if (node.t === "br") lines.push([]);
    else lines[lines.length - 1].push(node);
  }
  const pieces: ({ images: ImageNode[] } | { text: Inline[] })[] = [];
  for (const line of lines) {
    const images = line.filter((node): node is ImageNode => node.t === "image");
    const imagesOnly = images.length > 0 && line.every((node) => node.t === "image" || (node.t === "text" && !node.text.trim()));
    const last = pieces[pieces.length - 1];
    if (imagesOnly) {
      if (last && "images" in last) last.images.push(...images);
      else pieces.push({ images });
    } else if (last && "text" in last) {
      last.text.push({ t: "br" }, ...line);
    } else {
      pieces.push({ text: line });
    }
  }
  return pieces.map((piece, i) => {
    if ("images" in piece) return renderImages(piece.images);
    // Its first source offset: the paragraph's for the first piece.
    const at = i === 0 ? pos : piece.text.find((node): node is Extract<Inline, { pos?: number }> => "pos" in node && node.pos !== undefined)?.pos ?? pos;
    return m("p", { "data-pos": at }, renderInline(piece.text, ctx));
  });
}

/** One image alone as a block, several as a row at one height (see editor.scss). */
function renderImages(images: ImageNode[]): m.Children {
  const pos = { "data-pos": images[0].pos };
  if (images.length === 1) return m(".imageblock", pos, figure(images[0].src, images[0].caption));
  return m(".imagerow", pos, images.map((image) => figure(image.src, image.caption)));
}

function alignClass(align: string | undefined): string | undefined {
  return align ? "align" + align : undefined;
}

function renderItem(item: ListItem, ctx: Context): m.Children {
  const children = item.children.map((child) => renderBlock(child, ctx));
  if (!item.task) return m("li", { "data-pos": item.pos }, children);
  const task = item.task;
  const toggle = ctx.attrs.onToggleTask;
  return m("li.task" + (task.done ? ".done" : ""), { "data-pos": item.pos }, [
    toggle
      ? m("input", { type: "checkbox", checked: task.done, onchange: () => toggle(task.marker), "aria-label": task.done ? "Done" : "To do" })
      // Read-only, at full contrast: a disabled box would be greyed out.
      : m("input.readonly", { type: "checkbox", checked: task.done, tabindex: -1, "aria-readonly": "true", onclick: (e: Event) => e.preventDefault(), "aria-label": task.done ? "Done" : "To do" }),
    m(".taskbody", children),
  ]);
}

function renderInline(nodes: Inline[], ctx: Context): m.Children {
  return nodes.map((node) => {
    switch (node.t) {
      case "text":
        return node.pos === undefined ? node.text : renderText(node.text, node.pos, ctx);
      case "br":
        return m("br");
      case "em":
        return m("em", renderInline(node.children, ctx));
      case "strong":
        return m("strong", renderInline(node.children, ctx));
      case "strike":
        return m("s", renderInline(node.children, ctx));
      case "code":
        return m("code", node.text);
      case "link":
        return node.href
          ? m("a", { href: node.href, target: "_blank", rel: "noopener noreferrer" }, renderInline(node.children, ctx))
          : m("span.deadlink", renderInline(node.children, ctx));
      case "image":
        return inlineImage(node.src, node.caption);
    }
  });
}

/** Each piece its own element, holding only its text: an offset in it maps back to the source. */
function renderText(text: string, pos: number, ctx: Context): m.Children {
  return cutAtMatches(text, pos, ctx.matches).map((piece) => piece.match < 0
    ? m("span", { "data-text-pos": piece.pos }, piece.text)
    : m("mark" + (piece.match === ctx.current ? ".current" : ""), { "data-text-pos": piece.pos }, piece.text));
}
