import m from "mithril";
import { AccountPage } from "../components/pages/AccountPage";
import { AdminPage } from "../components/pages/AdminPage";
import { LoginPage } from "../components/pages/LoginPage";
import { ToastHost } from "../components/Toasts";
import { initAppearance } from "./Appearance";
import { AuthenticatedPageResolver } from "./AuthenticatedPageResolver";
import { initFonts } from "./Fonts";
import { HostApp } from "./HostApp";
import { Endpoints } from "./navigation/Endpoints";
import { Platform } from "./Platform";
import { registerServiceWorker } from "./ServiceWorker";

/**
 * Starts {@code app} in the page.
 *
 * @param pages its own pages by route, Endpoints.HOME among them: the shared ones are added.
 */
export function startApp(app: HostApp, pages: m.RouteDefs) {
  // Gone when compat.js found the browser too old, and replaced it with a message.
  const root = document.getElementById("app");
  if (!root) return;
  // One resolver per page, shared by its routes: see AuthenticatedPageResolver.
  const account = new AuthenticatedPageResolver(AccountPage, { attrs: { app } });
  const admin = new AuthenticatedPageResolver(AdminPage, { adminOnly: true, attrs: { app } });
  // iOS applies :active (see the hover-or-pressed mixin) only on pages listening to touchstart.
  document.addEventListener("touchstart", () => undefined, { passive: true });
  initAppearance(() => m.redraw());
  initFonts(() => m.redraw());
  m.route(root, Endpoints.HOME, {
    [Endpoints.LOGIN]: { view: () => m(LoginPage, { app }) },
    ...pages,
    [Endpoints.ACCOUNT]: account,
    [Endpoints.ACCOUNT_SECTION]: account,
    [Endpoints.ADMIN]: admin,
    [Endpoints.ADMIN_SECTION]: admin,
    [Endpoints.ADMIN_USER]: admin,
  });
  // Beside the pages: their questions and notices outlive a page change.
  const toasts = document.createElement("div");
  document.body.append(toasts);
  m.mount(toasts, ToastHost);
  if (Platform.usesServiceWorker()) registerServiceWorker();
}
