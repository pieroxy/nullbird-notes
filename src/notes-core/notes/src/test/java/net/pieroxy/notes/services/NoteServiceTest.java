package net.pieroxy.notes.services;

import net.pieroxy.nullbird.api.metadata.InvalidInputException;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.services.BackupService;
import net.pieroxy.nullbird.services.ClientGuardService;
import net.pieroxy.nullbird.services.FontService;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.SecondFactorService;
import net.pieroxy.nullbird.services.ServiceProvider;
import net.pieroxy.nullbird.services.SessionService;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.services.WebServerService;
import net.pieroxy.nullbird.storage.UserVault;
import net.pieroxy.nullbird.sync.NoteChange;
import net.pieroxy.nullbird.sync.Vault;
import net.pieroxy.nullbird.sync.VaultKeys;
import net.pieroxy.nullbird.utils.Hashes;
import org.junit.After;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

import java.io.File;
import java.io.IOException;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertThrows;

/** What Notes adds to SyncService, besides publishing (see NotePublishingTest). */
public class NoteServiceTest {
  private static final String A = "00000001-0000-4000-8000-000000000001";

  @Rule
  public TemporaryFolder tmp = new TemporaryFolder();

  private NoteService service;

  @Before
  public void setUp() {
    Configuration config = new Configuration();
    config.setMaxNoteSizeMb(1);
    SettingsService settings = new SettingsService(config, new File(tmp.getRoot(), "credentials.json"), tmp.getRoot());
    NoteStoreService stores = new NoteStoreService();
    service = new NoteService();
    ServiceProvider provider = new ServiceProvider(settings, new SessionService(), new ClientGuardService(), stores, service,
        new ImportService(), new FontService(), new WebServerService(new NotesWebApp()), new SecondFactorService(), new BackupService(), new MailInService(), GuideService.none());
    stores.init(provider);
    service.init(provider);
  }

  @After
  public void tearDown() {
    service.destroy();
  }

  @Test
  public void anEncryptedNoteCantBePublished() throws IOException {
    String text = "Card\nnbenc1:AAAA";
    service.push("alice", "device-1", new NoteChange("change-1", A, 0, null, text, null, Hashes.sha256(text), false, null));
    assertThrows(InvalidInputException.class, () -> service.publish("alice", A, false));
  }

  private static VaultKeys keys(String wrapped) {
    return new VaultKeys("PBKDF2-SHA256", "c2FsdA==", 600_000, wrapped, "cmVjb3Zlcnk=");
  }

  @Test
  public void theVaultIsCreatedOnceThenReplacedFromItsRevisionOnly() throws Exception {
    assertNull(service.vault("alice"));
    Vault created = service.saveVault("alice", 0, keys("a2V5MQ=="));
    assertEquals(new Vault(1, keys("a2V5MQ==")), created);
    assertNull("a second device creating one", service.saveVault("alice", 0, keys("a2V5Mg==")));
    assertEquals(new Vault(2, keys("a2V5Mw==")), service.saveVault("alice", 1, keys("a2V5Mw==")));
    assertNull("replacing an older revision", service.saveVault("alice", 1, keys("a2V5NA==")));

    UserVault reopened = UserVault.open(tmp.getRoot().toPath().resolve("users").resolve("alice"));
    assertEquals(new Vault(2, keys("a2V5Mw==")), reopened.get());
  }

  @Test
  public void invalidVaultKeysAreRefused() {
    assertThrows(InvalidInputException.class, () -> service.saveVault("alice", 0, keys("not base64!")));
    assertThrows(InvalidInputException.class, () -> service.saveVault("alice", 0,
        new VaultKeys("PBKDF2-SHA256", "c2FsdA==", 1000, "a2V5", "cmVjb3Zlcnk=")));
    assertThrows(InvalidInputException.class, () -> service.saveVault("alice", 0, null));
  }
}
