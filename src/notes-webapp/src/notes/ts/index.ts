import "../css/style.scss";
import m from "mithril";
import { AccountPage } from "../../common/ts/components/pages/AccountPage";
import { AdminPage } from "../../common/ts/components/pages/AdminPage";
import { LoginPage } from "../../common/ts/components/pages/LoginPage";
import { NotesPage } from "./components/pages/NotesPage";
import { notesApp } from "./NotesApp";
import { AuthenticatedPageResolver } from "../../common/ts/utils/AuthenticatedPageResolver";
import { NOTE_ROUTE } from "./utils/navigation/NoteRoute";
import { Endpoints } from "../../common/ts/utils/navigation/Endpoints";
import { registerServiceWorker } from "../../common/ts/utils/ServiceWorker";
import { initAppearance } from "../../common/ts/utils/Appearance";
import { initFonts } from "../../common/ts/utils/Fonts";
import { Platform } from "../../common/ts/utils/Platform";
import { ToastHost } from "../../common/ts/components/Toasts";

// One resolver per page, shared by its routes: see AuthenticatedPageResolver.
const notes = new AuthenticatedPageResolver(NotesPage);
const account = new AuthenticatedPageResolver(AccountPage, { attrs: { app: notesApp } });
const admin = new AuthenticatedPageResolver(AdminPage, { adminOnly: true, attrs: { app: notesApp } });
const routes: m.RouteDefs = {
  [Endpoints.LOGIN]: { view: () => m(LoginPage, { app: notesApp }) },
  [Endpoints.HOME]: notes,
  [NOTE_ROUTE]: notes,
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
