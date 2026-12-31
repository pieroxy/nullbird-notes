import m from "mithril";
import { icon } from "../../../common/ts/components/Icons";
import { isList, left, Measure, measures, TaskNode } from "../sync/TaskTree";
import { formatDuration, formatEffort } from "../utils/Measures";
import { count } from "../utils/TaskText";

/**
 * Its duration and effort, where the list it's in has them: a task's own; a list's, what's left
 * under it, "+" when some open tasks have none.
 */
export function taskMeasures(node: TaskNode, cls: string): m.Children {
  const badges = (["duration", "effort"] as Measure[]).map((measure) => badge(node, measure)).filter((each) => each !== null);
  return badges.length > 0 ? m("span." + cls, badges) : null;
}

function badge(node: TaskNode, measure: Measure): m.Children | null {
  const format = measure === "duration" ? formatDuration : formatEffort;
  const name = measure === "duration" ? "Duration" : "Effort";
  let text: string;
  let title: string;
  if (isList(node)) {
    if (!measures(node, measure)) return null;
    const { sum, missing } = left(node, measure);
    if (sum === 0 && missing === 0) return null;
    text = (sum > 0 ? format(sum) : "") + (missing > 0 ? "+" : "");
    title = name + " left: " + (sum > 0 ? format(sum) : "none known") + (missing > 0 ? ", and " + count(missing, "task") + " not estimated" : "");
  } else {
    const value = node[measure];
    if (!measures(node.parent, measure) || value === undefined) return null;
    text = format(value);
    title = name + ": " + text;
  }
  return m("span.measure." + measure, { title, "aria-label": title }, [icon(measure === "duration" ? "hourglass" : "dumbbell"), text]);
}
