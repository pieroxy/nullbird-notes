package net.pieroxy.nullbird.services;

import jakarta.servlet.http.HttpServlet;
import net.pieroxy.nullbird.config.Configuration;

import java.util.List;
import java.util.Map;
import java.util.Set;

/** An app that isn't one of the real ones: the shared code can't count on what theirs are called. */
public class FakeWebApp implements WebApp {
  @Override
  public String name() {
    return "Fake";
  }

  @Override
  public Integer port(Configuration config) {
    return config.getHttpPort();
  }

  @Override
  public String sessionCookie() {
    return "fake_session";
  }

  @Override
  public String apiPackage() {
    return "net.pieroxy.fake";
  }

  @Override
  public String webFolder() {
    return "fake-web";
  }

  @Override
  public Class<? extends SyncService> syncService() {
    return SyncService.class;
  }

  @Override
  public List<Class<? extends Service>> services() {
    return List.of();
  }

  @Override
  public Map<String, HttpServlet> servlets(IServiceProvider serviceProvider) {
    return Map.of();
  }

  @Override
  public Set<String> linkOnlyPaths() {
    return Set.of("/shared/");
  }

  @Override
  public Set<String> browserOnlyPages() {
    return Set.of("shared.html");
  }

  @Override
  public List<String> trustedTypes() {
    return List.of("fake-policy");
  }
}
