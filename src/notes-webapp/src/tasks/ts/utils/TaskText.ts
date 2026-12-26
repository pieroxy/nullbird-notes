import { MERGE_TAG } from "../../../common/ts/auto/Constants";

/**
 * A task's text as shown and edited: without the lines the server puts above what two devices
 * changed at once and it couldn't settle (see Merge3).
 */
export function shownText(text: string): string {
  return isMerged(text) ? text.split("\n").filter((line) => !line.startsWith(MERGE_TAG)).join("\n") : text;
}

/** Whether it has such a line: to check, until it's saved again. */
export function isMerged(text: string): boolean {
  return text.split("\n").some((line) => line.startsWith(MERGE_TAG));
}
