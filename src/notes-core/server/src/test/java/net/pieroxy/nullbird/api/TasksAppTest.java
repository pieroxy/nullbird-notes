package net.pieroxy.nullbird.api;

import org.junit.After;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.util.Map;
import java.util.Set;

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

    assertEquals(200, notes.get("ServerInfo", "{}").status());
    assertEquals(404, tasks.get("ServerInfo", "{}").status());
    assertEquals(200, notes.rawBytes("/export?user=alice").statusCode());
    assertEquals(404, tasks.rawBytes("/export?user=alice").statusCode());
    assertEquals("shared", 200, tasks.get("Version", "{}").status());
    String csp = tasks.raw("/").headers().firstValue("Content-Security-Policy").orElseThrow();
    assertTrue(csp, csp.endsWith("; trusted-types notes-sw"));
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
