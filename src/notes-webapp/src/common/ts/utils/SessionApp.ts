import m from "mithril";
import { SyncStatusIndicator } from "../components/SyncStatusIndicator";
import { ask } from "../components/Toasts";
import { NotesSession } from "../sync/NotesSession";
import { HostApp } from "./HostApp";

/** What an app whose data is a {@link NotesSession} gives the shared pages: its sync goes on under them. */
export function sessionApp(app: Pick<HostApp, "item" | "items">, session: NotesSession): Pick<HostApp, "open" | "syncStatus" | "confirmLogout"> {
  return {
    open(username) {
      void session.open(username);
    },

    syncStatus() {
      const engine = session.engine;
      return engine ? m(SyncStatusIndicator, { app, status: engine.status(), onRetry: () => engine.retryNow(), align: "right" }) : null;
    },

    async confirmLogout() {
      const pending = session.engine?.status().pending ?? 0;
      return pending === 0 || ask(pending + " " + (pending > 1 ? app.items + " have" : app.item + " has")
        + " changes not synced yet, which will be lost. Log out anyway?", { action: "Log out", danger: true });
    },
  };
}
