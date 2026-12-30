import m from "mithril";
import { icon, IconName } from "../../../../common/ts/components/Icons";
import { phaseStatus, SyncStatusIndicator } from "../../../../common/ts/components/SyncStatusIndicator";
import { notify } from "../../../../common/ts/components/Toasts";
import { Auth } from "../../../../common/ts/utils/Auth";
import { refreshFontsOnce } from "../../../../common/ts/utils/Fonts";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";
import { session } from "../../sync/Session";
import { DeletedTask, Tasks } from "../../sync/Tasks";
import { tasksApp } from "../../TasksApp";
import { startDueClock } from "../../utils/Due";
import { SEARCH_ROUTE, STARRED_ROUTE, TODAY_ROUTE } from "../../utils/navigation/TaskRoute";
import { openSearch } from "../../utils/SearchState";
import { starredList } from "../StarredList";

/** Opens the user's tasks, for a page that shows some. */
export function openTasks() {
  const username = Auth.getUsername();
  if (!username) return;
  tasksApp.open(username);
  refreshFontsOnce();
  startDueClock();
}

/** The tasks, once they're open. */
export function openedTasks(): Tasks | undefined {
  return session.phase === "active" && session.engine ? new Tasks(session.engine) : undefined;
}

export interface FrameAttrs {
  /** Centered at the top; with a {@code back}, narrow screens have it above the content instead, scrolling with it. */
  title?: string;
  /** On the left. */
  back?: m.Children;
  /** The page's own buttons, on the right. */
  buttons?: m.Children;
  /** Unlike the other pages: the content isn't a column to scroll, and there's no bottom bar. */
  fullScreen?: boolean;
  /** What the content is of: another one starts at its own place (see Scrolled). */
  scrollKey?: string;
}

/**
 * What every page of tasks has: the top bar, the app's navigation (a sidebar on wide screens, a bar
 * at the bottom on narrow ones), and why the tasks aren't there when they aren't.
 */
export function frame({ title, back, buttons, fullScreen, scrollKey = "" }: FrameAttrs, content: (tasks: Tasks) => m.Children): m.Children {
  const tasks = openedTasks();
  const titleBelow = !!title && !!back;
  return m(".tasksapp", [
    sidebar(),
    m("main.taskspage", [
      m("header.topbar", { class: titleBelow ? "titlebelow" : title ? "" : "untitled" }, [
        back,
        title ? m("h1", title) : null,
        m(".topbarright", [
          // Narrow screens only: the sidebar has it otherwise.
          syncStatus("right"),
          buttons,
        ]),
      ]),
      fullScreen && tasks ? content(tasks)
        : [m(Scrolled, { key: scrollKey }, [
          titleBelow ? m("h1.titlebelow", title) : null,
          m(".taskscolumn", tasks ? content(tasks) : notOpened()),
        ])],
    ]),
    fullScreen ? null : bottomBar(),
  ]);
}

function syncStatus(align: "left" | "right"): m.Children {
  const engine = session.engine;
  return engine ? m(SyncStatusIndicator, { app: tasksApp, status: engine.status(), onRetry: () => engine.retryNow(), align })
    : phaseStatus(session.phase);
}

function sidebar(): m.Children {
  const tasks = openedTasks();
  return m("nav.taskssidebar", { "aria-label": "Tasks" }, [
    syncStatus("left"),
    navLink("house", "Home", Endpoints.HOME),
    navLink("calendar-check", "Today", TODAY_ROUTE, undefined, tasks ? tasks.dueBy(new Date()).length : 0),
    searchLink(),
    m("hr"),
    tasks ? starredList(tasks) : null,
    m(".sidebarbottom", [
      navLink("user-round-cog", "Settings", Endpoints.ACCOUNT),
      Auth.isAdmin() ? navLink("monitor-cog", "Administration", Endpoints.ADMIN) : null,
    ]),
  ]);
}

/** Settings has Administration. */
function bottomBar(): m.Children {
  return m("nav.tasksbottombar", { "aria-label": "Tasks" }, [
    navLink("house", "Home", Endpoints.HOME),
    navLink("calendar-check", "Today", TODAY_ROUTE),
    searchLink(),
    navLink("star", "Starred", STARRED_ROUTE),
    navLink("user-round-cog", "Settings", Endpoints.ACCOUNT),
  ]);
}

/** @param count shown after the label, if any. */
function navLink(name: IconName, label: string, path: string, onclick?: (e: MouseEvent) => void, count = 0): m.Children {
  const current = m.route.get() === path;
  return m(m.route.Link, { href: path, onclick, class: "navitem" + (current ? " current" : ""), title: label, "aria-current": current ? "page" : undefined },
    [icon(name), m("span", label), count > 0 ? m("span.navcount", { "aria-label": count + " due" }, count) : null]);
}

/** Also when it's the page already: to its field. */
function searchLink(): m.Children {
  return navLink("search", "Search", SEARCH_ROUTE, (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    openSearch();
  });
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
