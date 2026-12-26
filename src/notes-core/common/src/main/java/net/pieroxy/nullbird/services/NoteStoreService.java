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
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BiConsumer;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Each user's {@link UserNoteStore}, in {@code <dataFolder>/users/<username>/notes}, and their
 * {@link UserVault}, in {@code <dataFolder>/users/<username>}, opened on first use. Thins out old revisions shortly after startup, then daily (see {@link UserNoteStore#thin}).
 * Gives them all to the backups.
 */
public class NoteStoreService implements Service, BackupSource {
  private final static Logger LOGGER = Logger.getLogger(NoteStoreService.class.getName());
  /** Not right at startup: it reads every revision file. */
  private static final Duration FIRST_THINNING = Duration.ofMinutes(1);
  private static final Duration THINNING_PERIOD = Duration.ofDays(1);

  private final Clock clock;
  private final Map<String, UserNoteStore> stores = new HashMap<>();
  private final Map<String, UserVault> vaults = new HashMap<>();
  private Path usersDir;
  private ScheduledExecutorService thinner;
  private BiConsumer<String, UserNoteStore> onCreated = (username, store) -> {};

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

  /** Every user's notes; one failing doesn't stop the others. */
  void thinAll() {
    for (String username : usernamesWithData()) {
      try {
        int deleted = getStore(username).thin(clock.millis());
        if (deleted > 0) LOGGER.info("Thinned out " + deleted + " old revision(s) of " + username);
      } catch (IOException | RuntimeException e) {
        LOGGER.log(Level.SEVERE, "Could not thin out the revisions of " + username, e);
      }
    }
  }

  /** Each user's folder, their store and vault locked: nothing is caught half written. */
  @Override
  public void addTo(Backup backup) throws IOException {
    for (String username : usernamesWithData()) {
      UserNoteStore store = getStore(username);
      UserVault vault = getVault(username);
      // Their methods are synchronized: no commit while they're copied.
      synchronized (store) {
        synchronized (vault) {
          backup.addTree(usersDir.resolve(username), "data/users/" + username + "/");
        }
      }
    }
  }

  /** Each user's store and last change, which every change to a store moves on, and their vault's revision. */
  @Override
  public String fingerprint() throws IOException {
    StringBuilder all = new StringBuilder();
    for (String username : usernamesWithData().stream().sorted().toList()) {
      UserNoteStore store = getStore(username);
      all.append(username).append(':').append(store.getStoreId()).append(':').append(store.getLastSeq())
          .append(':').append(getVault(username).revision()).append('\n');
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
   * @return the size in UTF-8 bytes of each of the user's notes larger than {@code minBytes}, deleted
   * ones aside; none if the user has no data yet (nothing is created for them).
   */
  public List<Long> sizesAbove(String username, long minBytes) throws IOException {
    if (!hasData(username)) return List.of();
    return getStore(username).list().stream().filter(note -> !note.deleted() && note.size() > minBytes).map(NoteMeta::size).toList();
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

  private Path userFolder(String username) {
    if (username == null || !SettingsService.USERNAME_PATTERN.matcher(username).matches()) {
      throw new IllegalArgumentException("Invalid username: " + username);
    }
    return usersDir.resolve(username);
  }

  public synchronized UserNoteStore getStore(String username) throws IOException {
    Path folder = userFolder(username).resolve("notes");
    UserNoteStore store = stores.get(username);
    if (store == null) {
      boolean created = !Files.exists(folder);
      store = UserNoteStore.open(folder, clock);
      stores.put(username, store);
      if (created) onCreated.accept(username, store);
    }
    return store;
  }

  /**
   * Called when a user's store is created, the first time their notes are used: before anyone gets
   * it, under this service's lock.
   */
  public synchronized void setOnCreated(BiConsumer<String, UserNoteStore> onCreated) {
    this.onCreated = onCreated;
  }
}
