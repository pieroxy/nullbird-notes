import m from "mithril";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { Tasks } from "../../sync/Tasks";
import { TaskNode } from "../../sync/TaskTree";
import { TODAY_ROUTE } from "../../utils/navigation/TaskRoute";
import { taskName } from "../../utils/TaskText";
import { TaskRow } from "../TaskRow";
import { toggleTask } from "../toggleTask";
import { frame, openTasks } from "./TasksFrame";

/** The open tasks due today or before. One completed here stays, until the page is left: it doesn't go from under the finger. */
export class TodayPage extends AbstractPage {
  private readonly shown = new Set<string>();

  oninit() {
    openTasks();
  }

  getPageTitle(): string {
    return "Today";
  }

  render(): m.Children {
    return frame({ title: "Today", scrollKey: "today" }, (tasks) => this.content(tasks));
  }

  private content(tasks: Tasks): m.Children {
    const nodes = tasks.dueBy(new Date(), this.shown);
    for (const node of nodes) this.shown.add(node.id);
    if (nodes.length === 0) return m(".pagemessage", "Nothing due today.");
    return m("ul.tasks", nodes.map((node) => m(TaskRow, {
      key: node.id, node, from: TODAY_ROUTE, onToggle: (toggled) => void toggleTask(tasks, toggled),
      details: pathOf(node),
    })));
  }
}

/** The tasks above it, if any. */
function pathOf(node: TaskNode): m.Children {
  const path: string[] = [];
  for (let above = node.parent; above; above = above.parent) path.unshift(taskName(above));
  return path.length > 0 ? m("span.taskpath", path.join(" › ")) : null;
}
