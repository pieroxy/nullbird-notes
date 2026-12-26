import m from "mithril";
import { icon } from "../../../../common/ts/components/Icons";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { Tasks } from "../../sync/Tasks";
import { descendants, TaskNode } from "../../sync/TaskTree";
import { goToNewList, listPath } from "../../utils/navigation/ListRoute";
import { shownText } from "../../utils/TaskText";
import { AddField } from "../AddField";
import { frame, openTasks } from "./TasksFrame";

/** The user's lists: the tasks of the top level. */
export class ListsPage extends AbstractPage {
  oninit() {
    openTasks();
  }

  getPageTitle(): string {
    return "Tasks";
  }

  render(): m.Children {
    return frame({ title: "Tasks" }, (tasks) => this.lists(tasks));
  }

  private lists(tasks: Tasks): m.Children {
    const { roots } = tasks.tree();
    return [
      roots.length === 0 ? m(".pagemessage", "No lists yet: name your first one below.") : m("ul.lists", roots.map((list) =>
        m("li", { key: list.id }, m(m.route.Link, { href: listPath(list.id) }, [
          m("span.listname", shownText(list.task.text)),
          m("span.left", left(list)),
          icon("chevron-right"),
        ])))),
      m(AddField, { label: "New list", hint: "Type the list's name first.", onAdd: (name) => goToNewList(tasks.create(name)) }),
    ];
  }
}

function left(list: TaskNode): string {
  const items = descendants(list);
  const open = items.filter((task) => task.done === undefined).length;
  return items.length === 0 ? "Empty" : open === 0 ? "All done" : open + " left";
}
