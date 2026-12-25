package net.pieroxy.nullbird.api.metadata;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import net.pieroxy.nullbird.services.SessionService;
import net.pieroxy.nullbird.services.WebApp;

/**
 * The session cookie is HttpOnly (out of reach of any script) and SameSite=Strict (never sent
 * along with a request initiated by another site). The account a request is for comes in
 * {@link #ACCOUNT_HEADER}.
 */
public class ServletApiContext implements ApiContext {
  /** The account a request is for: its username (ASCII only, see UserCredential), as is. */
  public static final String ACCOUNT_HEADER = "X-Notes-User";

  private static final String ACCOUNT_ATTRIBUTE = ServletApiContext.class.getName() + ".account";

  private final HttpServletRequest req;
  private final HttpServletResponse res;
  private final WebApp app;

  public ServletApiContext(HttpServletRequest req, HttpServletResponse res, WebApp app) {
    this.req = req;
    this.res = res;
    this.app = app;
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
    return sessionIdOf(req, app);
  }

  @Override
  public String getAccount() {
    return accountOf(req);
  }

  /** @return the account {@code req} is for, from {@link #setAccount} if it was called, else {@link #ACCOUNT_HEADER}; null if absent. */
  public static String accountOf(HttpServletRequest req) {
    String account = (String) req.getAttribute(ACCOUNT_ATTRIBUTE);
    if (account == null) account = req.getHeader(ACCOUNT_HEADER);
    return account == null || account.isEmpty() ? null : account;
  }

  /**
   * For a plain link, which can't send the header: the account it names otherwise, for the access log
   * too. Only that one counts then: naming none (null) is no account, whatever the header says.
   */
  public static void setAccount(HttpServletRequest req, String account) {
    req.setAttribute(ACCOUNT_ATTRIBUTE, account == null ? "" : account);
  }

  /** @return the value of {@code app}'s session cookie, null if absent. */
  public static String sessionIdOf(HttpServletRequest req, WebApp app) {
    Cookie[] cookies = req.getCookies();
    if (cookies == null) return null;
    for (Cookie cookie : cookies) {
      if (app.sessionCookie().equals(cookie.getName())) return cookie.getValue();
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
    Cookie cookie = new Cookie(app.sessionCookie(), value);
    cookie.setPath("/");
    cookie.setMaxAge(maxAgeSeconds);
    cookie.setHttpOnly(true);
    cookie.setSecure(secure);
    cookie.setAttribute("SameSite", "Strict");
    res.addCookie(cookie);
  }
}
