import { AccountStorage } from "../../../common/ts/utils/AccountStorage";

/** The tasks that hide the done ones under them, by ID. Kept per account and per device: never synced. */
const STORAGE_KEY = "tasks.hiddenDone";

/** Storage can be unavailable (private browsing, blocked site data): then it lasts the page. */
export function loadHiddenDone(): Set<string> {
  try {
    const stored: unknown = JSON.parse(AccountStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(stored)) return new Set(stored.filter((id: unknown) => typeof id === "string"));
  } catch {
    // Unavailable or garbled: none.
  }
  return new Set();
}

/** Only those that exist: deleted tasks don't pile up. */
export function saveHiddenDone(hidden: Set<string>, exists: (id: string) => boolean) {
  try {
    AccountStorage.setItem(STORAGE_KEY, JSON.stringify([...hidden].filter(exists)));
  } catch {
    // See loadHiddenDone.
  }
}
