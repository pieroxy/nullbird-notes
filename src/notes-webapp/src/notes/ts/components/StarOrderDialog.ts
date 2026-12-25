import m from "mithril";
import { StarredNote } from "../utils/StarOrder";
import { icon, iconButton } from "../../../common/ts/components/Icons";

export interface StarOrderDialogAttrs {
  notes: StarredNote[];
  /** Moves the note {@code by} places (-1: up), from where it is now: clicks can come faster than redraws. */
  onMove: (id: string, by: number) => void;
  onBreak: (id: string, on: boolean) => void;
  onClose: () => void;
}

/**
 * The starred notes, to put in order with ▲ and ▼, and to separate with lines. Buttons rather than
 * dragging: they work the same with a finger, and from the keyboard. A dialog over the notes; the
 * whole screen on a phone.
 */
export class StarOrderDialog implements m.ClassComponent<StarOrderDialogAttrs> {
  private onClose?: () => void;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.onClose) return;
    e.stopPropagation();
    e.preventDefault();
    this.onClose();
    m.redraw();
  };

  oncreate() {
    document.addEventListener("keydown", this.onKeyDown, true);
  }

  onremove() {
    document.removeEventListener("keydown", this.onKeyDown, true);
  }

  view({ attrs }: m.Vnode<StarOrderDialogAttrs>): m.Children {
    this.onClose = attrs.onClose;
    const { notes } = attrs;
    return m(".modal", { onclick: (e: MouseEvent) => { if (e.target === e.currentTarget) attrs.onClose(); } },
      m(".dialog.starorder", { role: "dialog", "aria-modal": "true", "aria-labelledby": "starordertitle" }, [
        m(".dialoghead", [
          m("h2#starordertitle", "Starred notes"),
          iconButton("x", "Close", () => attrs.onClose(), "dialogclose"),
        ]),
        notes.length === 0 ? m("p.muted", "No starred notes yet.") : m("ol.starorderlist", notes.map((note, index) =>
          m("li", { key: note.id, class: note.breakAbove && index > 0 ? "breakabove" : "" }, [
            m("span.startitle", { title: note.title }, note.title),
            index > 0 ? m("label.breaktoggle", [
              m("input", { type: "checkbox", checked: note.breakAbove, onchange: (e: Event) => attrs.onBreak(note.id, (e.target as HTMLInputElement).checked) }),
              "Line above",
            ]) : null,
            m("button.icon.moveup", {
              type: "button", title: "Move up", "aria-label": "Move " + note.title + " up", disabled: index === 0,
              onclick: () => attrs.onMove(note.id, -1),
            }, icon("chevron-up")),
            m("button.icon.movedown", {
              type: "button", title: "Move down", "aria-label": "Move " + note.title + " down", disabled: index === notes.length - 1,
              onclick: () => attrs.onMove(note.id, 1),
            }, icon("chevron-down")),
          ]))),
      ]));
  }
}
