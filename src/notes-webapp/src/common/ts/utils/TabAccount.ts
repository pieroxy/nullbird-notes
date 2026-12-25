/** The tab's account: in sessionStorage, which a reload keeps and other tabs don't see. */
const TAB_KEY = "notes.account";
/** The account last used on this device: a new tab's, and the one whose notes open offline (see Auth). */
const LAST_KEY = "notes.lastUser";

/** Undefined until read. */
let current: string | null | undefined;

function read(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY) ?? localStorage.getItem(LAST_KEY);
  } catch {
    // Private mode or storage disabled: no account remembered.
    return null;
  }
}

/**
 * The account this tab is for, among those logged in on the browser's session (see SessionApi):
 * every API call names it (see Api). Fixed for the page's life: switching account reloads the page,
 * which opens that account's notes and settings from scratch.
 */
export const TabAccount = {
  /** The tab's account, else the device's last one; null if none. */
  get(): string | null {
    if (current === undefined) current = read();
    return current;
  },

  /**
   * The tab's, and the device's last: null forgets both. Switching takes a reload (see Auth.switchTo).
   *
   * @return whether it was stored, so that a reload finds it.
   */
  set(username: string | null): boolean {
    current = username;
    try {
      if (username === null) {
        sessionStorage.removeItem(TAB_KEY);
        localStorage.removeItem(LAST_KEY);
      } else {
        sessionStorage.setItem(TAB_KEY, username);
        localStorage.setItem(LAST_KEY, username);
      }
      return true;
    } catch {
      // See read: it lasts the page.
      return false;
    }
  },
};
