package net.pieroxy.notes.api;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/** The mail-to-note address endpoints through HTTP, and the SMTP server accepting those addresses. */
public class MailToNoteApiTest {
  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TestServer server;
  private TestServer.Client alice;
  private TestServer.Client bob;
  private int port;

  @Before
  public void setUp() throws Exception {
    server = new TestServer(tmp.getRoot(), Map.of("alice", "alice-password", "bob", "bob-password"), Set.of("alice"));
    alice = server.client().login("alice", "alice-password");
    bob = server.client().login("bob", "bob-password");
    try (ServerSocket probe = new ServerSocket(0)) {
      port = probe.getLocalPort();
    }
  }

  @After
  public void tearDown() {
    server.close();
  }

  private void activateMailIn() throws Exception {
    JsonObject result = alice.post("AdminSaveMailIn", "{\"hostname\":\"mx.example.com\",\"smtpBindAddress\":\"127.0.0.1\",\"smtpPort\":" + port + ","
        + "\"smtpProxyProtocol\":false,\"smtpTimeoutSeconds\":60,\"maxConnections\":50,\"acceptedDomains\":[\"Notes.Example.com\",\"other.example.com\"],"
        + "\"allowedFrom\":[],\"maxMessageSizeBytes\":102400,\"certFile\":\"\",\"chainFile\":\"\",\"keyFile\":\"\"}").result();
    assertTrue(result.toString(), result.get("ok").getAsBoolean());
  }

  private static String tags(String... tags) {
    JsonArray array = new JsonArray();
    for (String tag : tags) array.add(tag);
    return array.toString();
  }

  private JsonObject create(TestServer.Client client, String... tags) throws Exception {
    return client.post("CreateMailToNote", "{\"tags\":" + tags(tags) + "}").result();
  }

  private JsonArray addresses(TestServer.Client client) throws Exception {
    return client.get("MailToNote", "{}").result().getAsJsonArray("addresses");
  }

  @Test
  public void nothingWhileTheServerDoesntReceiveMail() throws Exception {
    JsonObject status = alice.get("MailToNote", "{}").result();
    assertFalse(status.get("available").getAsBoolean());

    JsonObject result = create(alice, "inbox");

    assertFalse(result.get("ok").getAsBoolean());
    assertTrue(result.get("error").getAsString().contains("doesn't receive mail"));
    assertEquals(0, addresses(alice).size());
  }

  @Test
  public void anAddressAtTheFirstDomainWithItsTagsNormalized() throws Exception {
    activateMailIn();

    assertTrue(create(alice, "/work//todo/", "work/todo", "inbox").get("ok").getAsBoolean());

    JsonArray addresses = addresses(alice);
    assertEquals(1, addresses.size());
    JsonObject address = addresses.get(0).getAsJsonObject();
    String id = address.get("id").getAsString();
    assertEquals(id, UUID.fromString(id).toString());
    assertEquals(id + "@notes.example.com", address.get("address").getAsString());
    assertEquals(JsonParser.parseString(tags("work/todo", "inbox")), address.get("tags"));
    assertEquals("only the owner sees it", 0, addresses(bob).size());
    String credentials = Files.readString(new File(tmp.getRoot(), "credentials.json").toPath(), StandardCharsets.UTF_8);
    assertTrue(credentials, credentials.contains(id));
  }

  @Test
  public void invalidTagsAreRefused() throws Exception {
    activateMailIn();

    JsonObject result = create(alice, "two words");

    assertFalse(result.get("ok").getAsBoolean());
    assertTrue(result.get("error").getAsString().startsWith("Invalid tag"));
    assertEquals(0, addresses(alice).size());
  }

  @Test
  public void onlyTheOwnerChangesOrDeletesAnAddress() throws Exception {
    activateMailIn();
    create(alice, "inbox");
    String id = addresses(alice).get(0).getAsJsonObject().get("id").getAsString();

    JsonObject stolen = bob.post("SetMailToNoteTags", "{\"id\":\"" + id + "\",\"tags\":" + tags("mine") + "}").result();
    assertFalse(stolen.get("ok").getAsBoolean());
    bob.post("DeleteMailToNote", "{\"id\":\"" + id + "\"}");
    assertEquals(1, addresses(alice).size());

    assertTrue(alice.post("SetMailToNoteTags", "{\"id\":\"" + id + "\",\"tags\":" + tags("later", "inbox") + "}").result().get("ok").getAsBoolean());
    assertEquals(JsonParser.parseString(tags("later", "inbox")), addresses(alice).get(0).getAsJsonObject().get("tags"));
    assertTrue(alice.post("DeleteMailToNote", "{\"id\":\"" + id + "\"}").result().get("ok").getAsBoolean());
    assertEquals(0, addresses(alice).size());
  }

  @Test
  public void onlyExistingAddressesAreAcceptedAsRecipients() throws Exception {
    activateMailIn();
    create(alice, "inbox");
    String id = addresses(alice).get(0).getAsJsonObject().get("id").getAsString();

    assertEquals(List.of("250", "550", "250", "554"),
        rcpt("<" + id.toUpperCase() + "@NOTES.example.com>", "<" + UUID.randomUUID() + "@notes.example.com>", "<" + id + "@other.example.com>"));

    alice.post("DeleteMailToNote", "{\"id\":\"" + id + "\"}");
    assertEquals(List.of("550"), rcpt("<" + id + "@notes.example.com>"));
  }

  /**
   * Each recipient's reply code in one transaction; then, if one was accepted, DATA's for a short
   * message.
   */
  private List<String> rcpt(String... recipients) throws IOException {
    List<String> codes = new java.util.ArrayList<>();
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
        send(out, "Subject: hello\r\n\r\nhello\r\n.");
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
