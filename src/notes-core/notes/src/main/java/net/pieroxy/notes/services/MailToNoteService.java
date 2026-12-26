package net.pieroxy.notes.services;

import net.pieroxy.notes.mail.MailNote;
import net.pieroxy.nullbird.config.MailToNoteAddress;
import net.pieroxy.nullbird.mail.MailHandler;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.AppStores;
import net.pieroxy.nullbird.services.NoteStoreService;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.SettingsService;
import net.pieroxy.nullbird.storage.NoteOptions;
import net.pieroxy.nullbird.storage.NoteWrite;
import net.pieroxy.nullbird.storage.StaleRevisionException;
import net.pieroxy.nullbird.sync.TagPaths;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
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
 * The users' mail-to-note addresses (see {@link MailToNoteAddress}): the only recipients
 * {@link MailInService} accepts mail for. Mail to one becomes a note of its owner (see
 * {@link MailNote}), with its tags.
 */
public class MailToNoteService implements Service, MailHandler {
  private final static Logger LOGGER = Logger.getLogger(MailToNoteService.class.getName());
  public static final int MAX_ADDRESSES = 50;
  /** Per address and UTC day; counted in memory, so from zero again after a restart. */
  public static final int MAX_MAILS_PER_DAY = 100;
  private static final String DEVICE_ID = "mail";

  private final Clock clock = Clock.systemUTC();
  /** Today's mails per address ID, the day they're counted for: both guarded by themselves. */
  private final Map<String, Integer> mailsToday = new HashMap<>();
  private LocalDate countedDay;
  private SettingsService settings;
  private AppStores noteStores;
  private MailInService mailIn;

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class, NoteStoreService.class, MailInService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
    noteStores = serviceProvider.getNoteStoreService().forApp(NoteService.FOLDER);
    mailIn = serviceProvider.getMailInService();
    mailIn.setHandler(this);
  }

  /**
   * A new address for the user, with these tags.
   *
   * @throws IllegalArgumentException saying, for the user, why not: incoming mail is off, too many addresses, an invalid tag.
   * @throws IOException if credentials.json can't be written.
   */
  public MailToNoteAddress createAddress(String username, List<String> tags) throws IOException {
    if (mailIn.domain() == null) throw new IllegalArgumentException("This server doesn't receive mail: ask your administrator.");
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

  @Override
  public boolean knowsRecipient(String address) throws TryLaterException {
    String id = idOf(address);
    if (settings.mailToNoteOwner(id) == null) return false;
    if (mailsToday(id) >= MAX_MAILS_PER_DAY) throw new TryLaterException("This address takes no more mail today, try again later");
    return true;
  }

  /** A note for each recipient: an address deleted since RCPT TO gets none. */
  @Override
  public void deliver(ReceivedMail mail) throws RefusedException, IOException {
    MailNote note = MailNote.of(mail.content());
    int size = note.text().getBytes(StandardCharsets.UTF_8).length;
    if (size > settings.getMaxNoteSize()) {
      throw new TooLargeException("Message too large: as a note, " + size + " bytes, over the " + settings.getMaxNoteSize()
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
}
