package net.pieroxy.notes.api.implementations.admin;

import net.pieroxy.notes.api.metadata.AbstractAdminEndpoint;
import net.pieroxy.notes.api.metadata.ApiMethod;
import net.pieroxy.notes.api.metadata.AuthenticatedApiInput;
import net.pieroxy.notes.api.metadata.Endpoint;
import net.pieroxy.notes.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.IServiceProvider;

import java.util.logging.Logger;

/** Stops listening for mail: "mailIn" leaves config.json. */
@Endpoint(method = ApiMethod.POST)
public class AdminDeactivateMailInApi extends AbstractAdminEndpoint<AdminDeactivateMailInApiInput, AdminResult> {
  private final static Logger LOGGER = Logger.getLogger(AdminDeactivateMailInApi.class.getName());

  public AdminDeactivateMailInApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public AdminResult processAdmin(AdminDeactivateMailInApiInput input) throws Exception {
    var settings = serviceProvider.getSettingsService();
    var mailIn = serviceProvider.getMailInService();
    if (settings.readSavedConfig().getMailIn() == null && mailIn.status().config() == null) return AdminResult.done();
    mailIn.configure(null);
    settings.updateSavedConfig(json -> json.remove("mailIn"));
    LOGGER.info("Admin \"" + input.getUsername() + "\" from " + input.getClientAddress() + " deactivated incoming mail");
    return AdminResult.done();
  }
}

@TypeScriptType
class AdminDeactivateMailInApiInput extends AuthenticatedApiInput {
}
