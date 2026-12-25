import { HostApp } from "../../common/ts/utils/HostApp";
import { logo } from "./components/Logo";

/** The Tasks app, for the pages it shares with others. It has no data yet: nothing to sync, or to lose on logging out. */
export const tasksApp: HostApp = {
  name: "Tasks",
  item: "task",
  items: "tasks",
  emojiButton: false,
  logo,
  open: () => undefined,
  syncStatus: () => null,
  settingsSections: () => [],
  confirmLogout: async () => true,
  forget: async () => undefined,
};
