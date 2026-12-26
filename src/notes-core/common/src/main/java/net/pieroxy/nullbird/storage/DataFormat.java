package net.pieroxy.nullbird.storage;

import com.google.gson.Gson;
import com.google.gson.JsonParseException;
import net.pieroxy.nullbird.utils.AtomicFiles;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Map;
import java.util.logging.Logger;
import java.util.stream.Stream;

/**
 * The version of everything the server stores in the data folder, in {@code <dataFolder>/format.json}.
 * Checked on startup, before anything reads or writes the data: an older format is migrated, a
 * newer one (written by a later version of the server) refuses to start.
 */
public final class DataFormat {
  private final static Logger LOGGER = Logger.getLogger(DataFormat.class.getName());
  public static final int CURRENT_VERSION = 3;
  public static final String FILE_NAME = "format.json";
  private static final Gson GSON = new Gson();

  /** Turns the data folder from format {@code from} into {@code from + 1}. */
  interface Migration {
    int from();

    void migrate(Path dataFolder) throws IOException;
  }

  /** In order: one per version below {@link #CURRENT_VERSION}. */
  private static final List<Migration> MIGRATIONS = List.of(
      // 2 stores older revisions as deltas: format 1's complete revision files are still valid.
      new Unchanged(1),
      new NotesFilesMoved());

  /** A version bump with nothing to rewrite: it only keeps older servers off newer data. */
  private record Unchanged(int from) implements Migration {
    @Override
    public void migrate(Path dataFolder) {
    }
  }

  /**
   * Format 3: what's in a user's folder about their notes moves from it to its {@code notes} folder,
   * next to the notes, for other apps to have a folder of their own. vault.json stays: it's the user's.
   */
  private static final class NotesFilesMoved implements Migration {
    /** Where each file was in the user's folder, and its name now in {@code notes}. */
    static final Map<String, String> MOVES = Map.of(
        "user.json", "sync.json",
        "tag-order.json", "tag-order.json",
        "tag-events.json", "tag-events.json",
        "tag-options.json", "tag-options.json",
        "note-defaults.json", "note-defaults.json",
        "purged.json", "purged.json");

    @Override
    public int from() {
      return 2;
    }

    @Override
    public void migrate(Path dataFolder) throws IOException {
      for (Path old : leftBehind(dataFolder)) {
        Path target = old.resolveSibling("notes").resolve(MOVES.get(old.getFileName().toString()));
        // Never both: whichever is right, the other would be lost.
        if (Files.exists(target)) throw new IllegalStateException(old + " and " + target + " both exist: keep only one of them.");
        Files.createDirectories(target.getParent());
        Files.move(old, target, StandardCopyOption.ATOMIC_MOVE);
      }
    }

    /** The files still where format 2 had them. */
    static List<Path> leftBehind(Path dataFolder) throws IOException {
      Path users = dataFolder.resolve("users");
      if (!Files.isDirectory(users)) return List.of();
      try (Stream<Path> folders = Files.list(users)) {
        return folders.filter(Files::isDirectory).flatMap(user -> MOVES.keySet().stream().map(user::resolve))
            .filter(Files::exists).sorted().toList();
      }
    }
  }

  private record Format(Integer version) {}

  private DataFormat() {}

  /**
   * Brings the data folder to {@link #CURRENT_VERSION}. Without format.json, a folder already
   * holding data is in format 1 (data written before format.json existed); an empty one is new.
   *
   * @throws IllegalStateException if the format is newer than this server's, if format.json can't be
   *     read, or if some of the data is in an older format than it says (an old backup restored over newer data).
   */
  public static void upgrade(Path dataFolder) throws IOException {
    upgrade(dataFolder, CURRENT_VERSION, MIGRATIONS);
    List<Path> old = NotesFilesMoved.leftBehind(dataFolder);
    if (!old.isEmpty()) {
      throw new IllegalStateException(old.get(0) + " is where an older data format had it, but " + dataFolder.resolve(FILE_NAME)
          + " says format " + CURRENT_VERSION + ". Is it an older backup, restored over newer data? Restored into an empty data folder, it's migrated.");
    }
  }

  static void upgrade(Path dataFolder, int currentVersion, List<Migration> migrations) throws IOException {
    Path file = dataFolder.resolve(FILE_NAME);
    int version;
    if (Files.exists(file)) {
      version = read(file);
    } else {
      version = holdsData(dataFolder) ? 1 : currentVersion;
      write(file, version);
    }
    if (version > currentVersion) {
      throw new IllegalStateException(dataFolder + " is in data format " + version + ", written by a later version of notes: this one"
          + " only reads format " + currentVersion + " and older. Run a later version.");
    }
    while (version < currentVersion) {
      int from = version;
      Migration migration = migrations.stream().filter(m -> m.from() == from).findFirst()
          .orElseThrow(() -> new IllegalStateException("No migration from data format " + from));
      LOGGER.info("Migrating " + dataFolder + " from data format " + from + " to " + (from + 1));
      migration.migrate(dataFolder);
      version = from + 1;
      // After each step: an interrupted migration resumes from the step it was in.
      write(file, version);
    }
  }

  private static int read(Path file) throws IOException {
    try {
      Format format = GSON.fromJson(Files.readString(file, StandardCharsets.UTF_8), Format.class);
      if (format != null && format.version() != null && format.version() >= 1) return format.version();
    } catch (JsonParseException e) {
      // Reported below.
    }
    throw new IllegalStateException(file + " is unreadable: it should hold {\"version\": N}.");
  }

  private static void write(Path file, int version) throws IOException {
    AtomicFiles.write(file, GSON.toJson(new Format(version)).getBytes(StandardCharsets.UTF_8));
  }

  /** Logs, the extracted webapp and Tomcat's work folder are recreated as needed: they aren't data. */
  private static boolean holdsData(Path dataFolder) {
    return Files.exists(dataFolder.resolve("users")) || Files.exists(dataFolder.resolve("sessions.json"));
  }
}
