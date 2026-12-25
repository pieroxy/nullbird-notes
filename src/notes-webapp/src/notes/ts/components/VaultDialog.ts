import m from "mithril";
import { vault } from "../sync/Vault";
import { biometryName, NativeVaultKey } from "../utils/NativeVaultKey";
import { MIN_PASSWORD_LENGTH, newPasswordProblem } from "../../../common/ts/utils/PasswordRules";
import { iconButton } from "../../../common/ts/components/Icons";
import { PasswordInput } from "../../../common/ts/components/PasswordInput";
import { notify } from "../../../common/ts/components/Toasts";

/**
 * open: unlocks the vault (with the biometrics first, when on), or creates it if the user has none.
 * change: a new vault password. recover: a new vault password from the recovery key. biometrics:
 * the app keeps the data key behind the biometrics, from the password.
 */
export type VaultDialogMode = "open" | "change" | "recover" | "biometrics";

export interface VaultDialogAttrs {
  mode: VaultDialogMode;
  /** The vault is unlocked: what was asked can go on. */
  onDone: () => void;
  onClose: () => void;
}

/** offer: after a password unlock, the biometrics, once per device. */
type Step = "loading" | "create" | "recoveryKey" | "unlock" | "change" | "recover" | "biometrics" | "offer";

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
    void NativeVaultKey.refresh();
    vault.load()
      .then((state) => {
        if (attrs.mode === "open") {
          if (state === "unlocked") return attrs.onDone();
          this.step = state === "none" ? "create" : "unlock";
          if (this.step === "unlock" && vault.biometricsOn()) this.withBiometrics(attrs);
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
    // Unlocked already: what was asked goes on.
    const close = this.step === "offer" ? attrs.onDone : attrs.onClose;
    this.onClose = close;
    const titles: { [step in Step]: string } = {
      loading: "Protected notes",
      create: "Create your vault",
      recoveryKey: "Your recovery key",
      unlock: "Unlock your protected notes",
      change: "Change the vault password",
      recover: "Forgot the vault password?",
      biometrics: "Unlock with " + biometryName(NativeVaultKey.biometry() ?? "biometrics"),
      offer: "Unlocked",
    };
    return m(".modal", { onclick: (e: MouseEvent) => { if (e.target === e.currentTarget && this.step !== "recoveryKey") close(); } },
      m(".dialog.vaultdialog", {
        role: "dialog", "aria-modal": "true", "aria-labelledby": "vaulttitle",
        oncreate: ({ dom }: m.VnodeDOM) => this.focusFirstField(dom),
        onupdate: ({ dom }: m.VnodeDOM) => this.focusFirstField(dom),
      }, [
        m(".dialoghead", [
          m("h2#vaulttitle", titles[this.step]),
          this.step === "recoveryKey" ? null : iconButton("x", "Close", () => close(), "dialogclose"),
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
          vault.biometricsOn() ? m("button.secondary", { type: "button", disabled: this.busy, onclick: () => this.withBiometrics(attrs) },
            "Use " + biometryName(NativeVaultKey.biometry() ?? "biometrics")) : null,
        ], async () => {
          if (!this.password) return notify("Enter your vault password.");
          await vault.unlock(this.password);
          if (NativeVaultKey.biometry() && !vault.biometricsOn() && !vault.biometricsDeclined()) this.step = "offer";
          else attrs.onDone();
        });
      case "offer": {
        const name = biometryName(NativeVaultKey.biometry() ?? "biometrics");
        return [
          m("p", "Unlock with " + name + " next time, on this device? The password still works."),
          m(".buttons", [
            m("button.secondary", {
              type: "button", disabled: this.busy,
              onclick: () => {
                vault.declineBiometrics();
                attrs.onDone();
              },
            }, "Not now"),
            m("button", { type: "button", disabled: this.busy, onclick: () => this.turnOn(attrs) }, this.busy ? "Working…" : "Turn on"),
          ]),
          m("p.muted", "You can change it in Settings › Protected notes."),
        ];
      }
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
      case "biometrics":
        return this.form(attrs, "Turn on", [
          m("p.muted", "On this device, your vault password once more, then " + biometryName(NativeVaultKey.biometry() ?? "biometrics")
            + " unlocks your protected notes. The password still works."),
          this.field("Vault password", this.password, "current-password", (v) => (this.password = v)),
        ], async () => {
          if (!this.password) return notify("Enter your vault password.");
          await vault.enableBiometrics(this.password);
          attrs.onDone();
        });
    }
  }

  /** From the offer: unlocked either way, what was asked goes on. */
  private turnOn(attrs: VaultDialogAttrs) {
    if (this.busy) return;
    this.busy = true;
    vault.enableBiometrics(this.password)
      .then(() => notify(biometryName(NativeVaultKey.biometry() ?? "biometrics") + " is on."))
      .catch((err: Error) => notify(err.message))
      .finally(() => {
        this.busy = false;
        attrs.onDone();
        m.redraw();
      });
  }

  /** The app's prompt: the password stays there if it's cancelled or fails. */
  private withBiometrics(attrs: VaultDialogAttrs) {
    if (this.busy) return;
    this.busy = true;
    this.error = undefined;
    const name = biometryName(NativeVaultKey.biometry() ?? "biometrics");
    vault.unlockWithBiometrics()
      .then((result) => {
        if (result === "unlocked") attrs.onDone();
        else if (result === "gone") notify(name + " no longer unlocks your protected notes on this device: use the password, then turn it"
          + " on again in Settings.");
      })
      .catch((err: Error) => (this.error = err.message))
      .finally(() => {
        this.busy = false;
        m.redraw();
      });
  }

  private focusFirstField(dom: Element) {
    if (this.focused === this.step) return;
    const input = dom.querySelector("input");
    // Disabled, it can't take the focus: once enabled, then.
    if (!input || input.disabled) return;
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
