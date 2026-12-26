package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.MetaChange;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.logging.Logger;
import java.util.regex.Pattern;

/** The tasks: synced as notes are, with what a task adds to a note (see {@link TaskOptions}). They never form a loop. */
public class TaskService extends SyncService {
  private final static Logger LOGGER = Logger.getLogger(TaskService.class.getName());
  /** In each user's folder. */
  public static final String FOLDER = "tasks";
  /** As Rank.ts: with a "0" at the end, there could be no rank before it. */
  private static final Pattern RANK_PATTERN = Pattern.compile("[0-9A-Za-z]*[1-9A-Za-z]");

  public TaskService() {
    super(FOLDER);
  }

  @Override
  protected String invalidOption(String key, String value) {
    boolean valid = switch (key) {
      case TaskOptions.PARENT -> UserNoteStore.NOTE_ID_PATTERN.matcher(value).matches();
      case TaskOptions.RANK -> RANK_PATTERN.matcher(value).matches();
      case TaskOptions.DONE -> isInstant(value);
      case TaskOptions.WHEN_DONE -> TaskOptions.WHEN_DONE_VALUES.contains(value);
      default -> true;
    };
    return valid ? null : "Invalid value for option " + key + ".";
  }

  private static boolean isInstant(String value) {
    try {
      Instant.parse(value);
      return true;
    } catch (DateTimeParseException e) {
      return false;
    }
  }

  /**
   * Without its move, if it would put the task under itself: two devices moved tasks into each other,
   * and the first move stands. The rest of the change applies: it may have been completed too.
   */
  @Override
  protected MetaChange applicable(UserNoteStore store, NoteMeta head, MetaChange change) {
    String parent = change.setOptions() == null ? null : change.setOptions().get(TaskOptions.PARENT);
    if (parent == null || !isUnder(store, parent, head.id())) return change;
    LOGGER.info("Task " + head.id() + " can't move under " + parent + ", which is under it: left where it is");
    Map<String, String> set = new HashMap<>(change.setOptions());
    set.remove(TaskOptions.PARENT);
    set.remove(TaskOptions.RANK);
    List<String> unset = change.unsetOptions() == null ? null
        : change.unsetOptions().stream().filter(key -> !key.equals(TaskOptions.RANK) && !key.equals(TaskOptions.PARENT)).toList();
    return new MetaChange(change.changeId(), change.noteId(), change.addTags(), change.removeTags(), set, unset);
  }

  /** Whether {@code id} is {@code ancestor}, or under it. Deleted tasks count: they may be restored. */
  private static boolean isUnder(UserNoteStore store, String id, String ancestor) {
    Set<String> seen = new HashSet<>();
    while (id != null && seen.add(id)) {
      if (id.equals(ancestor)) return true;
      NoteMeta task = store.get(id);
      id = task == null ? null : task.options().get(TaskOptions.PARENT);
    }
    return false;
  }
}
