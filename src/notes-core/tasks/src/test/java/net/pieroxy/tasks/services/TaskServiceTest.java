package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.services.AppStores;
import net.pieroxy.nullbird.services.BackupService;
import net.pieroxy.nullbird.services.ClientGuardService;
import net.pieroxy.nullbird.services.FontService;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.SecondFactorService;
import net.pieroxy.nullbird.services.ServiceProvider;
import net.pieroxy.nullbird.services.SessionService;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.services.WebServerService;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.MetaChange;
import net.pieroxy.nullbird.sync.NoteChange;
import net.pieroxy.nullbird.sync.PushResult;
import net.pieroxy.nullbird.sync.PushStatus;
import net.pieroxy.nullbird.sync.RejectReason;
import net.pieroxy.nullbird.utils.Hashes;

import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertEquals;

public class TaskServiceTest {
  private static final String A = id(1);
  private static final String B = id(2);
  private static final String C = id(3);
  private static final String NOON = "2026-12-26T12:00:00Z";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TaskService service;
  private AppStores stores;
  private int changeCount;

  private static String id(int n) {
    return String.format("%08x-0000-4000-8000-%012x", n, n);
  }

  @Before
  public void setUp() throws IOException {
    setUpServices();
    for (String id : List.of(A, B, C)) {
      service.push("alice", "laptop", new NoteChange("new-" + id, id, 0, null, id, null, Hashes.sha256(id), false, null));
    }
  }

  private void setUpServices() {
    SettingsService settings = new SettingsService(new Configuration(), new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    NoteStoreService users = new NoteStoreService();
    service = new TaskService();
    ServiceProvider provider = new ServiceProvider(settings, new SessionService(), new ClientGuardService(), users, service,
        new FontService(), new WebServerService(new TasksWebApp()), new SecondFactorService(), new BackupService(), new MailInService(), new MailToTaskService());
    users.init(provider);
    service.init(provider);
    stores = users.forApp(TaskService.FOLDER);
  }

  @After
  public void tearDown() {
    service.destroy();
  }

  private PushResult set(String id, Map<String, String> options) throws IOException {
    return service.pushMeta("alice", "laptop", new MetaChange("change-" + ++changeCount, id, null, null, options, null));
  }

  private PushResult unset(String id, String key) throws IOException {
    return service.pushMeta("alice", "laptop", new MetaChange("change-" + ++changeCount, id, null, null, null, List.of(key)));
  }

  private void delete(String id) throws IOException {
    NoteMeta head = stores.getStore("alice").get(id);
    service.push("alice", "laptop", new NoteChange("delete-" + id, id, head.revision(), null, null, null, null, true, null));
  }

  private Map<String, String> options(String id) throws IOException {
    return stores.getStore("alice").get(id).options();
  }

  @Test
  public void propertiesChangedOnTwoDevicesAreAllKept() throws IOException {
    set(A, Map.of("parent", B, "rank", "V"));
    set(A, Map.of("done", NOON));
    assertEquals(Map.of("parent", B, "rank", "V", "done", NOON), options(A));

    set(A, Map.of("rank", "k"));
    assertEquals("the last one wins", "k", options(A).get("rank"));
    unset(A, "done");
    unset(A, "parent");
    assertEquals(Map.of("rank", "k"), options(A));
  }

  private void expect(String message, Instant now, String... left) throws IOException {
    service.deleteExpired(now);
    assertEquals(message, List.of(left), stores.getStore("alice").list().stream().filter(task -> !task.deleted()).map(NoteMeta::id)
        .filter(id -> !id.equals(TaskOptions.ROOT)).sorted().toList());
  }

  @Test
  public void aDayAfterItsCompletionATaskIsDeletedWhereItsParentSaysSo() throws IOException {
    Instant dayLater = Instant.parse(NOON).plus(Duration.ofDays(1));
    set(B, Map.of("parent", A, "done", NOON));
    set(C, Map.of("done", NOON));
    expect("nothing says so", dayLater, A, B, C);
    set(A, Map.of("whenDone", "move"));
    expect("only shown apart", dayLater, A, B, C);

    set(A, Map.of("whenDone", "expire"));
    expect("not a day yet", dayLater.minusSeconds(1), A, B, C);
    unset(B, "done");
    expect("open again", dayLater, A, B, C);
    set(B, Map.of("done", NOON));
    expect("neither its parent, nor one at the top level", dayLater, A, C);
    set(TaskOptions.ROOT, Map.of("whenDone", "expire"));
    expect("the top level says so too", dayLater, A);
  }

  @Test
  public void aCompletedTaskWaitsForThoseUnderIt() throws IOException {
    Instant dayLater = Instant.parse(NOON).plus(Duration.ofDays(1));
    set(A, Map.of("whenDone", "expire"));
    set(B, Map.of("parent", A, "done", NOON));
    set(C, Map.of("parent", B));
    expect("one is open", dayLater, A, B, C);
    set(C, Map.of("done", "2026-12-26T18:00:00Z"));
    expect("done later", dayLater, A, B, C);
    expect("together", dayLater.plus(Duration.ofHours(6)), A);
  }

  @Test
  public void nothingExpiresUnderADeletedTask() throws IOException {
    set(A, Map.of("whenDone", "expire"));
    set(B, Map.of("parent", A, "done", NOON));
    set(TaskOptions.ROOT, Map.of("whenDone", "expire"));
    delete(A);
    expect("at the top level, as the app shows it", Instant.parse(NOON).plus(Duration.ofDays(2)), B, C);
  }

  @Test
  public void everyoneHasARootTaskWithOptionsOnly() throws IOException {
    NoteMeta root = stores.getStore("alice").get(TaskOptions.ROOT);
    assertEquals(PushStatus.APPLIED, set(TaskOptions.ROOT, Map.of("whenDone", "move", "showClear", "true")).status());
    for (Map<String, String> options : List.of(Map.of("parent", A), Map.of("rank", "V"), Map.of("done", NOON, "whenDone", "delete"))) {
      assertEquals(options.toString(), RejectReason.INVALID, set(TaskOptions.ROOT, options).reason());
    }
    delete(TaskOptions.ROOT);
    service.push("alice", "laptop", new NoteChange("text", TaskOptions.ROOT, root.revision(), null, "Home", null, Hashes.sha256("Home"), false, null));
    NoteMeta after = stores.getStore("alice").get(TaskOptions.ROOT);
    assertEquals(root.revision(), after.revision());
    Map<String, String> expected = new HashMap<>(TaskOptions.ROOT_TEMPLATE);
    expected.putAll(Map.of("whenDone", "move", "showClear", "true"));
    assertEquals(expected, after.options());
  }

  @Test
  public void tasksFromBeforeTheRootTaskGetIt() throws IOException {
    java.nio.file.Path users = tmp.getRoot().toPath().resolve("users");
    // A user with data and no root, as before it.
    stores.setOnCreated((username, store) -> {});
    stores.getStore("bob");
    assertEquals(null, stores.getStore("bob").get(TaskOptions.ROOT));
    assertEquals(true, java.nio.file.Files.isDirectory(users.resolve("bob/tasks")));

    // A root from before its template.
    unset(TaskOptions.ROOT, "template");
    unset(TaskOptions.ROOT, "template-whenDone");

    service.destroy();
    setUpServices();
    assertEquals(TaskOptions.ROOT_TEMPLATE, stores.getStore("bob").get(TaskOptions.ROOT).options());
    assertEquals(TaskOptions.ROOT_TEMPLATE, options(TaskOptions.ROOT));
    assertEquals("only once", 1, stores.getStore("alice").get(TaskOptions.ROOT).revision());
  }

  @Test
  public void aNewTaskTakesTheNearestTemplateAboveElseTheRootTasks() throws IOException {
    set(A, Map.of("template", "true", "template-count", "ring", "template-showHide", "true", "count", "percent"));
    set(B, Map.of("parent", A));
    set(C, Map.of("parent", B));
    UserNoteStore store = stores.getStore("alice");
    assertEquals(Map.of("count", "ring", "showHide", "true"), TaskService.templated(store, C));
    assertEquals(Map.of("count", "ring", "showHide", "true"), TaskService.templated(store, A));
    assertEquals(Map.of("whenDone", "move"), TaskService.templated(store, TaskOptions.ROOT));
    assertEquals("a parent that's gone: the top level", Map.of("whenDone", "move"), TaskService.templated(store, id(9)));
    delete(A);
    assertEquals(Map.of("whenDone", "move"), TaskService.templated(store, C));
  }

  @Test
  public void invalidValuesAreRefused() throws IOException {
    for (Map<String, String> options : List.of(Map.of("parent", ""), Map.of("parent", "nope"), Map.of("parent", TaskOptions.ROOT), Map.of("rank", ""), Map.of("rank", "a0"),
        Map.of("rank", "é"), Map.of("done", "true"), Map.of("done", "2026-12-26"), Map.of("starred", "yes"), Map.of("starredRank", "a0"),
        Map.of("due", "2026-12-32"), Map.of("list", "yes"), Map.of("count", "open"), Map.of("countDeep", "1"), Map.of("icon", "a"),
        Map.of("icon", "🛒 x"), Map.of("template", "yes"), Map.of("duration", "0"), Map.of("duration", "1.5"), Map.of("effort", "0"), Map.of("effort", "1.234"),
        Map.of("durations", "1"), Map.of("count", "none"), Map.of("templateFolders", "1"), Map.of("sections", "yes"), Map.of("hideCount", "yes"), Map.of("template-whenDone", "explode"), Map.of("template-icon", "🛒"),
        Map.of("due", "2026-12-30T09:00:00"), Map.of("due", "2026-12-30 09:00"), Map.of("whenDone", "explode"), Map.of("showClear", "yes"))) {
      assertEquals(options.toString(), RejectReason.INVALID, set(A, options).reason());
    }
    assertEquals(Map.of(), options(A));
    assertEquals("as JavaScript writes it", PushStatus.APPLIED, set(A, Map.of("done", "2026-12-26T12:00:00.123Z")).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("starred", "true", "starredRank", "V00V")).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("due", "2026-12-30")).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("list", "true", "count", "ring", "countDeep", "true")).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("template", "true", "template-count", "ring", "template-showHide", "true")).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("durations", "true", "efforts", "true", "template-durations", "true", "duration", "90", "effort", "0.5", "hideCount", "true")).status());
    assertEquals(PushStatus.APPLIED, set(B, Map.of("list", "folder", "templateFolders", "true", "sections", "true")).status());
    for (String icon : List.of("🛒", "👨‍👩‍👧", "🇫🇷", "1️⃣")) assertEquals(icon, PushStatus.APPLIED, set(A, Map.of("icon", icon)).status());
    assertEquals(PushStatus.APPLIED, set(A, Map.of("due", "2026-12-30T09:00")).status());
    for (String key : TaskOptions.BUTTONS) assertEquals(key, PushStatus.APPLIED, set(A, Map.of(key, "true")).status());
    for (String value : TaskOptions.WHEN_DONE_VALUES) assertEquals(value, PushStatus.APPLIED, set(A, Map.of("whenDone", value)).status());
  }

  @Test
  public void theSecondOfTwoMovesIntoEachOtherIsIgnored() throws IOException {
    set(B, Map.of("rank", "V"));
    set(A, Map.of("parent", B, "rank", "V"));
    PushResult second = set(B, Map.of("parent", A, "rank", "k"));

    assertEquals(PushStatus.APPLIED, second.status());
    assertEquals("back where it was", Map.of("rank", "V"), second.note().options());
    assertEquals(B, options(A).get("parent"));
  }

  @Test
  public void theRestOfAChangeWithAnIgnoredMoveApplies() throws IOException {
    set(A, Map.of("parent", B));
    service.pushMeta("alice", "phone", new MetaChange("phone-1", B, List.of("home"), null, Map.of("parent", A, "rank", "k", "done", NOON), null));

    assertEquals(Map.of("done", NOON), options(B));
    assertEquals(List.of("home"), stores.getStore("alice").get(B).tags());
  }

  @Test
  public void noLongerLoopEither() throws IOException {
    set(A, Map.of("parent", B));
    set(B, Map.of("parent", C));
    set(C, Map.of("parent", A));
    assertEquals(Map.of(), options(C));

    set(A, Map.of("parent", A));
    assertEquals("nor under itself", B, options(A).get("parent"));

    unset(B, "parent");
    set(C, Map.of("parent", A));
    assertEquals("not a loop any more", A, options(C).get("parent"));
  }

  @Test
  public void noLoopThroughADeletedTask() throws IOException {
    set(A, Map.of("parent", B));
    set(B, Map.of("parent", C));
    delete(B);

    set(C, Map.of("parent", A));
    assertEquals("B may be restored", Map.of(), options(C));
  }

  @Test
  public void aParentTheServerDoesntHaveIsKept() throws IOException {
    String unknown = id(9);
    set(A, Map.of("parent", unknown));
    assertEquals(unknown, options(A).get("parent"));

    // Then it comes, itself under A.
    service.push("alice", "laptop", new NoteChange("late", unknown, 0, null, "x", null, Hashes.sha256("x"), false, null));
    set(unknown, Map.of("parent", A));
    assertEquals(Map.of(), options(unknown));
  }
}
