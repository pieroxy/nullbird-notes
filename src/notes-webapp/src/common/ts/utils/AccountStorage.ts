import { TabAccount } from "./TabAccount";

/**
 * localStorage, per account: the settings of this device (appearance, fonts, layout…) are each
 * account's own. A key is stored as "<username>:<key>" (a username has no colon), for the tab's
 * account; with no account, as is. Values stored before accounts had their own move to the first
 * account that reads them: the one logged in on the device when it updated.
 * <p>
 * Throws as localStorage does: callers handle storage being unavailable.
 */
export const AccountStorage = {
  /** The key {@code key} is stored under for the tab's account: what a storage event names. */
  key(key: string): string {
    const account = TabAccount.get();
    return account === null ? key : account + ":" + key;
  },

  getItem(key: string): string | null {
    const own = AccountStorage.key(key);
    const value = localStorage.getItem(own);
    if (value !== null || own === key) return value;
    const shared = localStorage.getItem(key);
    if (shared !== null) {
      localStorage.setItem(own, shared);
      localStorage.removeItem(key);
    }
    return shared;
  },

  setItem(key: string, value: string) {
    localStorage.setItem(AccountStorage.key(key), value);
  },

  removeItem(key: string) {
    localStorage.removeItem(AccountStorage.key(key));
  },
};
