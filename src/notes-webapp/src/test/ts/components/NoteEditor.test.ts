import { pastedImages } from "../../../ts/components/NoteEditor";

function clipboard(data: Record<string, string>, files: { type: string }[]): DataTransfer {
  return { getData: (type: string) => data[type] ?? "", files } as unknown as DataTransfer;
}

const PNG = { type: "image/png" };

describe("pastedImages", () => {
  test("cells copied from a spreadsheet, with a picture of them, are text", () => {
    expect(pastedImages(clipboard({ "text/plain": "a\tb\n1\t2", "text/html": "<table></table>" }, [PNG]))).toEqual([]);
  });

  test("an image copied alone, or from a browser with its <img>, is an image", () => {
    expect(pastedImages(clipboard({}, [PNG]))).toEqual([PNG]);
    expect(pastedImages(clipboard({ "text/html": "<img src=\"x.png\">", "text/plain": " " }, [PNG]))).toEqual([PNG]);
  });

  test("files that aren't images are left out", () => {
    expect(pastedImages(clipboard({}, [{ type: "application/pdf" }]))).toEqual([]);
    expect(pastedImages(null)).toEqual([]);
  });
});
