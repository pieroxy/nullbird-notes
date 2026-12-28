import { fold, SearchIndex } from "../../../common/ts/utils/Search";
import { TaskNode, TaskTree } from "../sync/TaskTree";
import { taskName } from "./TaskText";

export type Is = "open" | "done" | "starred";

/** What a task must be, or not, {@code negated}. */
interface Condition {
  /** "text": has it, or is under a task named so. "in": is under a task named so. "is": one of {@link Is}. */
  kind: "text" | "in" | "is";
  value: string;
  negated: boolean;
}

/** What's searched: one condition of each group. */
export type TaskQuery = Condition[][];

export interface FoundTask {
  node: TaskNode;
  /** The names of the tasks above it, the top one first. */
  path: string[];
}

/** Where a word was found, the best place first: they add up to a task's rank. */
const NAME_START = 0;
const WORD_START = 1;
const NAME = 2;
const TEXT = 3;
const ABOVE = 4;

const ALPHANUMERIC = /[\p{L}\p{N}]/u;

/**
 * Words, all of them to be found, in any order; "quotes" for a phrase; -word for none of it; OR
 * between two for either; is:open, is:done, is:starred; in:list for what's under a task. What's still being
 * typed ("in:", a last OR) doesn't count.
 */
export function parseTaskQuery(query: string): TaskQuery {
  const groups: TaskQuery = [];
  let or = false;
  for (const [token, minus, prefix, phrase, word] of query.matchAll(/(-?)(?:(is|in):)?(?:"([^"]*)"?|(\S+))/gi)) {
    if (token === "OR") {
      or = groups.length > 0;
      continue;
    }
    let value = fold((phrase ?? word).trim());
    if (!value || /^-?(?:(?:is|in):)?$/i.test(token)) continue;
    let kind = (prefix?.toLowerCase() ?? "text") as Condition["kind"];
    if (kind === "is" && !["open", "done", "starred"].includes(value)) {
      kind = "text";
      value = "is:" + value;
    }
    const condition = { kind, value, negated: minus !== "" };
    if (or) groups.at(-1)!.push(condition);
    else groups.push([condition]);
    or = false;
  }
  return groups;
}

/** The words to mark in what's found. */
export function searchedTerms(query: TaskQuery): string[] {
  return [...new Set(query.flat().filter(({ kind, negated }) => kind === "text" && !negated).map(({ value }) => value))];
}

/** Whether all that's found is {@code is}, as asked with is:. */
export function hasIs(query: TaskQuery, is: Is): boolean {
  return query.some(([only, ...others]) => others.length === 0 && only.kind === "is" && only.value === is && !only.negated);
}

/** {@code query} with is:{@code is} added, or without it. A task is open or done: one takes the other's place. */
export function toggleIs(query: string, is: Is): string {
  const on = hasIs(parseTaskQuery(query), is);
  const without = query.replace(is === "starred" ? /(^|\s)-?is:starred(?=\s|$)/gi : /(^|\s)-?is:(?:open|done)(?=\s|$)/gi, "").trim();
  // Ready for the next word.
  return on ? without : (without ? without + " " : "") + "is:" + is + " ";
}

/** Open ones first, then the best places (see NAME_START), then the last completed, or the user's order. */
export function searchTasks(tree: TaskTree, query: TaskQuery, index: SearchIndex): FoundTask[] {
  const found: (FoundTask & { rank: number })[] = [];
  const visit = (nodes: TaskNode[], path: string[], above: string) => {
    for (const node of nodes) {
      const name = taskName(node);
      const foldedName = fold(name);
      const rank = rankOf(query, node, foldedName, index.get(node.id, node.task.text), above);
      if (rank !== undefined) found.push({ node, path, rank });
      if (node.children.length > 0) visit(node.children, [...path, name], above + "\n" + foldedName);
    }
  };
  visit(tree.roots, [], "");
  index.retain(new Set(tree.byId.keys()));
  return found.sort((a, b) => {
    const [doneA, doneB] = [a.node.done, b.node.done];
    if ((doneA === undefined) !== (doneB === undefined)) return doneA === undefined ? -1 : 1;
    if (a.rank !== b.rank) return a.rank - b.rank;
    return doneA === doneB ? 0 : doneA! > doneB! ? -1 : 1;
  });
}

/** None: not found. With words only in the names above it, a task isn't: the one with that name is. */
function rankOf(query: TaskQuery, node: TaskNode, name: string, text: string, above: string): number | undefined {
  let total = 0;
  let own = false;
  let fromAbove = false;
  for (const group of query) {
    let best: number | undefined;
    for (const { kind, value, negated } of group) {
      const place = kind === "is" ? (isIt(node, value as Is) ? NAME_START : undefined)
        : kind === "in" ? (above.includes(value) ? NAME_START : undefined)
          : placeOf(value, name, text, above);
      if ((place !== undefined) === negated) continue;
      if (kind === "text" && !negated && place !== ABOVE) own = true;
      best = Math.min(best ?? ABOVE, place ?? NAME_START);
    }
    if (best === undefined) return undefined;
    if (best === ABOVE) fromAbove = true;
    total += best;
  }
  return fromAbove && !own ? undefined : total;
}

function isIt(node: TaskNode, is: Is): boolean {
  return is === "starred" ? node.starred : (node.done !== undefined) === (is === "done");
}

function placeOf(term: string, name: string, text: string, above: string): number | undefined {
  let at = name.indexOf(term);
  if (at === 0) return NAME_START;
  if (at > 0) {
    for (; at > 0; at = name.indexOf(term, at + 1)) if (!ALPHANUMERIC.test(name[at - 1])) return WORD_START;
    return NAME;
  }
  if (text.includes(term)) return TEXT;
  return above.includes(term) ? ABOVE : undefined;
}
