import m from "mithril";
import { Dropdown, menuItem } from "../../../../common/ts/components/Dropdown";
import { icon } from "../../../../common/ts/components/Icons";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { Auth } from "../../../../common/ts/utils/Auth";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";
import { Routing } from "../../../../common/ts/utils/navigation/Routing";

/** The tasks: none yet, only the way to Settings and Administration. */
export class TasksPage extends AbstractPage {
  getPageTitle(): string {
    return "Tasks";
  }

  render(): m.Children {
    return m("main.taskspage", [
      m("header.topbar", [
        m("h1", "Tasks"),
        m(Dropdown, { label: "Menu", triggerClass: "icon", align: "right", trigger: icon("ellipsis") }, [
          menuItem("user-round-cog", "Settings", () => Routing.goToScreen(Endpoints.ACCOUNT)),
          Auth.isAdmin() ? menuItem("monitor-cog", "Administration", () => Routing.goToScreen(Endpoints.ADMIN)) : null,
        ]),
      ]),
      m(".pagemessage", "Nothing here yet."),
    ]);
  }
}
