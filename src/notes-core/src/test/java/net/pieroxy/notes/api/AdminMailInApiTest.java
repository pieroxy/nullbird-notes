package net.pieroxy.notes.api;

import com.google.gson.JsonArray;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Map;
import java.util.Set;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/** AdminMailIn, AdminSaveMailIn and AdminDeactivateMailIn through HTTP. */
public class AdminMailInApiTest {
  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TestServer server;
  private TestServer.Client alice;

  @Before
  public void setUp() throws Exception {
    server = new TestServer(tmp.getRoot(), Map.of("alice", "alice-password", "bob", "bob-password"), Set.of("alice"));
    alice = server.client().login("alice", "alice-password");
  }

  @After
  public void tearDown() {
    server.close();
  }

  private JsonObject savedConfig() throws Exception {
    File config = new File(tmp.getRoot(), "config.json");
    if (!config.exists()) return new JsonObject();
    return JsonParser.parseString(Files.readString(config.toPath(), StandardCharsets.UTF_8)).getAsJsonObject();
  }

  /** A valid save with the defaults, {@code overrides} replacing some of its values. */
  private static String save(Map<String, String> overrides) {
    JsonObject body = JsonParser.parseString("{\"hostname\":\"mail.example.com\",\"smtpBindAddress\":\"0.0.0.0\",\"smtpPort\":2525,"
        + "\"smtpProxyProtocol\":false,\"smtpTimeoutSeconds\":60,\"maxConnections\":50,\"acceptedDomains\":[\"Notes.Example.com\"],"
        + "\"allowedFrom\":[\"10.0.0.0/8\"],\"maxMessageSizeBytes\":102400,\"certFile\":\"\",\"chainFile\":\"\",\"keyFile\":\"\"}").getAsJsonObject();
    overrides.forEach((key, json) -> body.add(key, JsonParser.parseString(json)));
    return body.toString();
  }

  private String refusal(Map<String, String> overrides) throws Exception {
    JsonObject result = alice.post("AdminSaveMailIn", save(overrides)).result();
    assertFalse(result.get("ok").getAsBoolean());
    return result.get("error").getAsString();
  }

  @Test
  public void onlyAdminsMayCall() throws Exception {
    TestServer.Client bob = server.client().login("bob", "bob-password");

    assertEquals(403, bob.get("AdminMailIn", "{}").status());
    assertEquals(403, bob.post("AdminSaveMailIn", save(Map.of())).status());
    assertEquals(403, bob.post("AdminDeactivateMailIn", "{}").status());
    assertFalse(new File(tmp.getRoot(), "config.json").exists());
  }

  @Test
  public void nothingSavedMeansOffWithTheSinksDefaults() throws Exception {
    JsonObject mail = alice.get("AdminMailIn", "{}").result();

    assertFalse(mail.get("active").getAsBoolean());
    assertEquals("", mail.get("hostname").getAsString());
    assertEquals("0.0.0.0", mail.get("smtpBindAddress").getAsString());
    assertEquals(25, mail.get("smtpPort").getAsInt());
    assertEquals(60, mail.get("smtpTimeoutSeconds").getAsInt());
    assertEquals(50, mail.get("maxConnections").getAsInt());
    assertEquals(102400, mail.get("maxMessageSizeBytes").getAsInt());
    assertEquals(0, mail.getAsJsonArray("allowedFrom").size());
  }

  @Test
  public void activatedBesideTheRestOfTheConfig() throws Exception {
    Files.writeString(new File(tmp.getRoot(), "config.json").toPath(), "{\"httpPort\": 9000}", StandardCharsets.UTF_8);

    JsonObject result = alice.post("AdminSaveMailIn", save(Map.of("smtpBindAddress", "\" \"", "allowedFrom", "[\" 10.0.0.0/8 \",\"\"]"))).result();

    assertTrue(result.get("ok").getAsBoolean());
    JsonObject config = savedConfig();
    assertEquals(9000, config.get("httpPort").getAsInt());
    JsonObject saved = config.getAsJsonObject("mailIn");
    assertEquals("mail.example.com", saved.get("hostname").getAsString());
    assertEquals("blank is all interfaces", "0.0.0.0", saved.get("smtpBindAddress").getAsString());
    assertEquals(2525, saved.get("smtpPort").getAsInt());
    assertEquals("notes.example.com", saved.getAsJsonArray("acceptedDomains").get(0).getAsString());
    JsonArray allowed = saved.getAsJsonArray("allowedFrom");
    assertEquals(1, allowed.size());
    assertEquals("10.0.0.0/8", allowed.get(0).getAsString());
    assertFalse("no TLS file: no tls", saved.has("tls"));
    JsonObject mail = alice.get("AdminMailIn", "{}").result();
    assertTrue(mail.get("active").getAsBoolean());
    assertEquals(2525, mail.get("smtpPort").getAsInt());
  }

  @Test
  public void tlsFilesMustBeReadableRelativeOnesFromTheConfigFolder() throws Exception {
    assertTrue(refusal(Map.of("certFile", "\"fullchain.pem\"")).contains("key file"));
    assertTrue(refusal(Map.of("certFile", "\"fullchain.pem\"", "keyFile", "\"privkey.pem\"")).contains("doesn't exist"));
    Files.writeString(new File(tmp.getRoot(), "fullchain.pem").toPath(), "cert");
    Files.writeString(new File(tmp.getRoot(), "privkey.pem").toPath(), "key");

    JsonObject result = alice.post("AdminSaveMailIn", save(Map.of("certFile", "\"fullchain.pem\"", "keyFile", "\"privkey.pem\""))).result();

    assertTrue(result.get("ok").getAsBoolean());
    JsonObject tls = savedConfig().getAsJsonObject("mailIn").getAsJsonObject("tls");
    assertEquals("saved as typed", "fullchain.pem", tls.get("certFile").getAsString());
    assertFalse(tls.has("chainFile"));
    assertEquals("privkey.pem", tls.get("keyFile").getAsString());
  }

  @Test
  public void badValuesAreRefusedAndNothingWritten() throws Exception {
    assertTrue(refusal(Map.of("hostname", "\"\"")).contains("host name is required"));
    assertTrue(refusal(Map.of("hostname", "\"mail.example.com:25\"")).contains("domain name"));
    assertTrue(refusal(Map.of("smtpPort", "0")).contains("port"));
    assertTrue(refusal(Map.of("smtpBindAddress", "\"192.0.2.1\"")).contains("isn't one of this machine's"));
    assertTrue(refusal(Map.of("smtpTimeoutSeconds", "0")).contains("timeout"));
    assertTrue(refusal(Map.of("maxConnections", "0")).contains("connections"));
    assertTrue(refusal(Map.of("maxMessageSizeBytes", "0")).contains("largest message"));
    assertTrue(refusal(Map.of("acceptedDomains", "[\"@example.com\"]")).contains("Accepted domain \"@example.com\""));
    assertTrue(refusal(Map.of("allowedFrom", "[\"relay.example.com\"]")).startsWith("Allowed sender \"relay.example.com\""));
    assertFalse(new File(tmp.getRoot(), "config.json").exists());
  }

  @Test
  public void deactivatedLeavesTheRestOfTheConfig() throws Exception {
    Files.writeString(new File(tmp.getRoot(), "config.json").toPath(), "{\"httpPort\": 9000}", StandardCharsets.UTF_8);
    alice.post("AdminSaveMailIn", save(Map.of()));

    JsonObject result = alice.post("AdminDeactivateMailIn", "{}").result();

    assertTrue(result.get("ok").getAsBoolean());
    JsonObject config = savedConfig();
    assertNull(config.get("mailIn"));
    assertEquals(9000, config.get("httpPort").getAsInt());
    assertFalse(alice.get("AdminMailIn", "{}").result().get("active").getAsBoolean());
  }
}
