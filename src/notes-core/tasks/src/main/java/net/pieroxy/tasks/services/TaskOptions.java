package net.pieroxy.tasks.services;

/** What a task adds to a note, kept as options (see NoteMeta#options). The web app has the same names (TaskTree.ts). */
public final class TaskOptions {
  /** The ID of the task it's under; absent at the top level. That task may be deleted, or gone. */
  public static final String PARENT = "parent";
  /** Its place among the tasks under the same one (see Rank.ts); absent: after those that have one. */
  public static final String RANK = "rank";
  /** When it was completed, in UTC (ISO 8601); absent while it's open. */
  public static final String DONE = "done";

  private TaskOptions() {}
}
