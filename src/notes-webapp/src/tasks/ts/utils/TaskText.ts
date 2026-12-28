import { titleAndExcerpt } from "../../../common/ts/utils/Title";
import { TaskNode } from "../sync/TaskTree";

/** A task's name: its text's first line. */
export function taskName({ task }: TaskNode): string {
  return titleAndExcerpt(task.text).title || "Untitled";
}

/** A change to a text, as the Markdown view asks for: a box ticked, a merge mark removed. None: the text changed since. */
export function changed(text: string, change: { from: number; to: number; insert?: string } | undefined): string {
  return change ? text.slice(0, change.from) + (change.insert ?? "") + text.slice(change.to) : text;
}

/** "1 task", "2 tasks". */
export function count(n: number, what: string): string {
  return n + " " + what + (n === 1 ? "" : "s");
}
