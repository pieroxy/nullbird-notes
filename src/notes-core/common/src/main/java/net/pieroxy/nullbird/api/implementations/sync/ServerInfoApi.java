package net.pieroxy.nullbird.api.implementations.sync;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;

/** The server's limits, for clients to check a note before pushing it. */
@Endpoint(method = ApiMethod.GET)
public class ServerInfoApi extends AbstractAuthenticatedEndpoint<ServerInfoApiInput, ServerInfoApiOutput> {
  public ServerInfoApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public ServerInfoApiOutput processAuthenticated(ServerInfoApiInput input) {
    return new ServerInfoApiOutput(serviceProvider.getSettingsService().getMaxNoteSize());
  }
}

@TypeScriptType
class ServerInfoApiInput extends AuthenticatedApiInput {
}

@TypeScriptType
class ServerInfoApiOutput {
  /** The largest note content, in UTF-8 bytes. */
  @Required
  private long maxNoteSize;

  public ServerInfoApiOutput() {
  }

  public ServerInfoApiOutput(long maxNoteSize) {
    this.maxNoteSize = maxNoteSize;
  }

  public long getMaxNoteSize() {
    return maxNoteSize;
  }

  public void setMaxNoteSize(long maxNoteSize) {
    this.maxNoteSize = maxNoteSize;
  }
}
