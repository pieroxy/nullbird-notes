import m from "mithril";
import { menuItem } from "../../../../common/ts/components/Dropdown";
import { icon } from "../../../../common/ts/components/Icons";
import { AbstractPage } from "../../../../common/ts/components/pages/AbstractPage";
import { ask } from "../../../../common/ts/components/Toasts";
import { Endpoints } from "../../../../common/ts/utils/navigation/Endpoints";
import { Routing } from "../../../../common/ts/utils/navigation/Routing";
import { session } from "../../sync/Session";
import { Tasks } from "../../sync/Tasks";
import { TaskNode } from "../../sync/TaskTree";
import { isNewList } from "../../utils/navigation/ListRoute";
import { shownText } from "../../utils/TaskText";
import { AddField } from "../AddField";
import { TaskItem } from "../TaskItem";
import { TextEditor } from "../TextEditor";
import { frame, notifyDeleted, openedTasks, openTasks } from "./TasksFrame";

export interface ListPageAttrs {
  id: string;
}

/** A list: its items to do, a field to add some, then those done, last done first. */
export class ListPage extends AbstractPage<ListPageAttrs> {
  private id?: string;
  /** The task whose text is being edited: the list itself, for its name. */
  private editing?: string;

  oninit({ attrs }: m.Vnode<ListPageAttrs>) {
    this.id = attrs.id;
    openTasks();
  }

  onbeforeupdate({ attrs }: m.Vnode<ListPageAttrs>) {
    if (attrs.id !== this.id) this.editing = undefined;
    this.id = attrs.id;
  }

  getPageTitle({ attrs }: m.Vnode<ListPageAttrs>): string {
    const list = openedTasks()?.tree().byId.get(attrs.id);
    return list ? shownText(list.task.text) : "Tasks";
  }

  render({ attrs }: m.Vnode<ListPageAttrs>): m.Children {
    const tasks = openedTasks();
    const list = tasks?.tree().byId.get(attrs.id);
    return frame({
      back: m(m.route.Link, { href: Endpoints.HOME, class: "back", title: "All lists", "aria-label": "All lists" }, icon("chevron-left")),
      title: list && tasks ? this.name(tasks, list) : "",
      menu: list && tasks ? [
        menuItem("pencil", "Rename", () => this.edit(list.id)),
        menuItem("trash-2", "Delete list", () => this.deleteList(tasks, list), ".danger"),
      ] : null,
    }, (opened) => list ? this.items(opened, list) : missing());
  }

  private name(tasks: Tasks, list: TaskNode): m.Children {
    if (this.editing !== list.id) return shownText(list.task.text);
    return m(TextEditor, {
      text: list.task.text, label: "The list's name", onSave: (name) => tasks.rename(list.id, name), onClose: () => (this.editing = undefined),
    });
  }

  private items(tasks: Tasks, list: TaskNode): m.Children {
    const todo = list.children.filter((task) => task.done === undefined);
    const done = list.children.filter((task) => task.done !== undefined).sort((a, b) => (a.done! < b.done! ? 1 : -1));
    const clearable = tasks.clearable(list.id);
    const show = (nodes: TaskNode[]) => m("ul.tasks", nodes.map((node) => m(TaskItem, {
      key: node.id, node, editing: this.editing,
      onEdit: (id) => id === undefined ? (this.editing = undefined) : this.edit(id),
      onToggle: (task) => void toggle(tasks, task),
      onRename: (id, text) => tasks.rename(id, text),
      onDelete: (task) => notifyDeleted("Deleted “" + shownText(task.task.text) + "”.", tasks, tasks.delete(task.id)),
    })));
    return [
      show(todo),
      // One per list: what's typed in it doesn't follow to another.
      [m(AddField, {
        key: list.id, label: "Add an item", hint: "Type the item first.", focused: list.children.length === 0 && isNewList(),
        onAdd: (text) => void tasks.create(text, list.id),
      })],
      done.length > 0 ? m("section.donetasks", [
        m(".donehead", [
          m("h2", "Done (" + done.length + ")"),
          clearable.length > 0 ? m("button.link", {
            type: "button", title: "Delete the items done",
            onclick: () => notifyDeleted("Cleared " + (clearable.length === 1 ? "1 item." : clearable.length + " items."), tasks, tasks.delete(...clearable)),
          }, "Clear") : null,
        ]),
        show(done),
      ]) : null,
    ];
  }

  /** Drawn at once: iOS shows the keyboard only for a field focused during the tap. */
  private edit(id: string) {
    this.editing = id;
    m.redraw.sync();
  }

  private deleteList(tasks: Tasks, list: TaskNode) {
    const deleted = tasks.delete(list.id);
    Routing.goToScreen(Endpoints.HOME, true);
    notifyDeleted("Deleted the list “" + shownText(list.task.text) + "”.", tasks, deleted);
  }
}

/** Completing a task leaves the open ones under it open: only if that's fine. */
async function toggle(tasks: Tasks, { id, done, task }: TaskNode) {
  if (done !== undefined) {
    tasks.reopen(id);
    return;
  }
  const open = tasks.openSubtasks(id);
  if (open === 0 || await ask("“" + shownText(task.text) + "” still has " + (open === 1 ? "1 open item" : open + " open items")
    + " under it. Complete it anyway?", { action: "Complete" })) tasks.complete(id);
}

function missing(): m.Children {
  return m(".pagemessage", session.engine?.status().state === "starting" ? "Loading…" : [
    m("p", "This list was deleted, or isn't on this device yet."),
    m(m.route.Link, { href: Endpoints.HOME }, "All lists"),
  ]);
}
