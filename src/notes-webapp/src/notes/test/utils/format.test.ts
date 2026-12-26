import { titleAndExcerpt, titleAndRest } from "../../ts/utils/format";
import { MERGE_TAG } from "../../../common/ts/auto/Constants";

const DATA = "data:image/webp;base64,UklGRabcXYZ+/09==";
const IMAGE = "![Whiteboard](" + DATA + ")";

describe("titleAndRest", () => {
  test("the first line, then what follows it, blank lines before aside", () => {
    expect(titleAndRest("  Title  \n\n \nline 1\n  line 2\n")).toEqual({ title: "Title", rest: "line 1\n  line 2\n" });
  });

  test("a blank first line is an empty title", () => {
    expect(titleAndRest(" \nText")).toEqual({ title: "", rest: "Text" });
  });

  test("a title alone, or nothing", () => {
    expect(titleAndRest("Only")).toEqual({ title: "Only", rest: "" });
    expect(titleAndRest(" \n\n")).toEqual({ title: "", rest: "" });
  });
});

describe("titleAndExcerpt", () => {
  test("the first line, then the next non-blank one", () => {
    expect(titleAndExcerpt("  Title \n\n  Text  \nmore")).toEqual({ title: "Title", excerpt: "Text" });
  });

  test("a blank first line is an empty title", () => {
    expect(titleAndExcerpt("\n\nText")).toEqual({ title: "", excerpt: "Text" });
    expect(titleAndExcerpt("")).toEqual({ title: "", excerpt: "" });
  });

  test("merge marks aren't lines of the note's", () => {
    expect(titleAndExcerpt(MERGE_TAG + " Merged\nTitle\n" + MERGE_TAG + " Merged\nText")).toEqual({ title: "Title", excerpt: "Text" });
  });

  test("titles and excerpts stop at an image, its \"![\" left out", () => {
    expect(titleAndExcerpt(IMAGE + "\nThe meeting")).toEqual({ title: "Whiteboard", excerpt: "The meeting" });
    expect(titleAndExcerpt("Title\nSee ![a](" + DATA + ") and more")).toEqual({ title: "Title", excerpt: "See a" });
    expect(titleAndExcerpt("[Docs](https://example.com)")).toEqual({ title: "[Docs](https://example.com)", excerpt: "" });
    expect(titleAndRest(IMAGE + "\nrest").title).toBe("Whiteboard");
  });
});
