package net.pieroxy.nullbird.services;

import jakarta.servlet.http.HttpServlet;

import java.util.List;
import java.util.Map;

/** What an app adds to the {@link WebServerService}, on top of what every app has. */
public interface WebApp {
  /** The app's own services that its API endpoints and {@link #servlets} use: started before the web server. */
  List<Class<? extends Service>> services();

  /**
   * The app's pages and downloads that are neither static files nor API endpoints, by URL pattern.
   *
   * @param serviceProvider exposes {@link #services()} and the shared services.
   */
  Map<String, HttpServlet> servlets(IServiceProvider serviceProvider);
}
