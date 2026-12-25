package net.pieroxy.nullbird.api.implementations.auth;

import net.pieroxy.nullbird.api.metadata.AbstractApiEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiContext;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.InvalidInputException;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;

/**
 * Logs the account the request names out of the session, the other accounts logged in there kept.
 * Not authenticated: logging out with an already expired session must still clear the cookie,
 * cleared once no account is left.
 */
@Endpoint(method = ApiMethod.POST)
public class LogoutApi extends AbstractApiEndpoint<LogoutApiInput, LogoutApiOutput> {
  private final IServiceProvider serviceProvider;

  public LogoutApi(IServiceProvider serviceProvider) {
    this.serviceProvider = serviceProvider;
  }

  @Override
  public LogoutApiOutput process(LogoutApiInput input, ApiContext context) {
    String account = context.getAccount();
    if (account == null) throw new InvalidInputException("The request names no account.");
    if (!serviceProvider.getSessionService().logout(context.getSessionId(), account)) {
      context.clearSessionCookie(serviceProvider.getSettingsService().isSessionCookieSecure());
    }
    return new LogoutApiOutput();
  }
}

@TypeScriptType
class LogoutApiInput {
}

@TypeScriptType
class LogoutApiOutput {
}
