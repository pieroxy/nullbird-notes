import m from "mithril";
import { notify } from "../../../common/ts/components/Toasts";

export interface DraftInputAttrs {
  id: string;
  /** What's stored, as shown. */
  value: string;
  placeholder: string;
  inputmode: string;
  /** Saves what was typed, trimmed. @return why it can't be, if it can't: the stored value shows again. */
  onCommit: (typed: string) => string | undefined;
}

/**
 * A field saved once left, or on Enter. What's typed until then is kept here: a redraw would put the
 * stored value back otherwise, sync's for one.
 */
export class DraftInput implements m.ClassComponent<DraftInputAttrs> {
  private draft?: string;

  view({ attrs }: m.Vnode<DraftInputAttrs>): m.Children {
    return m("input", {
      id: attrs.id, type: "text", inputmode: attrs.inputmode, placeholder: attrs.placeholder, autocomplete: "off", size: 8,
      value: this.draft ?? attrs.value,
      oninput: (e: InputEvent) => (this.draft = (e.target as HTMLInputElement).value),
      onchange: (e: Event) => {
        const error = attrs.onCommit((e.target as HTMLInputElement).value.trim());
        if (error) notify(error);
        this.draft = undefined;
      },
      // A change from elsewhere shows, once left.
      onblur: () => (this.draft = undefined),
    });
  }
}
