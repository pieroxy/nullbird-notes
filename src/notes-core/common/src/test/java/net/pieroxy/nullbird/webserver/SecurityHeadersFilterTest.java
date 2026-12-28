package net.pieroxy.nullbird.webserver;

import net.pieroxy.nullbird.services.FakeWebApp;
import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

public class SecurityHeadersFilterTest {
  private static final SecurityHeadersFilter FILTER = new SecurityHeadersFilter(new FakeWebApp());

  @Test
  public void onlyHashedBundlesAreCachedForGood() {
    assertEquals("public, max-age=31536000, immutable", FILTER.cacheControl("/bundle-3a4b24.js"));
    assertEquals("public, max-age=31536000, immutable", FILTER.cacheControl("/bundle-3a4b24.css.map"));
    assertEquals("no-cache", FILTER.cacheControl("/"));
    assertEquals("no-cache", FILTER.cacheControl("/index.html"));
    assertEquals("no-cache", FILTER.cacheControl("/icons/icon-192.png"));
    // What a link opens: no longer shared, it's gone.
    assertEquals("no-store", FILTER.cacheControl("/shared/AAAAAAAAAAAAAAAAAAAAAA"));
    // The browser must see a new service worker at once.
    assertEquals("no-cache", FILTER.cacheControl("/sw.js"));
    assertEquals("no-cache", FILTER.cacheControl("/bundle-xyz.js"));
    assertEquals("no-cache", FILTER.cacheControl("/icons/bundle-3a4b24.js"));
  }

  @Test
  public void apiResponsesAreNeverStored() {
    assertEquals("no-store", FILTER.cacheControl("/api/Changes"));
  }

  @Test
  public void onlyTheSharedPoliciesAndTheAppsOwnMakeTrustedTypes() {
    assertTrue(SecurityHeadersFilter.headers(new FakeWebApp()).get("Content-Security-Policy").endsWith("; trusted-types notes-sw notes-paste fake-policy"));
  }
}
