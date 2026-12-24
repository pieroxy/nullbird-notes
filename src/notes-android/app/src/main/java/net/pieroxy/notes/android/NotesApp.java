package net.pieroxy.notes.android;

import android.app.Application;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.CookieManager;
import android.webkit.WebStorage;

import java.io.File;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Holds the servers and the web app of the one in use, for every screen. */
public final class NotesApp extends Application {
  /** Before a removed server's data is deleted: the time for its page to go. */
  private static final long ERASE_DELAY_MS = 1000;

  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private final Handler main = new Handler(Looper.getMainLooper());
  private ServerStore servers;
  private WebApp webApp;
  private String webAppServerId;

  @Override
  public void onCreate() {
    super.onCreate();
    servers = new ServerStore(new File(getFilesDir(), "webapp"), new HttpsFetcher(15_000, 30_000));
    // Later: WebStorage starts the webview, which the app's start needn't wait for.
    main.postDelayed(this::eraseLeftovers, 5000);
  }

  static NotesApp of(android.content.Context context) {
    return (NotesApp) context.getApplicationContext();
  }

  ServerStore servers() {
    return servers;
  }

  /** @return the web app of the server in use, or null: no server set up yet. */
  synchronized WebApp webApp() {
    ServerStore.Server server = servers.current();
    if (server == null) return null;
    if (webApp == null || !server.id.equals(webAppServerId)) {
      WebAppStore store = servers.store(server.id);
      WebAppStore.Installed installed = store.installed();
      if (installed == null) return null;
      webApp = new WebApp(installed, store, executor);
      webAppServerId = server.id;
    }
    return webApp;
  }

  /**
   * Unlists the server, deletes its web app, its cookies, its vault keys (see VaultKeys) and, once its page has gone, its webview
   * data (the notes on the device; see OriginEraser): each server is its own origin. The one in use: the next one
   * takes its place (see ServerStore.remove).
   *
   * @return the server removed; null if it wasn't listed.
   */
  synchronized ServerStore.Server remove(String id) {
    ServerStore.Server removed = servers.remove(id);
    if (removed == null) return null;
    if (id.equals(webAppServerId)) {
      webApp = null;
      webAppServerId = null;
    }
    deleteCookies(removed.url);
    VaultKeys.forgetServer(this, removed.url);
    main.postDelayed(() -> OriginEraser.erase(this, removed.url), ERASE_DELAY_MS);
    return removed;
  }

  /**
   * CookieManager can't delete one site's cookies: each is set again, expired. The session cookie is
   * on / (see ServletApiContext), HttpOnly and Secure.
   */
  private static void deleteCookies(String url) {
    CookieManager cookies = CookieManager.getInstance();
    String all = cookies.getCookie(url);
    if (all == null) return;
    for (String pair : all.split(";")) {
      int equals = pair.indexOf('=');
      String name = (equals < 0 ? pair : pair.substring(0, equals)).trim();
      if (!name.isEmpty()) cookies.setCookie(url, name + "=; Max-Age=0; Path=/; Secure; HttpOnly");
    }
    cookies.flush();
  }

  /** The data of origins no server is at any longer: those of a server removed as the app was closing. */
  private void eraseLeftovers() {
    Set<String> listed = new HashSet<>();
    for (ServerStore.Server server : servers.servers()) listed.add(originOf(server.url));
    WebStorage storage = WebStorage.getInstance();
    storage.getOrigins(origins -> {
      if (origins == null) return;
      for (Object value : origins.values()) {
        if (!(value instanceof WebStorage.Origin)) continue;
        String origin = ((WebStorage.Origin) value).getOrigin();
        if (!listed.contains(originOf(origin))) storage.deleteOrigin(origin);
      }
    });
  }

  /** As https://host:port, the port always said: origins come with or without it. */
  private static String originOf(String url) {
    Uri uri = Uri.parse(url);
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    int port = uri.getPort() != -1 ? uri.getPort() : scheme.equals("https") ? 443 : scheme.equals("http") ? 80 : -1;
    return scheme + "://" + (uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT)) + ":" + port;
  }
}
