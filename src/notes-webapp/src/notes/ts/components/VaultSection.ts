import m from "mithril";
import { LOCK_AFTER, vault } from "../sync/Vault";
import { biometryName, NativeVaultKey } from "../utils/NativeVaultKey";
import { notify } from "../../../common/ts/components/Toasts";
import { VaultDialog, VaultDialogMode } from "./VaultDialog";

/** Settings › Protected notes: the vault, its password, locking. */
export class VaultSection implements m.ClassComponent {
  private error?: string;
  private dialog?: VaultDialogMode;

  oninit() {
    void NativeVaultKey.refresh();
    vault.load()
      .catch((err: Error) => (this.error = err.message))
      .finally(() => m.redraw());
  }

  view(): m.Children {
    const state = vault.state();
    const button = (label: string, mode: VaultDialogMode, cls = "") =>
      m("button" + cls, { type: "button", onclick: () => (this.dialog = mode) }, label);
    return [
      m("h2", "Password protected notes"),
      m("p.muted", "Their text is encrypted on your devices with your vault password, and the server only gets it encrypted. Their"
        + " title stays readable, to find them. Create one from the notes' menu."),
      this.error ? m("p.errormessage", this.error) : null,
      state === "unknown" ? (this.error ? null : m("p.muted", "Loading…"))
        : state === "none" ? m(".buttons", button("Create the vault", "open"))
        : [
          m("p", state === "unlocked"
            ? "Unlocked on this device. They lock after " + LOCK_AFTER / 60_000 + " minutes without activity, and when the page closes."
            : "Locked."),
          m(".buttons", [
            state === "unlocked"
              ? m("button", { type: "button", onclick: () => void vault.lock() }, "Lock now")
              : button("Unlock", "open"),
            button("Change the vault password", "change", ".secondary"),
            button("Forgot it?", "recover", ".secondary"),
          ]),
          this.biometrics(),
        ],
      this.dialog ? m(VaultDialog, {
        mode: this.dialog,
        onDone: () => (this.dialog = undefined),
        onClose: () => (this.dialog = undefined),
      }) : null,
    ];
  }

  /** In the apps, on a device with biometrics enrolled. */
  private biometrics(): m.Children {
    const kind = NativeVaultKey.biometry();
    if (!kind) return null;
    const on = vault.biometricsOn();
    return m("label.checkfield", [
      m("input", {
        type: "checkbox",
        checked: on,
        onchange: (e: Event) => {
          // The dialog turns it on, once the password is given: unchecked until then.
          (e.target as HTMLInputElement).checked = on;
          if (on) {
            vault.declineBiometrics();
            void vault.disableBiometrics().then(() => notify(biometryName(kind) + " is off on this device."));
          }
          else this.dialog = "biometrics";
        },
      }),
      m("span", [m("strong", "Unlock with " + biometryName(kind)), ": on this device, instead of typing the vault password."]),
    ]);
  }
}
