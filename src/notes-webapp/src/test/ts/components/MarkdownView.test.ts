import m from "mithril";
import { MarkdownView, MarkdownViewAttrs } from "../../../ts/components/MarkdownView";

const IMAGE = "![a](data:image/webp;base64,UklGRabc)";

type Node = { tag: unknown; attrs?: { className?: string }; children?: unknown };

/** The view's blocks, each as its element and class: "p", "div.imageblock"… (the title heading first). */
function blocks(text: string): string[] {
  const view = new MarkdownView().view({ attrs: { text, monospace: false } } as m.Vnode<MarkdownViewAttrs>) as Node;
  // Through arrays and the fragments mithril makes of them.
  const flat = (children: unknown): Node[] => Array.isArray(children) ? children.flatMap(flat)
    : !children ? [] : (children as Node).tag === "[" ? flat((children as Node).children) : [children as Node];
  return flat(view.children).map((child) => String(child.tag) + (child.attrs?.className ? "." + child.attrs.className : ""));
}

describe("MarkdownView", () => {
  test("a line of an image only is a block of its own, between the lines of text around it", () => {
    expect(blocks("# t\nTTTT\n" + IMAGE + "\nTODO")).toEqual(["h1", "p", "div.imageblock", "p"]);
  });

  test("consecutive lines of images make a row", () => {
    expect(blocks("# t\n" + IMAGE + "\n" + IMAGE + "\nText")).toEqual(["h1", "div.imagerow", "p"]);
  });

  test("an image among words stays in its paragraph", () => {
    expect(blocks("# t\nSee " + IMAGE + " here\nand more")).toEqual(["h1", "p"]);
  });
});
