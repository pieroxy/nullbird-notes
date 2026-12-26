import m from "mithril";
import { ApiEndpoints } from "../../../common/ts/auto/ApiEndpoints";
import { Vault as StoredVault, VaultKeys } from "../../../common/ts/auto/api-types";
import { notify } from "../../../common/ts/components/Toasts";
import { AccountStorage } from "../../../common/ts/utils/AccountStorage";
import { ApiError, ApiErrorKind } from "../../../common/ts/utils/api/Api";
import { Auth } from "../../../common/ts/utils/Auth";
import { NativeVaultKey } from "../utils/NativeVaultKey";
import { createVault, decryptNote, encryptNote, isEncrypted, keyCheck, keyFromRaw, rawKey, unlock, withNewPassword } from "../utils/VaultCrypto";
import { LocalNote } from "../../../common/ts/sync/LocalNote";
import { reportPendingEdits } from "../../../common/ts/sync/PendingEdits";
import { SyncEngine } from "../../../common/ts/sync/SyncEngine";

/**
 * <ul>
 * <li>unknown: not loaded from the server yet, nor from this device's copy.</li>
 * <li>none: the user has no vault.</li>
 * <li>locked, unlocked: the data key is in memory while unlocked, and only then.</li>
 * </ul>
 */
export type VaultState = "unknown" | "none" | "locked" | "unlocked";

/** Without a keystroke, click or scroll in the app for that long, the vault locks. */
export const LOCK_AFTER = 5 * 60_000;
const CHECK_EVERY = 10_000;
const CACHE_KEY = "notes.vault";
/** The data key's check (see keyCheck), while the app keeps the key behind biometrics. */
const BIOMETRICS_KEY = "notes.vault.biometrics";
/** Set once the user said no to biometrics, offered or on: they're not offered again. */
const BIOMETRICS_DECLINED = "notes.vault.biometrics.declined";
const ACTIVITY = ["keydown", "pointerdown", "wheel", "touchstart"];

interface Decrypted {
  /** The note's text it was decrypted from, or that it's being encrypted over. */
  cipher: string;
  plain: string;
}

interface Write {
  done: Promise<void>;
  /** Typed again while encrypting: encrypt the latest once done. */
  again: boolean;
}

/**
 * The user's vault (see VaultCrypto), and their password protected notes as plain text while it's
 * unlocked. Those notes stay encrypted everywhere else: the engine, this device's storage, the
 * server. What's typed is kept here, encrypted, then given to the engine; a note changed elsewhere
 * is decrypted again. Locking forgets the key and every decrypted text.
 * <p>
 * The vault's keys are kept on this device too, wrapped as on the server: it unlocks offline.
 * <p>
 * In the apps, the data key itself may be kept by the app, behind the device's biometrics (see
 * NativeVaultKey): it then unlocks without the password.
 */
class VaultSession {
  private stored?: StoredVault | null;
  private key?: CryptoKey;
  private lastActivity = Date.now();
  private watching = false;
  private readonly decrypted = new Map<string, Decrypted>();
  /** The note's text that couldn't be decrypted, by note. */
  private readonly failed = new Map<string, string>();
  private readonly decrypting = new Set<string>();
  private readonly writes = new Map<string, Write>();
  /** New protected notes, empty: encrypted from their first keystroke. */
  private readonly drafts = new Set<string>();
  private readonly lockListeners = new Set<() => void>();

  state(): VaultState {
    if (this.key) return "unlocked";
    if (this.stored === undefined) return "unknown";
    return this.stored ? "locked" : "none";
  }

  /**
   * The vault from the server, else, unreachable, this device's copy.
   * @throws if neither is available.
   */
  async load(): Promise<VaultState> {
    try {
      this.setStored((await ApiEndpoints.Vault.call({})).vault ?? null);
    } catch (e) {
      if (!(e instanceof ApiError && e.kind === ApiErrorKind.UNREACHABLE)) throw e;
      const cached = this.cached();
      if (cached === undefined) throw new Error("The server can't be reached, and this device doesn't know your vault yet.");
      this.stored = cached;
    }
    return this.state();
  }

  /** @return the recovery key, to show once. */
  async create(password: string): Promise<string> {
    const vault = await createVault(password);
    const output = await ApiEndpoints.SaveVault.call({ baseRevision: 0, keys: vault.keys });
    this.setStored(output.vault ?? null);
    if (!output.saved) throw new Error("A vault was just created from another device: unlock it with its password.");
    this.unlocked(vault.key);
    return vault.recoveryKey;
  }

  async unlock(password: string) {
    this.unlocked(await unlock(this.keys(), password));
  }

  /** The app keeps the data key behind biometrics, from now on; unlocked with it. */
  async enableBiometrics(password: string) {
    const raw = await rawKey(this.keys(), password);
    await NativeVaultKey.save(this.account(), raw);
    storeItem(BIOMETRICS_KEY, await keyCheck(raw));
    this.unlocked(await keyFromRaw(raw));
  }

  async disableBiometrics() {
    removeItem(BIOMETRICS_KEY);
    await NativeVaultKey.forget(this.account());
    m.redraw();
  }

  /** Not offered after a password unlock any more. */
  declineBiometrics() {
    storeItem(BIOMETRICS_DECLINED, "true");
  }

  biometricsDeclined(): boolean {
    return readItem(BIOMETRICS_DECLINED) !== null;
  }

  /** On for this account, on this device: the app may still have lost the key (see unlockWithBiometrics). */
  biometricsOn(): boolean {
    return readItem(BIOMETRICS_KEY) !== null;
  }

  /**
   * After the app's prompt. gone: the app no longer has the key (a face or finger enrolled since, for
   * one), or not this vault's; biometrics are then off.
   * @throws if the app refused.
   */
  async unlockWithBiometrics(): Promise<"unlocked" | "cancelled" | "gone"> {
    const loaded = await NativeVaultKey.load(this.account());
    if ("error" in loaded && loaded.error === "cancelled") return "cancelled";
    if ("error" in loaded || await keyCheck(loaded.key) !== readItem(BIOMETRICS_KEY)) {
      await this.disableBiometrics();
      return "gone";
    }
    this.unlocked(await keyFromRaw(loaded.key));
    return "unlocked";
  }

  /** A new password, from the current one: the notes don't change. */
  async changePassword(current: string, password: string) {
    await this.save(await withNewPassword(this.keys(), { password: current }, password));
    this.unlocked(await unlock(this.keys(), password));
  }

  /** A new password, from the recovery key; unlocked with it. */
  async recover(recoveryKey: string, password: string) {
    await this.save(await withNewPassword(this.keys(), { recoveryKey }, password));
    this.unlocked(await unlock(this.keys(), password));
  }

  /** Once what's being typed is encrypted and given to the engine: nothing typed is lost. */
  async lock() {
    reportPendingEdits();
    while (this.writes.size > 0) await Promise.all([...this.writes.values()].map((write) => write.done));
    if (!this.key) return;
    this.key = undefined;
    this.decrypted.clear();
    this.failed.clear();
    this.drafts.clear();
    for (const listener of this.lockListeners) listener();
    m.redraw();
  }

  /** Locked, and the user's vault forgotten: another user may log in. */
  async forget() {
    await this.lock();
    this.stored = undefined;
  }

  onLock(listener: () => void): () => void {
    this.lockListeners.add(listener);
    return () => this.lockListeners.delete(listener);
  }

  /** Created by {@link SyncEngine.create}, empty: protected from its first keystroke. */
  addDraft(id: string) {
    this.drafts.add(id);
  }

  isProtected(note: LocalNote): boolean {
    return isEncrypted(note.text) || (this.drafts.has(note.id) && note.text === "");
  }

  /**
   * A protected note's plain text; undefined while locked, or not decrypted yet (it then is, and the
   * page redrawn), or if it can't be (see {@link failedToDecrypt}).
   */
  plainOf(note: LocalNote): string | undefined {
    if (!this.key) return undefined;
    if (note.text === "" && this.drafts.has(note.id)) return "";
    const known = this.decrypted.get(note.id);
    if (this.writes.has(note.id) || known?.cipher === note.text) return known?.plain;
    if (this.failed.get(note.id) !== note.text) void this.decryptInto(note.id, note.text);
    return known?.plain;
  }

  /** Being encrypted: its text in the engine isn't the latest yet, a new note's may still be empty. */
  isWriting(id: string): boolean {
    return this.writes.has(id);
  }

  failedToDecrypt(note: LocalNote): boolean {
    return this.key !== undefined && this.failed.get(note.id) === note.text;
  }

  /** @throws if locked, or if it can't be decrypted. */
  async decrypt(text: string): Promise<string> {
    if (!isEncrypted(text)) return text;
    if (!this.key) throw new Error("Unlock your protected notes to see it.");
    return decryptNote(this.key, text);
  }

  /** The protected note {@code id} is now {@code plain}: encrypted, then given to the engine. */
  edit(engine: SyncEngine, id: string, plain: string) {
    const note = engine.get(id);
    const key = this.key;
    if (!note || !key) return;
    this.decrypted.set(id, { cipher: note.text, plain });
    const running = this.writes.get(id);
    if (running) {
      running.again = true;
      return;
    }
    const write: Write = { done: Promise.resolve(), again: false };
    this.writes.set(id, write);
    write.done = (async () => {
      try {
        do {
          write.again = false;
          const latest = this.decrypted.get(id)!.plain;
          const cipher = await encryptNote(key, latest);
          // Set before the engine notifies: the page then finds the plain text it has.
          if (!write.again) this.decrypted.set(id, { cipher, plain: latest });
          engine.edit(id, cipher);
        } while (write.again);
      } catch (e) {
        notify("The note couldn't be encrypted, so it wasn't saved: " + (e instanceof Error ? e.message : String(e)));
      } finally {
        this.writes.delete(id);
      }
    })();
  }

  private async decryptInto(id: string, cipher: string) {
    const key = this.key!;
    const job = id + "\n" + cipher;
    if (this.decrypting.has(job)) return;
    this.decrypting.add(job);
    try {
      const plain = await decryptNote(key, cipher);
      if (this.key === key && !this.writes.has(id)) this.decrypted.set(id, { cipher, plain });
    } catch {
      if (this.key === key) this.failed.set(id, cipher);
    } finally {
      this.decrypting.delete(job);
      m.redraw();
    }
  }

  private unlocked(key: CryptoKey) {
    this.key = key;
    this.lastActivity = Date.now();
    this.watch();
    m.redraw();
  }

  private keys(): VaultKeys {
    if (!this.stored) throw new Error("You have no vault yet.");
    return this.stored.keys;
  }

  private async save(keys: VaultKeys) {
    const output = await ApiEndpoints.SaveVault.call({ baseRevision: this.stored?.revision ?? 0, keys });
    this.setStored(output.vault ?? null);
    if (!output.saved) throw new Error("The vault password was just changed from another device: use the new one.");
  }

  private account(): string {
    const username = Auth.getUsername();
    if (!username) throw new Error("You're not logged in.");
    return username;
  }

  private setStored(vault: StoredVault | null) {
    this.stored = vault;
    storeItem(CACHE_KEY, JSON.stringify(vault));
  }

  private cached(): StoredVault | null | undefined {
    try {
      const value = readItem(CACHE_KEY);
      return value === null ? undefined : JSON.parse(value) as StoredVault | null;
    } catch {
      return undefined;
    }
  }

  /** From the first unlock on: activity, and a check that also catches the time spent hidden or asleep. */
  private watch() {
    if (this.watching) return;
    this.watching = true;
    const active = () => (this.lastActivity = Date.now());
    for (const type of ACTIVITY) window.addEventListener(type, active, { capture: true, passive: true });
    const check = () => {
      if (this.key && Date.now() - this.lastActivity >= LOCK_AFTER) void this.lock();
    };
    setInterval(check, CHECK_EVERY);
    document.addEventListener("visibilitychange", check);
  }
}

/** Storage unavailable (private browsing): nothing is kept. */
function storeItem(key: string, value: string) {
  try {
    AccountStorage.setItem(key, value);
  } catch {
    // See above.
  }
}

function readItem(key: string): string | null {
  try {
    return AccountStorage.getItem(key);
  } catch {
    return null;
  }
}

function removeItem(key: string) {
  try {
    AccountStorage.removeItem(key);
  } catch {
    // See storeItem.
  }
}

export const vault = new VaultSession();
