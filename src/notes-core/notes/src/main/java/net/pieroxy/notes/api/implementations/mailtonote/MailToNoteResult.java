package net.pieroxy.notes.api.implementations.mailtonote;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

/**
 * What a change to the user's mail-to-note addresses came to.
 *
 * @param error why it was refused, for the user: absent if ok.
 */
@TypeScriptType
public record MailToNoteResult(@Required boolean ok, String error) {
  static final String GONE = "This address doesn't exist anymore.";

  static MailToNoteResult done() {
    return new MailToNoteResult(true, null);
  }

  static MailToNoteResult refused(String error) {
    return new MailToNoteResult(false, error);
  }

  /** Enough of an id to tell it apart in the log, not to use it. */
  static String shortId(String id) {
    return id == null ? "" : id.substring(0, Math.min(8, id.length()));
  }
}
