import { size } from "../../ts/utils/Size";

describe("size", () => {
  test("in KB, then MB", () => {
    expect(size(100)).toBe("1 KB");
    expect(size(812 * 1024)).toBe("812 KB");
    expect(size(1024 * 1024)).toBe("1 MB");
    expect(size(12.5 * 1024 * 1024)).toBe("13 MB");
    expect(size(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });
});
