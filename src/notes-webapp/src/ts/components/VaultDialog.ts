import m from "mithril";
import { vault } from "../sync/Vault";
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from "../utils/PasswordRules";
import { iconButton } from "./Icons";
import { PasswordInput } from "./PasswordInput";
import { notify } from "./Toasts";

/**
 * open: unlocks the vault, or creates it if the user has none. change: a new vault password.
 * recover: a new vault password from the recovery key.
 */
export type VaultDialogMode = "open" | "change" | "recover";

export interface VaultDialogAttrs {
  mode: VaultDialogMode;
  /** The vault is unlocked: what was asked can go on. */
  onDone: () => void;
  onClose: () => void;
}

type Step = "loading" | "create" | "recoveryKey" | "unlock" | "change" | "recover";

/** The vault's passwords, as a dialog over the page. */
export class VaultDialog implements m.ClassComponent<VaultDialogAttrs> {
  private step: Step = "loading";
  private password = "";
  private next = "";
  private again = "";
  private recoveryKey = "";
  private busy = false;
  private error?: string;
  private onClose?: () => void;
  /** The step whose first field got the focus: each step's, once. */
  private focused?: Step;
  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Escape" || !this.onClose || this.step === "recoveryKey") return;
    e.stopPropagation();
    e.preventDefault();
    this.onClose();
    m.redraw();
  };

  oninit({ attrs }: m.Vnode<VaultDialogAttrs>) {
    vault.load()
      .then((state) => {
        if (attrs.mode === "open") {
          if (state === "unlocked") return attrs.onDone();
          this.step = state === "none" ? "create" : "unlock";
        } else if (state === "none") {
          notify("You have no vault yet.");
          attrs.onClose();
        } else {
          this.step = attrs.mode;
        }
      })
      .catch((err: Error) => {
        notify(err.message);
        attrs.onClose();
      })
      .finally(() => m.redraw());
  }

  oncreate() {
    document.addEventListener("keydown", this.onKeyDown, true);
  }

  onremove() {
    document.removeEventListener("keydown", this.onKeyDown, true);
  }

  view({ attrs }: m.Vnode<VaultDialogAttrs>): m.Children {
    this.onClose = attrs.onClose;
    const titles: { [step in Step]: string } = {
      loading: "Protected notes",
      create: "Create your vault",
      recoveryKey: "Your recovery key",
      unlock: "Unlock your protected notes",
      change: "Change the vault password",
      recover: "Forgot the vault password?",
    };
    return m(".modal", { onclick: (e: MouseEvent) => { if (e.target === e.currentTarget && this.step !== "recoveryKey") attrs.onClose(); } },
      m(".dialog.vaultdialog", {
        role: "dialog", "aria-modal": "true", "aria-labelledby": "vaulttitle",
        oncreate: ({ dom }: m.VnodeDOM) => this.focusFirstField(dom),
        onupdate: ({ dom }: m.VnodeDOM) => this.focusFirstField(dom),
      }, [
        m(".dialoghead", [
          m("h2#vaulttitle", titles[this.step]),
          this.step === "recoveryKey" ? null : iconButton("x", "Close", () => attrs.onClose(), "dialogclose"),
        ]),
        this.body(attrs),
      ]));
  }

  private body(attrs: VaultDialogAttrs): m.Children {
    switch (this.step) {
      case "loading":
        return m("p.muted", "Loading…");
      case "create":
        return this.form(attrs, "Create the vault", [
          m("p", "Password protected notes are encrypted on this device with your vault password: the server only gets them"
            + " encrypted. Their title stays readable."),
          m("p.muted", "Choose a password other than your login one. If you lose both it and the recovery key shown next, those notes"
            + " are lost for good."),
          this.field("Vault password", this.next, "new-password", (v) => (this.next = v), "At least " + MIN_PASSWORD_LENGTH + " characters."),
          this.field("Vault password, again", this.again, "new-password", (v) => (this.again = v)),
        ], async () => {
          const problem = newPasswordProblem(this.next, this.again);
          if (problem) return notify(problem);
          this.recoveryKey = await vault.create(this.next);
          this.step = "recoveryKey";
        });
      case "recoveryKey":
        return [
          m("p", "Write it down somewhere safe, away from this device: if you forget the vault password, it's the only way back to"
            + " your protected notes. It won't be shown again."),
          m("p.recoverykey", this.recoveryKey),
          m(".buttons", [
            m("button.secondary", {
              type: "button",
              onclick: () => navigator.clipboard.writeText(this.recoveryKey)
                .then(() => notify("Copied."), (err: Error) => notify("It couldn't be copied: " + err.message)),
            }, "Copy"),
            m("button", { type: "button", onclick: () => attrs.onDone() }, "I've written it down"),
          ]),
        ];
      case "unlock":
        return this.form(attrs, "Unlock", [
          this.field("Vault password", this.password, "current-password", (v) => (this.password = v)),
          m("button.link.forgot", { type: "button", onclick: () => this.goTo("recover") }, "Forgot it?"),
        ], async () => {
          if (!this.password) return notify("Enter your vault password.");
          await vault.unlock(this.password);
          attrs.onDone();
        });
      case "change":
        return this.form(attrs, "Change the password", [
          m("p.muted", "Your protected notes stay as they are: only the password that unlocks them changes, on every device."),
          this.field("Current vault password", this.password, "current-password", (v) => (this.password = v)),
          this.field("New vault password", this.next, "new-password", (v) => (this.next = v), "At least " + MIN_PASSWORD_LENGTH + " characters."),
          this.field("New vault password, again", this.again, "new-password", (v) => (this.again = v)),
        ], async () => {
          if (!this.password) return notify("Enter your current vault password.");
          const problem = newPasswordProblem(this.next, this.again);
          if (problem) return notify(problem);
          await vault.changePassword(this.password, this.next);
          notify("Vault password changed.");
          attrs.onDone();
        });
      case "recover":
        return this.form(attrs, "Set the new password", [
          m("p.muted", "With the recovery key you wrote down when creating the vault, choose a new vault password."),
          m("label.field", [
            m("span.fieldlabel", "Recovery key"),
            m("input", {
              type: "text", autocomplete: "off", spellcheck: false, autocapitalize: "characters", value: this.recoveryKey, disabled: this.busy,
              oninput: (e: Event) => (this.recoveryKey = (e.target as HTMLInputElement).value),
            }),
          ]),
          this.field("New vault password", this.next, "new-password", (v) => (this.next = v), "At least " + MIN_PASSWORD_LENGTH + " characters."),
          this.field("New vault password, again", this.again, "new-password", (v) => (this.again = v)),
        ], async () => {
          if (!this.recoveryKey.trim()) return notify("Enter your recovery key.");
          const problem = newPasswordProblem(this.next, this.again);
          if (problem) return notify(problem);
          await vault.recover(this.recoveryKey, this.next);
          notify("Vault password changed.");
          attrs.onDone();
        });
    }
  }

  private focusFirstField(dom: Element) {
    if (this.focused === this.step) return;
    const input = dom.querySelector("input");
    if (!input) return;
    this.focused = this.step;
    input.focus();
  }

  private goTo(step: Step) {
    this.step = step;
    this.password = this.next = this.again = this.recoveryKey = "";
    this.error = undefined;
  }

  /** {@code submit} throwing shows its message under the form. */
  private form(attrs: VaultDialogAttrs, action: string, fields: m.Children, submit: () => Promise<void>): m.Children {
    return m("form.stackedform", {
      onsubmit: (e: Event) => {
        e.preventDefault();
        if (this.busy) return;
        this.busy = true;
        this.error = undefined;
        submit()
          .catch((err: Error) => (this.error = err.message))
          .finally(() => {
            this.busy = false;
            m.redraw();
          });
      },
    }, [
      fields,
      m(".buttons", [
        m("button.secondary", { type: "button", onclick: () => attrs.onClose() }, "Cancel"),
        m("button", { type: "submit", disabled: this.busy }, this.busy ? "Working…" : action),
      ]),
      this.error ? m("p.errormessage", { role: "alert" }, this.error) : null,
    ]);
  }

  private field(label: string, value: string, autocomplete: string, set: (value: string) => void, hint?: string): m.Children {
    return m("label.field", [
      m("span.fieldlabel", label),
      m(PasswordInput, {
        autocomplete, value, disabled: this.busy,
        oninput: (e: Event) => set((e.target as HTMLInputElement).value),
      }),
      hint ? m("span.fieldhint", hint) : null,
    ]);
  }
}
