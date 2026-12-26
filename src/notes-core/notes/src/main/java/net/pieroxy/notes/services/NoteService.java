package net.pieroxy.notes.services;

import net.pieroxy.nullbird.api.metadata.InvalidInputException;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.SyncService;
import net.pieroxy.nullbird.storage.EncryptedText;
import net.pieroxy.nullbird.storage.MetaWrite;
import net.pieroxy.nullbird.storage.NoteHistory;
import net.pieroxy.nullbird.storage.NoteMeta;
import net.pieroxy.nullbird.storage.NoteOptions;
import net.pieroxy.nullbird.storage.Revision;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.nullbird.sync.NoteDefaults;
import net.pieroxy.nullbird.sync.TagOptions;
import net.pieroxy.nullbird.sync.TagPaths;
import net.pieroxy.nullbird.sync.Vault;
import net.pieroxy.nullbird.sync.VaultKeys;

import java.io.IOException;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.Logger;
import java.util.regex.Pattern;

/**
 * The notes: synced as every app's data (see {@link SyncService}), and what only Notes does with them.
 * <p>
 * A published note has a public link: a random token, kept as its {@link NoteOptions#PUBLISHED}
 * option, which only {@link #publish} and {@link #unpublish} change. A password protected note can't
 * be published.
 */
public class NoteService extends SyncService {
  private final static Logger LOGGER = Logger.getLogger(NoteService.class.getName());
  /** In each user's folder. */
  public static final String FOLDER = "notes";
  /** 128 random bits, base64url. */
  public static final Pattern TOKEN_PATTERN = Pattern.compile("[A-Za-z0-9_-]{22}");
  private static final SecureRandom RANDOM = new SecureRandom();

  /**
   * Where each published note is, by token; built on the first lookup (see {@link #findPublished}).
   * Its own lock, never held while taking a store's: building it takes them.
   */
  private final Object publishedLock = new Object();
  private Map<String, PublishedRef> published;

  private record PublishedRef(String username, String noteId) {}

  /**
   * A published note, as it is now: its options as they apply, its own, its tags' or the user's
   * defaults (see {@link TagOptions#effective}).
   */
  public record PublishedNote(String username, NoteMeta meta, String content, boolean markdown, boolean monospace, boolean nowrap) {}

  private NoteStoreService vaults;

  public NoteService() {
    super(FOLDER);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    super.init(serviceProvider);
    vaults = serviceProvider.getNoteStoreService();
  }

  /**
   * Gives the note a public link, or a new one replacing it with {@code newLink}.
   *
   * @return its token; null if there's no such note, or it's deleted.
   * @throws InvalidInputException if it's password protected.
   */
  public String publish(String username, String noteId, boolean newLink) throws IOException {
    UserNoteStore store = noteStores.getStore(username);
    String old;
    String token;
    synchronized (store) {
      NoteMeta head = store.get(noteId);
      if (head == null || head.deleted()) return null;
      if (EncryptedText.is(store.readContent(noteId))) throw new InvalidInputException("A password protected note can't be published.");
      old = head.options().get(NoteOptions.PUBLISHED);
      if (old != null && !newLink) return old;
      token = newToken();
      store.commitMeta(noteId, new MetaWrite(null, null, null, null, Map.of(NoteOptions.PUBLISHED, token), null));
    }
    synchronized (publishedLock) {
      if (published != null) {
        if (old != null) published.remove(old);
        published.put(token, new PublishedRef(username, noteId));
      }
    }
    return token;
  }

  /** Its link stops working. @return false if there's no such note. */
  public boolean unpublish(String username, String noteId) throws IOException {
    UserNoteStore store = noteStores.getStore(username);
    String old;
    synchronized (store) {
      NoteMeta head = store.get(noteId);
      if (head == null) return false;
      old = head.options().get(NoteOptions.PUBLISHED);
      if (old == null) return true;
      store.commitMeta(noteId, new MetaWrite(null, null, null, null, null, List.of(NoteOptions.PUBLISHED)));
    }
    synchronized (publishedLock) {
      if (published != null) published.remove(old);
    }
    return true;
  }

  /**
   * The note published under {@code token}, checked against the note as it is now: the index may
   * still have a deleted note. Whether its user still exists is the caller's to check.
   *
   * @return null if there's none.
   */
  public PublishedNote findPublished(String token) throws IOException {
    if (token == null || !TOKEN_PATTERN.matcher(token).matches()) return null;
    PublishedRef ref;
    synchronized (publishedLock) {
      if (published == null) published = indexPublished();
      ref = published.get(token);
    }
    if (ref == null) return null;
    UserNoteStore store = noteStores.getStore(ref.username());
    synchronized (store) {
      NoteMeta meta = store.get(ref.noteId());
      if (meta == null || meta.deleted() || !token.equals(meta.options().get(NoteOptions.PUBLISHED))) return null;
      String content = store.readContent(meta.id());
      if (EncryptedText.is(content)) return null;
      Map<String, String> own = meta.options();
      NoteDefaults defaults = store.noteDefaults();
      boolean nowrap = TagOptions.effective(own.get(NoteOptions.NOWRAP), tagValuesInOrder(store, meta.tags(), o -> o.wrap() == null ? null : !o.wrap()),
          defaults.isNowrap());
      return new PublishedNote(ref.username(), meta, content,
          TagOptions.effective(own.get(NoteOptions.MARKDOWN), tagValuesInOrder(store, meta.tags(), TagOptions::markdown), defaults.isMarkdown()),
          TagOptions.effective(own.get(NoteOptions.MONOSPACE), tagValuesInOrder(store, meta.tags(), TagOptions::monospace), defaults.isMonospace()),
          nowrap);
    }
  }

  /** Every user's published notes. A user whose notes can't be read is skipped, logged. */
  private Map<String, PublishedRef> indexPublished() {
    Map<String, PublishedRef> index = new HashMap<>();
    for (String username : noteStores.usernamesWithData()) {
      try {
        for (NoteMeta meta : noteStores.getStore(username).list()) {
          String token = meta.options().get(NoteOptions.PUBLISHED);
          if (token != null && !meta.deleted()) index.put(token, new PublishedRef(username, meta.id()));
        }
      } catch (IOException | RuntimeException e) {
        LOGGER.warning("Could not list the published notes of " + username + ": " + e.getMessage());
      }
    }
    return index;
  }

  private static String newToken() {
    byte[] bytes = new byte[16];
    RANDOM.nextBytes(bytes);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  /**
   * What each of {@code tags} says for an option, in the user's tag order (alphabetical without one,
   * as the clients); null for one saying nothing. A tag says what it sets, or else what the nearest
   * tag above it sets (see TagPaths): "work/clients" follows "work" unless it sets its own. Tags above
   * another of the note's say nothing more: "work/clients" decides, not "work" next to it.
   */
  private static List<Boolean> tagValuesInOrder(UserNoteStore store, List<String> tags, java.util.function.Function<TagOptions, Boolean> pick) {
    UserNoteStore.StoredTagOrder order = store.getTagOrder();
    List<String> deciding = TagPaths.withoutRedundant(tags);
    List<String> tree = TagPaths.treeOrder(deciding, order == null ? null : order.tags(),
        String.CASE_INSENSITIVE_ORDER.thenComparing(java.util.Comparator.naturalOrder()));
    UserNoteStore.StoredTagOptions options = store.getTagOptions();
    List<Boolean> values = new ArrayList<>();
    for (String tag : tree) {
      if (!deciding.contains(tag)) continue;
      Boolean value = null;
      List<String> chain = new ArrayList<>(TagPaths.ancestors(tag));
      chain.add(tag);
      for (int i = chain.size() - 1; i >= 0 && value == null && options != null; i--) {
        TagOptions own = options.tags().get(chain.get(i));
        if (own != null) value = pick.apply(own);
      }
      values.add(value);
    }
    return values;
  }

  /**
   * A note's history, as editing sessions (see NoteHistory): those of a note in the trash too.
   *
   * @return newest first; null if there's no such note.
   */
  public List<NoteHistory.Entry> history(String username, String noteId) throws IOException {
    List<NoteHistory.Step> steps = noteStores.getStore(username).historySteps(noteId);
    return steps == null ? null : NoteHistory.sessions(steps);
  }

  /** @return a revision's text; null if there's no such note or revision (thinned out). */
  public String revisionText(String username, String noteId, int revision) throws IOException {
    Revision stored = noteStores.getStore(username).readRevision(noteId, revision);
    return stored == null ? null : stored.content();
  }

  /** Null while the user has none. */
  public Vault vault(String username) throws IOException {
    return vaults.getVault(username).get();
  }

  /**
   * Creates the user's vault ({@code baseRevision} 0) or replaces it.
   *
   * @return the vault now; null if {@code baseRevision} isn't its revision, nothing changed.
   * @throws InvalidInputException if {@code keys} can't be stored.
   */
  public Vault saveVault(String username, int baseRevision, VaultKeys keys) throws IOException {
    String invalid = keys == null ? "No keys." : keys.invalid();
    if (invalid != null) throw new InvalidInputException(invalid);
    Vault saved = vaults.getVault(username).save(baseRevision, keys);
    if (saved != null) LOGGER.info(username + (baseRevision == 0 ? " created their vault" : " changed their vault"));
    return saved;
  }
}
