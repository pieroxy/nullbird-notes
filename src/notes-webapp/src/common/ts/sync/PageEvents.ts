import { NotesSession } from "./NotesSession";
import { reportPendingEdits } from "./PendingEdits";

/** Saves and sends edits as the page goes away, and syncs again as it, or the network, comes back. For the page's lifetime. */
export function followPageEvents(session: NotesSession) {
  // The tab may be closed or frozen next.
  window.addEventListener("pagehide", () => {
    reportPendingEdits();
    void session.flush();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      reportPendingEdits();
      void session.flush();
    }
    // Back to the foreground (a phone unlocked, the app switched back to): try now, not after the backoff.
    else session.retryIfWaiting();
  });
  // A network is back. Not proof the server answers (a hotel's login page counts), but worth a try now.
  window.addEventListener("online", () => session.retryIfWaiting());
}
