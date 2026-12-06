package net.pieroxy.notes.android;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * The servers the app knows, and the one in use. Each has its own folder, with its own copy of the
 * web app (a {@link WebAppStore}). Their notes and settings are kept apart by the webview already:
 * each server is its own origin.
 * <ul>
 *   <li>{@code servers.json}: the list and the one in use, written in one go;</li>
 *   <li>{@code servers/<id>/}: a server's {@code WebAppStore}. A folder the list doesn't name is a
 *       server whose setup didn't finish: deleted when the store opens.</li>
 * </ul>
 * The same server (its address as {@link ServerAddress} makes it) is never listed twice.
 */
final class ServerStore {
  private static final String STATE = "servers.json";
  private static final String SERVERS = "servers";
  private static final String LEGACY_STATE = "state";

  static final class Server {
    final String id;
    /** As https://host[:port] (see ServerAddress). */
    final String url;
    /** The accounts logged in on it, as its web app last said (see Bridge): shown in the lists. */
    final List<String> accounts;

    Server(String id, String url, List<String> accounts) {
      this.id = id;
      this.url = url;
      this.accounts = Collections.unmodifiableList(new ArrayList<>(accounts));
    }

    /** As shown: the address without https://. */
    String name() {
      return url.startsWith("https://") ? url.substring("https://".length()) : url;
    }

    @Override
    public boolean equals(Object o) {
      return o instanceof Server && ((Server) o).id.equals(id) && ((Server) o).url.equals(url) && ((Server) o).accounts.equals(accounts);
    }

    @Override
    public int hashCode() {
      return Objects.hash(id, url, accounts);
    }

    @Override
    public String toString() {
      return url + " " + accounts;
    }
  }

  /** A server being set up: its folder is there for the download, but it isn't listed until {@link #add}. */
  static final class NewServer {
    final String id;
    final String url;
    final WebAppStore store;

    NewServer(String id, String url, WebAppStore store) {
      this.id = id;
      this.url = url;
      this.store = store;
    }
  }

  static final class DuplicateException extends IOException {
    DuplicateException() {
      super("This server is in the app already.");
    }
  }

  private final File root;
  private final Fetcher fetcher;
  private final Map<String, WebAppStore> stores = new HashMap<>();
  private List<Server> servers = new ArrayList<>();
  private String current;

  ServerStore(File root, Fetcher fetcher) {
    this.root = root;
    this.fetcher = fetcher;
    //noinspection ResultOfMethodCallIgnored
    new File(root, SERVERS).mkdirs();
    if (!load()) migrate();
    Set<String> listed = new HashSet<>();
    for (Server server : servers) listed.add(server.id);
    File[] folders = new File(root, SERVERS).listFiles();
    if (folders != null) {
      for (File folder : folders) if (!listed.contains(folder.getName())) WebAppStore.deleteTree(folder);
    }
  }

  synchronized List<Server> servers() {
    return Collections.unmodifiableList(new ArrayList<>(servers));
  }

  /** @return the server in use, or null: there's none. */
  synchronized Server current() {
    return server(current);
  }

  synchronized Server server(String id) {
    for (Server server : servers) if (server.id.equals(id)) return server;
    return null;
  }

  synchronized Server serverAt(String url) {
    for (Server server : servers) if (server.url.equals(url)) return server;
    return null;
  }

  /** The server's copy of the web app. */
  synchronized WebAppStore store(String id) {
    WebAppStore store = stores.get(id);
    if (store == null) {
      store = new WebAppStore(folder(id), fetcher);
      stores.put(id, store);
    }
    return store;
  }

  /**
   * Starts setting up the server at {@code url} (as ServerAddress makes it): its web app is
   * downloaded into the new server's store, then {@link #add} lists it, or {@link #discard} deletes it.
   *
   * @throws DuplicateException if it's listed already.
   */
  synchronized NewServer begin(String url) throws DuplicateException {
    if (serverAt(url) != null) throw new DuplicateException();
    String id = UUID.randomUUID().toString();
    File folder = folder(id);
    //noinspection ResultOfMethodCallIgnored
    folder.mkdirs();
    return new NewServer(id, url, store(id));
  }

  /**
   * Lists the server, its web app installed: in use if {@code makeCurrent}, or if no other server is.
   *
   * @throws DuplicateException if the same server was added meanwhile: {@code added} is deleted.
   */
  synchronized Server add(NewServer added, WebAppCopy copy, boolean makeCurrent) throws IOException {
    if (serverAt(added.url) != null) {
      deleteFolder(added.id);
      throw new DuplicateException();
    }
    added.store.use(added.url, copy);
    Server server = new Server(added.id, added.url, List.of());
    List<Server> next = new ArrayList<>(servers);
    next.add(server);
    save(next, makeCurrent || current() == null ? server.id : current);
    return server;
  }

  /** Deletes a server whose setup was cancelled, or failed. */
  synchronized void discard(NewServer added) {
    if (server(added.id) == null) deleteFolder(added.id);
  }

  /** @return whether it's listed, and now in use. */
  synchronized boolean setCurrent(String id) {
    if (server(id) == null) return false;
    if (id.equals(current)) return true;
    try {
      save(servers, id);
      return true;
    } catch (IOException e) {
      return false;
    }
  }

  /** What the server's web app said of its accounts. Kept as said, in its order. */
  synchronized void setAccounts(String id, List<String> accounts) {
    List<Server> next = new ArrayList<>(servers);
    for (int i = 0; i < next.size(); i++) {
      Server server = next.get(i);
      if (!server.id.equals(id) || server.accounts.equals(accounts)) continue;
      next.set(i, new Server(server.id, server.url, accounts));
      try {
        save(next, current);
      } catch (IOException ignored) {
        // Shown as it was: told again at the next session check.
      }
      return;
    }
  }

  /**
   * Unlists the server and deletes its web app. The one in use: the first one left takes its place.
   * Its webview data and its cookies are the app's to delete (see NotesApp).
   *
   * @return the server removed; null if it wasn't listed.
   */
  synchronized Server remove(String id) {
    Server server = server(id);
    if (server == null) return null;
    List<Server> next = new ArrayList<>(servers);
    next.remove(server);
    try {
      save(next, id.equals(current) ? (next.isEmpty() ? null : next.get(0).id) : current);
    } catch (IOException e) {
      return null;
    }
    deleteFolder(id);
    return server;
  }

  // Private

  private File folder(String id) {
    return new File(new File(root, SERVERS), id);
  }

  private void deleteFolder(String id) {
    stores.remove(id);
    WebAppStore.deleteTree(folder(id));
  }

  private boolean load() {
    File file = new File(root, STATE);
    if (!file.isFile()) return false;
    try {
      JSONObject json = new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
      List<Server> list = new ArrayList<>();
      JSONArray array = json.getJSONArray("servers");
      for (int i = 0; i < array.length(); i++) {
        JSONObject item = array.getJSONObject(i);
        List<String> accounts = new ArrayList<>();
        JSONArray names = item.getJSONArray("accounts");
        for (int j = 0; j < names.length(); j++) accounts.add(names.getString(j));
        list.add(new Server(item.getString("id"), item.getString("url"), accounts));
      }
      servers = list;
      current = json.isNull("current") ? null : json.optString("current", null);
      return true;
    } catch (IOException | JSONException e) {
      return false;
    }
  }

  private void save(List<Server> next, String nextCurrent) throws IOException {
    try {
      JSONArray array = new JSONArray();
      for (Server server : next) {
        array.put(new JSONObject().put("id", server.id).put("url", server.url).put("accounts", new JSONArray(server.accounts)));
      }
      JSONObject json = new JSONObject().put("servers", array).put("current", nextCurrent == null ? JSONObject.NULL : nextCurrent);
      File tmp = new File(root, STATE + ".tmp");
      try (OutputStream out = new FileOutputStream(tmp)) {
        out.write(json.toString().getBytes(StandardCharsets.UTF_8));
      }
      Files.move(tmp.toPath(), new File(root, STATE).toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
    } catch (JSONException e) {
      throw new IOException(e);
    }
    servers = new ArrayList<>(next);
    current = nextCurrent;
  }

  /**
   * The app's single server, from before it knew several: its {@code WebAppStore} was the root
   * itself. Its files move to a server folder; its notes stay where they are, on its origin. What
   * can't be read is deleted: the user sets the server up again.
   */
  private void migrate() {
    if (!new File(root, LEGACY_STATE).isFile()) return;
    try {
      WebAppStore.Installed installed = new WebAppStore(root, fetcher).installed();
      if (installed == null || !installed.server.equals(normalized(installed.server))) return;
      String id = UUID.randomUUID().toString();
      File target = folder(id);
      if (!target.mkdirs()) return;
      File[] children = root.listFiles();
      if (children != null) {
        for (File child : children) {
          if (child.getName().equals(LEGACY_STATE) || child.getName().startsWith("copy-")) {
            Files.move(child.toPath(), new File(target, child.getName()).toPath());
          }
        }
      }
      WebAppStore.Installed moved = new WebAppStore(target, fetcher).installed();
      if (moved == null || !moved.server.equals(installed.server)) return;
      save(List.of(new Server(id, installed.server, List.of())), id);
    } catch (IOException e) {
      // Left as no server: the folder isn't listed, so it's deleted.
    } finally {
      File[] children = root.listFiles();
      if (children != null) {
        for (File child : children) {
          if (!child.getName().equals(STATE) && !child.getName().equals(SERVERS)) WebAppStore.deleteTree(child);
        }
      }
    }
  }

  private static String normalized(String server) {
    try {
      return ServerAddress.normalize(server);
    } catch (IllegalArgumentException e) {
      return null;
    }
  }
}
