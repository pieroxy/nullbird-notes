import m from "mithril";
import { Dropdown, menuItem } from "../../../../common/ts/components/Dropdown";
import { icon } from "../../../../common/ts/components/Icons";
import { phaseStatus } from "../../../../common/ts/components/SyncStatusIndicator";
import { notify } from "../../../../common/ts/components/Toasts";
import { Auth } from "../../../../common/ts/utils/Auth";
import { refreshFontsOnce } from "../../../../common/ts/utils/Fonts";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";
import { Routing } from "../../../../common/ts/utils/navigation/Routing";
import { session } from "../../sync/Session";
import { DeletedTask, Tasks } from "../../sync/Tasks";
import { tasksApp } from "../../TasksApp";

/** Opens the user's tasks, for a page that shows some. */
export function openTasks() {
  const username = Auth.getUsername();
  if (!username) return;
  tasksApp.open(username);
  refreshFontsOnce();
}

/** The tasks, once they're open. */
export function openedTasks(): Tasks | undefined {
  return session.phase === "active" && session.engine ? new Tasks(session.engine) : undefined;
}

export interface FrameAttrs {
  title: m.Children;
  /** Left of the title. */
  back?: m.Children;
  /** The page's own buttons, before the menu. */
  buttons?: m.Children;
  /** Unlike the other pages: the content isn't a column to scroll, and there's no menu. */
  fullScreen?: boolean;
  /** What the content is of: another one starts at its own place (see Scrolled). */
  scrollKey?: string;
}

/** What every page of tasks has: the top bar, and why the tasks aren't there when they aren't. */
export function frame({ title, back, buttons, fullScreen, scrollKey = "" }: FrameAttrs, content: (tasks: Tasks) => m.Children): m.Children {
  const tasks = openedTasks();
  return m("main.taskspage", [
    m("header.topbar", [
      back,
      m("h1", title),
      session.engine ? tasksApp.syncStatus() : phaseStatus(session.phase),
      buttons,
      fullScreen ? null : m(Dropdown, { label: "Menu", triggerClass: "icon", align: "right", trigger: icon("ellipsis") }, [
        menuItem("user-round-cog", "Settings", () => Routing.goToScreen(Endpoints.ACCOUNT)),
        Auth.isAdmin() ? menuItem("monitor-cog", "Administration", () => Routing.goToScreen(Endpoints.ADMIN)) : null,
      ]),
    ]),
    fullScreen && tasks ? content(tasks)
      : [m(Scrolled, { key: scrollKey }, m(".taskscolumn", tasks ? content(tasks) : notOpened()))],
  ]);
}

/** Where each page was left: opened again, back from a task on it, it's there. */
const leftAt = new Map<string, number>();

/** The content of a page, which scrolls. */
const Scrolled: m.Component = {
  oncreate: ({ key, dom }) => {
    dom.scrollTop = leftAt.get(String(key)) ?? 0;
  },
  onremove: ({ key, dom }) => {
    leftAt.set(String(key), dom.scrollTop);
  },
  view: ({ children }) => m(".taskscontent", children),
};

function notOpened(): m.Children {
  switch (session.phase) {
    case "failed":
      return m(".pagemessage", "Your tasks couldn't be opened on this device: " + session.failure);
    case "elsewhere":
      return m(".pagemessage", [
        m("p", "Your tasks are open in another tab."),
        m("button", { type: "button", onclick: () => void session.takeOver() }, "Use them here"),
      ]);
    default:
      return m(".pagemessage", "Opening your tasks…");
  }
}

/** Says what was deleted, with what undoes it. */
export function notifyDeleted(message: string, tasks: Tasks, deleted: DeletedTask[]) {
  notify(message, () => {
    tasks.undelete(deleted).catch((e) => notify("It couldn't be undone: " + (e as Error).message));
  });
}
