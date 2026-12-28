package net.pieroxy.nullbird.api;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.pieroxy.nullbird.utils.Hashes;
import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assert.fail;

/** The Tasks app beside Notes: same server, same accounts, its own port and logins. */
public class TasksAppTest {
  private static final Map<String, String> ALICE = Map.of("alice", "alice-password");

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TestServer server;

  @After
  public void tearDown() {
    if (server != null) server.close();
  }

  private TestServer withTasks() throws Exception {
    return server = new TestServer(tmp.getRoot(), ALICE, Set.of(), 0, 0);
  }

  @Test
  public void offWithoutAPort() throws Exception {
    server = new TestServer(tmp.getRoot(), ALICE);

    assertTrue(new File(tmp.getRoot(), "data/webapp-ui").exists());
    assertFalse(new File(tmp.getRoot(), "data/webapp-tasks-ui").exists());
  }

  @Test
  public void theSameAccountLogsInToEachAppOnItsOwn() throws Exception {
    TestServer.Client notes = withTasks().client().login("alice", "alice-password");
    TestServer.Client tasks = server.tasksClient(notes);
    assertFalse("logged in to Notes only", tasks.loggedIn());

    tasks.login("alice", "alice-password");

    assertTrue(tasks.loggedIn());
    assertTrue("a login to Tasks leaves the one to Notes", notes.loggedIn());
    assertNotEquals(notes.sessionCookie(), tasks.sessionCookie());

    assertEquals(200, notes.post("Logout", "{}").status());
    assertFalse(notes.loggedIn());
    assertTrue("logged out of Notes only", tasks.loggedIn());
  }

  @Test
  public void notesOwnApiAndPagesArentInTasks() throws Exception {
    TestServer.Client notes = withTasks().client().login("alice", "alice-password");
    TestServer.Client tasks = server.tasksClient(notes).login("alice", "alice-password");

    assertEquals(200, notes.post("Vault", "{}").status());
    assertEquals(404, tasks.post("Vault", "{}").status());
    assertEquals(200, notes.rawBytes("/export?user=alice").statusCode());
    assertEquals(404, tasks.rawBytes("/export?user=alice").statusCode());
    assertEquals("shared", 200, tasks.get("Version", "{}").status());
    String csp = tasks.raw("/").headers().firstValue("Content-Security-Policy").orElseThrow();
    assertTrue(csp, csp.endsWith("; trusted-types notes-sw notes-paste"));
  }

  private static final String ID = "11111111-1111-4111-8111-111111111111";

  private static final String ROOT = "00000000-0000-0000-0000-000000000000";

  private static String push(String changeId, int baseRevision, String text, String tag) {
    return "{\"deviceId\":\"d\",\"changes\":[{\"changeId\":\"" + changeId + "\",\"noteId\":\"" + ID + "\",\"baseRevision\":" + baseRevision
        + ",\"deleted\":false,\"content\":\"" + text + "\",\"contentHash\":\"" + Hashes.sha256(text) + "\"}],"
        + "\"metaChanges\":[{\"changeId\":\"m-" + changeId + "\",\"noteId\":\"" + ID + "\",\"addTags\":[\"" + tag + "\"]}]}";
  }

  /** The only item {@code client}'s app has, the root task aside: its title and tags. */
  private static String only(TestServer.Client client) throws Exception {
    List<JsonObject> items = client.get("Changes", "{\"since\":0}").result().getAsJsonArray("notes").asList().stream()
        .map(JsonElement::getAsJsonObject).filter(item -> !item.get("id").getAsString().equals(ROOT)).toList();
    assertEquals(1, items.size());
    return items.get(0).get("title").getAsString() + " " + items.get(0).get("tags");
  }

  @Test
  public void twoDevicesSyncTasks() throws Exception {
    TestServer.Client laptop = withTasks().tasksClient(server.client()).login("alice", "alice-password");
    TestServer.Client phone = server.tasksClient(server.client()).login("alice", "alice-password");
    JsonArray first = phone.get("Changes", "{\"since\":0}").result().getAsJsonArray("notes");
    assertEquals("the root task", 1, first.size());
    assertEquals(ROOT, first.get(0).getAsJsonObject().get("id").getAsString());

    CompletableFuture<TestServer.Response> poll = phone.getAsync("Changes", "{\"since\":1,\"wait\":true}");
    laptop.post("Push", push("c1", 0, "Buy milk", "home"));
    assertEquals("the phone is told", 1, poll.get(10, TimeUnit.SECONDS).result().getAsJsonArray("notes").size());

    phone.post("Push", push("c2", 1, "Buy oat milk", "shop"));
    assertEquals("Buy oat milk [\"home\",\"shop\"]", only(laptop));
    assertEquals(1, laptop.post("RenameTag", "{\"from\":\"home\",\"to\":\"house\"}").result().getAsJsonArray("noteIds").size());
    assertTrue(only(phone).contains("house"));
  }

  private static String move(String changeId, String id, String parent) {
    return "{\"deviceId\":\"d\",\"changes\":[],\"metaChanges\":[{\"changeId\":\"" + changeId + "\",\"noteId\":\"" + id
        + "\",\"setOptions\":{\"parent\":\"" + parent + "\"}}]}";
  }

  @Test
  public void anotherDeviceNeverGetsNewTasksWithoutTheirParent() throws Exception {
    TestServer.Client laptop = withTasks().tasksClient(server.client()).login("alice", "alice-password");
    TestServer.Client phone = server.tasksClient(server.client()).login("alice", "alice-password");
    laptop.post("Push", push("list", 0, "Groceries", "home"));
    CompletableFuture<TestServer.Response> poll = phone.getAsync("Changes", "{\"since\":3,\"wait\":true}");
    Thread.sleep(300);

    List<String> texts = new ArrayList<>();
    List<String> parents = new ArrayList<>();
    for (int i = 10; i < 60; i++) {
      String id = "222222" + i + ID.substring(8);
      texts.add("{\"changeId\":\"t" + i + "\",\"noteId\":\"" + id + "\",\"baseRevision\":0,\"deleted\":false,\"content\":\"x\",\"contentHash\":\""
          + Hashes.sha256("x") + "\"}");
      parents.add("{\"changeId\":\"p" + i + "\",\"noteId\":\"" + id + "\",\"setOptions\":{\"parent\":\"" + ID + "\"}}");
    }
    laptop.post("Push", "{\"deviceId\":\"d\",\"changes\":" + texts + ",\"metaChanges\":" + parents + "}");

    JsonArray items = poll.get(10, TimeUnit.SECONDS).result().getAsJsonArray("notes");
    assertEquals("all at once", 50, items.size());
    for (JsonElement item : items) assertEquals(ID, item.getAsJsonObject().getAsJsonObject("options").get("parent").getAsString());
  }

  @Test
  public void twoDevicesMoveTasksIntoEachOther() throws Exception {
    TestServer.Client laptop = withTasks().tasksClient(server.client()).login("alice", "alice-password");
    TestServer.Client phone = server.tasksClient(server.client()).login("alice", "alice-password");
    String other = ID.replace('1', '2');
    laptop.post("Push", push("c1", 0, "One", "home"));
    laptop.post("Push", push("c2", 0, "Two", "home").replace(ID, other));

    JsonObject first = laptop.post("Push", move("m1", ID, other)).result().getAsJsonArray("metaResults").get(0).getAsJsonObject();
    JsonObject second = phone.post("Push", move("m2", other, ID)).result().getAsJsonArray("metaResults").get(0).getAsJsonObject();

    assertEquals(other, first.getAsJsonObject("note").getAsJsonObject("options").get("parent").getAsString());
    assertEquals("no error to show: the phone gets the task as it is", "APPLIED", second.get("status").getAsString());
    assertFalse(second.getAsJsonObject("note").getAsJsonObject("options").has("parent"));
  }

  @Test
  public void notesAndTasksNeverMix() throws Exception {
    TestServer.Client notes = withTasks().client().login("alice", "alice-password");
    TestServer.Client tasks = server.tasksClient(notes).login("alice", "alice-password");
    notes.post("Push", push("c1", 0, "A note", "noted"));
    // Even with the same IDs.
    tasks.post("Push", push("c1", 0, "A task", "todo"));

    assertEquals("A note [\"noted\"]", only(notes));
    assertEquals("A task [\"todo\"]", only(tasks));
    notes.post("RenameTag", "{\"from\":\"noted\",\"to\":\"todo\"}");
    notes.post("DeleteTag", "{\"tag\":\"todo\"}");
    assertEquals("A note []", only(notes));
    assertEquals("A task [\"todo\"]", only(tasks));
    assertNotEquals(notes.get("Changes", "{\"since\":0}").result().get("storeId"), tasks.get("Changes", "{\"since\":0}").result().get("storeId"));
    assertTrue(new File(tmp.getRoot(), "data/users/alice/notes/" + ID + "/content.txt").isFile());
    assertTrue(new File(tmp.getRoot(), "data/users/alice/tasks/" + ID + "/content.txt").isFile());
  }

  @Test
  public void aPortBothWantOrThatIsntOneFailsTheStartup() throws Exception {
    for (int[] ports : new int[][] {{8080, 8080}, {8080, -1}, {8080, 65536}}) {
      try {
        new TestServer(tmp.getRoot(), ALICE, Set.of(), ports[0], ports[1]).close();
        fail("Started with Tasks on port " + ports[1]);
      } catch (IllegalStateException e) {
        assertTrue(e.getMessage(), e.getMessage().startsWith("config.json: ") && e.getMessage().contains("Tasks"));
      }
    }
  }

  @Test
  public void aTasksPortAlreadyInUseIsNamedAndFreesNotes() throws Exception {
    int notesPort;
    try (ServerSocket free = new ServerSocket(0)) {
      notesPort = free.getLocalPort();
    }
    try (ServerSocket taken = new ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))) {
      new TestServer(tmp.getRoot(), ALICE, Set.of(), notesPort, taken.getLocalPort()).close();
      fail("Started on a port already in use");
    } catch (IllegalStateException e) {
      assertTrue(e.getMessage(), e.getMessage().contains("Address already in use"));
      assertFalse("names the port of Tasks, not of Notes: " + e.getMessage(), e.getMessage().contains(" on port " + notesPort + ":"));
      assertTrue(e.getMessage(), e.getMessage().contains(" on port "));
    }
    new ServerSocket(notesPort, 50, InetAddress.getByName("127.0.0.1")).close();
  }
}
