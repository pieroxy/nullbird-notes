package net.pieroxy.nullbird.services;

import java.io.IOException;
import java.nio.file.Path;

/** Data that {@link BackupService} puts in each backup, on behalf of the service that owns it. */
public interface BackupSource {
  /** Where {@link #addTo} puts the data. */
  interface Backup {
    /**
     * The files under {@code dir}, however deep; nothing if it doesn't exist.
     *
     * @param prefix put before their names, relative to {@code dir}: {@code data/users/alice/}.
     */
    void addTree(Path dir, String prefix) throws IOException;
  }

  /** Adds everything, never caught half written: the owner keeps it from changing meanwhile. */
  void addTo(Backup backup) throws IOException;

  /** Changes whenever what {@link #addTo} adds does: with none changed, no backup is made. */
  String fingerprint() throws IOException;
}
