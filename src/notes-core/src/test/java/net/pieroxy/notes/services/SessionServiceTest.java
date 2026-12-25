package net.pieroxy.notes.services;

import com.google.gson.Gson;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.pieroxy.notes.config.Configuration;
import net.pieroxy.notes.config.CredentialsFile;
import net.pieroxy.notes.config.PasswordHash;
import net.pieroxy.notes.config.PasswordHasher;
import net.pieroxy.notes.config.UserCredential;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

public class SessionServiceTest {
  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private static final PasswordHash ALICE = PasswordHasher.hash("alice-password");
  private static final PasswordHash BOB = PasswordHasher.hash("bob-password");

  private final MovableClock clock = new MovableClock();
  private ServiceProvider provider;
  private long credentialsWrittenAt = 1_700_000_000_000L;

  private static class MovableClock extends Clock {
    private Instant now = Instant.parse("2026-01-01T00:00:00Z");

    void advance(Duration duration) {
      now = now.plus(duration);
    }

    @Override
    public Instant instant() {
      return now;
    }

    @Override
    public ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(ZoneId zone) {
      return this;
    }
  }

  @Before
  public void setUp() throws IOException {
    writeUsers(Map.of("alice", ALICE, "bob", BOB));
    SettingsService settings = new SettingsService(new Configuration(), credentialsFile(), tmp.getRoot());
    settings.start();
    provider = new ServiceProvider(settings, new SessionService(), new ClientGuardService(), new NoteStoreService(), new NoteService(),
        new ImportService(), new FontService(), new WebServerService(new NotesWebApp()), new SecondFactorService(), new BackupService(), new MailInService(), GuideService.none());
  }

  /** A service as after a server (re)start: loaded from the data folder. */
  private SessionService started() {
    SessionService sessions = new SessionService(clock);
    sessions.init(provider.scopedFor(sessions));
    return sessions;
  }

  private File credentialsFile() {
    return new File(tmp.getRoot(), "credentials.json");
  }

  /** Replaces credentials.json, its modification time moved on so that it's seen as changed. */
  private void writeUsers(Map<String, PasswordHash> passwords) throws IOException {
    List<UserCredential> users = new ArrayList<>();
    passwords.forEach((username, password) -> {
      UserCredential user = new UserCredential();
      user.setUsername(username);
      user.setPassword(password);
      users.add(user);
    });
    CredentialsFile file = new CredentialsFile();
    file.setUsers(users);
    Files.writeString(credentialsFile().toPath(), new Gson().toJson(file));
    credentialsWrittenAt += 1000;
    assertTrue(credentialsFile().setLastModified(credentialsWrittenAt));
  }

  private Path file() {
    return tmp.getRoot().toPath().resolve("sessions.json");
  }

  @Test
  public void aSessionSurvivesARestartWithItsMetadata() {
    SessionService sessions = started();
    String id = sessions.create("alice", "Firefox");
    clock.advance(Duration.ofHours(1));
    sessions.resume(id, "alice");
    sessions.destroy();

    SessionService.Login login = started().get(id, "alice");
    assertNotNull(login);
    assertEquals("alice", login.getUsername());
    assertEquals("Firefox", login.getSession().getUserAgent());
    assertEquals(Instant.parse("2026-01-01T00:00:00Z"), login.getSession().getCreatedAt());
    assertEquals(Instant.parse("2026-01-01T00:00:00Z"), login.getCreatedAt());
    assertEquals(Instant.parse("2026-01-01T01:00:00Z"), login.getLastLoginAt());
    assertEquals(Instant.parse("2026-01-01T01:00:00Z"), login.getLastUsedAt());
  }

  @Test
  public void aLoginIsWrittenAtOnce() {
    String id = started().create("alice", null);

    assertNotNull(started().get(id));
  }

  @Test
  public void aLogoutIsWrittenAtOnce() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    sessions.invalidate(id);

    assertNull(started().get(id));
  }

  @Test
  public void theFileHoldsNoSessionId() throws Exception {
    String id = started().create("alice", null);

    assertFalse(Files.readString(file()).contains(id));
  }

  @Test
  public void expiresThirtyDaysAfterTheLastUse() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    clock.advance(Duration.ofDays(20));
    assertNotNull(sessions.use(id, "alice"));
    clock.advance(Duration.ofDays(29));
    assertNotNull(sessions.get(id));
    clock.advance(Duration.ofDays(1));

    assertNull(sessions.get(id));
  }

  @Test
  public void aGetIsNotAUse() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    clock.advance(Duration.ofDays(20));
    sessions.get(id);
    clock.advance(Duration.ofDays(10));

    assertNull(sessions.get(id));
  }

  @Test
  public void expiredSessionsAreNotLoaded() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    clock.advance(SessionService.LIFETIME);

    assertNull(started().get(id));
  }

  @Test
  public void usesAreWrittenByTheFlush() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    clock.advance(Duration.ofDays(20));
    sessions.use(id, "alice");
    sessions.flush();
    clock.advance(Duration.ofDays(20));

    assertNotNull(started().get(id));
  }

  @Test
  public void anUnreadableFileLogsEveryoneOut() throws Exception {
    Files.writeString(file(), "{not json");
    SessionService sessions = started();

    assertNull(sessions.get("anything"));
    String id = sessions.create("alice", null);
    assertNotNull(started().get(id));
  }

  @Test
  public void theCookieIsRefreshedAtMostDaily() {
    SessionService sessions = started();
    SessionService.Session session = sessions.get(sessions.create("alice", null));
    assertFalse(sessions.cookieRefreshDue(session));
    clock.advance(SessionService.COOKIE_REFRESH);
    assertTrue(sessions.cookieRefreshDue(session));
    assertFalse(sessions.cookieRefreshDue(session));
  }

  @Test
  public void theCookieIsRefreshedOnTheFirstUseAfterARestart() {
    String id = started().create("alice", null);
    SessionService sessions = started();

    assertTrue(sessions.cookieRefreshDue(sessions.use(id, "alice").getSession()));
  }

  @Test
  public void lastSeenIsTheLatestUseOfTheUsersLiveSessions() {
    SessionService sessions = started();
    assertNull(sessions.lastSeen("alice"));
    String laptop = sessions.create("alice", "laptop");
    clock.advance(Duration.ofHours(1));
    String phone = sessions.create("alice", "phone");
    Instant phoneLogin = clock.instant();
    clock.advance(Duration.ofHours(1));
    sessions.create("bob", "bob's");

    assertEquals(phoneLogin, sessions.lastSeen("alice"));
    clock.advance(Duration.ofHours(1));
    sessions.use(laptop, "alice");
    assertEquals(clock.instant(), sessions.lastSeen("alice"));

    sessions.invalidateAll("alice");
    assertNull(sessions.get(laptop));
    assertNull(sessions.get(phone));
    assertNull("no session left: not known", sessions.lastSeen("alice"));
    assertNotNull(sessions.lastSeen("bob"));
    clock.advance(SessionService.LIFETIME);
    assertNull("expired", sessions.lastSeen("bob"));
  }

  @Test
  public void aUserRemovedFromCredentialsIsLoggedOutAtOnce() throws Exception {
    SessionService sessions = started();
    String alice = sessions.create("alice", null);
    String bob = sessions.create("bob", null);

    writeUsers(Map.of("bob", BOB));

    assertNull(sessions.get(alice));
    assertNotNull(sessions.get(bob));
  }

  @Test
  public void anotherPersonUnderTheSameNameDoesNotGetTheSessions() throws Exception {
    SessionService sessions = started();
    String id = sessions.create("bob", null);
    writeUsers(Map.of("alice", ALICE));
    writeUsers(Map.of("alice", ALICE, "bob", PasswordHasher.hash("the new bob's")));

    assertNull(sessions.get(id));
  }

  @Test
  public void aPasswordResetByHandLogsTheUserOut() throws Exception {
    SessionService sessions = started();
    String id = sessions.create("alice", null);

    writeUsers(Map.of("alice", PasswordHasher.hash("alice-password"), "bob", BOB));

    assertNull("the same password, hashed again: a new salt", sessions.get(id));
  }

  @Test
  public void theSessionChangingThePasswordCarriesOnAcrossARestart() throws Exception {
    SessionService sessions = started();
    String changing = sessions.create("alice", null);
    String other = sessions.create("alice", null);
    PasswordHash changed = PasswordHasher.hash("a new password");

    sessions.expectPassword(changing, "alice", changed);
    assertNotNull("credentials.json not written yet", sessions.get(changing));
    writeUsers(Map.of("alice", changed, "bob", BOB));

    assertNotNull(sessions.get(changing));
    assertNull(sessions.get(other));
    sessions.destroy();
    assertNotNull(started().get(changing));
  }

  @Test
  public void aSessionFromBeforeFingerprintsTakesItsUsersOnItsNextUse() throws Exception {
    String id = started().create("alice", null);
    JsonObject stored = JsonParser.parseString(Files.readString(file())).getAsJsonObject();
    for (JsonElement session : stored.getAsJsonArray("sessions")) {
      for (JsonElement login : session.getAsJsonObject().getAsJsonArray("logins")) login.getAsJsonObject().remove("credential");
    }
    Files.writeString(file(), stored.toString());

    SessionService sessions = started();
    assertNotNull("not logged out", sessions.get(id));
    writeUsers(Map.of("alice", PasswordHasher.hash("changed"), "bob", BOB));
    assertNull("from then on, bound to the password", sessions.get(id));
  }

  @Test
  public void sessionsOfRemovedUsersLeaveTheFileAtStart() throws Exception {
    SessionService sessions = started();
    sessions.create("alice", null);
    sessions.create("bob", null);
    sessions.destroy();
    writeUsers(Map.of("bob", BOB));

    SessionService restarted = started();
    restarted.start();
    restarted.destroy();

    assertFalse(Files.readString(file()).contains("\"alice\""));
    assertTrue(Files.readString(file()).contains("\"bob\""));
  }

  @Test
  public void aSecondAccountJoinsTheSessionUnderANewId() {
    SessionService sessions = started();
    String first = sessions.create("alice", "Firefox");
    clock.advance(Duration.ofHours(1));
    String second = sessions.login(first, "bob", "Firefox");

    assertNotEquals(first, second);
    assertNull("the old ID is worth nothing", sessions.get(first));
    assertNotNull(sessions.get(second, "alice"));
    assertNotNull(sessions.get(second, "bob"));
    assertEquals(List.of("alice", "bob"), usernames(sessions.get(second)));
  }

  @Test
  public void aLoginWithAnInvalidSessionStartsANewOne() {
    SessionService sessions = started();
    String id = sessions.login("no-such-session", "bob", null);

    assertEquals(List.of("bob"), usernames(sessions.get(id)));
  }

  @Test
  public void loggingInAgainKeepsTheAccountsOrder() {
    SessionService sessions = started();
    String id = sessions.login(sessions.create("alice", null), "bob", null);
    clock.advance(Duration.ofHours(1));
    id = sessions.login(id, "alice", null);

    assertEquals(List.of("alice", "bob"), usernames(sessions.get(id)));
    assertEquals(clock.instant(), sessions.get(id, "alice").getLastLoginAt());
  }

  @Test
  public void anAccountNotLoggedInOnTheSessionGetsNothing() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);

    assertNull(sessions.use(id, "bob"));
    assertNull(sessions.get(id, null));
  }

  @Test
  public void eachLoginExpiresOnItsOwn() {
    SessionService sessions = started();
    String id = sessions.login(sessions.create("alice", null), "bob", null);
    clock.advance(Duration.ofDays(20));
    sessions.use(id, "alice");
    clock.advance(Duration.ofDays(10));

    assertNotNull(sessions.get(id, "alice"));
    assertNull(sessions.get(id, "bob"));
    clock.advance(Duration.ofDays(20));
    assertNull("its last login gone, the session goes", sessions.get(id));
  }

  @Test
  public void loggingOutOneAccountKeepsTheOthers() {
    SessionService sessions = started();
    String id = sessions.login(sessions.create("alice", null), "bob", null);

    assertTrue("bob is left", sessions.logout(id, "alice"));
    assertNull(started().get(id, "alice"));
    assertNotNull(started().get(id, "bob"));
    assertFalse("none left", sessions.logout(id, "bob"));
    assertNull(started().get(id));
    assertFalse(sessions.logout(id, "bob"));
  }

  @Test
  public void endingAUsersLoginsKeepsTheOtherAccountsOfTheirSessions() {
    SessionService sessions = started();
    String shared = sessions.login(sessions.create("alice", null), "bob", null);
    String alone = sessions.create("alice", null);

    sessions.invalidateAll("alice");

    assertNull(sessions.get(shared, "alice"));
    assertNotNull(sessions.get(shared, "bob"));
    assertNull(sessions.get(alone));
  }

  @Test
  public void aPasswordChangeLogsOutThatAccountOnly() throws Exception {
    SessionService sessions = started();
    String id = sessions.login(sessions.create("alice", null), "bob", null);

    writeUsers(Map.of("alice", PasswordHasher.hash("changed"), "bob", BOB));

    assertNull(sessions.get(id, "alice"));
    assertNotNull(sessions.get(id, "bob"));
  }

  @Test
  public void aPasswordChangeKeepsTheChangingLoginAndTheSessionsOtherAccounts() throws Exception {
    SessionService sessions = started();
    String changing = sessions.login(sessions.create("bob", null), "alice", null);
    String other = sessions.login(sessions.create("alice", null), "bob", null);
    PasswordHash changed = PasswordHasher.hash("a new password");

    sessions.expectPassword(changing, "alice", changed);
    writeUsers(Map.of("alice", changed, "bob", BOB));
    sessions.invalidateOthers("alice", changing);

    assertNotNull(sessions.get(changing, "alice"));
    assertNotNull(sessions.get(changing, "bob"));
    assertNull(sessions.get(other, "alice"));
    assertNotNull(sessions.get(other, "bob"));
  }

  @Test
  public void lastSeenCountsOnlyTheUsersOwnLogins() {
    SessionService sessions = started();
    String id = sessions.create("alice", null);
    Instant aliceLogin = clock.instant();
    clock.advance(Duration.ofHours(1));
    id = sessions.login(id, "bob", null);
    clock.advance(Duration.ofHours(1));
    sessions.use(id, "bob");

    assertEquals(aliceLogin, sessions.lastSeen("alice"));
    assertEquals(clock.instant(), sessions.lastSeen("bob"));
  }

  @Test
  public void aSessionFromBeforeSeveralAccountsIsRead() throws Exception {
    Files.writeString(file(), "{\"sessions\":[{\"idHash\":\"" + net.pieroxy.notes.utils.Hashes.sha256("old-id")
        + "\",\"username\":\"alice\",\"userAgent\":\"Firefox\",\"createdAt\":" + clock.instant().toEpochMilli()
        + ",\"lastLoginAt\":" + clock.instant().toEpochMilli() + ",\"lastUsedAt\":" + clock.instant().toEpochMilli() + "}]}");

    SessionService sessions = started();
    SessionService.Login login = sessions.get("old-id", "alice");
    assertNotNull(login);
    assertEquals("Firefox", login.getSession().getUserAgent());
    sessions.use("old-id", "alice");
    sessions.destroy();
    String written = Files.readString(file());
    assertTrue(written, written.contains("\"logins\""));
    assertNotNull(started().get("old-id", "alice"));
  }

  private static List<String> usernames(SessionService.Session session) {
    return session.getLogins().stream().map(SessionService.Login::getUsername).toList();
  }
}
