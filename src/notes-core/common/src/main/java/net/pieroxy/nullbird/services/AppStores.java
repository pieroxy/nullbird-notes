package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.storage.UserNoteStore;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.BiConsumer;

/** An app's data: each user's {@link UserNoteStore}, in a folder of theirs, opened on first use. See {@link NoteStoreService#forApp}. */
public class AppStores {
  private final NoteStoreService users;
  private final String folder;
  private final Clock clock;
  private final Map<String, UserNoteStore> stores = new HashMap<>();
  private BiConsumer<String, UserNoteStore> onCreated = (username, store) -> {};

  AppStores(NoteStoreService users, String folder, Clock clock) {
    this.users = users;
    this.folder = folder;
    this.clock = clock;
  }

  /** Its name, in each user's folder. */
  String folder() {
    return folder;
  }

  /** @return whether the user ever used this app. */
  public boolean hasData(String username) {
    return Files.exists(users.userFolder(username).resolve(folder));
  }

  /** The users who ever used this app, removed ones included. */
  public List<String> usernamesWithData() {
    return users.usernamesWithData().stream().filter(this::hasData).toList();
  }

  public synchronized UserNoteStore getStore(String username) throws IOException {
    Path path = users.userFolder(username).resolve(folder);
    UserNoteStore store = stores.get(username);
    if (store == null) {
      boolean created = !Files.exists(path);
      store = UserNoteStore.open(path, clock);
      stores.put(username, store);
      if (created) onCreated.accept(username, store);
    }
    return store;
  }

  /**
   * Called when a user's store is created, the first time they use this app: before anyone gets it,
   * under this object's lock.
   */
  public synchronized void setOnCreated(BiConsumer<String, UserNoteStore> onCreated) {
    this.onCreated = onCreated;
  }
}
