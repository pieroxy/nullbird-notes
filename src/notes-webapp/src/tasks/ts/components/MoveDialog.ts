import m from "mithril";
import { iconButton } from "../../../common/ts/components/Icons";
import { notify } from "../../../common/ts/components/Toasts";
import { fold } from "../../../common/ts/utils/Search";
import { MoveTarget } from "../utils/MoveTargets";

export interface MoveDialogAttrs {
  name: string;
  targets: MoveTarget[];
  onMove: (target: MoveTarget) => void;
  onClose: () => void;
}

/** Where to move a task: under another one, found by typing, or to the top level. */
export class MoveDialog implements m.ClassComponent<MoveDialogAttrs> {
  private query = "";
  private onClose?: () => void;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.onClose) return;
    e.stopPropagation();
    e.preventDefault();
    this.onClose();
    m.redraw();
  };

  oncreate({ dom }: m.VnodeDOM<MoveDialogAttrs>) {
    document.addEventListener("keydown", this.onKeyDown, true);
    dom.querySelector("input")!.focus();
  }

  onremove() {
    document.removeEventListener("keydown", this.onKeyDown, true);
  }

  /** Those with every word typed in their name or those above them. */
  private matching(targets: MoveTarget[]): MoveTarget[] {
    const words = fold(this.query).split(/\s+/).filter(Boolean);
    return targets.filter((target) => {
      const path = fold(target.path.concat(target.name).join(" "));
      return words.every((word) => path.includes(word));
    });
  }

  view({ attrs }: m.Vnode<MoveDialogAttrs>): m.Children {
    this.onClose = attrs.onClose;
    const shown = this.matching(attrs.targets);
    return m(".modal", { onclick: (e: MouseEvent) => { if (e.target === e.currentTarget) attrs.onClose(); } },
      m(".dialog.movedialog", { role: "dialog", "aria-modal": "true", "aria-labelledby": "movetitle" }, [
        m(".dialoghead", [
          m("h2#movetitle", "Move “" + attrs.name + "” to"),
          iconButton("x", "Close", () => attrs.onClose(), "dialogclose"),
        ]),
        m("form", {
          onsubmit: (e: SubmitEvent) => {
            e.preventDefault();
            // As typed now: Enter may come before what was typed is drawn.
            const matching = this.matching(attrs.targets);
            if (matching.length === 1) attrs.onMove(matching[0]);
            else notify(matching.length === 0 ? "No task matches." : "Pick a task in the list.");
          },
        }, m("input", {
          type: "search", placeholder: "Find a task…", "aria-label": "Find a task", autocomplete: "off",
          value: this.query, oninput: (e: InputEvent) => (this.query = (e.target as HTMLInputElement).value),
        })),
        shown.length === 0 ? m("p.muted", attrs.targets.length === 0 ? "There is no other task to move it under." : "No task matches.")
          : m("ul.movetargets", shown.map((target) => m("li", { key: target.id ?? "" }, m("button", {
            type: "button", onclick: () => attrs.onMove(target),
          }, [
            target.path.length > 0 ? m("span.path", target.path.join(" › ") + " › ") : null,
            target.name,
          ])))),
      ]));
  }
}
