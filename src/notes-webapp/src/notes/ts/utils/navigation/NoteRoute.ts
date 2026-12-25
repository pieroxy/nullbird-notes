import m from "mithril";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";

/** HOME, with a note open. */
export const NOTE_ROUTE = "/note/:id";

/** Without {@code id}, the notes without one open. Nothing if it's the route already. */
export function goToNote(id: string | undefined, replace: boolean = false) {
  const path = id ? NOTE_ROUTE.replace(":id", encodeURIComponent(id)) : Endpoints.HOME;
  if (m.route.get() !== path) m.route.set(path, null, { replace });
}
