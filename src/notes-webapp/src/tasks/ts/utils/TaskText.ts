import { isMergeMark } from "../../../common/ts/editor/MergeMarks";
import { titleAndExcerpt } from "../../../common/ts/utils/Title";
import { TaskNode } from "../sync/TaskTree";

/** A task's name: its text's first line, a heading's marks aside, as mail's subjects have. */
export function taskName({ task }: TaskNode): string {
  return titleAndExcerpt(task.text).title.replace(/^#{1,6}\s+/, "") || "Untitled";
}

/** Whether there's more to a task's text than its name: anything after its first line. Merge marks don't count. */
export function hasDescription(text: string): boolean {
  let named = false;
  // Line by line, up to the first that tells: a text with images is megabytes long, and lists ask often.
  for (let at = 0; at <= text.length;) {
    const nl = text.indexOf("\n", at);
    const end = nl < 0 ? text.length : nl;
    const line = text.slice(at, end);
    if (!isMergeMark(line)) {
      if (named && line.trim()) return true;
      named = true;
    }
    at = end + 1;
  }
  return false;
}

/** A change to a text, as the Markdown view asks for: a box ticked, a merge mark removed. None: the text changed since. */
export function changed(text: string, change: { from: number; to: number; insert?: string } | undefined): string {
  return change ? text.slice(0, change.from) + (change.insert ?? "") + text.slice(change.to) : text;
}

/** "1 task", "2 tasks". */
export function count(n: number, what: string): string {
  return n + " " + what + (n === 1 ? "" : "s");
}
