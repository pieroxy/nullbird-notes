package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.storage.UserVault;

import java.io.IOException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Each user's data, in {@code <dataFolder>/users/<username>}: a folder per app (see {@link AppStores}),
 * and their {@link UserVault}. Thins out old revisions shortly after startup, then daily (see
 * {@link UserNoteStore#thin}). Gives it all to the backups.
 */
public class NoteStoreService implements Service, BackupSource {
  private final static Logger LOGGER = Logger.getLogger(NoteStoreService.class.getName());
  /** Not right at startup: it reads every revision file. */
  private static final Duration FIRST_THINNING = Duration.ofMinutes(1);
  private static final Duration THINNING_PERIOD = Duration.ofDays(1);

  private final Clock clock;
  /** By folder: those of each app, whether it's served or not. */
  private final Map<String, AppStores> apps = new ConcurrentHashMap<>();
  private final Map<String, UserVault> vaults = new HashMap<>();
  private Path usersDir;
  private ScheduledExecutorService thinner;

  public NoteStoreService() {
    this(Clock.systemUTC());
  }

  NoteStoreService(Clock clock) {
    this.clock = clock;
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class, BackupService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    usersDir = serviceProvider.getSettingsService().getDataFolder().toPath().resolve("users");
    serviceProvider.getBackupService().addSource(this);
  }

  @Override
  public void start() {
    thinner = Executors.newSingleThreadScheduledExecutor(r -> {
      Thread thread = new Thread(r, "revision-thinning");
      thread.setDaemon(true);
      return thread;
    });
    thinner.scheduleAtFixedRate(this::thinAll, FIRST_THINNING.toMillis(), THINNING_PERIOD.toMillis(), TimeUnit.MILLISECONDS);
  }

  @Override
  public void destroy() {
    if (thinner != null) thinner.shutdownNow();
  }

  /** An app's data, in {@code folder} of each user's: thinned out and backed up from then on. */
  public AppStores forApp(String folder) {
    return apps.computeIfAbsent(folder, f -> new AppStores(this, f, clock));
  }

  /** Every app's data of every user; one failing doesn't stop the others. */
  void thinAll() {
    for (AppStores app : apps.values()) {
      for (String username : app.usernamesWithData()) {
        try {
          int deleted = app.getStore(username).thin(clock.millis());
          if (deleted > 0) LOGGER.info("Thinned out " + deleted + " old revision(s) of " + username + "/" + app.folder());
        } catch (IOException | RuntimeException e) {
          LOGGER.log(Level.SEVERE, "Could not thin out the revisions of " + username + "/" + app.folder(), e);
        }
      }
    }
  }

  /** The user's stores that exist, by folder. */
  private List<UserNoteStore> storesOf(String username) throws IOException {
    List<UserNoteStore> stores = new ArrayList<>();
    for (AppStores app : apps.values().stream().sorted(Comparator.comparing(AppStores::folder)).toList()) {
      if (app.hasData(username)) stores.add(app.getStore(username));
    }
    return stores;
  }

  /** Each user's folder, their stores and vault locked: nothing is caught half written. */
  @Override
  public void addTo(Backup backup) throws IOException {
    for (String username : usernamesWithData()) {
      List<Object> locks = new ArrayList<>(storesOf(username));
      locks.add(getVault(username));
      addLocked(backup, username, locks);
    }
  }

  /** The stores' and the vault's methods are synchronized: no commit while they're copied. */
  private void addLocked(Backup backup, String username, List<Object> locks) throws IOException {
    if (locks.isEmpty()) {
      backup.addTree(usersDir.resolve(username), "data/users/" + username + "/");
      return;
    }
    synchronized (locks.get(0)) {
      addLocked(backup, username, locks.subList(1, locks.size()));
    }
  }

  /** Each user's stores and their last changes, which every change to a store moves on, and their vault's revision. */
  @Override
  public String fingerprint() throws IOException {
    StringBuilder all = new StringBuilder();
    for (String username : usernamesWithData().stream().sorted().toList()) {
      all.append(username);
      for (UserNoteStore store : storesOf(username)) all.append(':').append(store.getStoreId()).append(':').append(store.getLastSeq());
      all.append(':').append(getVault(username).revision()).append('\n');
    }
    return all.toString();
  }

  /** The users with a data folder, removed ones included; none if it can't be listed. */
  public List<String> usernamesWithData() {
    List<String> usernames = new ArrayList<>();
    if (!Files.isDirectory(usersDir)) return usernames;
    try (DirectoryStream<Path> dirs = Files.newDirectoryStream(usersDir, Files::isDirectory)) {
      for (Path dir : dirs) {
        String username = dir.getFileName().toString();
        if (SettingsService.USERNAME_PATTERN.matcher(username).matches()) usernames.add(username);
      }
    } catch (IOException e) {
      LOGGER.log(Level.SEVERE, "Could not list " + usersDir, e);
    }
    return usernames;
  }

  /**
   * @return the size in UTF-8 bytes of each of the user's notes, in every app, larger than {@code minBytes}, deleted
   * ones aside; none if the user has no data yet (nothing is created for them).
   */
  public List<Long> sizesAbove(String username, long minBytes) throws IOException {
    List<Long> sizes = new ArrayList<>();
    for (UserNoteStore store : storesOf(username)) {
      store.list().stream().filter(note -> !note.deleted() && note.size() > minBytes).map(NoteMeta::size).forEach(sizes::add);
    }
    return sizes;
  }

  /** @return whether there's a data folder for {@code username}, e.g. left by a user removed from credentials.json. */
  public boolean hasData(String username) {
    return Files.exists(userFolder(username));
  }

  public synchronized UserVault getVault(String username) throws IOException {
    Path folder = userFolder(username);
    UserVault vault = vaults.get(username);
    if (vault == null) {
      vault = UserVault.open(folder);
      vaults.put(username, vault);
    }
    return vault;
  }

  Path userFolder(String username) {
    if (username == null || !SettingsService.USERNAME_PATTERN.matcher(username).matches()) {
      throw new IllegalArgumentException("Invalid username: " + username);
    }
    return usersDir.resolve(username);
  }
}
