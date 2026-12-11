import "../css/style.scss";
import m from "mithril";
import { AccountPage } from "./components/pages/AccountPage";
import { AdminPage } from "./components/pages/AdminPage";
import { LoginPage } from "./components/pages/LoginPage";
import { NotesPage } from "./components/pages/NotesPage";
import { AuthenticatedPageResolver } from "./utils/AuthenticatedPageResolver";
import { Endpoints } from "./utils/navigation/Endpoints";
import { registerServiceWorker } from "./utils/ServiceWorker";
import { initAppearance } from "./utils/Appearance";
import { initFonts } from "./utils/Fonts";
import { Platform } from "./utils/Platform";
import { ToastHost } from "./components/Toasts";

// One resolver per page, shared by its routes: see AuthenticatedPageResolver.
const notes = new AuthenticatedPageResolver(NotesPage);
const account = new AuthenticatedPageResolver(AccountPage);
const admin = new AuthenticatedPageResolver(AdminPage, { adminOnly: true });
const routes: m.RouteDefs = {
  [Endpoints.LOGIN]: LoginPage,
  [Endpoints.HOME]: notes,
  [Endpoints.NOTE]: notes,
  [Endpoints.ACCOUNT]: account,
  [Endpoints.ACCOUNT_SECTION]: account,
  [Endpoints.ADMIN]: admin,
  [Endpoints.ADMIN_SECTION]: admin,
  [Endpoints.ADMIN_USER]: admin,
};

// Gone when compat.js found the browser too old, and replaced it with a message.
const root = document.getElementById("app");
if (root) {
  // iOS applies :active (see the hover-or-pressed mixin) only on pages listening to touchstart.
  document.addEventListener("touchstart", () => undefined, { passive: true });
  initAppearance(() => m.redraw());
  initFonts(() => m.redraw());
  m.route(root, Endpoints.HOME, routes);
  // Beside the pages: their questions and notices outlive a page change.
  const toasts = document.createElement("div");
  document.body.append(toasts);
  m.mount(toasts, ToastHost);
  if (Platform.usesServiceWorker()) registerServiceWorker();
}
