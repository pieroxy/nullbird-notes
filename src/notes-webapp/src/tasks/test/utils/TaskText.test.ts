import { MERGE_TAG } from "../../../common/ts/auto/Constants";
import { hasDescription } from "../../ts/utils/TaskText";

describe("TaskText", () => {
  test("a description: anything after the first line, but blank lines and merge marks", () => {
    for (const text of ["", "Milk", "Milk\n", "Milk\n\n  \n", MERGE_TAG + " Edited on two devices\nMilk", "Milk\n" + MERGE_TAG + " Edited on two devices"]) {
      expect(hasDescription(text)).toBe(false);
    }
    for (const text of ["Milk\nWhole", "Milk\n\n\nWhole", "Milk\n![](data:image/png;base64,AAAA)", "\nWhole", MERGE_TAG + " Edited on two devices\nMilk\nWhole"]) {
      expect(hasDescription(text)).toBe(true);
    }
  });
});
