import { isRank, rankAfter, rankBetween, ranksToPlace } from "../../ts/utils/Rank";

describe("Rank", () => {
  test("a rank sorts between its neighbors, and ends in no 0", () => {
    const cases: [string | undefined, string | undefined][] = [
      [undefined, undefined], [undefined, "1"], ["z", undefined], ["a", "b"], ["a", "a1"], ["az", "b"], ["0001", "0002"], ["V", "V1"],
    ];
    for (const [a, b] of cases) {
      const rank = rankBetween(a, b);
      if (a !== undefined) expect(rank > a).toBe(true);
      if (b !== undefined) expect(rank < b).toBe(true);
      expect(rank).toMatch(/[1-9A-Za-z]$/);
    }
  });

  test("moves at the same place keep ranks short", () => {
    let low = "a";
    let high = "b";
    for (let i = 0; i < 100; i++) {
      const rank = rankBetween(low, high);
      expect(rank > low && rank < high).toBe(true);
      if (i % 2) low = rank;
      else high = rank;
    }
    expect(high.length).toBeLessThan(80);
  });

  test("appended one after the other, ranks stay short", () => {
    let last: string | undefined;
    for (let i = 0; i < 20_000; i++) {
      const rank = rankAfter(last);
      if (last !== undefined && !(rank > last)) throw new Error(rank + " isn't after " + last);
      last = rank;
    }
    expect(last).toHaveLength(4);
  });

  test("a rank after any other", () => {
    for (const rank of ["V", "k", "0001", "V00V", "a1b2c3", "zzy", "zzz", "zzzz", "zzzzk"]) {
      expect(rankAfter(rank) > rank).toBe(true);
      expect(isRank(rankAfter(rank))).toBe(true);
    }
  });

  test("placing one changes its rank only, unless its neighbors' leave no place", () => {
    expect(ranksToPlace([{ id: "a", rank: "V" }, { id: "x" }, { id: "b", rank: "k" }], 1).map((r) => r.id)).toEqual(["x"]);
    for (const [a, b] of [["V", "V"], [undefined, "k"], ["V", undefined]]) {
      const all = ranksToPlace([{ id: "a", rank: a }, { id: "x" }, { id: "b", rank: b }], 1);
      expect(all.map((r) => r.id)).toEqual(["a", "x", "b"]);
      expect(all.map((r) => r.rank)).toEqual(all.map((r) => r.rank).sort());
    }
  });
});
