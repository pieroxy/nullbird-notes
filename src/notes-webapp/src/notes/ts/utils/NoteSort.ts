import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { isOn, PINNED } from "../../../common/ts/sync/Metadata";
import { compareNotes, sortKey } from "../../../common/ts/sync/Outcomes";
import { titleAndExcerpt } from "../../../common/ts/utils/Title";
import { SortOrder } from "./NoteOptions";

/** As a reader expects: "Note 2" before "Note 10", "Été" next to "etc", whatever the case. */
const TITLES = new Intl.Collator(undefined, { numeric: true, sensitivity: "accent" });

/** A Markdown heading's marks aside: "# Apple pie" sorts as "Apple pie". */
function titleOf(note: LocalNote): string {
  return titleAndExcerpt(note.text).title.replace(/^#{1,6}\s+/, "");
}

function createdAt(note: LocalNote): number {
  return note.info?.createdAt ?? note.editedAt;
}

const COMPARE: { [sort in SortOrder]: (a: LocalNote, b: LocalNote) => number } = {
  "modified": compareNotes,
  "modified-asc": (a, b) => sortKey(a) - sortKey(b),
  "created": (a, b) => createdAt(b) - createdAt(a),
  "created-asc": (a, b) => createdAt(a) - createdAt(b),
  "title": (a, b) => TITLES.compare(titleOf(a), titleOf(b)),
  "title-desc": (a, b) => TITLES.compare(titleOf(b), titleOf(a)),
};

/** The notes in that order: pinned ones first, always; equal ones, last modified first. */
export function sortNotes(notes: LocalNote[], sort: SortOrder): LocalNote[] {
  const compare = COMPARE[sort];
  return [...notes].sort((a, b) => Number(isOn(b, PINNED)) - Number(isOn(a, PINNED)) || compare(a, b) || compareNotes(a, b));
}
