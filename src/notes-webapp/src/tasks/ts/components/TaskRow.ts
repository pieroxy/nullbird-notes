import m from "mithril";
import { icon } from "../../../common/ts/components/Icons";
import { hasMergeMark } from "../../../common/ts/editor/MergeMarks";
import { isFolder, TaskNode } from "../sync/TaskTree";
import { isOverdue, shortDue } from "../utils/Due";
import { taskMeasures } from "./TaskMeasures";
import { openedFrom, taskPath } from "../utils/navigation/TaskRoute";
import { hasDescription, taskName } from "../utils/TaskText";

export interface TaskRowAttrs {
  node: TaskNode;
  /** The path of the page it's on. */
  from: string;
  onToggle: (node: TaskNode) => void;
  /** Its name, with what was searched marked in it. */
  name?: m.Children;
  /** More about it, under its name. */
  details?: m.Children;
  /** For a list in the user's order: moves it that many places, up if negative. */
  onMoveBy?: (by: number) => void;
}

/**
 * A task: its checkbox, then its icon, name and due date, whether it has a template and a description,
 * and what it says of the tasks under it, which open it.
 */
export const TaskRow: m.Component<TaskRowAttrs> = {
  view: ({ attrs: { node, from, onToggle, name: shownName, details, onMoveBy } }) => {
    const name = taskName(node);
    const done = node.done !== undefined;
    return m("li.taskrow", {
      class: done ? "done" : "",
      onkeydown: onMoveBy && ((e: KeyboardEvent) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        onMoveBy(e.key === "ArrowUp" ? -1 : 1);
      }),
    }, [
      onMoveBy ? m("span.grip", { "aria-hidden": "true", title: "Drag to reorder, or Alt+↑ and Alt+↓" }, icon("grip-vertical")) : null,
      isFolder(node) ? uncheckable(node) : m("label.taskcheck", m("input", {
        type: "checkbox", checked: done, "aria-label": name,
        // The task decides, not the click: completing may be asked about first.
        onclick: (e: MouseEvent) => {
          e.preventDefault();
          onToggle(node);
        },
      })),
      m(m.route.Link, { href: taskPath(node.id), options: openedFrom(from), class: "tasklink", draggable: false }, [
        m("span.taskname", [
          // Its badges beside its name, or under it, on the right, if it doesn't fit with them; cut if longer than the line.
          m("span.taskline", [
            m("span.tasktitle", { title: name }, [node.icon && !isFolder(node) ? m("span.taskemoji", node.icon) : null, m("span.text", shownName ?? name)]),
            m("span.taskbadges", [node.due !== undefined && !isFolder(node) ? dueLine(node.due, done) : null, taskMeasures(node, "taskmeasures")]),
          ]),
          hasMergeMark(node.task.text) ? m("span.mergehint", "Changed on two devices: check it") : null,
          details,
        ]),
        node.template ? m("span.taskicon", { role: "img", title: "Has a template for new subtasks", "aria-label": "Has a template for new subtasks" }, icon("stamp")) : null,
        hasDescription(node.task.text) ? m("span.taskicon", { role: "img", title: "Has a description", "aria-label": "Has a description" }, icon("square-text-align-middle-left")) : null,
        icon("chevron-right"),
      ]),
    ]);
  },
};

/** In a checkbox's place: its emoji, else a folder, with subtasks, or a note. */
export function uncheckable(node: TaskNode): m.Children {
  const title = "It can't be completed";
  return m("span.taskcheck.folder", { role: "img", title, "aria-label": title },
    node.icon ? m("span.taskemoji", node.icon) : icon(node.children.length > 0 ? "folder" : "sticky-note"));
}

function dueLine(due: string, done: boolean): m.Children {
  const now = new Date();
  const overdue = !done && isOverdue(due, now);
  return m("span.taskdue", { class: overdue ? "overdue" : "", title: overdue ? "Overdue" : "Due" }, [icon("calendar"), shortDue(due, now)]);
}
