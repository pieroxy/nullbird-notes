import { placeOf } from "../../ts/utils/DragOrder";

describe("DragOrder", () => {
  /** Rows of these heights, one after the other. */
  const rows = (...heights: number[]) => heights.map((height, i) => ({ top: heights.slice(0, i).reduce((a, b) => a + b, 0), height }));

  test("a row takes another's place once its edge is past that one's middle", () => {
    const list = rows(40, 40, 40, 40);
    expect([0, 20, 21, 60, 61, 120].map((dy) => placeOf(list, 0, dy))).toEqual([0, 0, 1, 1, 2, 3]);
    expect([0, -20, -21, -60, -61, -120].map((dy) => placeOf(list, 3, dy))).toEqual([3, 3, 2, 2, 1, 0]);
    expect([-21, 21].map((dy) => placeOf(list, 1, dy))).toEqual([0, 2]);
  });

  test("whatever each one's height", () => {
    const list = rows(40, 200, 40);
    expect([100, 101, 220, 221].map((dy) => placeOf(list, 0, dy))).toEqual([0, 1, 1, 2]);
    expect([-20, -21].map((dy) => placeOf(list, 1, dy))).toEqual([1, 0]);
  });
});
