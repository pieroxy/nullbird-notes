package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.storage.MetaWrite;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.NoteWrite;
import net.pieroxy.nullbird.storage.StaleRevisionException;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.MetaChange;
import net.pieroxy.nullbird.sync.NoteChange;
import net.pieroxy.nullbird.sync.PushResult;
import net.pieroxy.nullbird.sync.PushStatus;
import net.pieroxy.nullbird.sync.RejectReason;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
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
import java.util.stream.Stream;

/** The tasks: synced as notes are, with what a task adds to a note (see {@link TaskOptions}). They never form a loop. */
public class TaskService extends SyncService {
  private final static Logger LOGGER = Logger.getLogger(TaskService.class.getName());
  /** In each user's folder. */
  public static final String FOLDER = "tasks";
  /** As Rank.ts: with a "0" at the end, there could be no rank before it. */
  private static final Pattern RANK_PATTERN = Pattern.compile("[0-9A-Za-z]*[1-9A-Za-z]");
  private static final Pattern DURATION_PATTERN = Pattern.compile("[1-9][0-9]{0,5}");
  private static final Pattern EFFORT_PATTERN = Pattern.compile("[0-9]{1,6}(\\.[0-9]{1,2})?");

  /** How long a completed task stays, where they expire. The web app has the same (Tasks.ts). */
  static final Duration DONE_KEPT = Duration.ofDays(1);
  private static final Duration FIRST_CHECK = Duration.ofMinutes(1);
  private static final Duration CHECK_PERIOD = Duration.ofMinutes(15);

  private ScheduledExecutorService cleaner;

  /**
   * Where each mail-to-task address goes, by ID; built on the first lookup (see {@link #findMail}).
   * Its own lock, never held while taking a store's: building it takes them.
   */
  private final Object mailLock = new Object();
  private Map<String, MailTarget> mails;

  /** @param taskId {@link TaskOptions#ROOT} for the top level. */
  public record MailTarget(String username, String taskId) {}

  public TaskService() {
    super(FOLDER);
  }

  /** Gives the root task, and its template, to those who lack them: from before them, or whose data was restored from then. */
  @Override
  public void init(IServiceProvider serviceProvider) {
    super.init(serviceProvider);
    noteStores.setOnCreated(TaskService::addRoot);
    for (String username : noteStores.usernamesWithData()) {
      try {
        addRoot(username, noteStores.getStore(username));
      } catch (IOException | RuntimeException e) {
        LOGGER.log(Level.SEVERE, "Could not open the tasks of " + username, e);
      }
    }
  }

  private static void addRoot(String username, UserNoteStore store) {
    try {
      NoteMeta root = store.get(TaskOptions.ROOT);
      if (root == null) {
        store.commit(TaskOptions.ROOT, 0, new NoteWrite("", false, UUID.randomUUID().toString(), "server", null, null, TaskOptions.ROOT_TEMPLATE));
      } else if (!root.options().containsKey(TaskOptions.TEMPLATE)) {
        store.commitMeta(TaskOptions.ROOT, new MetaWrite(UUID.randomUUID().toString(), "server", null, null, TaskOptions.ROOT_TEMPLATE, null));
      }
    } catch (IOException | StaleRevisionException | RuntimeException e) {
      LOGGER.log(Level.SEVERE, "Could not make the root task of " + username + ": no settings for their home page", e);
    }
  }

  @Override
  protected Set<String> serverOptions() {
    return Set.of(TaskOptions.MAIL);
  }

  /**
   * Gives the task a mail-to-task address, or keeps the one it has.
   *
   * @return its ID; null if there's no such task, or it's deleted.
   */
  public String enableMail(String username, String taskId) throws IOException {
    UserNoteStore store = noteStores.getStore(username);
    String id;
    synchronized (store) {
      NoteMeta head = store.get(taskId);
      if (head == null || head.deleted()) return null;
      String old = head.options().get(TaskOptions.MAIL);
      if (old != null) return old;
      id = UUID.randomUUID().toString();
      store.commitMeta(taskId, new MetaWrite(null, null, null, null, Map.of(TaskOptions.MAIL, id), null));
    }
    synchronized (mailLock) {
      if (mails != null) mails.put(id, new MailTarget(username, taskId));
    }
    return id;
  }

  /** Its address stops working: one enabled again is another. @return false if there's no such task. */
  public boolean disableMail(String username, String taskId) throws IOException {
    UserNoteStore store = noteStores.getStore(username);
    String old;
    synchronized (store) {
      NoteMeta head = store.get(taskId);
      if (head == null) return false;
      old = head.options().get(TaskOptions.MAIL);
      if (old == null) return true;
      store.commitMeta(taskId, new MetaWrite(null, null, null, null, null, List.of(TaskOptions.MAIL)));
    }
    synchronized (mailLock) {
      if (mails != null) mails.remove(old);
    }
    return true;
  }

  /**
   * The task mail to {@code id} goes under, checked against the task as it is now: the index may
   * still have a deleted one, or one whose address changed. Whether its user still exists is the
   * caller's to check.
   *
   * @return null if there's none.
   */
  public MailTarget findMail(String id) throws IOException {
    MailTarget target;
    synchronized (mailLock) {
      if (mails == null) mails = indexMails();
      target = mails.get(id);
    }
    if (target == null) return null;
    UserNoteStore store = noteStores.getStore(target.username());
    synchronized (store) {
      NoteMeta meta = store.get(target.taskId());
      return meta == null || meta.deleted() || !id.equals(meta.options().get(TaskOptions.MAIL)) ? null : target;
    }
  }

  private Map<String, MailTarget> indexMails() throws IOException {
    Map<String, MailTarget> index = new HashMap<>();
    for (String username : noteStores.usernamesWithData()) {
      UserNoteStore store = noteStores.getStore(username);
      synchronized (store) {
        for (NoteMeta task : store.list()) {
          String id = task.options().get(TaskOptions.MAIL);
          if (id != null) index.put(id, new MailTarget(username, task.id()));
        }
      }
    }
    return index;
  }

  /**
   * A new task, open, with {@code text}, under {@code parentId}: with no rank, after those that have
   * one (see TaskTree.ts).
   *
   * @return its ID.
   */
  public String addMailed(String username, String parentId, String text) throws IOException {
    String id = UUID.randomUUID().toString();
    UserNoteStore store = noteStores.getStore(username);
    try {
      synchronized (store) {
        Map<String, String> options = new HashMap<>(templated(store, parentId));
        if (!TaskOptions.ROOT.equals(parentId)) options.put(TaskOptions.PARENT, parentId);
        store.commit(id, 0, new NoteWrite(text, false, null, "mail", null, null, options));
      }
    } catch (StaleRevisionException e) {
      throw new IllegalStateException("A new task's ID was taken", e);
    }
    return id;
  }

  /**
   * The options a task under {@code parentId} takes from its template: the nearest above with one,
   * the root task's otherwise. A deleted task above, or none, is the top level: as TaskTree.ts has it.
   */
  static Map<String, String> templated(UserNoteStore store, String parentId) throws IOException {
    Set<String> seen = new HashSet<>();
    String at = parentId;
    NoteMeta meta = null;
    while (seen.add(at)) {
      meta = store.get(at);
      if (meta == null || meta.deleted()) {
        at = TaskOptions.ROOT;
        continue;
      }
      if ("true".equals(meta.options().get(TaskOptions.TEMPLATE)) || at.equals(TaskOptions.ROOT)) break;
      at = meta.options().getOrDefault(TaskOptions.PARENT, TaskOptions.ROOT);
    }
    Map<String, String> options = new HashMap<>();
    if (meta == null || meta.deleted() || !"true".equals(meta.options().get(TaskOptions.TEMPLATE))) return options;
    for (String key : TaskOptions.TEMPLATED) {
      String value = meta.options().get(TaskOptions.TEMPLATE_PREFIX + key);
      if (value != null) options.put(key, value);
    }
    return options;
  }

  /** The root task has options only: no text, and it can't be deleted. */
  @Override
  public PushResult push(String username, String deviceId, NoteChange change) throws IOException {
    if (TaskOptions.ROOT.equals(change.noteId())) return rootRefused(change.changeId());
    return super.push(username, deviceId, change);
  }

  /** The root task isn't under another, nor completed. */
  @Override
  public PushResult pushMeta(String username, String deviceId, MetaChange change, Long knownSeq) throws IOException {
    if (TaskOptions.ROOT.equals(change.noteId()) && change.setOptions() != null
        && Stream.of(TaskOptions.PARENT, TaskOptions.RANK, TaskOptions.DONE).anyMatch(change.setOptions()::containsKey)) {
      return rootRefused(change.changeId());
    }
    return super.pushMeta(username, deviceId, change, knownSeq);
  }

  private static PushResult rootRefused(String changeId) {
    return new PushResult(changeId, PushStatus.REJECTED, RejectReason.INVALID, "The root task can't be changed that way.", null, null);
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
      if (task.id().equals(TaskOptions.ROOT)) continue;
      // One whose parent was deleted isn't the root's, though the app shows it there: nobody put it there.
      children.computeIfAbsent(task.options().getOrDefault(TaskOptions.PARENT, TaskOptions.ROOT), id -> new ArrayList<>()).add(task);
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
    if (key.startsWith(TaskOptions.TEMPLATE_PREFIX)) {
      String templated = key.substring(TaskOptions.TEMPLATE_PREFIX.length());
      return TaskOptions.TEMPLATED.contains(templated) && invalidOption(templated, value) == null ? null : "Invalid value for option " + key + ".";
    }
    boolean valid = switch (key) {
      case TaskOptions.PARENT -> !value.equals(TaskOptions.ROOT) && UserNoteStore.NOTE_ID_PATTERN.matcher(value).matches();
      case TaskOptions.RANK, TaskOptions.STARRED_RANK -> RANK_PATTERN.matcher(value).matches();
      case TaskOptions.DONE -> isInstant(value);
      case TaskOptions.DUE -> isDue(value);
      case TaskOptions.LIST -> value.equals("true") || value.equals("folder");
      case TaskOptions.STARRED, TaskOptions.COUNT_DEEP, TaskOptions.HIDE_COUNT, TaskOptions.SECTIONS, TaskOptions.TEMPLATE, TaskOptions.TEMPLATE_FOLDERS, TaskOptions.DURATIONS, TaskOptions.EFFORTS -> value.equals("true");
      case TaskOptions.DURATION -> DURATION_PATTERN.matcher(value).matches();
      case TaskOptions.EFFORT -> EFFORT_PATTERN.matcher(value).matches() && Double.parseDouble(value) > 0;
      case TaskOptions.COUNT -> TaskOptions.COUNT_VALUES.contains(value);
      case TaskOptions.ICON -> isIcon(value);
      case TaskOptions.WHEN_DONE -> TaskOptions.WHEN_DONE_VALUES.contains(value);
      default -> !TaskOptions.BUTTONS.contains(key) || value.equals("true");
    };
    return valid ? null : "Invalid value for option " + key + ".";
  }

  /**
   * Short, with no space and no control character. No letter or digit either, but in a keycap (1️⃣):
   * what's left is close enough to an emoji, which the web app's picker gives anyway.
   */
  private static boolean isIcon(String value) {
    if (value.isEmpty() || value.length() > 32) return false;
    boolean keycap = value.indexOf('\u20E3') >= 0;
    return value.codePoints().noneMatch((c) -> Character.isWhitespace(c) || Character.isISOControl(c) || Character.isSpaceChar(c)
        || (!keycap && Character.isLetterOrDigit(c)));
  }

  private static boolean isDue(String value) {
    try {
      if (value.length() == 10) LocalDate.parse(value);
      else if (value.length() == 16) LocalDateTime.parse(value);
      else return false;
      return true;
    } catch (DateTimeParseException e) {
      return false;
    }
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
