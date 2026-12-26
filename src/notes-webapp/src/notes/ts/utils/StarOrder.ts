import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { isOn, optionsOf, PINNED, STAR_BREAK, STAR_RANK } from "../../../common/ts/sync/Metadata";
import { titleAndExcerpt } from "./format";

/**
 * The starred notes' order: each note's {@link STAR_RANK}, a string compared character by character
 * (fractional indexing). A move gives the note moved a rank between its new neighbors', and changes
 * no other note: moves of different notes on two devices both survive.
 */

/** In ASCII order: ranks compare with < and >, never localeCompare. */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Its last digit isn't "0": "a" and "a0" would be the same place, with no rank between them. */
const VALID = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
/** Past this, the whole list is ranked again: the server takes 256 characters per option. */
const MAX_RANK_LENGTH = 200;

export interface StarredNote {
  id: string;
  title: string;
  /** None: never moved, listed after those moved, alphabetically. */
  rank?: string;
  /** A line above it in the star menu, unless it's first. */
  breakAbove: boolean;
}

/**
 * A rank between {@code before} and {@code after}, which must be valid ranks with before < after.
 * None for either: from the start, or to the end.
 */
export function rankBetween(before: string | undefined, after: string | undefined): string {
  const a = before ?? "";
  let b = after;
  let rank = "";
  for (let i = 0; ; i++) {
    const da = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const db = b !== undefined && i < b.length ? DIGITS.indexOf(b[i]) : DIGITS.length;
    if (da === db) {
      rank += DIGITS[da];
      continue;
    }
    const mid = Math.floor((da + db) / 2);
    if (mid > da) return rank + DIGITS[mid];
    // Adjacent digits: a's, then anything after the rest of a.
    rank += DIGITS[da];
    b = undefined;
  }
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
      rank: rank !== undefined && VALID.test(rank) ? rank : undefined,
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
  const before = moved[to - 1]?.rank;
  const after = moved[to + 1]?.rank;
  const neighborsRanked = (to === 0 || before !== undefined) && (to === moved.length - 1 || after !== undefined);
  if (neighborsRanked && (before === undefined || after === undefined || before < after)) {
    const rank = rankBetween(before, after);
    if (rank.length <= MAX_RANK_LENGTH) return [{ id, rank }];
  }
  const ranks: { id: string; rank: string }[] = [];
  let previous: string | undefined;
  for (const starred of moved) {
    previous = rankBetween(previous, undefined);
    ranks.push({ id: starred.id, rank: previous });
  }
  return ranks;
}
