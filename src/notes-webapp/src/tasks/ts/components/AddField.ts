import m from "mithril";
import { icon } from "../../../common/ts/components/Icons";
import { notify } from "../../../common/ts/components/Toasts";

export interface AddFieldAttrs {
  /** What it adds, as its placeholder: "Add an item". */
  label: string;
  /** Said when there's nothing to add. */
  hint: string;
  focused?: boolean;
  onAdd: (text: string) => void;
  /** Several lines were pasted, which the field can't hold. @return whether it added them. */
  onPasteLines: (text: string) => boolean;
}

/** Adds what's typed, on Enter or its button, and stays focused for the next one. */
export class AddField implements m.ClassComponent<AddFieldAttrs> {
  private text = "";
  private added = false;

  oncreate({ attrs, dom }: m.VnodeDOM<AddFieldAttrs>) {
    if (attrs.focused) dom.querySelector("input")!.focus();
  }

  onupdate({ dom }: m.VnodeDOM<AddFieldAttrs>) {
    // The new one pushed it down, maybe off the screen.
    if (this.added) dom.scrollIntoView({ block: "nearest" });
    this.added = false;
  }

  view({ attrs }: m.Vnode<AddFieldAttrs>): m.Children {
    return m("form.addfield", {
      onsubmit: (e: SubmitEvent) => {
        e.preventDefault();
        const input = (e.currentTarget as HTMLFormElement).querySelector("input")!;
        input.focus();
        const text = this.text.trim();
        if (!text) {
          notify(attrs.hint);
          return;
        }
        // Now, not at the next redraw: what's typed until then would follow it.
        this.text = input.value = "";
        this.added = true;
        attrs.onAdd(text);
      },
    }, [
      m("button.icon", { type: "submit", title: attrs.label, "aria-label": attrs.label }, icon("plus")),
      m("input", {
        type: "text", placeholder: attrs.label, "aria-label": attrs.label, enterkeyhint: "enter", autocomplete: "off",
        value: this.text, oninput: (e: InputEvent) => (this.text = (e.target as HTMLInputElement).value),
        onpaste: (e: ClipboardEvent) => {
          const pasted = e.clipboardData?.getData("text/plain") ?? "";
          if (!/[\r\n]/.test(pasted.trim()) || !attrs.onPasteLines(pasted)) return;
          e.preventDefault();
          this.added = true;
        },
      }),
    ]);
  }
}
