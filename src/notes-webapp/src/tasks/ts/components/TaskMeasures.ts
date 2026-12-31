import m from "mithril";
import { icon, IconName } from "../../../common/ts/components/Icons";
import { counts, isList, Measure, measures, sums, TaskNode } from "../sync/TaskTree";
import { formatDuration, formatEffort } from "../utils/Measures";
import { count } from "../utils/TaskText";
import { counted } from "./TaskCount";

const ICONS: { [badge in Measure | "tasks"]: IconName } = { tasks: "layout-list", duration: "hourglass", effort: "dumbbell" };

/**
 * Its badges: a list's tasks, duration and effort, in the style it says, where it has them; a task's
 * own duration and effort, where the list it's in has them.
 */
export function taskMeasures(node: TaskNode, cls: string): m.Children {
  const badges = [tasksBadge(node), measureBadge(node, "duration"), measureBadge(node, "effort")].filter((each) => each !== null);
  return badges.length > 0 ? m("span." + cls, badges) : null;
}

function tasksBadge(node: TaskNode): m.Children | null {
  if (!isList(node) || node.hideCount) return null;
  const { open, done, total } = counts(node, node.countDeep);
  const shown = counted(node.count, open, done, String);
  return shown === null ? null : badge("tasks", shown, open + " to do of " + total);
}

/** "+" when some open tasks have none. */
function measureBadge(node: TaskNode, measure: Measure): m.Children | null {
  const format = measure === "duration" ? formatDuration : formatEffort;
  const name = measure === "duration" ? "Duration" : "Effort";
  if (!isList(node)) {
    const value = node[measure];
    return measures(node.parent, measure) && value !== undefined ? badge(measure, format(value), name + ": " + format(value)) : null;
  }
  if (!measures(node, measure)) return null;
  const { left, done, missing } = sums(node, measure);
  const shown = counted(node.count, left, done, format);
  if (shown === null && missing === 0) return null;
  const title = name + " left: " + (left > 0 ? format(left) : "none") + " of " + format(left + done) + (missing > 0 ? ", and " + count(missing, "task") + " not estimated" : "");
  return badge(measure, [shown, missing > 0 ? "+" : null], title);
}

function badge(kind: Measure | "tasks", shown: m.Children, title: string): m.Children {
  return m("span.measure." + kind, { title, "aria-label": title }, [icon(ICONS[kind]), shown]);
}
