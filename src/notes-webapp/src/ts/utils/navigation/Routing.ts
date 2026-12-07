import m from "mithril";
import { Endpoints } from "./Endpoints";

export class Routing {
  static goToScreen(target: Endpoints, replace: boolean = false) {
    m.route.set(target, null, { replace });
  }

  /** Without {@code id}, the notes without one open. Nothing if it's the route already. */
  static goToNote(id: string | undefined, replace: boolean = false) {
    const path = id ? Endpoints.NOTE.replace(":id", encodeURIComponent(id)) : Endpoints.HOME;
    if (m.route.get() !== path) m.route.set(path, null, { replace });
  }
}
