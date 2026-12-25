package net.pieroxy.notes.api.implementations.vault;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.notes.services.NoteService;
import net.pieroxy.nullbird.sync.Vault;
import net.pieroxy.nullbird.sync.VaultKeys;

/**
 * Creates the logged-in user's vault, or replaces it (a new vault password), unless it changed
 * since {@code baseRevision}: two devices can't each create one.
 */
@Endpoint(method = ApiMethod.POST)
public class SaveVaultApi extends AbstractAuthenticatedEndpoint<SaveVaultApiInput, SaveVaultApiOutput> {
  public SaveVaultApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public SaveVaultApiOutput processAuthenticated(SaveVaultApiInput input) throws Exception {
    NoteService notes = serviceProvider.get(NoteService.class);
    Vault saved = notes.saveVault(input.getUsername(), input.getBaseRevision(), input.getKeys());
    return saved != null ? new SaveVaultApiOutput(true, saved) : new SaveVaultApiOutput(false, notes.vault(input.getUsername()));
  }
}

@TypeScriptType
class SaveVaultApiInput extends AuthenticatedApiInput {
  /** The revision of the vault replaced; 0 to create it. */
  @Required
  private int baseRevision;
  @Required
  private VaultKeys keys;

  public int getBaseRevision() {
    return baseRevision;
  }

  public void setBaseRevision(int baseRevision) {
    this.baseRevision = baseRevision;
  }

  public VaultKeys getKeys() {
    return keys;
  }

  public void setKeys(VaultKeys keys) {
    this.keys = keys;
  }
}

/**
 * @param saved false if the vault had changed since {@code baseRevision}: nothing was saved.
 * @param vault the vault now; absent if not saved and there's none.
 */
@TypeScriptType
record SaveVaultApiOutput(@Required boolean saved, Vault vault) {}
