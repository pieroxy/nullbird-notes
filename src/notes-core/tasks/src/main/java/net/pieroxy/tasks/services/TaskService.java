package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.MetaChange;
import net.pieroxy.nullbird.sync.NoteChange;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Pattern;

/** The tasks: synced as notes are, with what a task adds to a note (see {@link TaskOptions}). They never form a loop. */
public class TaskService extends SyncService {
  private final static Logger LOGGER = Logger.getLogger(TaskService.class.getName());
  /** In each user's folder. */
  public static final String FOLDER = "tasks";
  /** As Rank.ts: with a "0" at the end, there could be no rank before it. */
  private static final Pattern RANK_PATTERN = Pattern.compile("[0-9A-Za-z]*[1-9A-Za-z]");

  /** How long a completed task stays, where they expire. The web app has the same (Tasks.ts). */
  static final Duration DONE_KEPT = Duration.ofDays(1);
  private static final Duration FIRST_CHECK = Duration.ofMinutes(1);
  private static final Duration CHECK_PERIOD = Duration.ofMinutes(15);

  private ScheduledExecutorService cleaner;

  public TaskService() {
    super(FOLDER);
  }

  @Override
  public void start() {
    cleaner = Executors.newSingleThreadScheduledExecutor(r -> {
      Thread thread = new Thread(r, "expired-tasks");
      thread.setDaemon(true);
      return thread;
    });
    cleaner.scheduleAtFixedRate(() -> deleteExpired(Instant.now()), FIRST_CHECK.toMillis(), CHECK_PERIOD.toMillis(), TimeUnit.MILLISECONDS);
  }

  @Override
  public void destroy() {
    if (cleaner != null) cleaner.shutdownNow();
    super.destroy();
  }

  /**
   * Deletes every user's tasks completed for {@link #DONE_KEPT}, where their parent says so, with
   * those under them: only once they all are, so never an open one. One user failing doesn't stop
   * the others.
   */
  void deleteExpired(Instant now) {
    for (String username : noteStores.usernamesWithData()) {
      try {
        int deleted = together(username, () -> deleteExpired(username, now));
        if (deleted > 0) LOGGER.info("Deleted " + deleted + " task(s) of " + username + " completed more than " + DONE_KEPT.toHours() + " h ago");
      } catch (Exception e) {
        LOGGER.log(Level.SEVERE, "Could not delete the expired tasks of " + username, e);
      }
    }
  }

  private int deleteExpired(String username, Instant now) throws IOException {
    Map<String, NoteMeta> tasks = new HashMap<>();
    Map<String, List<NoteMeta>> children = new HashMap<>();
    for (NoteMeta task : noteStores.getStore(username).list()) {
      if (task.deleted()) continue;
      tasks.put(task.id(), task);
      String parent = task.options().get(TaskOptions.PARENT);
      if (parent != null) children.computeIfAbsent(parent, id -> new ArrayList<>()).add(task);
    }
    // One may be under another that expires too: once each.
    Map<String, NoteMeta> expired = new HashMap<>();
    children.forEach((parentId, under) -> {
      NoteMeta parent = tasks.get(parentId);
      if (parent == null || !TaskOptions.EXPIRE.equals(parent.options().get(TaskOptions.WHEN_DONE))) return;
      for (NoteMeta task : under) {
        Map<String, NoteMeta> all = new HashMap<>();
        addWithThoseUnder(task, children, all);
        if (all.values().stream().allMatch(each -> isExpired(each, now))) expired.putAll(all);
      }
    });
    for (NoteMeta task : expired.values()) {
      push(username, "server", new NoteChange(UUID.randomUUID().toString(), task.id(), task.revision(), null, null, null, null, true, null));
    }
    return expired.size();
  }

  private static void addWithThoseUnder(NoteMeta task, Map<String, List<NoteMeta>> children, Map<String, NoteMeta> all) {
    if (all.put(task.id(), task) != null) return;
    for (NoteMeta child : children.getOrDefault(task.id(), List.of())) addWithThoseUnder(child, children, all);
  }

  private static boolean isExpired(NoteMeta task, Instant now) {
    String done = task.options().get(TaskOptions.DONE);
    return done != null && !Instant.parse(done).plus(DONE_KEPT).isAfter(now);
  }

  @Override
  protected String invalidOption(String key, String value) {
    boolean valid = switch (key) {
      case TaskOptions.PARENT -> UserNoteStore.NOTE_ID_PATTERN.matcher(value).matches();
      case TaskOptions.RANK -> RANK_PATTERN.matcher(value).matches();
      case TaskOptions.DONE -> isInstant(value);
      case TaskOptions.WHEN_DONE -> TaskOptions.WHEN_DONE_VALUES.contains(value);
      default -> !TaskOptions.BUTTONS.contains(key) || value.equals("true");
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
