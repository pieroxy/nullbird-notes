/**
 * Places in a list the user orders: each item's rank, a string compared character by character
 * (fractional indexing). A move gives the item moved a rank between its new neighbors', and changes
 * no other: moves of different items on two devices both survive.
 */

/** In ASCII order: ranks compare with < and >, never localeCompare. */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Its last digit isn't "0": "a" and "a0" would be the same place, with no rank between them. */
const VALID = /^[0-9A-Za-z]*[1-9A-Za-z]$/;
/** Past this, the whole list is ranked again: the server takes 256 characters per option. */
const MAX_LENGTH = 200;
/** The digits {@link rankAfter} counts with: 238,328 ranks. */
const COUNTED = 3;

export interface Ranked {
  id: string;
  rank?: string;
}

export function isRank(rank: string): boolean {
  return VALID.test(rank);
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

/** A rank at the end, after {@code last} if there's one. Counts up, for a list that keeps growing: halving, ranks would get longer and longer. */
export function rankAfter(last: string | undefined): string {
  if (last === undefined) return "V00V";
  const base = DIGITS.length;
  let next = 1 + [...last.slice(0, COUNTED).padEnd(COUNTED, "0")].reduce((n, digit) => n * base + DIGITS.indexOf(digit), 0);
  if (next >= base ** COUNTED) return rankBetween(last, undefined);
  let rank = "V";
  for (let i = 0; i < COUNTED; i++) {
    rank = DIGITS[next % base] + rank;
    next = Math.floor(next / base);
  }
  return rank;
}

/**
 * The ranks to set for the item at {@code index} to be there, in {@code list}, already in its new
 * order: its own only, unless items around it have no rank, or the same, or one too long. Then
 * every item gets one, in that order.
 */
export function ranksToPlace(list: Ranked[], index: number): { id: string; rank: string }[] {
  const before = list[index - 1]?.rank;
  const after = list[index + 1]?.rank;
  const neighborsRanked = (index === 0 || before !== undefined) && (index === list.length - 1 || after !== undefined);
  if (neighborsRanked && (before === undefined || after === undefined || before < after)) {
    const rank = after === undefined ? rankAfter(before) : rankBetween(before, after);
    if (rank.length <= MAX_LENGTH) return [{ id: list[index].id, rank }];
  }
  let previous: string | undefined;
  return list.map(({ id }) => ({ id, rank: (previous = rankAfter(previous)) }));
}
