import { MERGE_TAG } from "../../../common/ts/auto/Constants";
import { TaskNode } from "../../ts/sync/TaskTree";
import { hasDescription, taskName } from "../../ts/utils/TaskText";

describe("TaskText", () => {
  test("a name: the first line, without a heading's marks", () => {
    const name = (text: string) => taskName({ task: { text } } as TaskNode);
    expect(name("# Your invoice\n\nHello")).toBe("Your invoice");
    expect(name("###### Six")).toBe("Six");
    for (const text of ["#shopping", "#1 priority", "####### Seven", "Buy # 2", "C# course"]) expect(name(text)).toBe(text);
    expect(name("")).toBe("Untitled");
  });

  test("a description: anything after the first line, but blank lines and merge marks", () => {
    for (const text of ["", "Milk", "Milk\n", "Milk\n\n  \n", MERGE_TAG + " Edited on two devices\nMilk", "Milk\n" + MERGE_TAG + " Edited on two devices"]) {
      expect(hasDescription(text)).toBe(false);
    }
    for (const text of ["Milk\nWhole", "Milk\n\n\nWhole", "Milk\n![](data:image/png;base64,AAAA)", "\nWhole", MERGE_TAG + " Edited on two devices\nMilk\nWhole"]) {
      expect(hasDescription(text)).toBe(true);
    }
  });
});
