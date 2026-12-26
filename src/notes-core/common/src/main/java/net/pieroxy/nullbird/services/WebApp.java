package net.pieroxy.nullbird.services;

import jakarta.servlet.http.HttpServlet;
import net.pieroxy.nullbird.config.Configuration;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** An app, as the {@link WebServerService} needs to know it: all it has of its own, on top of what every app has. */
public interface WebApp {
  /** As users see it, in the mails the server sends. */
  String name();

  /** The port it's served on; null if it isn't served. */
  Integer port(Configuration config);

  /** Its session cookie's name. Its own: cookies ignore ports, and two apps may be on the same host. */
  String sessionCookie();

  /** The Java package its own API endpoints are in, or under. */
  String apiPackage();

  /** The folder of the jar its web files are in. Its own: its copy in the data folder is named after it. */
  String webFolder();

  /** What keeps and syncs its data: one of {@link #services()}. */
  Class<? extends SyncService> syncService();

  /** The app's own services that its API endpoints and {@link #servlets} use: started before the web server. */
  List<Class<? extends Service>> services();

  /**
   * The app's pages and downloads that are neither static files nor API endpoints, by URL pattern.
   *
   * @param serviceProvider exposes {@link #services()} and the shared services.
   */
  Map<String, HttpServlet> servlets(IServiceProvider serviceProvider);

  /** What the paths open to anyone who has the link start with: never cached, nor listed by search engines. */
  Set<String> linkOnlyPaths();

  /** Those of its web files that are pages opened in a browser even from the native apps, which then don't download them. */
  Set<String> browserOnlyPages();

  /** The Trusted Types policies its web files create, on top of the shared ones (see SecurityHeadersFilter). */
  List<String> trustedTypes();
}
