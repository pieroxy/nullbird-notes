import m from "mithril";
import { iconButton } from "../../../common/ts/components/Icons";
import { TaskNode } from "../sync/TaskTree";
import { isMerged, shownText } from "../utils/TaskText";
import { TextEditor } from "./TextEditor";

export interface TaskItemAttrs {
  node: TaskNode;
  /** The ID of the task whose text is being edited. */
  editing?: string;
  onEdit: (id: string | undefined) => void;
  onToggle: (node: TaskNode) => void;
  onRename: (id: string, text: string) => void;
  onDelete: (node: TaskNode) => void;
}

/** A task: its checkbox, its text (a tap edits it), and the tasks under it, indented. */
export const TaskItem: m.Component<TaskItemAttrs> = {
  view: ({ attrs }) => {
    const { node, editing, onEdit, onToggle, onRename, onDelete } = attrs;
    const text = shownText(node.task.text);
    const done = node.done !== undefined;
    return m("li.task", { class: done ? "done" : "" }, [
      m(".taskrow", [
        m("label.taskcheck", m("input", {
          type: "checkbox", checked: done, "aria-label": text,
          // The task decides, not the click: completing may be asked about first.
          onclick: (e: MouseEvent) => {
            e.preventDefault();
            onToggle(node);
          },
        })),
        editing === node.id
          ? m(TextEditor, { text: node.task.text, label: "Edit " + text, onSave: (t) => onRename(node.id, t), onClose: () => onEdit(undefined) })
          : m("button.tasktext", { type: "button", title: "Edit", onclick: () => onEdit(node.id) }, [
            m("span.text", text),
            isMerged(node.task.text) ? m("span.mergehint", "Changed on two devices: check it") : null,
          ]),
        iconButton("trash-2", "Delete " + text, () => onDelete(node), "deletetask"),
      ]),
      node.children.length > 0 ? m("ul.tasks", node.children.map((child) => m(TaskItem, { ...attrs, key: child.id, node: child }))) : null,
    ]);
  },
};
