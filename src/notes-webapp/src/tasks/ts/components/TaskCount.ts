import m from "mithril";
import { CountStyle } from "../sync/TaskTree";

/** The styles a list's badges are shown in, as the settings name them. */
export const COUNT_LABELS: { [style in CountStyle]: string } = {
  open: "What's left: 3",
  openTotal: "Left of all: 3/5",
  doneTotal: "Done of all: 2/5",
  percent: "Percentage done: 40%",
  ring: "Progress ring",
};

/**
 * {@code left} and {@code done} in {@code style}, each written with {@code format}; none when there's
 * nothing. 100% only once nothing is left.
 */
export function counted(style: CountStyle, left: number, done: number, format: (n: number) => string): m.Children | null {
  const total = left + done;
  if (style === "open") return left > 0 ? format(left) : null;
  if (total === 0) return null;
  if (style === "openTotal") return format(left) + "/" + format(total);
  if (style === "doneTotal") return format(done) + "/" + format(total);
  if (style === "percent") return Math.floor((done * 100) / total) + "%";
  return ring(done / total);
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
