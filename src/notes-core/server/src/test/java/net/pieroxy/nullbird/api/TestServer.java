package net.pieroxy.nullbird.api;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.pieroxy.nullbird.api.metadata.ServletApiContext;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.config.CredentialsFile;
import net.pieroxy.nullbird.config.PasswordHasher;
import net.pieroxy.nullbird.config.UserCredential;
import net.pieroxy.nullbird.services.BackupService;
import net.pieroxy.notes.services.GuideService;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.notes.services.MailToNoteService;
import net.pieroxy.notes.services.NotesWebApp;
import net.pieroxy.nullbird.services.ClientGuardService;
import net.pieroxy.nullbird.services.FontService;
import net.pieroxy.notes.services.ImportService;
import net.pieroxy.notes.services.NoteService;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.SecondFactorService;
import net.pieroxy.nullbird.services.ServiceProvider;
import net.pieroxy.nullbird.services.SessionService;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.services.WebServerService;
import net.pieroxy.nullbird.utils.BuildInfo;
import net.pieroxy.nullbird.services.WebApp;
import net.pieroxy.tasks.services.MailToTaskService;
import net.pieroxy.tasks.services.TaskService;
import net.pieroxy.tasks.services.TasksWebApp;

import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.BindException;
import java.net.CookieManager;
import java.net.HttpCookie;
import java.net.ServerSocket;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;

/** The whole server on a free local port, for tests going through HTTP. */
class TestServer implements AutoCloseable {
  static {
    // catalina.home is JVM-wide: unset, the first Tomcat would set it to its own base dir, deleted
    // with its test while servers of tests running in parallel still use it.
    try {
      Path home = Files.createDirectories(Path.of(System.getProperty("java.io.tmpdir"), "notes-tests-catalina-home"));
      System.setProperty("catalina.home", home.toString());
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private final ServiceProvider services;

  /** Ports tried when this server picks its own: another test's server may take the one it found free first. */
  private static final int PORT_ATTEMPTS = 5;

  /** @param users username to plaintext password; ignored if {@code dir} already has a credentials.json. */
  TestServer(File dir, Map<String, String> users) throws IOException {
    this(dir, users, Set.of(), 0);
  }

  /** @param admins those of {@code users} who are admins. */
  TestServer(File dir, Map<String, String> users, Set<String> admins) throws IOException {
    this(dir, users, admins, 0);
  }

  TestServer(File dir, Map<String, String> users, int port) throws IOException {
    this(dir, users, Set.of(), port);
  }

  /** @param port 0 to pick a free one. */
  TestServer(File dir, Map<String, String> users, Set<String> admins, int port) throws IOException {
    this(dir, users, admins, port, null);
  }

  /** @param tasksPort 0 to pick a free one; null leaves the Tasks app off. */
  TestServer(File dir, Map<String, String> users, Set<String> admins, int port, Integer tasksPort) throws IOException {
    File credentialsPath = new File(dir, "credentials.json");
    // Kept on a restart in the same folder, as a real one does: hashed again, every password would
    // have a new salt, which ends the sessions.
    if (!credentialsPath.exists()) {
      List<UserCredential> credentials = new ArrayList<>();
      users.forEach((username, password) -> {
        UserCredential user = new UserCredential();
        user.setUsername(username);
        user.setPassword(PasswordHasher.hash(password));
        user.setAdmin(admins.contains(username));
        credentials.add(user);
      });
      CredentialsFile credentialsFile = new CredentialsFile();
      credentialsFile.setUsers(credentials);
      Files.writeString(credentialsPath.toPath(), new Gson().toJson(credentialsFile));
    }

    services = start(dir, credentialsPath, port, tasksPort);
  }

  /** @param port 0 to pick a free one, retried if another test's server takes it first. */
  private static ServiceProvider start(File dir, File credentialsPath, int port, Integer tasksPort) throws IOException {
    for (int attempt = 1; ; attempt++) {
      Configuration config = new Configuration();
      config.setHttpPort(port == 0 ? freePort() : port);
      if (tasksPort != null) config.setTasksPort(tasksPort == 0 ? freePort() : tasksPort);
      config.setAddress("127.0.0.1");
      config.setMaxNoteSizeMb(1);
      // Plain HTTP: the client's CookieManager wouldn't send a secure cookie back.
      config.setSecureCookie(false);
      ServiceProvider services = new ServiceProvider(new SettingsService(config, credentialsPath, new File(dir, "data")), new SessionService(),
          new ClientGuardService(), new NoteStoreService(), new NoteService(), new TaskService(), new ImportService(), new FontService(), new WebServerService(new NotesWebApp(), new TasksWebApp()),
          new SecondFactorService(), new BackupService(), new MailInService(), new MailToNoteService(), new MailToTaskService(), GuideService.none());
      try {
        services.init();
        return services;
      } catch (RuntimeException e) {
        services.destroy();
        // Found free, then taken by another test's server before this one bound it: try another.
        if (port != 0 && (tasksPort == null || tasksPort != 0) || attempt == PORT_ATTEMPTS || !causedByBindException(e)) throw e;
      }
    }
  }

  private static boolean causedByBindException(Throwable e) {
    for (Throwable cause = e; cause != null; cause = cause.getCause()) {
      if (cause instanceof BindException) return true;
    }
    return false;
  }

  private static int freePort() throws IOException {
    try (ServerSocket probe = new ServerSocket(0)) {
      return probe.getLocalPort();
    }
  }

  /** The running services, to set up what the API can't, e.g. a note over the size limit. */
  ServiceProvider services() {
    return services;
  }

  /** A device: its own cookies, so its own session. */
  Client client() {
    return new Client(new CookieManager(), new NotesWebApp());
  }

  /** The same device (same cookies, same account) talking to this server, e.g. after a restart. */
  Client client(Client device) {
    return new Client(device.cookies, device.app).asAccount(device.account);
  }

  /** The same device (same cookies), in the Tasks app. */
  Client tasksClient(Client device) {
    return new Client(device.cookies, new TasksWebApp());
  }

  @Override
  public void close() {
    services.destroy();
  }

  record Response(int status, String body) {
    JsonObject json() {
      return JsonParser.parseString(body).getAsJsonObject();
    }

    /** The {@code result} of a successful call. */
    JsonObject result() {
      if (status != 200) throw new AssertionError("HTTP " + status + ": " + body);
      return json().getAsJsonObject("result");
    }
  }

  class Client {
    private final CookieManager cookies;
    private final HttpClient http;
    private final WebApp app;
    private final int port;
    /** Null sends no build header. */
    private String build = BuildInfo.ID;
    /** The account the calls are for (see ServletApiContext.ACCOUNT_HEADER): the last one logged in. Null sends none. */
    private String account;

    private Client(CookieManager cookies, WebApp app) {
      this.cookies = cookies;
      this.app = app;
      this.port = app.port(services.getSettingsService().getConfig());
      http = HttpClient.newBuilder().cookieHandler(cookies).build();
    }

    Client login(String username, String password) throws Exception {
      JsonObject input = new JsonObject();
      input.addProperty("login", username);
      input.addProperty("password", password);
      if (!post("Login", input.toString()).result().get("ok").getAsBoolean()) throw new AssertionError("Login refused");
      account = username;
      return this;
    }

    /** Calls for {@code account} from now on, as a tab of the webapp switched to it would; null for no account at all. */
    Client asAccount(String account) {
      this.account = account;
      return this;
    }

    /** Calls as a web app of another build would; null for none at all. */
    Client asBuild(String build) {
      this.build = build;
      return this;
    }

    /** @return the session cookie's value, null if none. */
    String sessionCookie() {
      return cookies.getCookieStore().getCookies().stream()
          .filter(c -> c.getName().equals(app.sessionCookie())).map(HttpCookie::getValue).findFirst().orElse(null);
    }

    /** Sends {@code value} as the session cookie from now on, as a client ignoring the server's cookies would. */
    void setSessionCookie(String value) {
      HttpCookie cookie = new HttpCookie(app.sessionCookie(), value);
      cookie.setPath("/");
      cookie.setVersion(0);
      cookies.getCookieStore().add(URI.create(base()), cookie);
    }

    Response get(String endpoint, String input) throws Exception {
      return getAsync(endpoint, input).get();
    }

    CompletableFuture<Response> getAsync(String endpoint, String input) {
      URI uri = URI.create(base() + endpoint + "?input=" + URLEncoder.encode(input, StandardCharsets.UTF_8));
      return http.sendAsync(withBuild(HttpRequest.newBuilder(uri)).build(), HttpResponse.BodyHandlers.ofString())
          .thenApply(r -> new Response(r.statusCode(), r.body()));
    }

    /** A login that succeeds (Login, LoginCode, LoginMethod) makes the calls that follow for its account, as the webapp does. */
    Response post(String endpoint, String input) throws Exception {
      HttpRequest request = withBuild(HttpRequest.newBuilder(URI.create(base() + endpoint)))
          .header("Content-Type", "application/json")
          .POST(HttpRequest.BodyPublishers.ofString(input))
          .build();
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      Response answer = new Response(response.statusCode(), response.body());
      if (endpoint.startsWith("Login") && answer.status() == 200) {
        JsonObject result = answer.json().getAsJsonObject("result");
        if (result != null && result.has("ok") && result.get("ok").getAsBoolean()) account = result.get("username").getAsString();
      }
      return answer;
    }

    /** What SessionApi says of this client's account: null if it isn't logged in (any account, if the client names none). */
    JsonObject sessionAccount() throws Exception {
      for (JsonElement entry : get("Session", "{}").result().getAsJsonArray("accounts")) {
        JsonObject found = entry.getAsJsonObject();
        if (account == null || found.get("username").getAsString().equals(account)) return found;
      }
      return null;
    }

    /** Whether this client's account is logged in, as SessionApi says. */
    boolean loggedIn() throws Exception {
      return sessionAccount() != null;
    }

    /** Any path, e.g. a static file: the raw response, headers included. */
    HttpResponse<String> raw(String path) throws Exception {
      return http.send(withBuild(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))).build(),
          HttpResponse.BodyHandlers.ofString());
    }

    /** {@link #raw}, as relayed by a reverse proxy for {@code forwardedFor}. */
    HttpResponse<String> rawForwardedFor(String path, String forwardedFor) throws Exception {
      return http.send(withBuild(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))).header("X-Forwarded-For", forwardedFor)
          .build(), HttpResponse.BodyHandlers.ofString());
    }

    /** POSTs {@code body} as is to {@code path}, e.g. a file to /import. */
    Response upload(String path, byte[] body) throws Exception {
      HttpRequest request = withBuild(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path)))
          .header("Content-Type", "application/octet-stream")
          .POST(HttpRequest.BodyPublishers.ofByteArray(body))
          .build();
      HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
      return new Response(response.statusCode(), response.body());
    }

    /** {@link #raw}, for a binary response: a download. */
    HttpResponse<byte[]> rawBytes(String path) throws Exception {
      return http.send(withBuild(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))).build(),
          HttpResponse.BodyHandlers.ofByteArray());
    }

    private HttpRequest.Builder withBuild(HttpRequest.Builder builder) {
      if (account != null) builder.header(ServletApiContext.ACCOUNT_HEADER, account);
      return build == null ? builder : builder.header(ApiServlet.BUILD_HEADER, build);
    }

    private String base() {
      return "http://127.0.0.1:" + port + "/api/";
    }
  }
}
