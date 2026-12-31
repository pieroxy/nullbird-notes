import { optionsOf } from "../../../common/ts/sync/Metadata";
import { SyncEngine } from "../../../common/ts/sync/SyncEngine";
import { rankAfter, ranksToPlace } from "../../../common/ts/utils/Rank";
import {
  compareStarred, descendants, DONE, DUE, governed, governingTemplate, ICON, isFolder, Kind, LIST, ListButton,
  TEMPLATE, TEMPLATE_FOLDERS, TEMPLATE_PREFIX, TEMPLATED, templateOf, TemplateValues, MAIL, PARENT, RANK, ROOT, STARRED, STARRED_RANK, TaskNode, TaskTree, taskTree, WHEN_DONE, WhenDone,
} from "./TaskTree";
import { compareDue, isDueBy } from "../utils/Due";
import { ListedTask } from "../utils/TaskList";

/** How long a completed task stays, where they expire: as the server has it (TaskService.java). */
const DONE_KEPT = 24 * 3600 * 1000;

/** What a template would do: the tasks it'd change, those that have its settings already, and those a template under it keeps. */
export interface TemplatePreview {
  change: TaskNode[];
  same: TaskNode[];
  kept: number;
  /** The outermost tasks under it with a template of their own, which keep the tasks under them. */
  blockers: TaskNode[];
}

/** Puts back the settings a template replaced. */
export type Restore = () => void;

/** A task as it was when deleted. */
export interface DeletedTask {
  id: string;
  text: string;
  options: { [key: string]: string };
}

/** The user's tasks, on top of the sync engine: every change shows at once, then syncs as a note's. */
export class Tasks {
  constructor(private readonly engine: SyncEngine) {}

  /** The tasks not deleted. */
  tree(): TaskTree {
    return taskTree(this.engine.list());
  }

  /** The task {@code id} and those right under it: the root task and the top level for {@link ROOT}, or none. */
  list(id: string = ROOT): { node?: TaskNode; children: TaskNode[] } {
    const { roots, root, byId } = this.tree();
    if (id === ROOT) return { node: root, children: roots };
    const node = byId.get(id);
    return { node, children: node?.children ?? [] };
  }

  /** A new task, the last under {@code parent}, or at the top level, with its template's settings. @return its ID. */
  create(text: string, parent?: string): string {
    const id = this.engine.create();
    this.engine.edit(id, text);
    this.place(id, parent, Infinity);
    const tree = this.tree();
    const values = governingTemplate(tree, tree.byId.get(parent ?? ""))?.values;
    if (values) this.engine.setOptionValues(id, values);
    return id;
  }

  /** New tasks, with those under them, the last under {@code parent}, or at the top level. @return the IDs of those right there. */
  createAll(listed: ListedTask[], parent?: string): string[] {
    const { node, children } = this.list(parent);
    const tree = this.tree();
    // None of the new ones has a template: the same for all.
    const values = governingTemplate(tree, tree.byId.get(parent ?? ""))?.values ?? {};
    const now = Date.now();
    let count = 0;
    // Each place from the ones before, not from the whole tree again: a pasted list can be long.
    const addUnder = (under: string | undefined, tasks: ListedTask[], siblings: { id: string; rank?: string }[]): string[] =>
      tasks.map(({ text, done, children }) => {
        const id = this.engine.create();
        this.engine.edit(id, text);
        siblings.push({ id });
        for (const { id: ranked, rank } of ranksToPlace(siblings, siblings.length - 1)) {
          siblings.find((sibling) => sibling.id === ranked)!.rank = rank;
          if (ranked !== id) this.engine.setOptionValues(ranked, { [RANK]: rank });
        }
        // The last done show first, where they're shown apart: in the list's order.
        const options = { ...values, [PARENT]: under, [RANK]: siblings.at(-1)!.rank, ...(done ? { [DONE]: new Date(now - count).toISOString() } : {}) };
        this.engine.setOptionValues(id, options);
        count++;
        addUnder(id, children, []);
        return id;
      });
    return addUnder(node && node.id !== ROOT ? node.id : undefined, listed, children.map(({ id, rank }) => ({ id, rank })));
  }

  /**
   * Moves a task, with those under it, under {@code parent}, or to the top level for none. Under
   * another template, it takes its settings, as do the tasks under it it governs.
   *
   * @param index its place there, not counting itself.
   * @return false if {@code parent} is the task itself, under it, or gone: nothing moves then.
   *     Otherwise, what puts back the settings replaced, if any: after moving it back.
   */
  move(id: string, parent: string | undefined, index: number): false | Restore {
    const before = this.tree();
    const node = before.byId.get(id);
    const from = node && governingTemplate(before, node.parent);
    if (!this.place(id, parent, index)) return false;
    const after = this.tree();
    const to = governingTemplate(after, after.byId.get(parent ?? ""));
    const moved = after.byId.get(id);
    if (!to || !moved || from?.mother?.id === to.mother?.id) return () => undefined;
    const { tasks } = governed(after, { ...moved, children: [moved] });
    return this.applyValues(tasks, to.values);
  }

  /** {@link move}, without a template. */
  private place(id: string, parent: string | undefined, index: number): boolean {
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

  /** The tasks under {@code id}, or of the top level, shown in the user's order: all but those done, where they're shown apart, or hidden. */
  ordered(id?: string, hideDone = false): TaskNode[] {
    const { node, children } = this.list(id);
    const apart = hideDone || node?.whenDone === "move" || node?.whenDone === "expire";
    return children.filter((task) => !apart || task.done === undefined);
  }

  /** Moves a task to {@code index} among those {@link ordered} with it: any others don't count. */
  reorder(id: string, index: number, hideDone = false) {
    const { roots, byId } = this.tree();
    const node = byId.get(id);
    if (!node) return;
    const others = (node.parent?.children ?? roots).filter((task) => task !== node);
    const next = this.ordered(node.parent?.id, hideDone).filter((task) => task.id !== id)[index];
    this.move(id, node.parent?.id, next ? others.findIndex((task) => task.id === next.id) : others.length);
  }

  /** The open tasks under {@code id}, at any level: completing it leaves them open. */
  openSubtasks(id: string): number {
    const node = this.tree().byId.get(id);
    return node ? descendants(node).filter((task) => task.done === undefined).length : 0;
  }

  /** The starred tasks, in the user's order. */
  starred(): TaskNode[] {
    return [...this.tree().byId.values()].filter((node) => node.starred).sort(compareStarred);
  }

  /** Starred again, a task is back in its place; the first time, it's the last. */
  setStarred(id: string, starred: boolean) {
    const node = this.tree().byId.get(id);
    if (!node || node.starred === starred) return;
    if (!starred || node.starredRank !== undefined) {
      this.engine.setOption(id, STARRED, starred);
      return;
    }
    // After the last ranked: those without a rank are after them anyway.
    const last = this.starred().filter((each) => each.starredRank !== undefined).at(-1)?.starredRank;
    this.engine.setOptionValues(id, { [STARRED]: "true", [STARRED_RANK]: rankAfter(last) });
  }

  /** Moves a starred task to {@code index} among the {@link starred} ones. */
  moveStarred(id: string, index: number) {
    const others: { id: string; rank?: string }[] = this.starred().filter((node) => node.id !== id)
      .map((node) => ({ id: node.id, rank: node.starredRank }));
    const at = Math.max(0, Math.min(index, others.length));
    others.splice(at, 0, { id });
    for (const { id: ranked, rank } of ranksToPlace(others, at)) this.engine.setOptionValue(ranked, STARRED_RANK, rank);
  }

  /** Completes the task alone; not a folder. */
  complete(id: string) {
    const node = this.tree().byId.get(id);
    if (node && node.done === undefined && !isFolder(node)) this.engine.setOptionValue(id, DONE, new Date().toISOString());
  }

  reopen(id: string) {
    if (this.tree().byId.get(id)?.done !== undefined) this.engine.setOptionValue(id, DONE, undefined);
  }

  /** Reopens the done tasks right under {@code id}, not those under them. @return how many, and what completes them again, as they were. */
  reopenAll(id: string): { count: number; undo: () => void } {
    const done = this.list(id).children.filter((task) => task.done !== undefined);
    for (const task of done) this.reopen(task.id);
    return {
      count: done.length,
      undo: () => {
        const { byId } = this.tree();
        for (const task of done) {
          const now = byId.get(task.id);
          if (now && now.done === undefined) this.engine.setOptionValue(task.id, DONE, task.done);
        }
      },
    };
  }

  /** Deletes the tasks and every task under them. @return what {@link undelete} brings back. */
  delete(...ids: string[]): DeletedTask[] {
    const { byId } = this.tree();
    const nodes = new Set(ids.map((id) => byId.get(id)).filter((node) => node !== undefined).flatMap((node) => [node, ...descendants(node)]));
    // Not its address: the server's to set, and kept with the task it restores.
    const deleted = [...nodes].map(({ id, task }) => {
      const { [MAIL]: _mail, ...options } = optionsOf(task);
      return { id, text: task.text, options };
    });
    for (const { id } of deleted) this.engine.delete(id);
    return deleted;
  }

  /**
   * Undoes a delete: those tasks, and no other. One the server never had is gone from here too: it's
   * made again, under another ID.
   */
  async undelete(deleted: DeletedTask[]) {
    const again = new Map<string, string>();
    for (const { id, text } of deleted) {
      if (this.engine.get(id)) continue;
      const made = this.engine.create();
      again.set(id, made);
      this.engine.edit(made, text);
    }
    for (const { id, options } of deleted) {
      if (!again.has(id)) await this.engine.restore(id);
      const parent = again.get(options[PARENT]);
      // All of them again: the server ignored those set just before the delete, if they came after it.
      this.engine.setOptionValues(again.get(id) ?? id, parent ? { ...options, [PARENT]: parent } : options);
    }
  }

  /** Those of the tasks under {@code id}, or of the top level, that are done with nothing open under them. */
  clearable(id?: string): string[] {
    return this.list(id).children.filter((task) => [task, ...descendants(task)].every((each) => each.done !== undefined)).map((task) => task.id);
  }

  /**
   * Those {@link clearable} that the server would delete at once, if they expired there: done for a day, with all
   * those under them. Not those at the top level only because their parent was deleted.
   */
  expired(id: string): string[] {
    const { byId } = this.tree();
    const before = Date.now() - DONE_KEPT;
    return this.clearable(id).filter((each) => {
      const task = byId.get(each)!;
      if (id === ROOT && optionsOf(task.task)[PARENT] !== undefined) return false;
      return [task, ...descendants(task)].every(({ done }) => Date.parse(done!) <= before);
    });
  }

  /** None: it has no due date any more. */
  setDue(id: string, due: string | undefined) {
    this.engine.setOptionValue(id, DUE, due);
  }

  /**
   * The open tasks due today or before, at any level, by date and time, but not those under a task
   * done: they're out of sight.
   *
   * @param also those of them to show even done: those done just now, say.
   */
  dueBy(now: Date, also: Set<string> = new Set()): TaskNode[] {
    const found: TaskNode[] = [];
    const visit = (nodes: TaskNode[]) => {
      for (const node of nodes) {
        if (node.done !== undefined && !also.has(node.id)) continue;
        if (node.due !== undefined && !isFolder(node) && isDueBy(node.due, now)) found.push(node);
        if (node.done === undefined) visit(node.children);
      }
    };
    visit(this.tree().roots);
    // Stable: the same day and time, in the lists' order.
    return found.sort((a, b) => compareDue(a.due!, b.due!));
  }

  setWhenDone(id: string, whenDone: WhenDone) {
    this.engine.setOptionValue(id, WHEN_DONE, whenDone);
  }

  /** What applying the template of {@code motherId} (the root task's: {@link ROOT}) to the tasks it governs would do. */
  templatePreview(motherId: string): TemplatePreview | undefined {
    const tree = this.tree();
    const mother = motherId === ROOT ? undefined : tree.byId.get(motherId);
    const values = (mother ?? tree.root)?.template;
    if (!values || (motherId !== ROOT && !mother)) return undefined;
    const { tasks, kept, blockers } = governed(tree, mother);
    const same = tasks.filter((task) => TEMPLATED.every((key) => optionsOf(task.task)[key] === values[key]));
    return { change: tasks.filter((task) => !same.includes(task)), same, kept, blockers };
  }

  /** Applies the template of {@code motherId} to the tasks it governs: their own settings go. */
  applyTemplate(motherId: string): Restore {
    const preview = this.templatePreview(motherId);
    const tree = this.tree();
    const values = (motherId === ROOT ? tree.root : tree.byId.get(motherId))?.template;
    return preview && values ? this.applyValues(preview.change, values) : () => undefined;
  }

  private applyValues(tasks: TaskNode[], values: TemplateValues): Restore {
    const changed = tasks.filter((task) => TEMPLATED.some((key) => optionsOf(task.task)[key] !== values[key]));
    const old = changed.map((task) => ({ id: task.id, values: templateOf(optionsOf(task.task)) }));
    for (const { id } of old) this.engine.setOptionValues(id, values);
    return () => {
      for (const { id, values: own } of old) if (this.engine.get(id)) this.engine.setOptionValues(id, own);
    };
  }

  /** A template for the tasks under it, from the one they take now. */
  createTemplate(id: string) {
    const tree = this.tree();
    const node = id === ROOT ? tree.root : tree.byId.get(id);
    if (!node || node.template) return;
    const values = governingTemplate(tree, node)?.values ?? {};
    const rule = governingTemplate(tree, node)?.mother?.foldersRule ?? tree.root?.foldersRule;
    this.engine.setOptionValues(id, {
      [TEMPLATE]: "true", [TEMPLATE_FOLDERS]: rule ? "true" : undefined,
      ...Object.fromEntries(TEMPLATED.map((key) => [TEMPLATE_PREFIX + key, values[key]])),
    });
  }

  removeTemplate(id: string) {
    this.engine.setOptionValues(id, { [TEMPLATE]: undefined, [TEMPLATE_FOLDERS]: undefined, ...Object.fromEntries(TEMPLATED.map((key) => [TEMPLATE_PREFIX + key, undefined])) });
  }

  setFoldersRule(id: string, on: boolean) {
    this.engine.setOption(id, TEMPLATE_FOLDERS, on);
  }

  /** None: as absent from a task. */
  setTemplateValue(id: string, key: string, value: string | undefined) {
    this.engine.setOptionValue(id, TEMPLATE_PREFIX + key, value);
  }

  /** A folder can't be done: completed, it's open again. */
  setKind(id: string, kind: Kind) {
    const value = kind === "list" ? "true" : kind === "folder" ? "folder" : undefined;
    this.engine.setOptionValues(id, kind === "folder" ? { [LIST]: value, [DONE]: undefined } : { [LIST]: value });
  }

  /** One of a list's settings ({@link TEMPLATED}). None: absent. */
  setSetting(id: string, key: string, value: string | undefined) {
    this.engine.setOptionValue(id, key, value);
  }

  /** None: it has no icon any more. */
  setIcon(id: string, icon: string | undefined) {
    this.engine.setOptionValue(id, ICON, icon);
  }

  setButton(id: string, button: ListButton, on: boolean) {
    this.engine.setOption(id, button, on);
  }

  /** Replaces the task's text. */
  edit(id: string, text: string) {
    this.engine.edit(id, text);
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
