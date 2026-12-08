import { beforeImageData, blankImageData, imageBytes, imageStart, splitImages } from "../../../ts/utils/ImageData";
import { titleAndExcerpt, titleAndRest } from "../../../ts/utils/format";
import { SearchIndex, findMatches, parseQuery } from "../../../ts/utils/Search";

const DATA = "data:image/webp;base64,UklGRabcXYZ+/09==";
const IMAGE = "![Whiteboard](" + DATA + ")";
/** Many "![" with no "]": quadratic for a regex that searches each one's "]". */
const CRAFTED = "data:image/ " + "![".repeat(500_000) + "](data:image/png;base64,AA";

describe("ImageData", () => {
  test("blanking keeps every position, and only the data URL goes", () => {
    const text = "Before " + IMAGE + " after";
    const blanked = blankImageData(text);
    expect(blanked).toHaveLength(text.length);
    expect(blanked.startsWith("Before ![Whiteboard](")).toBe(true);
    expect(blanked.endsWith(") after")).toBe(true);
    expect(blanked).not.toContain("UklGR");
  });

  test("a text without images is the same string", () => {
    const text = "No image, just data: and image/ words";
    expect(blankImageData(text)).toBe(text);
    expect(beforeImageData(text)).toBe(text);
  });

  test("search matches neither the base64 nor its letters, but the caption, at its place in the note", () => {
    const text = "Notes\n" + IMAGE;
    const index = new SearchIndex();
    expect(findMatches(index.get("n", text), parseQuery("abc"))).toEqual([]);
    expect(findMatches(index.get("n", text), parseQuery("whiteboard"))).toEqual([{ start: 8, end: 18 }]);
  });

  test("text is cut around its images", () => {
    expect(splitImages("a " + IMAGE + " b")).toEqual([{ text: "a " }, { src: DATA, caption: "Whiteboard" }, { text: " b" }]);
    expect(splitImages("no image")).toEqual([{ text: "no image" }]);
    expect(splitImages("![a [b](" + DATA + ")")).toEqual([{ src: DATA, caption: "a [b" }]);
  });

  test("an image's \"](\" with no \"![\" on its line, or a \"]\" in between, is text", () => {
    for (const text of ["![a\n](" + DATA + ")", "![a]b](" + DATA + ")", "](" + DATA + ")"]) {
      expect(splitImages(text)).toEqual([{ text }]);
    }
  });

  test("an image's start is found back from its \"](\", on its line", () => {
    expect(imageStart("x ![cap](", 7)).toBe(2);
    expect(imageStart("![](", 2)).toBe(0);
    expect(imageStart("![a\nb](", 5)).toBe(-1);
  });

  test("an image's size is its data's, before base64", () => {
    expect(imageBytes("data:image/png;base64,AAAA")).toBe(3);
    expect(imageBytes("data:image/png;base64,AAA=")).toBe(2);
    expect(imageBytes("data:image/png;base64,AA==")).toBe(1);
  });

  test("titles and excerpts stop at an image, its \"![\" left out", () => {
    expect(titleAndExcerpt(IMAGE + "\nThe meeting")).toEqual({ title: "Whiteboard", excerpt: "The meeting" });
    expect(titleAndExcerpt("Title\nSee ![a](" + DATA + ") and more")).toEqual({ title: "Title", excerpt: "See a" });
    expect(titleAndExcerpt("[Docs](https://example.com)")).toEqual({ title: "[Docs](https://example.com)", excerpt: "" });
    expect(titleAndRest(IMAGE + "\nrest").title).toBe("Whiteboard");
  });

  test("a long line of image marks takes no time", () => {
    const start = Date.now();
    splitImages(CRAFTED);
    titleAndExcerpt(CRAFTED);
    blankImageData(CRAFTED);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
