/** The note open last, by ID: reopened when the notes are. Kept per user and per device: never synced. */
const STORAGE_PREFIX = "notes.lastNote.";

/** Storage can be unavailable (private browsing, blocked site data): then none. */
export function loadLastNote(username: string): string | undefined {
  try {
    return localStorage.getItem(STORAGE_PREFIX + username) ?? undefined;
  } catch {
    return undefined;
  }
}

export function saveLastNote(username: string, id: string | undefined) {
  try {
    if (id) localStorage.setItem(STORAGE_PREFIX + username, id);
    else localStorage.removeItem(STORAGE_PREFIX + username);
  } catch {
    // See loadLastNote.
  }
}
