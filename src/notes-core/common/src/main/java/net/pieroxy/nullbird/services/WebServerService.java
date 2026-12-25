package net.pieroxy.nullbird.services;

import net.pieroxy.nullbird.api.ApiServlet;
import net.pieroxy.nullbird.config.ConfigValidation;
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
import org.apache.catalina.LifecycleState;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.core.StandardContext;
import org.apache.catalina.core.StandardEngine;
import org.apache.catalina.core.StandardHost;
import org.apache.catalina.core.StandardService;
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

/**
 * Embedded Tomcat serving the apps, each on its own port: its static files, {@code /api/*}, and what
 * its {@link WebApp} has of its own. An app without a port isn't served.
 */
public class WebServerService implements Service {
  private final static Logger LOGGER = Logger.getLogger(WebServerService.class.getName());
  // Below this, compressing costs more (CPU, framing overhead) than it saves on the wire.
  private final static int COMPRESSION_MIN_SIZE_BYTES = 1024;
  private final static String COMPRESSIBLE_MIME_TYPES =
      "text/html,text/css,application/javascript,image/svg+xml,application/json,font/ttf,font/otf";

  private final List<WebApp> apps;
  private IServiceProvider serviceProvider;
  private Tomcat tomcat;

  public WebServerService(WebApp... apps) {
    this.apps = List.of(apps);
  }

  @Override
  public List<Class<? extends Service>> getDependencies() {
    List<Class<? extends Service>> dependencies = new ArrayList<>(List.of(SettingsService.class, SessionService.class, ClientGuardService.class,
        NoteStoreService.class, FontService.class, SecondFactorService.class, BackupService.class, MailInService.class));
    for (WebApp app : apps) dependencies.addAll(app.services());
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
    try {
      ConfigValidation.validatePorts(config);
    } catch (IllegalArgumentException e) {
      throw new IllegalStateException("config.json: " + e.getMessage(), e);
    }

    // Tomcat's JMX beans are unused: without them, several servers can share a JVM (as in tests).
    Registry.disableRegistry();
    tomcat = new Tomcat();
    tomcat.setBaseDir(new File(settings.getDataFolder(), "tomcat").getAbsolutePath());
    try {
      List<WebApp> served = apps.stream().filter(app -> app.port(config) != null).toList();
      for (WebApp app : served) add(app, settings);
      tomcat.start();
      String address = config.getAddress() == null || config.getAddress().isBlank() ? "*" : config.getAddress();
      for (WebApp app : served) LOGGER.info(app.name() + " listening on " + address + ":" + app.port(config));
    } catch (LifecycleException | IOException e) {
      String port = failedPort();
      // Not started, so ServiceProvider won't destroy it: release what it holds now.
      destroy();
      Throwable cause = e;
      while (cause.getCause() != null) cause = cause.getCause();
      throw new IllegalStateException("Could not start the web server" + port + ": " + cause, e);
    }
  }

  /** Serves {@code app} on its own port: a Tomcat service of its own, nothing in common with the other apps' but the server. */
  private void add(WebApp app, SettingsService settings) throws IOException {
    File webappDir = new File(settings.getDataFolder(), app.webFolder() + "-ui");
    WebappResourceExtractor.extract(app.webFolder(), webappDir);
    IServiceProvider services = endpointServiceProvider(app);

    StandardHost host = new StandardHost();
    host.setName("localhost");
    // In place of the host's default one, which would show Tomcat's version and stack traces.
    ErrorReportValve errorReport = new ErrorReportValve();
    errorReport.setShowReport(false);
    errorReport.setShowServerInfo(false);
    host.getPipeline().addValve(errorReport);

    StandardEngine engine = new StandardEngine();
    engine.setName(app.name());
    engine.setDefaultHost(host.getName());
    engine.addChild(host);
    engine.getPipeline().addValve(new AccessValve(services));

    StandardService service = new StandardService();
    service.setName(app.name());
    service.setContainer(engine);
    service.addConnector(newConnector(app.port(settings.getConfig()), settings.getConfig().getAddress()));
    tomcat.getServer().addService(service);

    StandardContext ctx = (StandardContext) tomcat.addContext(host, "", webappDir.getAbsolutePath());
    ctx.addWelcomeFile("index.html");
    Tomcat.addServlet(ctx, "default", new DefaultServlet());
    ctx.addServletMappingDecoded("/", "default");
    // Async: a long poll waits for changes without holding a thread (see BaseApiEndpoint).
    Tomcat.addServlet(ctx, "api", new ApiServlet(services)).setAsyncSupported(true);
    ctx.addServletMappingDecoded("/api/*", "api");
    Tomcat.addServlet(ctx, "fonts", new FontServlet(services));
    ctx.addServletMappingDecoded(FontServlet.PATH, "fonts");
    Tomcat.addServlet(ctx, "appManifest", new AppManifestServlet(AppManifest.of(BuildInfo.ID, webappDir, app)));
    ctx.addServletMappingDecoded(AppManifestServlet.PATH, "appManifest");
    app.servlets(services).forEach((path, servlet) -> {
      String name = servlet.getClass().getSimpleName();
      Tomcat.addServlet(ctx, name, servlet);
      ctx.addServletMappingDecoded(path, name);
    });
    addSecurityHeaders(ctx, app);
    addMimeTypes(ctx);
  }

  /** @return " on port N", the one that couldn't be opened; empty if it's something else that failed. */
  private String failedPort() {
    for (org.apache.catalina.Service service : tomcat.getServer().findServices()) {
      for (Connector connector : service.findConnectors()) {
        if (connector.getState() == LifecycleState.FAILED) return " on port " + connector.getPort();
      }
    }
    return "";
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
   * What {@code app}'s API endpoints and servlets get: this service's scoped provider, plus the app, and this service itself, which it
   * can't declare in {@link #getDependencies()} without creating a cycle.
   */
  private IServiceProvider endpointServiceProvider(WebApp app) {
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
