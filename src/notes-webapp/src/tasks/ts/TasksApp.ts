import { HostApp } from "../../common/ts/utils/HostApp";
import { sessionApp } from "../../common/ts/utils/SessionApp";
import { logo } from "./components/Logo";
import { session } from "./sync/Session";

const NAMES = { item: "task", items: "tasks" };

/** The Tasks app, for the pages it shares with others. Its data: the user's tasks, kept as notes are (see NotesSession). */
export const tasksApp: HostApp = {
  name: "Tasks",
  ...NAMES,
  ...sessionApp(NAMES, session),
  emojiButton: false,
  logo,
  settingsSections: () => [],
  forget: (username) => session.destroy(username),
};
