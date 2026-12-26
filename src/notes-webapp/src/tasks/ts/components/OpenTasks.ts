import m from "mithril";
import { TaskNode } from "../sync/TaskTree";
import { DragOrder } from "../utils/DragOrder";
import { TaskRow } from "./TaskRow";

export interface OpenTasksAttrs {
  nodes: TaskNode[];
  /** The path of the page they're on. */
  from: string;
  onToggle: (node: TaskNode) => void;
  /** @param index its new place among {@code nodes}. */
  onMove: (node: TaskNode, index: number) => void;
}

/** The tasks to do, which the user puts in order: by dragging them (see DragOrder), or with Alt+Up and Alt+Down. */
export class OpenTasks implements m.ClassComponent<OpenTasksAttrs> {
  private attrs!: OpenTasksAttrs;
  private drag?: DragOrder;

  oncreate({ dom }: m.VnodeDOM<OpenTasksAttrs>) {
    this.drag = new DragOrder(dom as HTMLElement, dom.closest<HTMLElement>(".taskscontent")!, (from, to) => this.move(this.attrs.nodes[from], to));
  }

  onupdate() {
    this.drag?.redrawn();
  }

  onremove() {
    this.drag?.stop();
  }

  view({ attrs }: m.Vnode<OpenTasksAttrs>) {
    this.attrs = attrs;
    const { nodes, from, onToggle } = attrs;
    return m("ul.tasks", nodes.map((node, index) => m(TaskRow, {
      key: node.id, node, from, onToggle, onMoveBy: (by) => this.move(node, index + by),
    })));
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
