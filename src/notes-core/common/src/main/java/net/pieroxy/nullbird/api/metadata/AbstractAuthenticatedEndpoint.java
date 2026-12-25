package net.pieroxy.nullbird.api.metadata;

import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.services.SessionService;

/**
 * Base for every endpoint that requires a logged-in session. {@link #process} checks the session
 * cookie, and that the account the request is for (see {@link ApiContext#getAccount}) is logged in
 * there, before the endpoint's own logic runs, via a {@code final} override, so there's no check to
 * forget. The endpoint then reads the caller's identity from {@link AuthenticatedApiInput}.
 */
public abstract class AbstractAuthenticatedEndpoint<I extends AuthenticatedApiInput, O> extends AbstractApiEndpoint<I, O> {
  protected final IServiceProvider serviceProvider;

  protected AbstractAuthenticatedEndpoint(IServiceProvider serviceProvider) {
    this.serviceProvider = serviceProvider;
  }

  @Override
  public final O process(I input, ApiContext context) throws Exception {
    authenticate(serviceProvider, input, context);
    return processAuthenticated(input);
  }

  public abstract O processAuthenticated(I input) throws Exception;

  /**
   * Fills {@code input}'s identity from the session cookie and the account the request names, and
   * records the login's use.
   *
   * @throws NotAuthenticatedException if there's no valid session, or the account isn't logged in there.
   * @throws InvalidInputException if the request, with a valid session, names no account: a webapp of
   *     another build, which the build check should have stopped already.
   */
  static void authenticate(IServiceProvider serviceProvider, AuthenticatedApiInput input, ApiContext context) {
    String sessionId = context.getSessionId();
    SessionService sessions = serviceProvider.getSessionService();
    if (sessions.get(sessionId) == null) throw new NotAuthenticatedException("Session expired.");
    String account = context.getAccount();
    if (account == null) throw new InvalidInputException("The request names no account.");
    SessionService.Login login = sessions.use(sessionId, account);
    if (login == null) {
      throw new NotAuthenticatedException("Session expired.");
    }
    if (sessions.cookieRefreshDue(login.getSession())) {
      context.setSessionCookie(sessionId, serviceProvider.getSettingsService().isSessionCookieSecure());
    }
    input.setSessionId(sessionId);
    input.setUsername(login.getUsername());
    input.setClientAddress(context.getRemoteAddr());
  }
}
