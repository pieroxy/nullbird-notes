package net.pieroxy.nullbird.api;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import net.pieroxy.nullbird.utils.Hashes;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** The mail-to-task endpoints through HTTP, and the SMTP server accepting those addresses next to mail-to-note's. */
public class MailToTaskApiTest {
  private static final String LIST = "11111111-1111-4111-8111-111111111111";
  private static final String ROOT = "00000000-0000-0000-0000-000000000000";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TestServer server;
  private TestServer.Client notes;
  private TestServer.Client tasks;
  private int port;

  @Before
  public void setUp() throws Exception {
    server = new TestServer(tmp.getRoot(), Map.of("alice", "alice-password", "bob", "bob-password"), Set.of("alice"), 0, 0);
    notes = server.client().login("alice", "alice-password");
    tasks = server.tasksClient(notes).login("alice", "alice-password");
    try (ServerSocket probe = new ServerSocket(0)) {
      port = probe.getLocalPort();
    }
    tasks.post("Push", "{\"deviceId\":\"d\",\"changes\":[{\"changeId\":\"c1\",\"noteId\":\"" + LIST + "\",\"baseRevision\":0,\"deleted\":false,"
        + "\"content\":\"Groceries\",\"contentHash\":\"" + Hashes.sha256("Groceries") + "\"}],\"metaChanges\":[]}");
  }

  @After
  public void tearDown() {
    server.close();
  }

  private void activateMailIn() throws Exception {
    JsonObject result = notes.post("AdminSaveMailIn", "{\"hostname\":\"mx.example.com\",\"smtpBindAddress\":\"127.0.0.1\",\"smtpPort\":" + port + ","
        + "\"smtpProxyProtocol\":false,\"smtpTimeoutSeconds\":60,\"maxConnections\":50,\"acceptedDomains\":[\"notes.example.com\"],"
        + "\"allowedFrom\":[],\"maxMessageSizeBytes\":2000000,\"certFile\":\"\",\"chainFile\":\"\",\"keyFile\":\"\"}").result();
    assertTrue(result.toString(), result.get("ok").getAsBoolean());
  }

  private TestServer.Response setMail(TestServer.Client client, String taskId, boolean on) throws Exception {
    return client.post("SetTaskMail", "{\"taskId\":\"" + taskId + "\",\"on\":" + on + "}");
  }

  private String enable(String taskId) throws Exception {
    return setMail(tasks, taskId, true).result().get("mail").getAsString();
  }

  /** The tasks but the root, by ID. */
  private Map<String, JsonObject> tasks() throws Exception {
    Map<String, JsonObject> byId = new java.util.HashMap<>();
    for (JsonElement each : tasks.get("Changes", "{\"since\":0}").result().getAsJsonArray("notes")) {
      JsonObject task = each.getAsJsonObject();
      if (!task.get("id").getAsString().equals(ROOT)) byId.put(task.get("id").getAsString(), task);
    }
    return byId;
  }

  private static JsonObject options(JsonObject task) {
    return task.has("options") ? task.getAsJsonObject("options") : new JsonObject();
  }

  @Test
  public void nothingWhileTheServerDoesntReceiveMail() throws Exception {
    assertFalse(tasks.get("TaskMail", "{}").result().has("domain"));
    TestServer.Response response = setMail(tasks, LIST, true);
    assertEquals(400, response.status());
    assertTrue(response.body(), response.body().contains("receive mail"));
  }

  @Test
  public void aMailBecomesAnOpenTaskLastInItsList() throws Exception {
    activateMailIn();
    assertEquals("notes.example.com", tasks.get("TaskMail", "{}").result().get("domain").getAsString());
    String id = enable(LIST);
    assertEquals(id, UUID.fromString(id).toString());
    assertEquals("the same, asked again", id, enable(LIST));
    assertEquals(id, options(tasks().get(LIST)).get("mail").getAsString());

    assertEquals(List.of("250", "250"), mail(List.of("<" + id.toUpperCase() + "@notes.example.com>"), "Subject: Milk\r\n\r\nOat, if they have it"));

    List<JsonObject> mailed = tasks().values().stream().filter(task -> !task.get("id").getAsString().equals(LIST)).toList();
    assertEquals(1, mailed.size());
    assertEquals("Milk", mailed.get(0).get("title").getAsString());
    JsonObject options = options(mailed.get(0));
    assertEquals(LIST, options.get("parent").getAsString());
    assertFalse("after the ranked ones", options.has("rank"));
    assertFalse("open", options.has("done"));
    assertEquals("the root task's template", "move", options.get("whenDone").getAsString());
  }

  @Test
  public void theHomeListHasAnAddressToo() throws Exception {
    activateMailIn();
    String id = enable(ROOT);
    mail(List.of("<" + id + "@notes.example.com>"), "Subject: Call Jane\r\n\r\n");

    JsonObject mailed = tasks().values().stream().filter(task -> task.get("title").getAsString().equals("Call Jane")).findFirst().orElseThrow();
    assertFalse("at the top level", options(mailed).has("parent"));
  }

  @Test
  public void onlyTheAddressesOfTasksThereAreAccepted() throws Exception {
    activateMailIn();
    String id = enable(LIST);
    assertEquals(List.of("550", "550"), rcpt("<" + UUID.randomUUID() + "@notes.example.com>", "<not-an-id@notes.example.com>"));

    tasks.post("Push", "{\"deviceId\":\"d\",\"changes\":[{\"changeId\":\"c2\",\"noteId\":\"" + LIST + "\",\"baseRevision\":1,\"deleted\":true}],"
        + "\"metaChanges\":[]}");
    assertEquals("its task deleted", List.of("550"), rcpt("<" + id + "@notes.example.com>"));
    assertEquals(404, setMail(tasks, LIST, true).status());
  }

  @Test
  public void offItsAddressStopsWorkingAndOnAgainItsAnother() throws Exception {
    activateMailIn();
    String id = enable(LIST);
    assertEquals(200, setMail(tasks, LIST, false).status());
    assertNull(options(tasks().get(LIST)).get("mail"));
    assertEquals(List.of("550"), rcpt("<" + id + "@notes.example.com>"));

    String again = enable(LIST);
    assertNotEquals(id, again);
    assertEquals(List.of("250", "250"), rcpt("<" + again + "@notes.example.com>"));
  }

  @Test
  public void onlyTheServerSetsTheAddress() throws Exception {
    activateMailIn();
    String id = enable(LIST);
    String other = UUID.randomUUID().toString();
    tasks.post("Push", "{\"deviceId\":\"d\",\"changes\":[],\"metaChanges\":[{\"changeId\":\"m1\",\"noteId\":\"" + LIST
        + "\",\"setOptions\":{\"mail\":\"" + other + "\"}},{\"changeId\":\"m2\",\"noteId\":\"" + LIST + "\",\"unsetOptions\":[\"mail\"]}]}");
    assertEquals(id, options(tasks().get(LIST)).get("mail").getAsString());

    TestServer.Client bob = server.tasksClient(server.client()).login("bob", "bob-password");
    assertEquals("not bob's task", 404, setMail(bob, LIST, true).status());
  }

  /** Each recipient's reply code in one transaction; then, if one was accepted, DATA's for a short message. */
  private List<String> rcpt(String... recipients) throws IOException {
    return mail(List.of(recipients), "Subject: hello\r\n\r\nhello");
  }

  private List<String> mail(List<String> recipients, String message) throws IOException {
    List<String> codes = new ArrayList<>();
    try (Socket socket = new Socket("127.0.0.1", port)) {
      socket.setSoTimeout(5000);
      BufferedReader in = new BufferedReader(new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
      OutputStream out = socket.getOutputStream();
      in.readLine();
      send(out, "HELO client.example");
      in.readLine();
      send(out, "MAIL FROM:<someone@example.org>");
      in.readLine();
      boolean accepted = false;
      for (String recipient : recipients) {
        send(out, "RCPT TO:" + recipient);
        String code = in.readLine().substring(0, 3);
        accepted |= code.equals("250");
        codes.add(code);
      }
      if (accepted) {
        send(out, "DATA");
        in.readLine();
        send(out, message + "\r\n.");
        codes.add(in.readLine().substring(0, 3));
      }
      send(out, "QUIT");
    }
    return codes;
  }

  private static void send(OutputStream out, String line) throws IOException {
    out.write((line + "\r\n").getBytes(StandardCharsets.UTF_8));
    out.flush();
  }
}
