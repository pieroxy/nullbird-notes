import m from "mithril";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { starredList } from "../StarredList";
import { frame, openTasks } from "./TasksFrame";

/** The starred tasks, for narrow screens: wide ones have them in the sidebar. */
export class StarredPage extends AbstractPage {
  oninit() {
    openTasks();
  }

  getPageTitle(): string {
    return "Starred";
  }

  render(): m.Children {
    return frame({ title: "Starred", scrollKey: "starred" }, starredList);
  }
}
