package net.pieroxy.notes.services;

import net.pieroxy.notes.config.MailInConfiguration;
import net.pieroxy.notes.config.MailToNoteAddress;
import net.pieroxy.notes.mail.MailHandler;
import net.pieroxy.notes.mail.MailNote;
import net.pieroxy.notes.mail.SmtpServer;
import net.pieroxy.notes.mail.TlsContextProvider;
import net.pieroxy.notes.storage.NoteOptions;
import net.pieroxy.notes.storage.NoteWrite;
import net.pieroxy.notes.storage.StaleRevisionException;
import net.pieroxy.notes.sync.TagPaths;

import java.io.File;
import java.io.IOException;
import java.net.BindException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.cert.X509Certificate;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.logging.Logger;

/**
 * The SMTP server receiving mail (see {@link MailInConfiguration}), started from config.json and
 * restarted when an admin changes it. A listener that can't start (port in use, unreadable
 * certificate) doesn't stop the rest of the server: the admin sees why.
 * <p>
 * Also the users' mail-to-note addresses (see {@link MailToNoteAddress}): the only recipients
 * accepted. Mail to one becomes a note of its owner (see {@link MailNote}), with its tags.
 */
public class MailInService implements Service {
  private final static Logger LOGGER = Logger.getLogger(MailInService.class.getName());
  public static final int MAX_ADDRESSES = 50;
  /** Per address and UTC day; counted in memory, so from zero again after a restart. */
  public static final int MAX_MAILS_PER_DAY = 100;
  private static final String DEVICE_ID = "mail";

  /**
   * For the admin.
   *
   * @param config        null: off.
   * @param port          the port listened on; 0 if not listening.
   * @param error         why it isn't listening, if it should be.
   * @param certSubject   the STARTTLS certificate's subject; null without STARTTLS.
   * @param certNotAfter  when it expires, in epoch millis.
   */
  public record Status(MailInConfiguration config, int port, String error, String certSubject, Long certNotAfter) {}

  private final MailHandler handler;
  private final Clock clock;
  /** Today's mails per address ID, the day they're counted for: both guarded by themselves. */
  private final Map<String, Integer> mailsToday = new HashMap<>();
  private LocalDate countedDay;
  private SettingsService settings;
  private NoteStoreService noteStores;
  private MailInConfiguration config;
  private SmtpServer server;
  private TlsContextProvider tls;
  private String error;

  public MailInService() {
    this(Clock.systemUTC());
  }

  MailInService(Clock clock) {
    this.clock = clock;
    this.handler = new MailHandler() {
      @Override
      public boolean knowsRecipient(String address) throws TryLaterException {
        String id = idOf(address);
        if (settings.mailToNoteOwner(id) == null) return false;
        if (mailsToday(id) >= MAX_MAILS_PER_DAY) throw new TryLaterException("This address takes no more mail today, try again later");
        return true;
      }

      @Override
      public void deliver(ReceivedMail mail) throws RefusedException, IOException {
        MailInService.this.deliver(mail);
      }
    };
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class, NoteStoreService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
    noteStores = serviceProvider.getNoteStoreService();
  }

  @Override
  public synchronized void start() {
    config = settings.getConfig().getMailIn();
    if (config == null) return;
    error = listen(config);
    if (error != null) LOGGER.severe("Incoming mail is off: " + error);
  }

  @Override
  public synchronized void destroy() {
    stopListening();
  }

  /**
   * Stops listening, then listens with {@code wanted}. If that fails, listens again as before.
   *
   * @param wanted null: off.
   * @return why {@code wanted} couldn't be used, for the admin; null if it is.
   */
  public synchronized String configure(MailInConfiguration wanted) {
    MailInConfiguration previous = config;
    stopListening();
    if (wanted == null) {
      config = null;
      error = null;
      return null;
    }
    String failure = listen(wanted);
    if (failure == null) {
      config = wanted;
      error = null;
      return null;
    }
    if (previous != null) error = listen(previous);
    return failure;
  }

  /** The domain of the users' addresses: the first accepted domain, else the host name. Null while off. */
  public synchronized String domain() {
    if (config == null) return null;
    List<String> domains = config.getAcceptedDomains();
    String domain = domains == null || domains.isEmpty() ? config.getHostname() : domains.get(0);
    return domain.trim().toLowerCase(Locale.ROOT);
  }

  /**
   * A new address for the user, with these tags.
   *
   * @throws IllegalArgumentException saying, for the user, why not: incoming mail is off, too many addresses, an invalid tag.
   * @throws IOException if credentials.json can't be written.
   */
  public MailToNoteAddress createAddress(String username, List<String> tags) throws IOException {
    if (domain() == null) throw new IllegalArgumentException("This server doesn't receive mail: ask your administrator.");
    var user = settings.getUser(username);
    if (user != null && user.getMailToNote().size() >= MAX_ADDRESSES) {
      throw new IllegalArgumentException("You have " + MAX_ADDRESSES + " addresses already: delete one first.");
    }
    MailToNoteAddress address = new MailToNoteAddress(UUID.randomUUID().toString(), checkedTags(tags), Instant.now().toString());
    settings.addMailToNote(username, address);
    return address;
  }

  /**
   * @return false if the user has no such address.
   * @throws IllegalArgumentException saying, for the user, which tag is invalid.
   * @throws IOException if credentials.json can't be written.
   */
  public boolean setTags(String username, String id, List<String> tags) throws IOException {
    return settings.setMailToNoteTags(username, id, checkedTags(tags));
  }

  /**
   * @return false if the user has no such address.
   * @throws IOException if credentials.json can't be written.
   */
  public boolean removeAddress(String username, String id) throws IOException {
    return settings.removeMailToNote(username, id);
  }

  /** @param address as in {@code RCPT TO}: its domain is checked already. */
  private static String idOf(String address) {
    int at = address.lastIndexOf('@');
    return at <= 0 ? null : address.substring(0, at).toLowerCase(Locale.ROOT);
  }

  private int mailsToday(String id) {
    synchronized (mailsToday) {
      LocalDate today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
      if (!today.equals(countedDay)) {
        mailsToday.clear();
        countedDay = today;
      }
      return mailsToday.getOrDefault(id, 0);
    }
  }

  private void countMail(String id) {
    synchronized (mailsToday) {
      mailsToday.put(id, mailsToday(id) + 1);
    }
  }

  /** A note for each recipient: an address deleted since RCPT TO gets none. */
  private void deliver(MailHandler.ReceivedMail mail) throws MailHandler.RefusedException, IOException {
    MailNote note = MailNote.of(mail.content());
    int size = note.text().getBytes(StandardCharsets.UTF_8).length;
    if (size > settings.getMaxNoteSize()) {
      throw new MailHandler.TooLargeException("Message too large: as a note, " + size + " bytes, over the " + settings.getMaxNoteSize()
          + " bytes limit");
    }
    Set<String> ids = new LinkedHashSet<>();
    for (String recipient : mail.recipients()) ids.add(idOf(recipient));
    for (String id : ids) {
      String owner = settings.mailToNoteOwner(id);
      var user = owner == null ? null : settings.getUser(owner);
      MailToNoteAddress address = user == null ? null
          : user.getMailToNote().stream().filter(a -> id.equals(a.getId())).findFirst().orElse(null);
      String shortId = id.substring(0, Math.min(8, id.length()));
      if (address == null) {
        LOGGER.info("Mail to " + shortId + "… dropped: the address was deleted meanwhile");
        continue;
      }
      String noteId = UUID.randomUUID().toString();
      long now = clock.millis();
      var store = noteStores.getStore(owner);
      try {
        store.importNote(noteId, new NoteWrite(note.text(), false, null, DEVICE_ID, null, address.getTags(),
            note.markdown() ? Map.of(NoteOptions.MARKDOWN, NoteOptions.ON) : Map.of()), now, now);
      } catch (StaleRevisionException e) {
        throw new IllegalStateException("A new note's ID was taken", e);
      }
      countMail(id);
      LOGGER.info(owner + " received note " + noteId + " by mail to " + shortId + "…, " + size + " bytes");
    }
  }

  /** Normalized, without duplicates, each one valid as a note's. */
  private static List<String> checkedTags(List<String> tags) {
    Set<String> checked = new LinkedHashSet<>();
    for (String tag : tags == null ? List.<String>of() : tags) {
      String normalized = TagPaths.normalize(tag == null ? "" : tag.trim());
      if (!NoteService.isValidTag(normalized)) throw new IllegalArgumentException(NoteService.INVALID_TAG);
      checked.add(normalized);
    }
    if (checked.size() > NoteService.MAX_TAGS) throw new IllegalArgumentException("At most " + NoteService.MAX_TAGS + " tags.");
    return new ArrayList<>(checked);
  }

  public synchronized Status status() {
    X509Certificate cert = tls == null ? null : tls.certificate();
    return new Status(config, server == null ? 0 : server.getPort(), config == null ? null : error,
        cert == null ? null : cert.getSubjectX500Principal().getName(), cert == null ? null : cert.getNotAfter().getTime());
  }

  /** @return why it can't listen with {@code wanted}, null if it does. */
  private String listen(MailInConfiguration wanted) {
    String where = wanted.getSmtpBindAddress() + ":" + wanted.getSmtpPort();
    TlsContextProvider wantedTls = null;
    MailInConfiguration.TlsFiles files = wanted.getTls();
    if (files != null) {
      File configFolder = settings.getConfigFile().getAbsoluteFile().getParentFile();
      try {
        wantedTls = new TlsContextProvider(MailInConfiguration.resolve(configFolder, files.getCertFile()),
            MailInConfiguration.resolve(configFolder, files.getChainFile()), MailInConfiguration.resolve(configFolder, files.getKeyFile()));
      } catch (IOException | GeneralSecurityException e) {
        return "The STARTTLS certificate or key couldn't be loaded: " + e.getMessage();
      }
    }
    try {
      server = new SmtpServer(wanted, wantedTls, handler);
    } catch (BindException e) {
      boolean privileged = wanted.getSmtpPort() < 1024 && String.valueOf(e.getMessage()).contains("Permission denied");
      return "Can't listen on " + where + ": " + e.getMessage()
          + (privileged ? ". Ports below 1024 need root or the CAP_NET_BIND_SERVICE capability." : ".");
    } catch (IOException e) {
      return "Can't listen on " + where + ": " + e.getMessage();
    }
    tls = wantedTls;
    server.start();
    return null;
  }

  private void stopListening() {
    if (server != null) server.stop();
    server = null;
    tls = null;
  }
}
