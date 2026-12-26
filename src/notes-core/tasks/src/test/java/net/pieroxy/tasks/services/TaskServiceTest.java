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
    SettingsService settings = new SettingsService(new Configuration(), new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    NoteStoreService users = new NoteStoreService();
    service = new TaskService();
    ServiceProvider provider = new ServiceProvider(settings, new SessionService(), new ClientGuardService(), users, service,
        new FontService(), new WebServerService(new TasksWebApp()), new SecondFactorService(), new BackupService(), new MailInService());
    users.init(provider);
    service.init(provider);
    stores = users.forApp(TaskService.FOLDER);
    for (String id : List.of(A, B, C)) {
      service.push("alice", "laptop", new NoteChange("new-" + id, id, 0, null, id, null, Hashes.sha256(id), false, null));
    }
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

  @Test
  public void invalidValuesAreRefused() throws IOException {
    for (Map<String, String> options : List.of(Map.of("parent", ""), Map.of("parent", "nope"), Map.of("rank", ""), Map.of("rank", "a0"),
        Map.of("rank", "é"), Map.of("done", "true"), Map.of("done", "2026-12-26"), Map.of("whenDone", "explode"))) {
      assertEquals(options.toString(), RejectReason.INVALID, set(A, options).reason());
    }
    assertEquals(Map.of(), options(A));
    assertEquals("as JavaScript writes it", PushStatus.APPLIED, set(A, Map.of("done", "2026-12-26T12:00:00.123Z")).status());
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
