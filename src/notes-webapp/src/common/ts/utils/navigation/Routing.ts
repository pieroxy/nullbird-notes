import m from "mithril";
import { Endpoints } from "./Endpoints";

export class Routing {
  static goToScreen(target: Endpoints, replace: boolean = false) {
    m.route.set(target, null, { replace });
  }

  /** The same route in a new history entry, with {@code state} as history.state. */
  static pushState(state: object) {
    m.route.set(m.route.get(), null, { state });
  }
}
