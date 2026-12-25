package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.api.ApiServlet;
import net.pieroxy.nullbird.config.Configuration;
import net.pieroxy.nullbird.utils.BuildInfo;
import net.pieroxy.nullbird.webserver.AccessValve;
import net.pieroxy.nullbird.webserver.AppManifest;
import net.pieroxy.nullbird.webserver.AppManifestServlet;
import net.pieroxy.nullbird.webserver.FontServlet;
import net.pieroxy.nullbird.webserver.MimeTypes;
import net.pieroxy.nullbird.webserver.SecurityHeadersFilter;
import net.pieroxy.nullbird.webserver.WebappResourceExtractor;
import org.apache.catalina.LifecycleException;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.core.StandardContext;
import org.apache.catalina.servlets.DefaultServlet;
import org.apache.catalina.startup.Tomcat;
import org.apache.catalina.valves.ErrorReportValve;
import org.apache.tomcat.util.descriptor.web.FilterDef;
import org.apache.tomcat.util.descriptor.web.FilterMap;
import org.apache.tomcat.util.modeler.Registry;

import java.io.File;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.logging.Level;
import java.util.logging.Logger;

/** Embedded Tomcat serving the webapp's static files, {@code /api/*}, and what its {@link WebApp} has of its own. */
public class WebServerService implements Service {
  private final static Logger LOGGER = Logger.getLogger(WebServerService.class.getName());
  // Below this, compressing costs more (CPU, framing overhead) than it saves on the wire.
  private final static int COMPRESSION_MIN_SIZE_BYTES = 1024;
  private final static String COMPRESSIBLE_MIME_TYPES =
      "text/html,text/css,application/javascript,image/svg+xml,application/json,font/ttf,font/otf";

  private final WebApp app;
  private IServiceProvider serviceProvider;
  private Tomcat tomcat;

  public WebServerService(WebApp app) {
    this.app = app;
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    List<Class<? extends Service>> dependencies = new ArrayList<>(List.of(SettingsService.class, SessionService.class, ClientGuardService.class,
        NoteStoreService.class, FontService.class, SecondFactorService.class, BackupService.class, MailInService.class));
    dependencies.addAll(app.services());
    return dependencies;
  }

  @Override
  public void init(IServiceProvider serviceProvider) {
    this.serviceProvider = serviceProvider;
  }

  @Override
  public void start() {
    SettingsService settings = serviceProvider.getSettingsService();
    Configuration config = settings.getConfig();
    int port = app.port(config);
    if (port < 1 || port > 65535) {
      throw new IllegalStateException("httpPort configured to an invalid value of " + port);
    }

    try {
      File webappDir = new File(settings.getDataFolder(), "webapp-ui");
      WebappResourceExtractor.extract(app.webFolder(), webappDir);

      // Tomcat's JMX beans are unused: without them, several servers can share a JVM (as in tests).
      Registry.disableRegistry();
      tomcat = new Tomcat();
      tomcat.setBaseDir(new File(settings.getDataFolder(), "tomcat").getAbsolutePath());
      tomcat.setConnector(newConnector(port, config.getAddress()));
      tomcat.getEngine().getPipeline().addValve(new AccessValve(endpointServiceProvider()));
      // In place of the host's default one, which would show Tomcat's version and stack traces.
      ErrorReportValve errorReport = new ErrorReportValve();
      errorReport.setShowReport(false);
      errorReport.setShowServerInfo(false);
      tomcat.getHost().getPipeline().addValve(errorReport);

      StandardContext ctx = (StandardContext) tomcat.addContext("", webappDir.getAbsolutePath());
      ctx.addWelcomeFile("index.html");
      tomcat.addServlet("", "default", new DefaultServlet());
      ctx.addServletMappingDecoded("/", "default");
      // Async: a long poll waits for changes without holding a thread (see BaseApiEndpoint).
      tomcat.addServlet("", "api", new ApiServlet(endpointServiceProvider())).setAsyncSupported(true);
      ctx.addServletMappingDecoded("/api/*", "api");
      tomcat.addServlet("", "fonts", new FontServlet(endpointServiceProvider()));
      ctx.addServletMappingDecoded(FontServlet.PATH, "fonts");
      tomcat.addServlet("", "appManifest", new AppManifestServlet(AppManifest.of(BuildInfo.ID, webappDir, app)));
      ctx.addServletMappingDecoded(AppManifestServlet.PATH, "appManifest");
      app.servlets(endpointServiceProvider()).forEach((path, servlet) -> {
        String name = servlet.getClass().getSimpleName();
        tomcat.addServlet("", name, servlet);
        ctx.addServletMappingDecoded(path, name);
      });
      addSecurityHeaders(ctx, app);
      addMimeTypes(ctx);

      tomcat.start();
      String address = config.getAddress() == null || config.getAddress().isBlank() ? "*" : config.getAddress();
      LOGGER.info("Web server listening on " + address + ":" + port);
    } catch (LifecycleException | IOException e) {
      // Not started, so ServiceProvider won't destroy it: release what it holds now.
      destroy();
      Throwable cause = e;
      while (cause.getCause() != null) cause = cause.getCause();
      throw new IllegalStateException("Could not start the web server on port " + port + ": " + cause, e);
    }
  }

  @Override
  public void destroy() {
    if (tomcat == null) return;
    try {
      tomcat.stop();
      tomcat.destroy();
    } catch (LifecycleException e) {
      LOGGER.log(Level.WARNING, "Could not stop the web server cleanly", e);
    } finally {
      tomcat = null;
    }
  }

  /**
   * What API endpoints and servlets get: this service's scoped provider, plus the app, and this service itself, which it
   * can't declare in {@link #getDependencies()} without creating a cycle.
   */
  private IServiceProvider endpointServiceProvider() {
    IServiceProvider scoped = serviceProvider;
    return new IServiceProvider() {
      @Override
      public <T extends Service> T get(Class<T> type) {
        return type == WebServerService.class ? type.cast(WebServerService.this) : scoped.get(type);
      }

      @Override
      public WebApp getApp() {
        return app;
      }
    };
  }

  private static Connector newConnector(int port, String address) {
    Connector c = new Connector();
    c.setPort(port);
    // Otherwise a port already in use is only logged, and the server runs without listening.
    c.setThrowOnFailure(true);
    if (address != null && !address.isBlank()) {
      c.setProperty("address", address);
    }
    c.setProperty("compression", "on");
    c.setProperty("compressionMinSize", String.valueOf(COMPRESSION_MIN_SIZE_BYTES));
    c.setProperty("compressibleMimeType", COMPRESSIBLE_MIME_TYPES);
    // DefaultServlet serves static files via NIO sendfile by default, which writes straight to
    // the socket and bypasses the output filters, compression included.
    c.setProperty("useSendfile", "false");
    return c;
  }

  private static void addSecurityHeaders(StandardContext ctx, WebApp app) {
    FilterDef def = new FilterDef();
    def.setFilterName("securityHeaders");
    def.setFilter(new SecurityHeadersFilter(app));
    def.setAsyncSupported("true");
    ctx.addFilterDef(def);
    FilterMap map = new FilterMap();
    map.setFilterName("securityHeaders");
    map.addURLPatternDecoded("/*");
    ctx.addFilterMap(map);
  }

  private static void addMimeTypes(StandardContext ctx) {
    MimeTypes.BY_EXTENSION.forEach(ctx::addMimeMapping);
  }
}
