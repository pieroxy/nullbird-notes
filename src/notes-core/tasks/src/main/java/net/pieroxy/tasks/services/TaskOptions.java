package net.pieroxy.tasks.services;

import java.util.Map;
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

  /** "true": it's a list, subtasks or not; "folder": a list that can't be completed; absent: a task. */
  public static final String LIST = "list";
  /** How its line shows the tasks under it, and their estimates: one of {@link #COUNT_VALUES}; absent: what's left. */
  public static final String COUNT = "count";
  public static final Set<String> COUNT_VALUES = Set.of("openTotal", "doneTotal", "percent", "ring");
  /** "true", or absent: its line doesn't show how many tasks are under it. */
  public static final String HIDE_COUNT = "hideCount";
  /** "true", or absent: its page shows each list right under it as a section. */
  public static final String SECTIONS = "sections";
  /** "true", or absent: {@link #COUNT} counts the tasks under the lists under it too, not those lists. */
  public static final String COUNT_DEEP = "countDeep";
  /** An emoji, shown before its name. */
  public static final String ICON = "icon";
  /** "true", or absent: the tasks right under it can have a {@link #DURATION}. */
  public static final String DURATIONS = "durations";
  /** The same, for {@link #EFFORT}. */
  public static final String EFFORTS = "efforts";
  /** How long it takes, in minutes. */
  public static final String DURATION = "duration";
  /** How much effort it takes, unitless: up to two decimals. */
  public static final String EFFORT = "effort";

  /**
   * "true", or absent: it has a template for the tasks under it, its options prefixed with
   * {@link #TEMPLATE_PREFIX}, those of {@link #TEMPLATED}. Each task created or moved under it takes them,
   * where it's the nearest task above with one; the root task's otherwise.
   */
  public static final String TEMPLATE = "template";
  public static final String TEMPLATE_PREFIX = "template-";
  /**
   * "true", or absent: a rule of its template, read live, never copied: the tasks it governs that have
   * subtasks are folders, unless said to be lists.
   */
  public static final String TEMPLATE_FOLDERS = "templateFolders";
  /** What a template holds: a list's settings. Absent there, as absent from the task. */
  public static final Set<String> TEMPLATED = Set.of(SECTIONS, COUNT, HIDE_COUNT, COUNT_DEEP, WHEN_DONE, "showClear", "showReopen", "showHide", DURATIONS, EFFORTS);
  /** The root task's template, until changed: Move it to Done, the rest absent. */
  public static final Map<String, String> ROOT_TEMPLATE = Map.of(TEMPLATE, "true", TEMPLATE_PREFIX + WHEN_DONE, "move");

  /** The buttons shown with the tasks right under it: clear the done ones, reopen them, hide them. "true", or absent. */
  public static final Set<String> BUTTONS = Set.of("showClear", "showReopen", "showHide");

  private TaskOptions() {}
}
