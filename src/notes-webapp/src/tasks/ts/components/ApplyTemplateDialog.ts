import m from "mithril";
import { iconButton } from "../../../common/ts/components/Icons";
import { notify } from "../../../common/ts/components/Toasts";
import { Tasks } from "../sync/Tasks";
import { TaskNode } from "../sync/TaskTree";
import { count, taskName } from "../utils/TaskText";

export interface ApplyTemplateDialogAttrs {
  tasks: Tasks;
  /** {@link ROOT} for the home page's. */
  motherId: string;
  onClose: () => void;
}

/** Names shown at most, of the lists that keep their tasks: then how many more. */
const NAMED = 5;

/** What applying a template would do, before it's done: as the tasks are now. */
export class ApplyTemplateDialog implements m.ClassComponent<ApplyTemplateDialogAttrs> {
  private onClose?: () => void;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.onClose) return;
    e.stopPropagation();
    e.preventDefault();
    this.onClose();
    m.redraw();
  };

  oncreate({ dom }: m.VnodeDOM<ApplyTemplateDialogAttrs>) {
    document.addEventListener("keydown", this.onKeyDown, true);
    dom.querySelector<HTMLElement>(".dialogactions button")?.focus();
  }

  onremove() {
    document.removeEventListener("keydown", this.onKeyDown, true);
  }

  view({ attrs: { tasks, motherId, onClose } }: m.Vnode<ApplyTemplateDialogAttrs>): m.Children {
    this.onClose = onClose;
    const preview = tasks.templatePreview(motherId);
    const change = preview?.change.length ?? 0;
    const same = preview?.same.length ?? 0;
    const apply = () => {
      const restore = tasks.applyTemplate(motherId);
      onClose();
      notify("Applied the template to " + count(change, "task") + ".", restore);
    };
    return m(".modal", { onclick: (e: MouseEvent) => { if (e.target === e.currentTarget) onClose(); } },
      m(".dialog.applytemplatedialog", { role: "dialog", "aria-modal": "true", "aria-labelledby": "applytitle" }, [
        m(".dialoghead", [
          m("h2#applytitle", change === 0 ? "Nothing to apply" : "Apply this template to " + count(change + same, "task") + "?"),
          iconButton("x", "Close", onClose, "dialogclose"),
        ]),
        m("p", change + same === 0 ? "No task takes this template yet."
          : change === 0 ? (same === 1 ? "The only task it applies to has" : "All " + same + " tasks it applies to have") + " these settings already."
          : change + " will change" + (same > 0 ? ", and " + same + " " + (same === 1 ? "has" : "have") + " these settings already." : ".")
            + " Their own settings will be lost."),
        preview && preview.kept > 0 ? m("p", [
          count(preview.kept, "task") + (preview.kept === 1 ? " keeps its" : " keep their") + " own settings, under a list with its own template: ",
          blockers(preview.blockers), ".",
        ]) : null,
        m(".dialogactions", change === 0 ? m("button", { type: "button", onclick: onClose }, "Close") : [
          m("button", { type: "button", onclick: apply }, "Apply"),
          m("button.secondary", { type: "button", onclick: onClose }, "Cancel"),
        ]),
      ]));
  }
}

/** Their names, each with the tasks above it, as Starred has them. */
function blockers(nodes: TaskNode[]): m.Children {
  const named = nodes.slice(0, NAMED).map((node, i) => [i > 0 ? ", " : null, m("strong", pathOf(node))]);
  return nodes.length > NAMED ? [named, " and " + (nodes.length - NAMED) + " more"] : named;
}

function pathOf(node: TaskNode): string {
  const path: string[] = [];
  for (let at: TaskNode | undefined = node; at; at = at.parent) path.unshift(taskName(at));
  return path.join(" › ");
}
