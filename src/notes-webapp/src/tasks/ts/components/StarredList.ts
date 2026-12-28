import m from "mithril";
import { icon } from "../../../common/ts/components/Icons";
import { Tasks } from "../sync/Tasks";
import { TaskNode } from "../sync/TaskTree";
import { DragOrder } from "../utils/DragOrder";
import { openedFrom, taskPath } from "../utils/navigation/TaskRoute";
import { taskName } from "../utils/TaskText";

/** The starred tasks, or what stars one. */
export function starredList(tasks: Tasks): m.Children {
  const nodes = tasks.starred();
  return nodes.length === 0 ? m("p.starredhint", "Star a task with ☆ at the top of its page")
    : m(StarredTasks, { nodes, onMove: (node, index) => tasks.moveStarred(node.id, index) });
}

interface StarredTasksAttrs {
  nodes: TaskNode[];
  /** @param index its new place among {@code nodes}. */
  onMove: (node: TaskNode, index: number) => void;
}

/**
 * One link each: its name, its open and total subtasks, and the tasks above it. Put in order as
 * tasks are: by dragging them (see DragOrder), or with Alt+Up and Alt+Down.
 */
class StarredTasks implements m.ClassComponent<StarredTasksAttrs> {
  private attrs!: StarredTasksAttrs;
  private drag?: DragOrder;

  oncreate({ dom }: m.VnodeDOM<StarredTasksAttrs>) {
    // The sidebar, or the page.
    const scroller = dom.closest<HTMLElement>(".taskssidebar, .taskscontent")!;
    this.drag = new DragOrder(dom as HTMLElement, scroller, (from, to) => this.move(this.attrs.nodes[from], to));
  }

  onupdate() {
    this.drag?.redrawn();
  }

  onremove() {
    this.drag?.stop();
  }

  view({ attrs }: m.Vnode<StarredTasksAttrs>) {
    this.attrs = attrs;
    const from = m.route.get();
    return m("ul.starredlist", attrs.nodes.map((node, index) => m("li", {
      key: node.id,
      onkeydown: (e: KeyboardEvent) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        this.move(node, index + (e.key === "ArrowUp" ? -1 : 1));
      },
    }, [
      m("span.grip", { "aria-hidden": "true", title: "Drag to reorder, or Alt+↑ and Alt+↓" }, icon("grip-vertical")),
      starredItem(node, from),
    ])));
  }

  private move(node: TaskNode, index: number) {
    if (index < 0 || index >= this.attrs.nodes.length) return;
    const focused = document.activeElement;
    this.attrs.onMove(node, index);
    m.redraw.sync();
    // An element that moves loses the focus.
    if (focused instanceof HTMLElement && focused.isConnected && focused !== document.activeElement) focused.focus();
  }
}

function starredItem(node: TaskNode, from: string): m.Children {
  const total = node.children.length;
  const open = node.children.filter((child) => child.done === undefined).length;
  const path: string[] = [];
  for (let above = node.parent; above; above = above.parent) path.unshift(taskName(above));
  const current = from === taskPath(node.id) || from.startsWith(taskPath(node.id) + "/");
  return m(m.route.Link, {
    href: taskPath(node.id), options: openedFrom(from), class: "starreditem" + (current ? " current" : ""), draggable: false,
    "aria-current": current ? "page" : undefined,
  }, [
    m("span.starredline", [
      m("span.starredname", taskName(node)),
      total > 0 ? m("span.starredcount", { title: open + " to do of " + total }, open + "/" + total) : null,
    ]),
    path.length > 0 ? m("span.starredpath", path.join(" › ")) : null,
  ]);
}
