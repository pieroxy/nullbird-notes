import m from "mithril";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";

/** A task: the tasks under it, or with none, what can be edited. */
export const TASK_ROUTE = "/task/:id";
export const TASK_MODE_ROUTE = "/task/:id/:mode";
/** The starred tasks, on narrow screens: wide ones have them in the sidebar. */
export const STARRED_ROUTE = "/starred";
export const SEARCH_ROUTE = "/search";
/** The open tasks due today or before. */
export const TODAY_ROUTE = "/today";

/** "edit": what can be edited, whatever is under it. "text": its text, in the editor. "template": its template's settings. */
export type TaskMode = "edit" | "text" | "template";

/** None: the top level. */
export function taskPath(id?: string, mode?: TaskMode): string {
  return id === undefined ? Endpoints.HOME : "/task/" + encodeURIComponent(id) + (mode ? "/" + mode : "");
}

/** What a page opened from {@code from} keeps with its history entry (see {@link goUp}). */
export function openedFrom(from: string): { state: { from: string } } {
  return { state: { from } };
}

export function goTo(path: string, from: string) {
  m.route.set(path, null, openedFrom(from));
}

/**
 * Leaves a page for the one above it: back, if that's where it was opened from. The phone's own
 * Back then doesn't go through every page seen, down and up.
 */
export function goUp(path: string) {
  if ((history.state as { from?: string } | null)?.from === path) history.back();
  else m.route.set(path, null, { replace: true });
}
