package net.pieroxy.notes.services;

import com.google.gson.Gson;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.config.PasswordHasher;
import net.pieroxy.nullbird.services.BackupService;
import net.pieroxy.nullbird.services.ClientGuardService;
import net.pieroxy.nullbird.services.FontService;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.AppStores;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.SecondFactorService;
import net.pieroxy.nullbird.services.ServiceProvider;
import net.pieroxy.nullbird.services.SessionService;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.services.WebServerService;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.TagOptions;
import net.pieroxy.nullbird.sync.TagOptionsChange;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Stream;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class GuideServiceTest {
  /** A second later at each call: what's added later is newer. */
  private static final Clock CLOCK = new Clock() {
    private long millis = Instant.parse("2026-12-17T10:00:00Z").toEpochMilli();

    @Override
    public synchronized long millis() {
      return millis += 1000;
    }

    @Override
    public Instant instant() {
      return Instant.ofEpochMilli(millis());
    }

    @Override
    public java.time.ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }
  };

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private SettingsService settings;
  private NoteStoreService users;
  private AppStores stores;
  private ServiceProvider provider;

  @Before
  public void setUp() throws IOException {
    String hash = new Gson().toJson(PasswordHasher.hash("secret"));
    Files.writeString(new File(tmp.getRoot(), "credentials.json").toPath(), "{\"users\":["
        + "{\"username\":\"alice\",\"admin\":true,\"password\":" + hash + "},"
        + "{\"username\":\"bob\",\"password\":" + hash + "},"
        + "{\"username\":\"carol\",\"password\":" + hash + "}]}", StandardCharsets.UTF_8);
    settings = new SettingsService(new Configuration(), new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    settings.start();
    users = new NoteStoreService();
    stores = users.forApp(NoteService.FOLDER);
    provider = new ServiceProvider(settings, new SessionService(), new ClientGuardService(), users, new NoteService(),
        new ImportService(), new FontService(), new WebServerService(new NotesWebApp()), new SecondFactorService(), new BackupService(), new MailInService(),
        GuideService.none());
    users.init(provider);
  }

  private GuideService started(String version) {
    GuideService guide = new GuideService("guide-test", version, CLOCK);
    guide.init(provider);
    guide.start();
    return guide;
  }

  /** Newest first, as a list sorted by date shows them. */
  private List<NoteMeta> notes(String username) throws IOException {
    return stores.getStore(username).list().stream().sorted(Comparator.comparingLong(NoteMeta::modifiedAt).reversed()).toList();
  }

  private List<String> titles(String username) throws IOException {
    return notes(username).stream().map(NoteMeta::title).toList();
  }

  @Test
  public void aNewStoreGetsTheGuideWithTheAdminPartForAnAdmin() throws IOException {
    started("1.0.0");

    assertEquals(List.of("# First", "# Second", "# Admin"), titles("alice"));
    assertEquals(List.of("# First", "# Second"), titles("bob"));
    NoteMeta first = notes("alice").get(0);
    assertEquals(List.of(GuideService.TAG), first.tags());
    assertEquals(Map.of("markdown", "true"), first.options());
    assertEquals(List.of(GuideService.ADMIN_TAG), notes("alice").get(2).tags());
    assertEquals(Boolean.TRUE, stores.getStore("alice").getTagOptions().tags().get(GuideService.TAG).rendered());
  }

  @Test
  public void aUserOfAnotherAppGetsItWhenTheyFirstUseNotes() throws IOException {
    users.forApp("other").getStore("bob");
    started("1.0.0");
    assertFalse(stores.hasData("bob"));

    assertEquals(List.of("# First", "# Second"), titles("bob"));
    assertEquals("the other app's data has none", 0, users.forApp("other").getStore("bob").list().size());
  }

  @Test
  public void anExistingStoreDoesntGetIt() throws IOException {
    stores.getStore("bob");
    started("1.0.0");

    assertEquals(List.of(), titles("bob"));
  }

  @Test
  public void addingItAgainAddsEverything() throws IOException {
    GuideService guide = started("1.0.0");
    stores.getStore("bob");

    assertEquals(2, guide.addGuide("bob"));
    assertEquals(4, notes("bob").size());
    assertEquals(3, guide.addGuide("alice"));
  }

  @Test
  public void addingItAgainOpensItsNotesRenderedKeepingTheTagsOtherOptions() throws IOException {
    GuideService guide = started("1.0.0");
    UserNoteStore store = stores.getStore("bob");
    store.setTagOptions(List.of(new TagOptionsChange(GuideService.TAG, TagOptions.colors("red", null, null, null, null))));

    guide.addGuide("bob");

    TagOptions options = store.getTagOptions().tags().get(GuideService.TAG);
    assertEquals("red", options.dot());
    assertEquals(Boolean.TRUE, options.rendered());
  }

  @Test
  public void whatsNewGoesToUsersWithNotesOnceForEachVersionSinceTheLastOne() throws IOException {
    started("1.0.0");
    stores.getStore("alice");
    stores.getStore("bob");

    started("1.2.0");
    started("1.2.0");

    assertEquals(List.of("# New in 1.2", "# New in 1.1", "# New in 1.1 for admins", "# First"),
        titles("alice").subList(0, 4));
    assertEquals(List.of("# New in 1.2", "# New in 1.1", "# First", "# Second"), titles("bob"));
    assertFalse("no notes, no What's new", stores.hasData("carol"));

    started("1.3.0-SNAPSHOT");
    assertEquals("# New in 1.3", titles("bob").get(0));
    assertEquals(5, titles("bob").size());
  }

  @Test
  public void aServerWithoutARecordGivesNoWhatsNew() throws IOException {
    stores.getStore("bob");

    started("1.2.0");

    assertEquals(List.of(), titles("bob"));
    assertTrue(Files.readString(tmp.getRoot().toPath().resolve("guide.json")).contains("1.2.0"));
  }

  @Test
  public void comparesVersionsByNumber() {
    assertTrue(GuideService.compare("1.10.0", "1.9.2") > 0);
    assertEquals(0, GuideService.compare("1.5.0-SNAPSHOT", "1.5.0"));
    assertTrue(GuideService.compare("1.5", "1.5.1") < 0);
  }

  /** The real guide: its index and its files match, and each note has a title. */
  @Test
  public void theGuideIsComplete() throws IOException {
    GuideService.Index index;
    try (var in = new InputStreamReader(Objects.requireNonNull(getClass().getClassLoader().getResourceAsStream("guide/index.json")),
        StandardCharsets.UTF_8)) {
      index = new Gson().fromJson(in, GuideService.Index.class);
    }
    Path root = Path.of("src/main/resources/guide");
    assertEquals(sorted(index.user()), files(root.resolve("user")));
    assertEquals(sorted(index.admin()), files(root.resolve("admin")));
    for (String folder : List.of("user", "admin")) {
      for (String file : files(root.resolve(folder))) {
        String text = Files.readString(root.resolve(folder).resolve(file), StandardCharsets.UTF_8);
        assertTrue(folder + "/" + file + " starts with its title", text.startsWith("# ") && text.indexOf('\n') > 2);
        assertTrue(folder + "/" + file + " is short", text.length() < 4000);
      }
    }
    Path whatsNew = root.resolve("whats-new");
    if (Files.isDirectory(whatsNew)) {
      for (String file : files(whatsNew)) {
        String version = file.replaceFirst("(-admin)?\\.md$", "");
        assertTrue(file + " is listed in index.json", index.whatsNew().contains(version));
      }
    }
  }

  private static List<String> sorted(List<String> names) {
    return names.stream().sorted().toList();
  }

  private static List<String> files(Path folder) throws IOException {
    try (Stream<Path> list = Files.list(folder)) {
      return list.map(path -> path.getFileName().toString()).sorted().toList();
    }
  }
}
