import m from "mithril";
import { icon } from "./Icons";

/** A password field with an eye showing what's typed. Its attrs are the input's, its type aside. */
export class PasswordInput implements m.ClassComponent<Record<string, unknown>> {
  private shown = false;

  view({ attrs }: m.Vnode<Record<string, unknown>>): m.Children {
    const label = this.shown ? "Hide the password" : "Show the password";
    return m("span.passwordinput", [
      m("input", { ...attrs, type: this.shown ? "text" : "password", autocorrect: "off", autocapitalize: "none", spellcheck: false }),
      m("button.icon.reveal", {
        type: "button", title: label, "aria-label": label, "aria-pressed": this.shown ? "true" : "false",
        // The focus stays in the field.
        onmousedown: (e: MouseEvent) => e.preventDefault(),
        onclick: () => (this.shown = !this.shown),
      }, icon(this.shown ? "eye-off" : "eye")),
    ]);
  }
}
