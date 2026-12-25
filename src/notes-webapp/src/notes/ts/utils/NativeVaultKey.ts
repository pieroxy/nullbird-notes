import m from "mithril";
import { fromBase64, toBase64 } from "./VaultCrypto";
import { Platform } from "../../../common/ts/utils/Platform";

/** What the device unlocks with: Android doesn't say which. */
export type Biometry = "faceid" | "touchid" | "opticid" | "biometrics";

/** What the app answers to vaultKeyLoad: the key, or why not. */
export type LoadedKey = { key: Uint8Array<ArrayBuffer> } | { error: "cancelled" | "gone" };

const KEY_BYTES = 32;

/** Null: none (a browser, an app that predates this, or nothing enrolled); undefined: not asked yet. */
let biometry: Biometry | null | undefined;
let asking: Promise<void> | undefined;

/** The app's answer to biometrics, checked. */
export function parseBiometry(answer: unknown): Biometry | null {
  return answer === "faceid" || answer === "touchid" || answer === "opticid" || answer === "biometrics" ? answer : null;
}

/** The app's answer to vaultKeyLoad, checked: anything else is a refusal. */
export function parseLoadedKey(answer: unknown): LoadedKey {
  if (answer && typeof answer === "object") {
    const { key, error } = answer as Record<string, unknown>;
    if (error === "cancelled" || error === "gone") return { error };
    if (typeof key === "string") {
      const bytes = fromBase64(key);
      if (bytes.length === KEY_BYTES) return { key: bytes };
    }
  }
  throw new Error("The app answered something else than a key.");
}

/** As the user reads it: "Face ID", "Touch ID"… */
export function biometryName(kind: Biometry): string {
  return kind === "faceid" ? "Face ID" : kind === "touchid" ? "Touch ID" : kind === "opticid" ? "Optic ID" : "biometrics";
}

/**
 * The vault's data key, kept by the native app behind the device's biometrics (see BridgeCall in the
 * apps): per server, which the app knows, and per account. The page gets it back only once the user
 * has passed the app's prompt.
 */
export const NativeVaultKey = {
  /** As the app last said: undefined while it's asked (the first call asks it). */
  biometry(): Biometry | null | undefined {
    if (biometry === undefined) void NativeVaultKey.refresh();
    return biometry;
  },

  /** Asked again: the user may have enrolled a face or finger since. */
  refresh(): Promise<void> {
    asking ??= Platform.nativeCall("biometrics")
      .then((answer) => (biometry = parseBiometry(answer)))
      .catch(() => (biometry = null))
      .then(() => undefined)
      .finally(() => {
        asking = undefined;
        m.redraw();
      });
    return asking;
  },

  /** The app may ask for the biometrics first. @throws if it didn't store it. */
  async save(account: string, key: Uint8Array): Promise<void> {
    if ((await Platform.nativeCall("vaultKeySave", { account, key: toBase64(key) })) !== true) throw new Error("The app didn't keep it.");
  },

  /** After the app's prompt. @throws if the app refused. */
  async load(account: string): Promise<LoadedKey> {
    return parseLoadedKey(await Platform.nativeCall("vaultKeyLoad", { account }));
  },

  forget(account: string): Promise<void> {
    return Platform.nativeCall("vaultKeyForget", { account }).then(() => undefined, () => undefined);
  },
};
