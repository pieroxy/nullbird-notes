import m from "mithril";
import { OutdatedBanner } from "../components/OutdatedBanner";
import { Auth, AuthStatus } from "./Auth";
import { Endpoints } from "./navigation/Endpoints";
import { Routing } from "./navigation/Routing";

export interface ResolverOptions {
  /** Non-admins are sent to the notes. */
  adminOnly?: boolean;
  /** Given to the page, besides the route's. */
  attrs?: object;
}

/**
 * Wraps a page component that requires a logged-in session, redirecting to /login otherwise.
 * The check lives in a wrapper's view(), not in onmatch(): Auth.getStatus() resolves
 * asynchronously and then only triggers m.redraw(), which re-runs view() but never onmatch().
 * The wrapper is created once: mithril keeps the page across route changes, Back included, only
 * while each one resolves to the same component. A page's routes share their resolver for that.
 */
export class AuthenticatedPageResolver implements m.RouteResolver {
  private readonly wrapper: m.Component;

  constructor(component: m.ComponentTypes<any, any>, options: ResolverOptions = {}) {
    const wrapped = component;
    const adminOnly = options.adminOnly ?? false;
    this.wrapper = {
      view(vnode: m.Vnode) {
        switch (Auth.getStatus()) {
          case AuthStatus.LOGGED_IN:
            if (adminOnly && !Auth.isAdmin()) {
              Routing.goToScreen(Endpoints.HOME, true);
              return null;
            }
            return m(wrapped, { ...vnode.attrs, ...options.attrs });
          case AuthStatus.NO_SESSION:
            Routing.goToScreen(Endpoints.LOGIN, true);
            return null;
          case AuthStatus.UNREACHABLE:
            return m(".pagemessage", "Cannot reach the server. Retrying…");
          case AuthStatus.OUTDATED:
            return m(OutdatedBanner);
          case AuthStatus.CHECKING:
            return null;
        }
      },
    };
  }

  onmatch(): m.Component {
    return this.wrapper;
  }
}
