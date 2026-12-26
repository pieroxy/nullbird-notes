package net.pieroxy.nullbird.storage;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.pieroxy.nullbird.sync.Vault;
import net.pieroxy.nullbird.sync.VaultKeys;
import net.pieroxy.nullbird.utils.AtomicFiles;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * A user's {@link Vault}, in {@code vault.json}: absent until they create it. In the user's folder
 * rather than an app's: it's theirs, whichever app protects something with it.
 */
public class UserVault {
  private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();

  private final Path file;
  private Vault vault;

  private UserVault(Path file) {
    this.file = file;
  }

  /** @param userFolder may not exist yet. */
  public static UserVault open(Path userFolder) throws IOException {
    UserVault opened = new UserVault(userFolder.resolve("vault.json"));
    if (Files.isRegularFile(opened.file)) opened.vault = GSON.fromJson(Files.readString(opened.file, StandardCharsets.UTF_8), Vault.class);
    return opened;
  }

  /** Null while the user has none. */
  public synchronized Vault get() {
    return vault;
  }

  /**
   * Creates the vault ({@code baseRevision} 0) or replaces it.
   *
   * @return the vault now; null, nothing written, if {@code baseRevision} isn't its revision (0: there's none).
   */
  public synchronized Vault save(int baseRevision, VaultKeys keys) throws IOException {
    if (baseRevision != revision()) return null;
    Vault next = new Vault(baseRevision + 1, keys);
    AtomicFiles.write(file, GSON.toJson(next).getBytes(StandardCharsets.UTF_8));
    vault = next;
    return vault;
  }

  /** 0 while the user has none. */
  public synchronized int revision() {
    return vault == null ? 0 : vault.revision();
  }
}
