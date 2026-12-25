package net.pieroxy.notes.api.implementations.notes;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.notes.export.ImportSummary;
import net.pieroxy.notes.services.ImportService;
import net.pieroxy.nullbird.services.IServiceProvider;

/** Runs the import the caller uploaded to /import (see ImportServlet), as its token says. */
@Endpoint(method = ApiMethod.POST)
public class ImportRunApi extends AbstractAuthenticatedEndpoint<ImportRunApiInput, ImportSummary> {

  public ImportRunApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public ImportSummary processAuthenticated(ImportRunApiInput input) throws Exception {
    return serviceProvider.get(ImportService.class).run(input.getUsername(), input.getClientAddress(), input.getToken());
  }
}

@TypeScriptType
class ImportRunApiInput extends AuthenticatedApiInput {
  @Required
  private String token;

  public String getToken() {
    return token;
  }

  public void setToken(String token) {
    this.token = token;
  }
}
