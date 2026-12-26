import { logo } from "./components/Logo";
import { NotesSettings } from "./components/NotesSettings";
import { session } from "./sync/Session";
import { vault } from "./sync/Vault";
import { HostApp } from "../../common/ts/utils/HostApp";
import { sessionApp } from "../../common/ts/utils/SessionApp";
import { NO_FILTER, saveFilter } from "./utils/TagFilter";

const NAMES = { item: "note", items: "notes" };

/** The Notes app, for the pages it shares with others. Its data: the user's notes (see NotesSession). */
export const notesApp: HostApp = {
  name: "Notes",
  ...NAMES,
  ...sessionApp(NAMES, session),
  emojiButton: true,
  logo,

  settingsSections() {
    return new NotesSettings().sections;
  },

  async forget(username) {
    // Logging in again doesn't bring the biometrics back.
    await vault.disableBiometrics();
    await session.destroy(username);
    saveFilter(username, NO_FILTER);
  },
};
