package net.pieroxy.nullbird.api.metadata;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import net.pieroxy.nullbird.services.SessionService;

/**
 * The session cookie is HttpOnly (out of reach of any script) and SameSite=Strict (never sent
 * along with a request initiated by another site). The account a request is for comes in
 * {@link #ACCOUNT_HEADER}.
 */
public class ServletApiContext implements ApiContext {
  public static final String SESSION_COOKIE = "notes_session";
  /** The account a request is for: its username (ASCII only, see UserCredential), as is. */
  public static final String ACCOUNT_HEADER = "X-Notes-User";

  private final HttpServletRequest req;
  private final HttpServletResponse res;

  public ServletApiContext(HttpServletRequest req, HttpServletResponse res) {
    this.req = req;
    this.res = res;
  }

  @Override
  public String getRemoteAddr() {
    return req.getRemoteAddr();
  }

  @Override
  public String getUserAgent() {
    return req.getHeader("User-Agent");
  }

  @Override
  public String getSessionId() {
    return sessionIdOf(req.getCookies());
  }

  @Override
  public String getAccount() {
    return accountOf(req);
  }

  /** @return the account {@code req} is for, from {@link #ACCOUNT_HEADER}; null if absent. */
  public static String accountOf(HttpServletRequest req) {
    return account(req.getHeader(ACCOUNT_HEADER));
  }

  /** @return {@code value}, as an account named by a request: null if null or empty. */
  public static String account(String value) {
    return value == null || value.isEmpty() ? null : value;
  }

  /** @return the session cookie's value among {@code cookies}, null if absent. */
  public static String sessionIdOf(Cookie[] cookies) {
    if (cookies == null) return null;
    for (Cookie cookie : cookies) {
      if (SESSION_COOKIE.equals(cookie.getName())) return cookie.getValue();
    }
    return null;
  }

  @Override
  public void setSessionCookie(String sessionId, boolean secure) {
    writeCookie(sessionId, (int) SessionService.LIFETIME.toSeconds(), secure);
  }

  @Override
  public void clearSessionCookie(boolean secure) {
    writeCookie("", 0, secure);
  }

  private void writeCookie(String value, int maxAgeSeconds, boolean secure) {
    Cookie cookie = new Cookie(SESSION_COOKIE, value);
    cookie.setPath("/");
    cookie.setMaxAge(maxAgeSeconds);
    cookie.setHttpOnly(true);
    cookie.setSecure(secure);
    cookie.setAttribute("SameSite", "Strict");
    res.addCookie(cookie);
  }
}
