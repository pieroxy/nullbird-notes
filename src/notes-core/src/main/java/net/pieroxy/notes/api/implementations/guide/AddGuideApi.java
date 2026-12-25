package net.pieroxy.notes.api.implementations.guide;

import net.pieroxy.notes.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.notes.api.metadata.ApiMethod;
import net.pieroxy.notes.api.metadata.AuthenticatedApiInput;
import net.pieroxy.notes.api.metadata.Endpoint;
import net.pieroxy.notes.api.metadata.Required;
import net.pieroxy.notes.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.GuideService;
import net.pieroxy.notes.services.IServiceProvider;

/** Adds the guide to the logged-in user's notes again, the admin part too for an admin (see GuideService). */
@Endpoint(method = ApiMethod.POST)
public class AddGuideApi extends AbstractAuthenticatedEndpoint<AddGuideApiInput, AddGuideApiOutput> {
  public AddGuideApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public AddGuideApiOutput processAuthenticated(AddGuideApiInput input) throws Exception {
    return new AddGuideApiOutput(serviceProvider.get(GuideService.class).addGuide(input.getUsername()));
  }
}

@TypeScriptType
class AddGuideApiInput extends AuthenticatedApiInput {}

/** @param added the number of notes added. */
@TypeScriptType
record AddGuideApiOutput(@Required int added) {}
