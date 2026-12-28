import m from "mithril";
import { Auth } from "../../../common/ts/utils/Auth";
import { SEARCH_ROUTE } from "./navigation/TaskRoute";

/** How many tasks show at first, and how many more each time it's asked. */
export const SHOWN = 100;

/** Kept until the page reloads: back from a task it found, the search is as it was. */
let state = { username: Auth.getUsername(), query: "", shown: SHOWN, focus: true };

export function searchState() {
  const username = Auth.getUsername();
  if (state.username !== username) state = { username, query: "", shown: SHOWN, focus: true };
  return state;
}

export function searchField(): HTMLInputElement | null {
  return document.querySelector("input.tasksearch");
}

/** To the search field, what was searched before selected: typing replaces it. */
export function openSearch() {
  const field = searchField();
  if (field) {
    field.focus();
    field.select();
    return;
  }
  searchState().focus = true;
  m.route.set(SEARCH_ROUTE);
}

/** Ctrl/Cmd+K: to the search, from any page of tasks. */
export function listenForSearchKey() {
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
    if (!document.querySelector(".tasksapp") || document.querySelector(".modal, .imageviewer")) return;
    e.preventDefault();
    openSearch();
    m.redraw();
  });
}
