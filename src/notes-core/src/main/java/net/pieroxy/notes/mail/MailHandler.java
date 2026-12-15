package net.pieroxy.notes.mail;

import java.io.IOException;
import java.util.List;

/** What {@link SmtpSession} does with what it receives. Called from a session's thread, concurrently. */
public interface MailHandler {
  /**
   * A message as received.
   *
   * @param mailFrom   "" for a bounce ({@code MAIL FROM:<>}).
   * @param recipients each one {@link #knowsRecipient known}.
   * @param content    the message, headers and body, dot-unstuffed, lines ending in CRLF.
   */
  record ReceivedMail(String clientIp, String helo, String mailFrom, List<String> recipients, byte[] content) {}

  /** The message is refused for good: its sender gets a bounce. */
  class RefusedException extends Exception {
    public RefusedException(String message) {
      super(message);
    }
  }

  /** @param address at one of the accepted domains, as given in {@code RCPT TO}. */
  boolean knowsRecipient(String address);

  /**
   * Returns once the message is safely kept: only then is it acknowledged.
   *
   * @throws RefusedException for a message that will never be accepted.
   * @throws IOException      for a failure worth trying again: the sending server will.
   */
  void deliver(ReceivedMail mail) throws RefusedException, IOException;
}
