package net.pieroxy.nullbird.api;

import net.pieroxy.nullbird.services.ClientGuardService;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.util.Map;
import java.util.Set;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

/** The ban for 404s, seen from browsers at one address: every client here is 127.0.0.1. */
public class NotFoundBanTest {
  /** Answers anyone, logged in or not: tests have no web app to serve at "/". */
  private static final String PAGE = "/api/Session?input=%7B%7D";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private TestServer server;

  @Before
  public void setUp() throws Exception {
    server = new TestServer(tmp.getRoot(), Map.of("alice", "alice-password"), Set.of(), 0, 0);
  }

  @After
  public void tearDown() {
    server.close();
  }

  private static void probe(TestServer.Client client, String path) throws Exception {
    for (int i = 0; i < ClientGuardService.MAX_NOT_FOUND; i++) assertEquals(404, client.raw(path).statusCode());
  }

  @Test
  public void aScannerIsBannedFromEveryApp() throws Exception {
    TestServer.Client scanner = server.client();
    probe(scanner, "/wp-login.php");

    assertEquals(429, scanner.raw(PAGE).statusCode());
    assertTrue(scanner.raw(PAGE).headers().firstValue("Retry-After").isPresent());
    assertEquals(429, server.tasksClient(scanner).raw(PAGE).statusCode());
  }

  @Test
  public void chromesDeveloperToolsBanNobody() throws Exception {
    TestServer.Client visitor = server.client();
    probe(visitor, "/.well-known/appspecific/com.chrome.devtools.json");

    assertEquals(200, visitor.raw(PAGE).statusCode());
  }

  /** What the browser asks for by itself has the cookie, but doesn't name the account. */
  @Test
  public void aLoggedInBrowsersNotFoundsDontCount() throws Exception {
    TestServer.Client browser = server.tasksClient(server.client()).login("alice", "alice-password").asAccount(null);
    probe(browser, "/missing.png");

    assertEquals(200, server.client().raw(PAGE).statusCode());
  }

  @Test
  public void aBanLeavesLoggedInBrowsersAlone() throws Exception {
    TestServer.Client browser = server.client().login("alice", "alice-password");
    TestServer.Client loggedOut = server.client().login("alice", "alice-password");
    assertEquals(200, loggedOut.post("Logout", "{}").status());
    TestServer.Client forged = server.client();
    forged.setSessionCookie("11111111-1111-4111-8111-111111111111");
    probe(server.client(), "/.env");

    assertEquals(200, browser.get("Changes", "{\"since\":0}").status());
    assertEquals(200, browser.asAccount(null).raw(PAGE).statusCode());
    assertEquals("no longer logged in", 429, loggedOut.raw(PAGE).statusCode());
    assertEquals("an unknown session is none", 429, forged.raw(PAGE).statusCode());
    assertEquals("a session in one app is none in the other", 429, server.tasksClient(browser).raw(PAGE).statusCode());
  }
}
