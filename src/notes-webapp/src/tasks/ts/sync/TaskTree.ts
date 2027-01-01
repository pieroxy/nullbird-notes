import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { isOn, optionsOf } from "../../../common/ts/sync/Metadata";
import { isRank } from "../../../common/ts/utils/Rank";
import { isDue } from "../utils/Due";

/** What a task adds to a note, kept as options, as the server names them (TaskOptions.java). */
/**
 * The root task, by ID: the one those at the top level are under, for its options, the home page's.
 * They have no parent, rather than this one. The server makes it.
 */
export const ROOT = "00000000-0000-0000-0000-000000000000";
/** The ID of the task it's under. */
export const PARENT = "parent";
/** Its place among the tasks under the same one (see Rank.ts). */
export const RANK = "rank";
/** When it was completed: ISO 8601, in UTC. */
export const DONE = "done";
/** When it's due, in local time, wherever the user is: {@code 2026-12-30}, or {@code 2026-12-30T09:00}. */
export const DUE = "due";
/** "true", or none. */
export const STARRED = "starred";
/** Its place among the starred tasks (see Rank.ts), kept once unstarred: starred again, it's back there. */
export const STARRED_RANK = "starredRank";
/** Its mail-to-task address's ID: mail to it adds a task under it. The server's only to change (SetTaskMail). */
export const MAIL = "mail";
/** What becomes of the tasks right under it once completed (see {@link WhenDone}). */
export const WHEN_DONE = "whenDone";
/** What it is, subtasks or not (see {@link Kind}): "true" for a list, "folder", or none for a task. */
export const LIST = "list";

/** A list holds tasks and can be completed; a "folder" can't be: a folder, a reference, a note. It has no checkbox. */
export type Kind = "task" | "list" | "folder";
/** What its line shows of the tasks under it (see {@link CountStyle}); none: how many are open. */
export const COUNT = "count";
/** "true", or none: its page shows each list right under it as a section, its tasks under its heading. */
export const SECTIONS = "sections";
/** "true", or none: its line doesn't show how many tasks are under it. */
export const HIDE_COUNT = "hideCount";
/** "true", or none: {@link COUNT} counts the tasks under the lists under it too, not those lists. */
export const COUNT_DEEP = "countDeep";
/** An emoji, shown before its name. */
export const ICON = "icon";
/** "true", or none: the tasks right under it can have a {@link DURATION}, and it shows what's left of them. */
export const DURATIONS = "durations";
/** The same, for {@link EFFORT}. */
export const EFFORTS = "efforts";
/** How long it takes, in minutes: a whole number. */
export const DURATION = "duration";
/** How much effort it takes, unitless: up to two decimals. */
export const EFFORT = "effort";

/**
 * "true", or none: it has a template for the tasks under it, its options prefixed with
 * {@link TEMPLATE_PREFIX}, those of {@link TEMPLATED}. Each task created or moved under it takes them,
 * where it's the nearest task above with one; the root task's otherwise (see {@link governingTemplate}).
 * The server makes the root task's, and applies them to tasks mailed in.
 */
export const TEMPLATE = "template";
export const TEMPLATE_PREFIX = "template-";
/**
 * "true", or none: a rule of its template, read live, never copied. The tasks it governs that have
 * subtasks are folders, unless said to be lists (see {@link isFolder}).
 */
export const TEMPLATE_FOLDERS = "templateFolders";

export const COUNT_STYLES = ["open", "openTotal", "doneTotal", "percent", "ring"] as const;
/** "open" is the default, kept as none. */
export type CountStyle = typeof COUNT_STYLES[number];

/**
 * "move": shown apart, under the others. "expire": the same, then the server deletes them a day
 * later. "delete": deleted at once. None: they stay in their place.
 */
export type WhenDone = "move" | "expire" | "delete" | undefined;

/** The buttons that can show with the tasks right under one, off unless it says so: clear the done ones, reopen them, hide them. */
export const SHOW_CLEAR = "showClear";
export const SHOW_REOPEN = "showReopen";
export const SHOW_HIDE = "showHide";
export type ListButton = typeof SHOW_CLEAR | typeof SHOW_REOPEN | typeof SHOW_HIDE;

/** What a template holds: a list's settings. Absent there, as absent from the task. */
export const TEMPLATED = [SECTIONS, COUNT, HIDE_COUNT, COUNT_DEEP, WHEN_DONE, SHOW_CLEAR, SHOW_REOPEN, SHOW_HIDE, DURATIONS, EFFORTS];

/** A template's options, or a task's own of them: by their names without the prefix, absent ones undefined. */
export type TemplateValues = { [key: string]: string | undefined };

/** Those that make sense with {@code whenDone}, whichever are on. */
export function listButtons(whenDone: WhenDone): ListButton[] {
  if (whenDone === "delete") return [];
  return whenDone === undefined ? [SHOW_HIDE, SHOW_REOPEN, SHOW_CLEAR] : [SHOW_REOPEN, SHOW_CLEAR];
}

/** Whether the tasks right under {@code node} show that button. */
export function hasButton(node: TaskNode, button: ListButton): boolean {
  return listButtons(node.whenDone).includes(button) && isOn(node.task, button);
}

/** A task, and those under it, in the user's order. */
export interface TaskNode {
  id: string;
  task: LocalNote;
  /** None, for a task shown at the top level. */
  parent?: TaskNode;
  rank?: string;
  /** When it was completed; none while it's open, or a folder. */
  done?: string;
  due?: string;
  starred: boolean;
  starredRank?: string;
  /** Its mail-to-task address's ID, if it has one. */
  mail?: string;
  whenDone: WhenDone;
  /** As it's said to be: one with subtasks is a list anyway (see {@link isList}). */
  kind: Kind;
  /** How its line shows the tasks under it, and their estimates. */
  count: CountStyle;
  hideCount: boolean;
  countDeep: boolean;
  sections: boolean;
  icon?: string;
  /** Whether the tasks right under it have durations, and efforts. */
  durations: boolean;
  efforts: boolean;
  duration?: number;
  effort?: number;
  /** Its template, if it has one. */
  template?: TemplateValues;
  /** Its template's rule: see {@link TEMPLATE_FOLDERS}. */
  foldersRule: boolean;
  /** Whether it's a folder: said to be, or by the rule of the template that governs it. */
  folder: boolean;
  children: TaskNode[];
}

export interface TaskTree {
  /** The top level. */
  roots: TaskNode[];
  /** The root task, over {@link roots}, which don't have it as their parent. None until the server gave it. */
  root?: TaskNode;
  /** All of them but the root. */
  byId: Map<string, TaskNode>;
}

/**
 * {@code tasks} as a tree. One whose parent isn't among them (deleted, or not here yet) is at the
 * top level: never hidden. So is one task of a loop, the same on every device: two devices moved
 * tasks into each other, and this one hasn't heard from the server yet, which breaks it.
 */
export function taskTree(tasks: Iterable<LocalNote>): TaskTree {
  const byId = new Map<string, TaskNode>();
  const parentIds = new Map<string, string>();
  for (const task of tasks) {
    const { [PARENT]: parent, [RANK]: rank, [DONE]: done, [DUE]: due, [STARRED]: starred, [STARRED_RANK]: starredRank, [MAIL]: mail, [WHEN_DONE]: whenDone,
      [LIST]: list, [SECTIONS]: sections, [COUNT]: count, [HIDE_COUNT]: hideCount, [COUNT_DEEP]: countDeep, [ICON]: icon,
      [DURATIONS]: durations, [EFFORTS]: efforts, [DURATION]: duration, [EFFORT]: effort } = optionsOf(task);
    byId.set(task.id, {
      id: task.id, task, rank: rank !== undefined && isRank(rank) ? rank : undefined, done, mail,
      due: due !== undefined && isDue(due) ? due : undefined,
      starred: starred === "true", starredRank: starredRank !== undefined && isRank(starredRank) ? starredRank : undefined,
      whenDone: whenDone === "move" || whenDone === "expire" || whenDone === "delete" ? whenDone : undefined,
      durations: durations === "true", efforts: efforts === "true",
      duration: duration !== undefined && /^[1-9]\d{0,5}$/.test(duration) ? Number(duration) : undefined,
      effort: effort !== undefined && isEffort(effort) ? Number(effort) : undefined,
      template: optionsOf(task)[TEMPLATE] === "true" ? templateOf(optionsOf(task), TEMPLATE_PREFIX) : undefined,
      foldersRule: optionsOf(task)[TEMPLATE] === "true" && optionsOf(task)[TEMPLATE_FOLDERS] === "true", folder: false,
      kind: list === "true" ? "list" : list === "folder" ? "folder" : "task", count: COUNT_STYLES.find((style) => style === count) ?? "open", hideCount: hideCount === "true", sections: sections === "true", countDeep: countDeep === "true", icon: icon || undefined,
      children: [],
    });
    if (parent !== undefined && parent !== ROOT) parentIds.set(task.id, parent);
  }
  for (const id of byId.keys()) if (breaksLoop(id, parentIds)) parentIds.delete(id);
  const roots: TaskNode[] = [];
  for (const node of byId.values()) {
    if (node.id === ROOT) continue;
    node.parent = byId.get(parentIds.get(node.id) ?? "");
    (node.parent?.children ?? roots).push(node);
  }
  for (const list of [roots, ...[...byId.values()].map((node) => node.children)]) list.sort(compare);
  const root = byId.get(ROOT);
  if (root) {
    byId.delete(ROOT);
    root.children = roots;
  }
  for (const node of byId.values()) {
    node.folder = node.kind === "folder" || (node.kind === "task" && node.children.length > 0 && foldersRule(node.parent, root));
    // Kept in its options: no longer a folder, it's done again.
    if (node.folder) node.done = undefined;
  }
  return { roots, root, byId };
}

/** Whether {@code id} is in a loop, and the first of it by ID. */
function breaksLoop(id: string, parentIds: Map<string, string>): boolean {
  let first = id;
  const seen = new Set<string>();
  for (let at = parentIds.get(id); at !== undefined && !seen.has(at); at = parentIds.get(at)) {
    if (at === id) return first === id;
    seen.add(at);
    if (at < first) first = at;
  }
  return false;
}

/**
 * By rank, those without one last, in the order they were created (by mail, say). Equal ranks, set on
 * two devices at once, go by ID: the same everywhere.
 */
function compare(a: TaskNode, b: TaskNode): number {
  return compareRanks(a, b, a.rank, b.rank);
}

/** The same, by their places among the starred tasks. */
export function compareStarred(a: TaskNode, b: TaskNode): number {
  return compareRanks(a, b, a.starredRank, b.starredRank);
}

function compareRanks(a: TaskNode, b: TaskNode, rankA: string | undefined, rankB: string | undefined): number {
  if (rankA !== rankB) {
    if (rankA === undefined) return 1;
    if (rankB === undefined) return -1;
    return rankA < rankB ? -1 : 1;
  }
  // Those not on the server yet have no date, and a rank.
  const createdA = a.task.info?.createdAt ?? 0;
  const createdB = b.task.info?.createdAt ?? 0;
  if (rankA === undefined && createdA !== createdB) return createdA - createdB;
  return a.id < b.id ? -1 : 1;
}

/** Every task under {@code node}, at any level. */
export function descendants(node: TaskNode): TaskNode[] {
  return node.children.flatMap((child) => [child, ...descendants(child)]);
}

/** A task with subtasks, or said to be meant for some. */
export function isList(node: TaskNode): boolean {
  return node.kind === "list" || node.children.length > 0;
}

/** It has no checkbox, and can't be completed: one done before shows open. */
export function isFolder(node: TaskNode): boolean {
  return node.folder;
}

/** The rule of the template that governs the tasks right under {@code parent}. */
function foldersRule(parent: TaskNode | undefined, root: TaskNode | undefined): boolean {
  for (let at = parent; at; at = at.parent) if (at.template) return at.foldersRule;
  return !!root?.foldersRule;
}

export interface Counts {
  open: number;
  done: number;
  total: number;
}

/**
 * The tasks under a list: each one right under it once, done or not, but folders, which can't be
 * done. With {@code deep}, a list under it counts as the tasks under it instead, at any level. A
 * task that's not a list: itself.
 */
export function counts(node: TaskNode, deep: boolean): Counts {
  if (!isList(node)) return node.done === undefined ? { open: 1, done: 0, total: 1 } : { open: 0, done: 1, total: 1 };
  const sum = { open: 0, done: 0, total: 0 };
  for (const child of node.children) {
    if (!deep && isFolder(child)) continue;
    const each = deep ? counts(child, true) : counts({ ...child, kind: "task", children: [] }, false);
    sum.open += each.open;
    sum.done += each.done;
    sum.total += each.total;
  }
  return sum;
}

/** The {@link TEMPLATED} options among {@code options}, their names prefixed with {@code prefix}. */
export function templateOf(options: { [key: string]: string }, prefix = ""): TemplateValues {
  return Object.fromEntries(TEMPLATED.map((key) => [key, options[prefix + key]]));
}

/** A template that applies: its values, and the task it's of. */
export interface Governing {
  /** Of the root task: none. */
  mother?: TaskNode;
  values: TemplateValues;
}

/**
 * The template the tasks right under {@code parent} take: its own, else the nearest above with one,
 * else the root task's. None if the server hasn't given the root task yet.
 */
export function governingTemplate(tree: TaskTree, parent: TaskNode | undefined): Governing | undefined {
  for (let at = parent; at; at = at.parent) if (at.template) return { mother: at, values: at.template };
  return tree.root?.template ? { values: tree.root.template } : undefined;
}

/**
 * The tasks a template is applied to, of those under {@code mother} (the top level for none): all
 * those it governs, which a template under it doesn't. Those that have one are applied to too, the
 * tasks under them not: those are counted, and the outermost named.
 */
export function governed(tree: TaskTree, mother: TaskNode | undefined): { tasks: TaskNode[]; kept: number; blockers: TaskNode[] } {
  const tasks: TaskNode[] = [];
  const blockers: TaskNode[] = [];
  let kept = 0;
  const visit = (nodes: TaskNode[]) => {
    for (const node of nodes) {
      tasks.push(node);
      if (!node.template) visit(node.children);
      else if (node.children.length > 0) {
        blockers.push(node);
        kept += descendants(node).length;
      }
    }
  };
  visit(mother ? mother.children : tree.roots);
  return { tasks, kept, blockers };
}

/** Up to six digits, then up to two decimals; not zero. */
export function isEffort(value: string): boolean {
  return /^\d{1,6}(\.\d{1,2})?$/.test(value) && Number(value) > 0;
}

export type Measure = "duration" | "effort";

/** A list's measure: its tasks' sum, open and done, and how many open ones have none. */
export interface Sums {
  left: number;
  done: number;
  missing: number;
}

/** Whether the tasks right under {@code list} have {@code measure}. */
export function measures(list: TaskNode | undefined, measure: Measure): boolean {
  return !!list && (measure === "duration" ? list.durations : list.efforts);
}

/**
 * The tasks' under a list that has {@code measure}, at any level, through the lists under it that
 * have it too: those that don't count for nothing.
 */
export function sums(list: TaskNode, measure: Measure): Sums {
  const total = { left: 0, done: 0, missing: 0 };
  for (const child of list.children) {
    if (isList(child)) {
      if (!measures(child, measure)) continue;
      const below = sums(child, measure);
      total.left += below.left;
      total.done += below.done;
      total.missing += below.missing;
    } else {
      const value = child[measure];
      if (value !== undefined) total[child.done === undefined ? "left" : "done"] += value;
      else if (child.done === undefined) total.missing++;
    }
  }
  return total;
}
