import { ask } from "../../../common/ts/components/Toasts";
import { Tasks } from "../sync/Tasks";
import { isFolder, TaskNode } from "../sync/TaskTree";
import { count, taskName } from "../utils/TaskText";
import { notifyDeleted } from "./pages/TasksFrame";

/** Completing a task leaves the open ones under it open: only if that's fine. */
export async function toggleTask(tasks: Tasks, node: TaskNode) {
  if (isFolder(node)) return;
  if (node.done !== undefined) {
    tasks.reopen(node.id);
    return;
  }
  const open = tasks.openSubtasks(node.id);
  if (open === 0 || await ask("“" + taskName(node) + "” still has " + count(open, "open task") + " under it. Complete it anyway?",
    { action: "Complete" })) complete(tasks, node.id);
}

/** Then deletes it, if that's what its parent says: not with open tasks under it, which would go too. */
function complete(tasks: Tasks, id: string) {
  // As it is by now: a question may have been answered in between.
  const { root, byId } = tasks.tree();
  const node = byId.get(id);
  if (!node) return;
  if ((node.parent ?? root)?.whenDone !== "delete" || tasks.openSubtasks(id) > 0) tasks.complete(id);
  // Not completed first: undone, it's open again.
  else notifyDeleted("Completed and deleted “" + taskName(node) + "”.", tasks, tasks.delete(id));
}
