package net.pieroxy.tasks.services;

import net.pieroxy.nullbird.mail.MailHandler;
import net.pieroxy.nullbird.mail.MailNote;
import net.pieroxy.nullbird.mail.MailsPerDay;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.MailInService;
import net.pieroxy.nullbird.services.Service;
import net.pieroxy.nullbird.services.SettingsService;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.logging.Logger;
import java.util.regex.Pattern;

/**
 * The tasks' mail-to-task addresses (see {@link TaskOptions#MAIL}), Tasks' recipients for
 * {@link MailInService}: none while Tasks is off. Mail to one becomes a task under its task, the
 * last (see {@link TaskService#addMailed}), its text as a note's would be (see {@link MailNote}).
 */
public class MailToTaskService implements Service, MailHandler {
  private final static Logger LOGGER = Logger.getLogger(MailToTaskService.class.getName());
  /** Per address and UTC day (see {@link MailsPerDay}). */
  public static final int MAX_MAILS_PER_DAY = 100;
  private static final Pattern ID_PATTERN = Pattern.compile("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");

  private final MailsPerDay mailsPerDay = new MailsPerDay(MAX_MAILS_PER_DAY, Clock.systemUTC());
  private SettingsService settings;
  private TaskService tasks;

  @Override
  public List<Class<? extends Service>> getDependencies() {
    return List.of(SettingsService.class, TaskService.class, MailInService.class);
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    settings = serviceProvider.getSettingsService();
    tasks = serviceProvider.get(TaskService.class);
    serviceProvider.getMailInService().addHandler(this);
  }

  /** @param address as in {@code RCPT TO}: its domain is checked already. */
  private static String idOf(String address) {
    int at = address.lastIndexOf('@');
    String id = at <= 0 ? null : address.substring(0, at).toLowerCase(Locale.ROOT);
    return id != null && ID_PATTERN.matcher(id).matches() ? id : null;
  }

  /** @return null for an address that isn't one, of a task deleted, or of a user gone. */
  private TaskService.MailTarget targetOf(String id) throws IOException {
    if (id == null || settings.getConfig().getTasksPort() == null) return null;
    TaskService.MailTarget target = tasks.findMail(id);
    return target == null || settings.getUser(target.username()) == null ? null : target;
  }

  @Override
  public boolean knowsRecipient(String address) throws TryLaterException {
    String id = idOf(address);
    try {
      if (targetOf(id) == null) return false;
    } catch (IOException e) {
      throw new TryLaterException("The tasks can't be read now, try again later");
    }
    mailsPerDay.check(id);
    return true;
  }

  /** A task for each recipient: an address deleted since RCPT TO gets none. */
  @Override
  public void deliver(ReceivedMail mail) throws RefusedException, IOException {
    String text = MailNote.of(mail.content()).text();
    int size = text.getBytes(StandardCharsets.UTF_8).length;
    if (size > settings.getMaxNoteSize()) {
      throw new TooLargeException("Message too large: as a task, " + size + " bytes, over the " + settings.getMaxNoteSize() + " bytes limit");
    }
    Set<String> ids = new LinkedHashSet<>();
    for (String recipient : mail.recipients()) ids.add(idOf(recipient));
    for (String id : ids) {
      TaskService.MailTarget target = targetOf(id);
      if (target == null) {
        LOGGER.info("Mail to a task dropped: its address was deleted meanwhile");
        continue;
      }
      String taskId = tasks.addMailed(target.username(), target.taskId(), text);
      mailsPerDay.add(id);
      LOGGER.info(target.username() + " received task " + taskId + " by mail, " + size + " bytes");
    }
  }
}
