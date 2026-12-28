import m from "mithril";
import { Tasks } from "../sync/Tasks";
import { TaskNode } from "../sync/TaskTree";
import { openedFrom, taskPath } from "../utils/navigation/TaskRoute";
import { taskName } from "../utils/TaskText";

/** The starred tasks, one link each: its name, its open and total subtasks, and the tasks above it. */
export function starredList(tasks: Tasks): m.Children {
  const starred = tasks.starred();
  if (starred.length === 0) return m("p.starredhint", "Star a task with ☆ at the top of its page");
  const from = m.route.get();
  return m("ul.starredlist", starred.map((node) => m("li", { key: node.id }, starredItem(node, from))));
}

function starredItem(node: TaskNode, from: string): m.Children {
  const total = node.children.length;
  const open = node.children.filter((child) => child.done === undefined).length;
  const path: string[] = [];
  for (let above = node.parent; above; above = above.parent) path.unshift(taskName(above));
  const current = from === taskPath(node.id) || from.startsWith(taskPath(node.id) + "/");
  return m(m.route.Link, {
    href: taskPath(node.id), options: openedFrom(from), class: "starreditem" + (current ? " current" : ""),
    "aria-current": current ? "page" : undefined,
  }, [
    m("span.starredline", [
      m("span.starredname", taskName(node)),
      total > 0 ? m("span.starredcount", { title: open + " to do of " + total }, open + "/" + total) : null,
    ]),
    path.length > 0 ? m("span.starredpath", path.join(" › ")) : null,
  ]);
}
