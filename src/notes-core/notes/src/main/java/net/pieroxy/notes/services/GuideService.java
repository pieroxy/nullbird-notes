package net.pieroxy.notes.services;

import com.google.gson.Gson;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.AppStores;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.storage.NoteOptions;
import net.pieroxy.nullbird.storage.NoteWrite;
import net.pieroxy.nullbird.storage.StaleRevisionException;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.TagOptions;
import net.pieroxy.nullbird.sync.TagOptionsChange;
import net.pieroxy.nullbird.utils.AtomicFiles;
import net.pieroxy.nullbird.utils.BuildInfo;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * The guide: notes explaining the app, in the jar's {@code guide/} resources (see
 * {@link Index}). A user gets it when their store is created, the admin part too if they're an
 * admin then, and again whenever they ask. Either way, its tag's notes then open rendered.
 * <p>
 * A release adding features may come with What's new notes: on the first start of that version,
 * every user with notes gets them. {@code <dataFolder>/guide.json} keeps the last version they were
 * given for; a server without it starts from its own version, giving none.
 */
public class GuideService implements Service {
  private final static Logger LOGGER = Logger.getLogger(GuideService.class.getName());
  private static final Gson GSON = new Gson();
  public static final String TAG = "nullbird-notes";
  public static final String ADMIN_TAG = TAG + "/admin";
  private static final String DEVICE_ID = "guide";

  /**
   * {@code guide/index.json}.
   *
   * @param user     the user notes' files, in {@code user/}, in the order they're read.
   * @param admin    the admin notes' files, in {@code admin/}, likewise.
   * @param whatsNew the versions with What's new notes, in {@code whats-new/}: {@code <version>.md}
   *                 for everyone, {@code <version>-admin.md} for admins; either may be absent.
   */
  public record Index(List<String> user, List<String> admin, List<String> whatsNew) {}

  /** {@code <dataFolder>/guide.json}. */
  private record State(String whatsNewGiven) {}

  private record Note(String text, String tag) {}

  private final String root;
  private final String version;
  private final Clock clock;
  private Index index;
  private SettingsService settings;
  private AppStores noteStores;

  public GuideService() {
    this("guide", BuildInfo.VERSION, Clock.systemUTC());
  }

  /** @param root the resources' folder; null: no guide at all. */
  GuideService(String root, String version, Clock clock) {
    this.root = root;
    this.version = version;
    this.clock = clock;
  }

  /** No guide: for tests that count notes. */
  public static GuideService none() {
    return new GuideService(null, BuildInfo.VERSION, Clock.systemUTC());
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class, NoteStoreService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
    noteStores = serviceProvider.getNoteStoreService().forApp(NoteService.FOLDER);
  }

  @Override
  public void start() {
    if (root == null) return;
    try {
      index = GSON.fromJson(resource("index.json"), Index.class);
    } catch (IOException e) {
      throw new IllegalStateException("Could not read the guide", e);
    }
    noteStores.setOnCreated(this::onStoreCreated);
    try {
      giveWhatsNew();
    } catch (IOException | RuntimeException e) {
      LOGGER.log(Level.SEVERE, "Could not give the What's new notes", e);
    }
  }

  @Override
  public void destroy() {}

  private void onStoreCreated(String username, UserNoteStore store) {
    try {
      int added = add(store, guide(isAdmin(username)));
      openRendered(store);
      LOGGER.info(username + " got the guide: " + added + " notes");
    } catch (IOException | RuntimeException e) {
      LOGGER.log(Level.SEVERE, "Could not give the guide to " + username, e);
    }
  }

  /**
   * The whole guide again, as new notes: the user's copies are left as they are.
   *
   * @return the number of notes added.
   */
  public int addGuide(String username) throws IOException {
    if (root == null) return 0;
    UserNoteStore store = noteStores.getStore(username);
    int added = add(store, guide(isAdmin(username)));
    openRendered(store);
    LOGGER.info(username + " added the guide again: " + added + " notes");
    return added;
  }

  private boolean isAdmin(String username) {
    var user = settings.getUser(username);
    return user != null && user.isAdmin();
  }

  private List<Note> guide(boolean admin) throws IOException {
    List<Note> notes = new ArrayList<>();
    for (String file : index.user()) notes.add(new Note(resource("user/" + file), TAG));
    if (admin) {
      for (String file : index.admin()) notes.add(new Note(resource("admin/" + file), ADMIN_TAG));
    }
    return notes;
  }

  /** The versions after the one recorded, up to this one, each user's What's new notes for them. */
  private void giveWhatsNew() throws IOException {
    Path file = settings.getDataFolder().toPath().resolve("guide.json");
    State state = Files.isRegularFile(file) ? GSON.fromJson(Files.readString(file, StandardCharsets.UTF_8), State.class) : null;
    if (state != null && state.whatsNewGiven() != null) {
      if (compare(state.whatsNewGiven(), version) >= 0) return;
      // The latest first: on top of the list.
      List<String> releases = index.whatsNew().stream()
          .filter(release -> compare(release, state.whatsNewGiven()) > 0 && compare(release, version) <= 0)
          .sorted((a, b) -> compare(b, a)).toList();
      if (!releases.isEmpty()) giveWhatsNew(releases);
    }
    AtomicFiles.write(file, GSON.toJson(new State(version)).getBytes(StandardCharsets.UTF_8));
  }

  private void giveWhatsNew(List<String> releases) throws IOException {
    List<Note> everyone = new ArrayList<>();
    List<Note> admins = new ArrayList<>();
    for (String release : releases) {
      String forEveryone = optionalResource("whats-new/" + release + ".md");
      String forAdmins = optionalResource("whats-new/" + release + "-admin.md");
      if (forEveryone != null) {
        everyone.add(new Note(forEveryone, TAG));
        admins.add(new Note(forEveryone, TAG));
      }
      if (forAdmins != null) admins.add(new Note(forAdmins, ADMIN_TAG));
    }
    for (var user : settings.listUsers()) {
      String username = user.getUsername();
      if (!noteStores.hasData(username)) continue;
      List<Note> notes = user.isAdmin() ? admins : everyone;
      try {
        add(noteStores.getStore(username), notes);
        if (!notes.isEmpty()) LOGGER.info(username + " got What's new in " + String.join(", ", releases));
      } catch (IOException | RuntimeException e) {
        LOGGER.log(Level.SEVERE, "Could not give What's new in " + String.join(", ", releases) + " to " + username, e);
      }
    }
  }

  /** {@link #TAG}'s other options kept; {@link #ADMIN_TAG} follows it, being nested. */
  private static void openRendered(UserNoteStore store) throws IOException {
    var stored = store.getTagOptions();
    TagOptions o = stored == null ? null : stored.tags().get(TAG);
    TagOptions rendered = o == null
        ? new TagOptions(null, null, null, null, null, null, null, null, null, null, null, null, true, null)
        : new TagOptions(o.dot(), o.stripe(), o.background(), o.text(), o.notes(), o.hidden(), o.markdown(), o.monospace(), o.wrap(),
            o.font(), o.monoFont(), o.sort(), true, o.protect());
    store.setTagOptions(List.of(new TagOptionsChange(TAG, rendered)));
  }

  /** In order, each a millisecond older than the previous: the first on top of a list sorted by date. */
  private int add(UserNoteStore store, List<Note> notes) throws IOException {
    long now = clock.millis();
    for (int i = 0; i < notes.size(); i++) {
      Note note = notes.get(i);
      long at = now - i;
      try {
        store.importNote(UUID.randomUUID().toString(), new NoteWrite(note.text(), false, null, DEVICE_ID, null, List.of(note.tag()),
            Map.of(NoteOptions.MARKDOWN, NoteOptions.ON)), at, at);
      } catch (StaleRevisionException e) {
        throw new IllegalStateException("A new note's ID was taken", e);
      }
    }
    return notes.size();
  }

  private String resource(String path) throws IOException {
    String text = optionalResource(path);
    if (text == null) throw new IOException("Missing from the guide: " + path);
    return text;
  }

  private String optionalResource(String path) throws IOException {
    try (InputStream in = GuideService.class.getClassLoader().getResourceAsStream(root + "/" + path)) {
      return in == null ? null : new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("\r\n", "\n");
    }
  }

  /** Versions as {@code 1.4.0}, by number; anything after a {@code -} is ignored. */
  static int compare(String a, String b) {
    String[] x = a.split("-", 2)[0].split("\\.");
    String[] y = b.split("-", 2)[0].split("\\.");
    for (int i = 0; i < Math.max(x.length, y.length); i++) {
      int c = Integer.compare(i < x.length ? Integer.parseInt(x[i]) : 0, i < y.length ? Integer.parseInt(y[i]) : 0);
      if (c != 0) return c;
    }
    return 0;
  }
}
