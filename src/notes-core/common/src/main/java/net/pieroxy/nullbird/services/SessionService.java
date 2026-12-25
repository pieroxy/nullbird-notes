package net.pieroxy.nullbird.services;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.pieroxy.nullbird.config.PasswordHash;
import net.pieroxy.nullbird.config.UserCredential;
import net.pieroxy.nullbird.utils.AtomicFiles;
import net.pieroxy.nullbird.utils.Hashes;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Sessions, issued by LoginApi and carried by the session cookie. A session is a browser: it holds
 * the logins of the accounts logged in on it, one or more, each used on its own (the webapp names
 * the account it calls for, see ApiContext#getAccount). A login expires {@link #LIFETIME} after its
 * last use, and the session with its last login.
 * <p>
 * Persisted to {@code <dataFolder>/sessions.json}, keyed by the SHA-256 of the session ID: the file
 * alone can't be used to take over a session. Logins and logouts are written at once; uses at most
 * every {@link #FLUSH_PERIOD} and on shutdown. An unreadable file is logged and ignored, which logs
 * everyone out.
 * <p>
 * A login holds a fingerprint of its user's password salt as of the login: a new password always
 * comes with a new salt. It ends as soon as credentials.json no longer has that user with that salt,
 * whoever changed it: a user removed, another one created under the same name, a password reset by
 * hand. Logins from before fingerprints take their user's on their next use. Ending a user's logins
 * leaves the other accounts of their sessions logged in.
 */
public class SessionService implements Service {
  private final static Logger LOGGER = Logger.getLogger(SessionService.class.getName());
  /** Also the session cookie's Max-Age. */
  public static final Duration LIFETIME = Duration.ofDays(30);
  static final Duration FLUSH_PERIOD = Duration.ofMinutes(5);
  /** How often the cookie's Max-Age is pushed back, so a session in use never loses its cookie. */
  static final Duration COOKIE_REFRESH = Duration.ofDays(1);
  private static final Gson GSON = new GsonBuilder().disableHtmlEscaping().setPrettyPrinting().create();

  private final Clock clock;
  // SHA-256 of the session ID -> session.
  private final Map<String, Session> sessions = new ConcurrentHashMap<>();
  private final Object writeLock = new Object();
  private volatile boolean dirty;
  private Path file;
  private SettingsService settings;
  private ScheduledExecutorService flusher;

  public SessionService() {
    this(Clock.systemUTC());
  }

  SessionService(Clock clock) {
    this.clock = clock;
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
    file = settings.getDataFolder().toPath().resolve("sessions.json");
    load();
  }

  @Override
  public void start() {
    dropStale();
    flusher = Executors.newSingleThreadScheduledExecutor(r -> {
      Thread thread = new Thread(r, "session-flush");
      thread.setDaemon(true);
      return thread;
    });
    long period = FLUSH_PERIOD.toMillis();
    flusher.scheduleAtFixedRate(this::flush, period, period, TimeUnit.MILLISECONDS);
  }

  @Override
  public void destroy() {
    if (flusher != null) flusher.shutdownNow();
    flush();
  }

  /** {@link #login}, in a new session. */
  public String create(String username, String userAgent) {
    return login(null, username, userAgent);
  }

  /**
   * Logs {@code username} in, once their password (and second factor) checked: into the session
   * {@code currentSessionId} if it's valid, with the accounts already logged in there, else into a
   * new one. Either way the session takes a new, unguessable ID (a {@link UUID}), so that an ID
   * planted in the browser beforehand is worth nothing.
   *
   * @return the session's new ID, for the cookie (LoginApi sets it).
   */
  public String login(String currentSessionId, String username, String userAgent) {
    Instant now = clock.instant();
    Session session = get(currentSessionId);
    if (session == null) session = new Session(userAgent, now);
    else sessions.remove(Hashes.sha256(currentSessionId), session);
    Login previous = session.logins.get(username);
    session.logins.put(username, new Login(session, username, previous != null ? previous.createdAt : now, now, now,
        fingerprint(settings.getUser(username))));
    session.cookieRefreshedAt = now;
    String id = UUID.randomUUID().toString();
    sessions.put(Hashes.sha256(id), session);
    save();
    return id;
  }

  /**
   * @return the session, its expired logins and those whose user's credential changed dropped; null
   * if none is left, or if unknown. Doesn't count as a use.
   */
  public Session get(String sessionId) {
    if (sessionId == null) return null;
    String key = Hashes.sha256(sessionId);
    Session session = sessions.get(key);
    if (session == null) return null;
    if (!prune(session)) {
      if (sessions.remove(key, session)) dirty = true;
      return null;
    }
    return session;
  }

  /** @return {@code username}'s login in the session, null if they aren't logged in there. Doesn't count as a use. */
  public Login get(String sessionId, String username) {
    Session session = get(sessionId);
    return session == null || username == null ? null : session.logins.get(username);
  }

  /** {@link #get(String, String)}, and records a use of the login, which pushes its expiry back. */
  public Login use(String sessionId, String username) {
    Login login = get(sessionId, username);
    if (login != null) {
      login.lastUsedAt = clock.instant();
      dirty = true;
    }
    return login;
  }

  /** {@link #use}, for the webapp opening on an existing login: also its last login. */
  public Login resume(String sessionId, String username) {
    Login login = use(sessionId, username);
    if (login != null) login.lastLoginAt = login.lastUsedAt;
    return login;
  }

  /**
   * Drops the session's expired logins, and those whose user's credential changed.
   *
   * @return whether any is left.
   */
  private boolean prune(Session session) {
    Instant now = clock.instant();
    if (session.logins.values().removeIf(login -> login.isExpired(now) || !credentialHolds(login))) dirty = true;
    return !session.logins.isEmpty();
  }

  /**
   * Before a password change by {@code username} from the session: their login there takes
   * {@code password}'s fingerprint once credentials.json has it, so that it carries on with no
   * request in between refused. Does nothing if they aren't logged in there.
   */
  public void expectPassword(String sessionId, String username, PasswordHash password) {
    Session session = sessionId == null ? null : sessions.get(Hashes.sha256(sessionId));
    Login login = session == null ? null : session.logins.get(username);
    if (login == null) return;
    login.expectedCredential = fingerprint(password);
    save();
  }

  /**
   * Whether credentials.json still has the login's user, with the password it had: a login from
   * before fingerprints takes the current one. Logs why not.
   */
  private boolean credentialHolds(Login login) {
    UserCredential user = settings.getUser(login.username);
    if (user == null) {
      LOGGER.info("Session of \"" + login.username + "\" ended: no such user in credentials.json any more");
      return false;
    }
    String current = fingerprint(user);
    if (login.credential == null || current.equals(login.expectedCredential)) {
      login.credential = current;
      login.expectedCredential = null;
      dirty = true;
      return true;
    }
    if (current.equals(login.credential)) return true;
    LOGGER.info("Session of \"" + login.username + "\" ended: their password changed in credentials.json since it started");
    return false;
  }

  /** Ends the logins whose credential changed, so that they don't linger in the file and in {@link #lastSeen}. */
  private void dropStale() {
    if (sessions.values().removeIf(session -> !prune(session))) dirty = true;
  }

  private static String fingerprint(UserCredential user) {
    return user == null ? null : fingerprint(user.getPassword());
  }

  private static String fingerprint(PasswordHash password) {
    return Hashes.sha256(password.getSalt());
  }

  /** @return whether the session cookie's Max-Age is due to be refreshed; if so, it's considered done. */
  public boolean cookieRefreshDue(Session session) {
    Instant now = clock.instant();
    Instant refreshed = session.cookieRefreshedAt;
    if (refreshed != null && now.isBefore(refreshed.plus(COOKIE_REFRESH))) return false;
    session.cookieRefreshedAt = now;
    return true;
  }

  /**
   * Logs {@code username} out of the session, the other accounts logged in there kept.
   *
   * @return whether the session lives on, with other accounts: if not, its cookie is to be cleared.
   */
  public boolean logout(String sessionId, String username) {
    if (sessionId == null) return false;
    String key = Hashes.sha256(sessionId);
    Session session = sessions.get(key);
    if (session == null) return false;
    boolean changed = username != null && session.logins.remove(username) != null;
    boolean left = prune(session);
    if (!left) changed |= sessions.remove(key, session);
    if (changed) save();
    return left;
  }

  /** Ends the session: every account logged in there. */
  public void invalidate(String sessionId) {
    if (sessionId != null && sessions.remove(Hashes.sha256(sessionId)) != null) save();
  }

  /** Ends every login of {@code username} but the one in {@code keptSessionId}: logged out everywhere else. */
  public void invalidateOthers(String username, String keptSessionId) {
    String kept = keptSessionId == null ? null : Hashes.sha256(keptSessionId);
    boolean changed = false;
    for (Map.Entry<String, Session> entry : sessions.entrySet()) {
      if (!entry.getKey().equals(kept) && entry.getValue().logins.remove(username) != null) changed = true;
    }
    if (changed) {
      sessions.values().removeIf(session -> session.logins.isEmpty());
      save();
    }
  }

  /** Ends every login of {@code username}: logged out everywhere. */
  public void invalidateAll(String username) {
    invalidateOthers(username, null);
  }

  /**
   * @return the last use of any of the user's logins: when they were last seen online. Null if
   * they have none left (never logged in, logged out, or expired).
   */
  public Instant lastSeen(String username) {
    dropStale();
    Instant now = clock.instant();
    Instant last = null;
    for (Session session : sessions.values()) {
      Login login = session.logins.get(username);
      if (login == null || login.isExpired(now)) continue;
      if (last == null || login.lastUsedAt.isAfter(last)) last = login.lastUsedAt;
    }
    return last;
  }

  /** Writes the sessions if anything changed since the last write, credentials changed included. */
  void flush() {
    dropStale();
    if (dirty) save();
  }

  private void save() {
    if (file == null) return;
    synchronized (writeLock) {
      dirty = false;
      Instant now = clock.instant();
      sessions.values().removeIf(session -> {
        session.logins.values().removeIf(login -> login.isExpired(now));
        return session.logins.isEmpty();
      });
      List<StoredSession> stored = new ArrayList<>();
      sessions.forEach((key, session) -> stored.add(new StoredSession(key, session)));
      try {
        AtomicFiles.write(file, GSON.toJson(new SessionsFile(stored)).getBytes(StandardCharsets.UTF_8));
      } catch (IOException e) {
        dirty = true;
        LOGGER.log(Level.SEVERE, "Could not write " + file + ": " + e.getMessage(), e);
      }
    }
  }

  private void load() {
    if (!Files.exists(file)) return;
    try {
      SessionsFile parsed = GSON.fromJson(Files.readString(file), SessionsFile.class);
      Instant now = clock.instant();
      if (parsed != null && parsed.sessions != null) {
        for (StoredSession stored : parsed.sessions) {
          Session session = stored.toSession(now);
          if (stored.idHash != null && session != null) sessions.put(stored.idHash, session);
        }
      }
      LOGGER.info(sessions.size() + " session(s) loaded from " + file);
    } catch (Exception e) {
      LOGGER.log(Level.SEVERE, file + " could not be read, everyone will have to log in again: " + e.getMessage(), e);
    }
  }

  /** A browser, and the accounts logged in on it. */
  public static class Session {
    private final String userAgent;
    private final Instant createdAt;
    /** Not persisted: after a restart, the first use refreshes the cookie. */
    private volatile Instant cookieRefreshedAt;
    // Username -> login.
    private final Map<String, Login> logins = new ConcurrentHashMap<>();

    Session(String userAgent, Instant createdAt) {
      this.userAgent = userAgent;
      this.createdAt = createdAt;
    }

    /** The User-Agent of the request that opened the session; null if it carried none. */
    public String getUserAgent() {
      return userAgent;
    }

    public Instant getCreatedAt() {
      return createdAt;
    }

    /** The accounts logged in, in the order they were first logged in on this session. */
    public List<Login> getLogins() {
      List<Login> list = new ArrayList<>(logins.values());
      list.sort(Comparator.comparing((Login login) -> login.createdAt).thenComparing(login -> login.username));
      return list;
    }
  }

  /** An account logged in on a session. */
  public static class Login {
    private final Session session;
    private final String username;
    /** When the account was first logged in on the session: logging in again keeps it. */
    private final Instant createdAt;
    private volatile Instant lastLoginAt;
    private volatile Instant lastUsedAt;
    /** The fingerprint of the user's password salt; null for a login from before fingerprints. */
    private volatile String credential;
    /** See {@link #expectPassword}. */
    private volatile String expectedCredential;

    Login(Session session, String username, Instant createdAt, Instant lastLoginAt, Instant lastUsedAt, String credential) {
      this.session = session;
      this.username = username;
      this.createdAt = createdAt;
      this.lastLoginAt = lastLoginAt;
      this.lastUsedAt = lastUsedAt;
      this.credential = credential;
    }

    boolean isExpired(Instant now) {
      return !now.isBefore(lastUsedAt.plus(LIFETIME));
    }

    public Session getSession() {
      return session;
    }

    public String getUsername() {
      return username;
    }

    public Instant getCreatedAt() {
      return createdAt;
    }

    /** The login, or the last time the webapp opened on it since. */
    public Instant getLastLoginAt() {
      return lastLoginAt;
    }

    public Instant getLastUsedAt() {
      return lastUsedAt;
    }
  }

  private static class SessionsFile {
    List<StoredSession> sessions;

    SessionsFile(List<StoredSession> sessions) {
      this.sessions = sessions;
    }
  }

  /** Times in epoch milliseconds. */
  private static class StoredSession {
    String idHash;
    String userAgent;
    Long createdAt;
    List<StoredLogin> logins;
    // Before several accounts per session: the one login, here. Read, never written.
    String username;
    Long lastLoginAt;
    Long lastUsedAt;
    String credential;
    String expectedCredential;

    StoredSession(String idHash, Session session) {
      this.idHash = idHash;
      this.userAgent = session.userAgent;
      this.createdAt = session.createdAt.toEpochMilli();
      this.logins = new ArrayList<>();
      for (Login login : session.getLogins()) logins.add(new StoredLogin(login));
    }

    /** @return null if incomplete, or if none of its logins is complete and live at {@code now}. */
    Session toSession(Instant now) {
      if (createdAt == null) return null;
      Session session = new Session(userAgent, Instant.ofEpochMilli(createdAt));
      List<StoredLogin> stored = logins;
      if (stored == null && username != null) {
        StoredLogin only = new StoredLogin();
        only.username = username;
        only.createdAt = createdAt;
        only.lastLoginAt = lastLoginAt;
        only.lastUsedAt = lastUsedAt;
        only.credential = credential;
        only.expectedCredential = expectedCredential;
        stored = List.of(only);
      }
      if (stored != null) {
        for (StoredLogin login : stored) {
          Login read = login == null ? null : login.toLogin(session);
          if (read != null && !read.isExpired(now)) session.logins.put(read.username, read);
        }
      }
      return session.logins.isEmpty() ? null : session;
    }
  }

  /** Times in epoch milliseconds. */
  private static class StoredLogin {
    String username;
    Long createdAt;
    Long lastLoginAt;
    Long lastUsedAt;
    String credential;
    String expectedCredential;

    StoredLogin() {
    }

    StoredLogin(Login login) {
      this.username = login.username;
      this.createdAt = login.createdAt.toEpochMilli();
      this.lastLoginAt = login.lastLoginAt.toEpochMilli();
      this.lastUsedAt = login.lastUsedAt.toEpochMilli();
      this.credential = login.credential;
      this.expectedCredential = login.expectedCredential;
    }

    /** @return null if incomplete. */
    Login toLogin(Session session) {
      if (username == null || createdAt == null || lastLoginAt == null || lastUsedAt == null) return null;
      Login login = new Login(session, username, Instant.ofEpochMilli(createdAt), Instant.ofEpochMilli(lastLoginAt),
          Instant.ofEpochMilli(lastUsedAt), credential);
      login.expectedCredential = expectedCredential;
      return login;
    }
  }
}
