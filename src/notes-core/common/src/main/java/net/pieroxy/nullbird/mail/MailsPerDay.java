package net.pieroxy.nullbird.mail;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.Map;

/** Mails per address and UTC day, up to a limit; counted in memory, so from zero again after a restart. */
public class MailsPerDay {
  private final int max;
  private final Clock clock;
  /** Today's mails per address ID, the day they're counted for: both guarded by the map. */
  private final Map<String, Integer> today = new HashMap<>();
  private LocalDate countedDay;

  public MailsPerDay(int max, Clock clock) {
    this.max = max;
    this.clock = clock;
  }

  /** @throws MailHandler.TryLaterException if {@code id} had its {@code max} mails today. */
  public void check(String id) throws MailHandler.TryLaterException {
    if (count(id) >= max) throw new MailHandler.TryLaterException("This address takes no more mail today, try again later");
  }

  public void add(String id) {
    synchronized (today) {
      today.put(id, count(id) + 1);
    }
  }

  private int count(String id) {
    synchronized (today) {
      LocalDate now = LocalDate.now(clock.withZone(ZoneOffset.UTC));
      if (!now.equals(countedDay)) {
        today.clear();
        countedDay = now;
      }
      return today.getOrDefault(id, 0);
    }
  }
}
