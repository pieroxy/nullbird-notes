import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { SortOrder } from "../../ts/utils/NoteOptions";
import { sortNotes } from "../../ts/utils/NoteSort";

function note(text: string, createdAt: number, modifiedAt: number, pinned = false): LocalNote {
  return {
    id: text,
    info: {
      id: text, revision: 1, seq: 1, createdAt, modifiedAt, deleted: false, title: text, size: 0, contentHash: "hash", tags: [],
      options: pinned ? { pinned: "true" } : {},
    },
    baseRevision: 1, baseText: text, text, deleted: false, dirty: false, editedAt: modifiedAt,
  };
}

function sorted(notes: LocalNote[], sort: SortOrder): string[] {
  return sortNotes(notes, sort).map((n) => n.text);
}

describe("sortNotes", () => {
  const notes = [note("b", 1, 30), note("pin", 2, 20, true), note("c", 3, 10), note("a", 4, 5)];

  test("each order, pinned notes first whichever way it goes", () => {
    expect(sorted(notes, "modified")).toEqual(["pin", "b", "c", "a"]);
    expect(sorted(notes, "modified-asc")).toEqual(["pin", "a", "c", "b"]);
    expect(sorted(notes, "created")).toEqual(["pin", "a", "c", "b"]);
    expect(sorted(notes, "created-asc")).toEqual(["pin", "b", "c", "a"]);
    expect(sorted(notes, "title")).toEqual(["pin", "a", "b", "c"]);
    expect(sorted(notes, "title-desc")).toEqual(["pin", "c", "b", "a"]);
  });

  test("titles: numbers by value, accents and case next to their letter, heading marks aside", () => {
    const titles = ["Zoo", "Note 10", "# note 2", "Été"].map((text) => note(text, 1, 1));
    expect(sorted(titles, "title")).toEqual(["Été", "# note 2", "Note 10", "Zoo"]);
    expect(sorted(titles, "title-desc")).toEqual(["Zoo", "Note 10", "# note 2", "Été"]);
  });

  test("the same title: last modified first, both ways", () => {
    const same = [note("Same\nold", 1, 1), note("same\nnew", 1, 2)];
    expect(sorted(same, "title")).toEqual(["same\nnew", "Same\nold"]);
    expect(sorted(same, "title-desc")).toEqual(["same\nnew", "Same\nold"]);
  });
});
