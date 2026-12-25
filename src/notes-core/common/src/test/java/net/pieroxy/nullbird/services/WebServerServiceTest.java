package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.api.ApiServlet;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.config.PasswordHasher;
import net.pieroxy.nullbird.utils.BuildInfo;
import com.google.gson.Gson;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.net.ServerSocket;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

/** The shared code serving an app that isn't Notes (see {@link FakeWebApp}). Notes itself: see the server module's tests. */
public class WebServerServiceTest {
  static {
    // JVM-wide: see TestServer, in the server module.
    try {
      System.setProperty("catalina.home", Files.createDirectories(Path.of(System.getProperty("java.io.tmpdir"), "notes-tests-catalina-home")).toString());
    } catch (java.io.IOException e) {
      throw new java.io.UncheckedIOException(e);
    }
  }

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private ServiceProvider services;
  private int port;

  @Before
  public void setUp() throws Exception {
    File credentials = new File(tmp.getRoot(), "credentials.json");
    Files.writeString(credentials.toPath(), new Gson().toJson(Map.of("users", List.of(Map.of("username", "alice", "password", PasswordHasher.hash("secret"))))));
    for (int attempt = 1; services == null; attempt++) {
      try (ServerSocket probe = new ServerSocket(0)) {
        port = probe.getLocalPort();
      }
      Configuration config = new Configuration();
      config.setHttpPort(port);
      config.setAddress("127.0.0.1");
      ServiceProvider candidate = new ServiceProvider(new SettingsService(config, credentials, new File(tmp.getRoot(), "data")), new SessionService(),
          new ClientGuardService(), new NoteStoreService(), new FontService(), new WebServerService(new FakeWebApp()),
          new SecondFactorService(), new BackupService(), new MailInService());
      try {
        candidate.init();
        services = candidate;
      } catch (RuntimeException e) {
        candidate.destroy();
        // The port may have been taken by another test in between.
        if (attempt == 5) throw e;
      }
    }
  }

  @After
  public void tearDown() {
    if (services != null) services.destroy();
  }

  private HttpResponse<String> send(HttpRequest.Builder request, String path) throws Exception {
    return HttpClient.newHttpClient().send(request.uri(URI.create("http://127.0.0.1:" + port + path)).header(ApiServlet.BUILD_HEADER, BuildInfo.ID).build(),
        HttpResponse.BodyHandlers.ofString());
  }

  @Test
  public void theSessionIsInTheAppsOwnCookie() throws Exception {
    HttpResponse<String> login = send(HttpRequest.newBuilder().header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString("{\"login\":\"alice\",\"password\":\"secret\"}")), "/api/Login");
    assertEquals(login.body(), 200, login.statusCode());
    String cookie = login.headers().firstValue("Set-Cookie").orElseThrow().split(";")[0];
    assertTrue(cookie, cookie.startsWith("fake_session="));

    assertTrue(send(HttpRequest.newBuilder().header("Cookie", cookie), "/api/Session").body().contains("alice"));
    // Another app's cookie on the same host isn't a login here.
    assertTrue(!send(HttpRequest.newBuilder().header("Cookie", cookie.replace("fake_session", "notes_session")), "/api/Session").body().contains("alice"));
  }

  @Test
  public void whatItsLinksOpenIsNeitherCachedNorIndexed() throws Exception {
    HttpResponse<String> response = send(HttpRequest.newBuilder(), "/shared/x");
    assertEquals("no-store", response.headers().firstValue("Cache-Control").orElse(null));
    assertEquals("noindex, nofollow", response.headers().firstValue("X-Robots-Tag").orElse(null));
    assertTrue(send(HttpRequest.newBuilder(), "/p/x").headers().firstValue("X-Robots-Tag").isEmpty());
  }
}
