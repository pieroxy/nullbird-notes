package net.pieroxy.nullbird.webserver;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import net.pieroxy.nullbird.services.FontService;
import net.pieroxy.nullbird.services.WebApp;

import java.io.IOException;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Security and caching headers, on every response. The page loads nothing but its own script,
 * stylesheet, icons, manifest, service worker and installed fonts, and calls nothing but /api/: the CSP allows exactly that. HSTS is left to
 * the reverse proxy, the only one to know whether the site is served over HTTPS.
 */
public class SecurityHeadersFilter extends HttpFilter {
  private static final String CSP = String.join("; ",
      "default-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      // Images in notes are data URLs, in their text (see ImageEncode.ts).
      "img-src 'self' data:",
      // The fonts the admin installed (/fonts/), loaded by the page's script (see Fonts.ts).
      "font-src 'self'",
      "connect-src 'self'",
      // The web app manifest, which makes the app installable.
      "manifest-src 'self'",
      // The service worker (/sw.js), which keeps the app on the device to open offline.
      "worker-src 'self'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
      "require-trusted-types-for 'script'",
      // The policy that registers the service worker, and only for /sw.js (see ServiceWorker.ts); the
      // one that gives pasted HTML to DOMParser, which builds an inert document (see PasteMarkdown.ts);
      // and the app's own, added here (see WebApp#trustedTypes).
      // Each can be created once: by the code that needs it, first.
      "trusted-types notes-sw notes-paste");

  private final transient WebApp app;
  private final Map<String, String> headers;

  public SecurityHeadersFilter(WebApp app) {
    this.app = app;
    this.headers = headers(app);
  }

  /** Sent with every response, as they are; the native apps serve the web app's files with them too (see AppManifest). */
  static Map<String, String> headers(WebApp app) {
    Map<String, String> headers = new LinkedHashMap<>();
    headers.put("Content-Security-Policy", String.join(" ", Stream.concat(Stream.of(CSP), app.trustedTypes().stream()).toList()));
    headers.put("X-Content-Type-Options", "nosniff");
    headers.put("Referrer-Policy", "no-referrer");
    headers.put("X-Frame-Options", "DENY");
    headers.put("Cross-Origin-Opener-Policy", "same-origin");
    headers.put("Cross-Origin-Resource-Policy", "same-origin");
    headers.put("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    return Collections.unmodifiableMap(headers);
  }

  /** Named after their content's hash by the webapp's build: a new content is a new name. */
  private static final Pattern IMMUTABLE = Pattern.compile("/bundle-[0-9a-f]+\\.(js|css)(\\.map)?");
  private static final Pattern FONT = Pattern.compile("/fonts/" + FontService.FILE_PATTERN.pattern());

  @Override
  protected void doFilter(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws IOException, ServletException {
    headers.forEach(res::setHeader);
    res.setHeader("Cache-Control", cacheControl(req.getRequestURI()));
    // A link that leaks isn't to be found through a search engine.
    if (isLinkOnly(req.getRequestURI())) res.setHeader("X-Robots-Tag", "noindex, nofollow");
    chain.doFilter(req, res);
  }

  /**
   * The user's data is never kept by a cache, what they share by a link included (no longer shared,
   * it's gone); anything that isn't immutable is revalidated.
   */
  String cacheControl(String path) {
    if (path.startsWith("/api/") || isLinkOnly(path)) return "no-store";
    if (IMMUTABLE.matcher(path).matches()) return "public, max-age=31536000, immutable";
    // Named after their content too; for logged-in users only.
    if (FONT.matcher(path).matches()) return "private, max-age=31536000, immutable";
    return "no-cache";
  }

  private boolean isLinkOnly(String path) {
    return app.linkOnlyPaths().stream().anyMatch(path::startsWith);
  }
}
