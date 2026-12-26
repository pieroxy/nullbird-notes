import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { moveStar, rankBetween, starOrder, StarredNote } from "../../ts/utils/StarOrder";

function note(id: string, text: string, options: { [key: string]: string }): LocalNote {
  return { id, text, info: { options } } as unknown as LocalNote;
}

function starred(id: string, rank?: string): StarredNote {
  return { id, title: id, rank, breakAbove: false };
}

/** {@code list} with the ranks set, in its new order. */
function applied(list: StarredNote[], ranks: { id: string; rank: string }[]): string[] {
  const set = new Map(ranks.map((r) => [r.id, r.rank]));
  const notes = list.map((n) => note(n.id, n.id, { pinned: "true", ...(set.has(n.id) || n.rank ? { starrank: set.get(n.id) ?? n.rank! } : {}) }));
  return starOrder(notes).map((n) => n.id);
}

describe("StarOrder", () => {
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

  test("starred notes only: ranked first, the others alphabetically, a bad rank as none", () => {
    const notes = [
      note("1", "Zebra", { pinned: "true" }),
      note("2", "Apple", { pinned: "true" }),
      note("3", "Second", { pinned: "true", starrank: "k" }),
      note("4", "First", { pinned: "true", starrank: "V", starbreak: "true" }),
      note("5", "Bad", { pinned: "true", starrank: "a0" }),
      note("6", "Not starred", { starrank: "A" }),
    ];
    expect(starOrder(notes).map((n) => n.title)).toEqual(["First", "Second", "Apple", "Bad", "Zebra"]);
    expect(starOrder(notes)[0].breakAbove).toBe(true);
  });

  test("among ranked notes, a move ranks the moved one only", () => {
    const list = [starred("a", "V"), starred("b", "k"), starred("c", "s")];
    const ranks = moveStar(list, "c", -1);
    expect(ranks.map((r) => r.id)).toEqual(["c"]);
    expect(applied(list, ranks)).toEqual(["a", "c", "b"]);
    expect(applied(list, moveStar(list, "b", -1))).toEqual(["b", "a", "c"]);
    expect(applied(list, moveStar(list, "b", 1))).toEqual(["a", "c", "b"]);
  });

  test("a first move, or one among equal ranks, ranks them all in the new order", () => {
    const fresh = [starred("a"), starred("b"), starred("c")];
    const ranks = moveStar(fresh, "c", -1);
    expect(ranks).toHaveLength(3);
    expect(applied(fresh, ranks)).toEqual(["a", "c", "b"]);
    const tied = [starred("a", "V"), starred("b", "V"), starred("c", "V")];
    expect(applied(tied, moveStar(tied, "a", 1))).toEqual(["b", "a", "c"]);
  });

  test("nothing moves past the ends", () => {
    const list = [starred("a", "V"), starred("b", "k")];
    expect(moveStar(list, "a", -1)).toEqual([]);
    expect(moveStar(list, "b", 1)).toEqual([]);
    expect(moveStar(list, "x", 1)).toEqual([]);
  });
});
