package net.pieroxy.tasks.services;

import java.util.Set;

/** What a task adds to a note, kept as options (see NoteMeta#options). The web app has the same names (TaskTree.ts). */
public final class TaskOptions {
  /**
   * The ID of the root task, the one those at the top level are under, for its options: the home
   * page's. They have no {@link #PARENT}, rather than this one. Each user has it, made by the server.
   */
  public static final String ROOT = "00000000-0000-0000-0000-000000000000";
  /** The ID of the task it's under; absent at the top level. That task may be deleted, or gone. */
  public static final String PARENT = "parent";
  /** Its place among the tasks under the same one (see Rank.ts); absent: after those that have one. */
  public static final String RANK = "rank";
  /** When it was completed, in UTC (ISO 8601); absent while it's open. */
  public static final String DONE = "done";
  /** When it's due, in the user's local time, wherever they are: {@code 2026-12-30}, or {@code 2026-12-30T09:00}. */
  public static final String DUE = "due";
  /** "true", or absent. */
  public static final String STARRED = "starred";
  /**
   * Its mail-to-task address's ID, a random UUID: mail to {@code <id>@<domain>} adds a task under it
   * (see MailToTaskService). Changed by the server only (see TaskService#enableMail).
   */
  public static final String MAIL = "mail";
  /** Its place among the starred tasks (see Rank.ts), kept once unstarred: starred again, it's back there. */
  public static final String STARRED_RANK = "starredRank";

  /** What becomes of the tasks right under it once completed: one of {@link #WHEN_DONE_VALUES}; absent: they stay in their place. */
  public static final String WHEN_DONE = "whenDone";
  /** Shown apart, then deleted a day later by the server (see TaskService#deleteExpired). */
  public static final String EXPIRE = "expire";
  /** The others are up to the web app: shown apart, or deleted at once. */
  public static final Set<String> WHEN_DONE_VALUES = Set.of("move", "delete", EXPIRE);

  /** The buttons shown with the tasks right under it: clear the done ones, reopen them, hide them. "true", or absent. */
  public static final Set<String> BUTTONS = Set.of("showClear", "showReopen", "showHide");

  private TaskOptions() {}
}
