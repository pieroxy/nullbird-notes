import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { isOn, optionsOf, PINNED, STAR_BREAK, STAR_RANK } from "../../../common/ts/sync/Metadata";
import { isRank, ranksToPlace } from "../../../common/ts/utils/Rank";
import { titleAndExcerpt } from "../../../common/ts/utils/Title";

/**
 * The starred notes' order: each note's {@link STAR_RANK} (see Rank.ts).
 */

export interface StarredNote {
  id: string;
  title: string;
  /** None: never moved, listed after those moved, alphabetically. */
  rank?: string;
  /** A line above it in the star menu, unless it's first. */
  breakAbove: boolean;
}

/** The starred notes in their order. Equal ranks, set on two devices at once, go by title. */
export function starOrder(notes: Iterable<LocalNote>): StarredNote[] {
  const starred: StarredNote[] = [];
  for (const note of notes) {
    if (!isOn(note, PINNED)) continue;
    const rank = optionsOf(note)[STAR_RANK];
    starred.push({
      id: note.id,
      title: (note.text || !note.info ? titleAndExcerpt(note.text).title : note.info.title) || "New note",
      rank: rank !== undefined && isRank(rank) ? rank : undefined,
      breakAbove: isOn(note, STAR_BREAK),
    });
  }
  return starred.sort((x, y) => {
    if (x.rank !== y.rank) {
      if (x.rank === undefined) return 1;
      if (y.rank === undefined) return -1;
      return x.rank < y.rank ? -1 : 1;
    }
    return x.title.localeCompare(y.title);
  });
}

/**
 * The ranks to set for {@code id} to move {@code by} places (-1: up) in {@code list}: its own only,
 * unless notes around it have no rank, or the same, or one too long. Then every note gets one, in
 * the order shown: a first move ranks them all.
 */
export function moveStar(list: StarredNote[], id: string, by: number): { id: string; rank: string }[] {
  const from = list.findIndex((note) => note.id === id);
  const to = from + by;
  if (from < 0 || by === 0 || to < 0 || to >= list.length) return [];
  const moved = [...list];
  const [note] = moved.splice(from, 1);
  moved.splice(to, 0, note);
  return ranksToPlace(moved, to);
}
