package net.pieroxy.nullbird.config;

import java.util.List;

/**
 * One of a user's mail-to-note addresses, in credentials.json: {@code <id>@<domain>}, the domain
 * being incoming mail's (see MailInService#domain). Mail to it becomes a note with {@link #tags}.
 */
public class MailToNoteAddress {
  /** A random UUID, lowercase: knowing it is what allows adding notes. */
  private String id;
  /** Valid and normalized (see SyncService#isValidTag). */
  private List<String> tags;
  /** ISO 8601. */
  private String createdAt;

  public MailToNoteAddress() {}

  public MailToNoteAddress(String id, List<String> tags, String createdAt) {
    this.id = id;
    this.tags = tags;
    this.createdAt = createdAt;
  }

  public String getId() {
    return id;
  }

  public List<String> getTags() {
    return tags == null ? List.of() : tags;
  }

  public String getCreatedAt() {
    return createdAt;
  }
}
