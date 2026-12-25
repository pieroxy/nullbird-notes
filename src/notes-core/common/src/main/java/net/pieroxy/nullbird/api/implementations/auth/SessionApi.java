package net.pieroxy.nullbird.api.implementations.auth;

import net.pieroxy.nullbird.api.metadata.AbstractApiEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiContext;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.config.UserCredential;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.SessionService;

import java.util.ArrayList;
import java.util.List;

/**
 * Tells the webapp which accounts its session cookie (which it can't read) has logged in, so a
 * reload restores the logged-in state. Never requires authentication itself: "none" is a valid
 * answer. A stale cookie is cleared. The account the request names, if any (the tab's), counts as
 * opened anew: its last login.
 */
@Endpoint(method = ApiMethod.GET)
public class SessionApi extends AbstractApiEndpoint<SessionApiInput, SessionApiOutput> {
  private final IServiceProvider serviceProvider;

  public SessionApi(IServiceProvider serviceProvider) {
    this.serviceProvider = serviceProvider;
  }

  @Override
  public SessionApiOutput process(SessionApiInput input, ApiContext context) {
    String sessionId = context.getSessionId();
    SessionService sessions = serviceProvider.getSessionService();
    SessionService.Session session = sessions.get(sessionId);
    boolean secure = serviceProvider.getSettingsService().isSessionCookieSecure();
    if (session == null && sessionId != null) {
      context.clearSessionCookie(secure);
    } else if (session != null && sessions.cookieRefreshDue(session)) {
      context.setSessionCookie(sessionId, secure);
    }
    List<SessionAccount> accounts = new ArrayList<>();
    if (session == null) return new SessionApiOutput(accounts);
    sessions.resume(sessionId, context.getAccount());
    for (SessionService.Login login : session.getLogins()) {
      // As credentials.json says now: it may have changed since the login.
      UserCredential user = serviceProvider.getSettingsService().getUser(login.getUsername());
      accounts.add(new SessionAccount(login.getUsername(), user != null && user.isAdmin()));
    }
    return new SessionApiOutput(accounts);
  }
}

@TypeScriptType
class SessionApiInput {
}

/** An account logged in on the session. */
@TypeScriptType
class SessionAccount {
  @Required
  private String username;
  @Required
  private boolean admin;

  public SessionAccount() {
  }

  public SessionAccount(String username, boolean admin) {
    this.username = username;
    this.admin = admin;
  }

  public String getUsername() {
    return username;
  }

  public void setUsername(String username) {
    this.username = username;
  }

  public boolean isAdmin() {
    return admin;
  }

  public void setAdmin(boolean admin) {
    this.admin = admin;
  }
}

@TypeScriptType
class SessionApiOutput {
  /** In the order they were logged in on this session; empty if none. */
  @Required
  private List<SessionAccount> accounts;

  public SessionApiOutput() {
  }

  public SessionApiOutput(List<SessionAccount> accounts) {
    this.accounts = accounts;
  }

  public List<SessionAccount> getAccounts() {
    return accounts;
  }

  public void setAccounts(List<SessionAccount> accounts) {
    this.accounts = accounts;
  }
}
