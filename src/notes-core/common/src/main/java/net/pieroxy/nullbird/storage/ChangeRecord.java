package net.pieroxy.nullbird.storage;

/** Where a push's change landed. */
public record ChangeRecord(String noteId, int revision) {
}
