package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.services.SyncService;

/** The tasks: synced as notes are. */
public class TaskService extends SyncService {
  /** In each user's folder. */
  public static final String FOLDER = "tasks";

  public TaskService() {
    super(FOLDER);
  }
}
