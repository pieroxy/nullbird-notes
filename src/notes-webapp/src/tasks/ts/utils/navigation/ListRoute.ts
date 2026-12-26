import m from "mithril";

/** A list: a task of the top level, with those under it. */
export const LIST_ROUTE = "/list/:id";

export function listPath(id: string): string {
  return LIST_ROUTE.replace(":id", encodeURIComponent(id));
}

/** Opens a list just made, ready to type its items. */
export function goToNewList(id: string) {
  m.route.set(listPath(id), null, { state: { added: true } });
}

/** Whether the page was reached by {@link goToNewList}. */
export function isNewList(): boolean {
  return (history.state as { added?: boolean } | null)?.added === true;
}
