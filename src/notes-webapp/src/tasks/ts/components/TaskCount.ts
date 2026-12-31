import m from "mithril";
import { counts, CountStyle, isList, TaskNode } from "../sync/TaskTree";

export const COUNT_LABELS: { [style in CountStyle]: string } = {
  open: "Open tasks: 3",
  openTotal: "Open tasks of all: 3/5",
  doneTotal: "Done tasks of all: 2/5",
  percent: "Percentage done: 40%",
  ring: "Progress ring",
  none: "Nothing",
};

/** What a list's line shows of the tasks under it, as it says; none for a task that's not a list. */
export function taskCount(node: TaskNode, cls: string): m.Children {
  if (!isList(node) || node.count === "none") return null;
  const { open, done, total } = counts(node, node.countDeep);
  const label = open + " to do of " + total;
  const shown = node.count === "open" ? (open > 0 ? String(open) : null)
    : total === 0 ? null
    : node.count === "openTotal" ? open + "/" + total
    : node.count === "doneTotal" ? done + "/" + total
    // 100% only once all are done.
    : node.count === "percent" ? Math.floor((done * 100) / total) + "%"
    : ring(done / total);
  return shown === null ? null : m("span." + cls, { title: label, "aria-label": label }, shown);
}

const RADIUS = 6;
const LENGTH = 2 * Math.PI * RADIUS;

/** A circle filled as much as {@code done}, from its top, clockwise. */
function ring(done: number): m.Children {
  return m("svg.progressring", { viewBox: "0 0 16 16", "aria-hidden": "true" }, [
    m("circle", { cx: 8, cy: 8, r: RADIUS, fill: "none", stroke: "currentColor", "stroke-width": 2, opacity: 0.3 }),
    done > 0 ? m("circle", {
      cx: 8, cy: 8, r: RADIUS, fill: "none", stroke: "currentColor", "stroke-width": 2,
      "stroke-dasharray": done * LENGTH + " " + LENGTH, transform: "rotate(-90 8 8)",
    }) : null,
  ]);
}
