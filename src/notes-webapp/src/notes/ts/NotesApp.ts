import m from "mithril";
import { logo } from "./components/Logo";
import { NotesSettings } from "./components/NotesSettings";
import { SyncStatusIndicator } from "../../common/ts/components/SyncStatusIndicator";
import { ask } from "../../common/ts/components/Toasts";
import { session } from "./sync/Session";
import { vault } from "./sync/Vault";
import { HostApp } from "../../common/ts/utils/HostApp";
import { NO_FILTER, saveFilter } from "./utils/TagFilter";

/** The Notes app, for the pages it shares with others. Its data: the user's notes (see NotesSession). */
export const notesApp: HostApp = {
  name: "Notes",
  item: "note",
  items: "notes",
  emojiButton: true,
  logo,

  open(username) {
    void session.open(username);
  },

  syncStatus() {
    const engine = session.engine;
    return engine ? m(SyncStatusIndicator, { app: notesApp, status: engine.status(), onRetry: () => engine.retryNow(), align: "right" }) : null;
  },

  settingsSections() {
    return new NotesSettings().sections;
  },

  async confirmLogout() {
    const pending = session.engine?.status().pending ?? 0;
    return pending === 0 || ask(pending + (pending > 1 ? " notes have" : " note has")
      + " changes not synced yet, which will be lost. Log out anyway?", { action: "Log out", danger: true });
  },

  async forget(username) {
    // Logging in again doesn't bring the biometrics back.
    await vault.disableBiometrics();
    await session.destroy(username);
    saveFilter(username, NO_FILTER);
  },
};
