/**
 * Keeps a user's notes active in one tab only: two sync engines on one local store would overwrite
 * each other's edits. The newest tab claims them; the tab that held them saves, stops, confirms,
 * and is told it lost them.
 * <p>
 * Where there's the Web Locks API (secure pages: HTTPS, localhost), the tab holding them also holds
 * a lock: a claiming tab knows at once whether there's one to wait for, and the browser lets go of
 * a closed tab's. Without it (plain HTTP), a claim nobody answers is waited out.
 */
export class TabClaim {
  /** How long to wait for the tab holding the notes to let go, if it doesn't answer (frozen, or closed without Web Locks). */
  static readonly RELEASE_TIMEOUT = 1_000;

  private readonly channel: BroadcastChannel;
  private readonly lockName: string;
  private readonly id = Math.random().toString(36).slice(2);
  private claimedAt = 0;
  private active = false;
  private onLost?: () => Promise<void>;
  private released?: () => void;
  private yieldedWhileClaiming = false;
  /** While the lock is this tab's: lets go of it. */
  private unlock?: () => void;
  /** Settles once the lock is let go of. */
  private held?: Promise<unknown>;

  /** @param locks null: claims by messages only. */
  constructor(username: string, private readonly locks: LockManager | null = globalThis.navigator?.locks ?? null) {
    this.channel = new BroadcastChannel("notes-tab-" + username);
    this.channel.onmessage = (event) => void this.receive(event.data);
    this.lockName = "notes-" + username;
  }

  /**
   * Takes the notes over from any other tab, once that tab has stopped.
   *
   * @param onLost called when another tab takes them over: must stop using them before it resolves.
   * @return false if another tab claimed them at the same time and won: this one must not use them.
   */
  async claim(onLost: () => Promise<void>): Promise<boolean> {
    this.onLost = onLost;
    this.claimedAt = Date.now();
    this.yieldedWhileClaiming = false;
    this.active = this.locks ? await this.claimLock() : (await this.awaitRelease(), !this.yieldedWhileClaiming);
    return this.active;
  }

  close() {
    void this.letGo();
    this.channel.close();
  }

  private async claimLock(): Promise<boolean> {
    if (this.unlock || (await this.lock({ ifAvailable: true }))) return true;
    const answered = await this.awaitRelease();
    if (this.yieldedWhileClaiming) return false;
    if (answered && (await this.lock({ signal: AbortSignal.timeout(TabClaim.RELEASE_TIMEOUT) }))) return true;
    // Its tab is frozen or hung: it learns it lost them, if it ever runs again.
    return this.lock({ steal: true });
  }

  /** Asks the tab holding the notes to let go. @return whether a tab answered before RELEASE_TIMEOUT. */
  private async awaitRelease(): Promise<boolean> {
    const answered = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), TabClaim.RELEASE_TIMEOUT);
      this.released = () => {
        clearTimeout(timer);
        resolve(true);
      };
      this.channel.postMessage({ type: "claim", from: this.id, at: this.claimedAt });
    });
    this.released = undefined;
    return answered;
  }

  /** @return whether the lock is now this tab's: kept until letGo(), or stolen. */
  private lock(options: LockOptions): Promise<boolean> {
    return new Promise((resolve) => {
      let unlock: (() => void) | undefined;
      const held = this.locks!.request(this.lockName, options, (lock) => {
        resolve(!!lock);
        return lock ? new Promise<void>((done) => (this.unlock = unlock = done)) : undefined;
      });
      // Only asked while the lock isn't this tab's: this replaces no lock held.
      this.held = held;
      held.catch(() => {
        // Aborted before it was granted, or stolen.
        if (!unlock) resolve(false);
        else if (this.unlock === unlock) void this.stolen();
      });
    });
  }

  private async stolen() {
    this.unlock = undefined;
    if (!this.active) return;
    this.active = false;
    await this.onLost?.();
  }

  private async letGo() {
    this.unlock?.();
    this.unlock = undefined;
    await this.held?.catch(() => undefined);
  }

  private async receive(message: { type: string; from: string; at: number }) {
    if (message.from === this.id) return;
    if (message.type === "released") {
      this.released?.();
    } else if (message.type === "claim" && (this.active || (this.released && this.yields(message)))) {
      if (this.released) {
        this.yieldedWhileClaiming = true;
      } else {
        this.active = false;
        await this.onLost?.();
      }
      this.released?.();
      this.released = undefined;
      await this.letGo();
      this.channel.postMessage({ type: "released", from: this.id, at: Date.now() });
    }
  }

  /**
   * Between two tabs claiming at once (the one holding them yields to any claim): the later claim
   * wins; on a tie, the larger id, so that exactly one of them keeps them.
   */
  private yields(other: { from: string; at: number }): boolean {
    return other.at > this.claimedAt || (other.at === this.claimedAt && other.from > this.id);
  }
}
