import { ChangeSet, Text } from "@codemirror/state";
import { pastedImages, synced } from "../../../ts/components/NoteEditor";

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

describe("synced", () => {
  test("a change from elsewhere goes over what's typed and not reported, and both are kept", () => {
    const base = "Groceries\n- milk\n";
    const typed = ChangeSet.of({ from: base.length, insert: "- eggs\n" }, base.length);
    const editor = typed.apply(Text.of(base.split("\n"))).toString();
    const text = "Groceries\n- milk\n- bread\n".replace("Groceries", "Shopping");
    const result = synced(base, text, typed);
    const shown = result.changes.apply(Text.of(editor.split("\n"))).toString();
    expect(shown).toBe("Shopping\n- milk\n- bread\n- eggs\n");
    // What's reported later: the text from elsewhere, with what's typed over it.
    expect(result.typed!.apply(Text.of(text.split("\n"))).toString()).toBe(shown);
  });

  test("with nothing typed, the editor gets the text from elsewhere", () => {
    const result = synced("abc", "abXc", undefined);
    expect(result.changes.apply(Text.of(["abc"])).toString()).toBe("abXc");
    expect(result.typed).toBeUndefined();
  });
});
