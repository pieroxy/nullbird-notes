package net.pieroxy.notes.api.implementations.vault;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.NoteService;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.sync.Vault;

/** The logged-in user's vault, to unlock their password protected notes. */
@Endpoint(method = ApiMethod.POST)
public class VaultApi extends AbstractAuthenticatedEndpoint<VaultApiInput, VaultApiOutput> {
  public VaultApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public VaultApiOutput processAuthenticated(VaultApiInput input) throws Exception {
    return new VaultApiOutput(serviceProvider.get(NoteService.class).vault(input.getUsername()));
  }
}

@TypeScriptType
class VaultApiInput extends AuthenticatedApiInput {}

/** @param vault absent while the user has none. */
@TypeScriptType
record VaultApiOutput(Vault vault) {}
