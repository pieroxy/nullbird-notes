import { SyncEngine } from "../../../common/ts/sync/SyncEngine";
import { ranksToPlace } from "../../../common/ts/utils/Rank";
import { descendants, DONE, PARENT, RANK, TaskTree, taskTree } from "./TaskTree";

/** The user's tasks, on top of the sync engine: every change shows at once, then syncs as a note's. */
export class Tasks {
  constructor(private readonly engine: SyncEngine) {}

  /** The tasks not deleted. */
  tree(): TaskTree {
    return taskTree(this.engine.list());
  }

  /** A new task, the last under {@code parent}, or at the top level. @return its ID. */
  create(text: string, parent?: string): string {
    const id = this.engine.create();
    this.engine.edit(id, text);
    this.move(id, parent, Infinity);
    return id;
  }

  /**
   * Moves a task, with those under it, under {@code parent}, or to the top level for none.
   *
   * @param index its place there, not counting itself.
   * @return false if {@code parent} is the task itself, under it, or gone: nothing moves then.
   */
  move(id: string, parent: string | undefined, index: number): boolean {
    const { roots, byId } = this.tree();
    const node = byId.get(id);
    const target = byId.get(parent ?? "");
    if (!node || (parent !== undefined && !target)) return false;
    for (let above = target; above; above = above.parent) if (above === node) return false;
    const siblings: { id: string; rank?: string }[] = (target?.children ?? roots).filter((sibling) => sibling.id !== id);
    const at = Math.max(0, Math.min(index, siblings.length));
    siblings.splice(at, 0, { id });
    for (const { id: ranked, rank } of ranksToPlace(siblings, at)) {
      // One change: the server drops both if another device's move makes this one a loop.
      this.engine.setOptionValues(ranked, ranked === id ? { [PARENT]: parent, [RANK]: rank } : { [RANK]: rank });
    }
    return true;
  }

  /** The open tasks under {@code id}, at any level: completing it leaves them open. */
  openSubtasks(id: string): number {
    const node = this.tree().byId.get(id);
    return node ? descendants(node).filter((task) => task.done === undefined).length : 0;
  }

  /** Completes the task alone. */
  complete(id: string) {
    const node = this.tree().byId.get(id);
    if (node && node.done === undefined) this.engine.setOptionValue(id, DONE, new Date().toISOString());
  }

  reopen(id: string) {
    if (this.tree().byId.get(id)?.done !== undefined) this.engine.setOptionValue(id, DONE, undefined);
  }

  /** Deletes the task and every task under it. */
  delete(id: string) {
    const node = this.tree().byId.get(id);
    if (node) for (const task of [node, ...descendants(node)]) this.engine.delete(task.id);
  }

  /**
   * Takes the task out of the trash, with every task under it that's there too, even if deleted on
   * its own before. All of them or none: throws if the server is needed for one's text and can't be
   * reached.
   */
  async restore(id: string) {
    const node = taskTree(this.engine.trashed()).byId.get(id);
    if (!node) return;
    const ids = [node, ...descendants(node)].map((task) => task.id);
    for (const each of ids) await this.engine.trashedText(each);
    for (const each of ids) await this.engine.restore(each);
  }
}
