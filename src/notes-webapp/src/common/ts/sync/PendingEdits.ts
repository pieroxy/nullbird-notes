/**
 * Typing reported to the notes a moment later (see ContentEditor): what reports it now, for when the
 * notes must be as typed, such as before they're saved as the page goes away.
 */
const reporters = new Set<() => void>();

/** Returns what unregisters it. */
export function addPendingEdits(report: () => void): () => void {
  reporters.add(report);
  return () => reporters.delete(report);
}

export function reportPendingEdits() {
  for (const report of reporters) report();
}
