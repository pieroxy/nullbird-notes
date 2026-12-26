import { TaskNode, TaskTree } from "../sync/TaskTree";
import { taskName } from "./TaskText";

/** Where a task can move: under a task, or the top level (no ID). */
export interface MoveTarget {
  id?: string;
  name: string;
  /** The names of the tasks above it, the top one first. */
  path: string[];
}

/** The open tasks {@code node} can go under, in the tree's order: not itself, those under it, nor where it is. */
export function moveTargets(tree: TaskTree, node: TaskNode): MoveTarget[] {
  const targets: MoveTarget[] = node.parent ? [{ name: "Top level", path: [] }] : [];
  const add = (nodes: TaskNode[], path: string[]) => {
    for (const each of nodes) {
      if (each.id === node.id) continue;
      const name = taskName(each);
      if (each.id !== node.parent?.id && each.done === undefined) targets.push({ id: each.id, name, path });
      add(each.children, [...path, name]);
    }
  };
  add(tree.roots, []);
  return targets;
}
