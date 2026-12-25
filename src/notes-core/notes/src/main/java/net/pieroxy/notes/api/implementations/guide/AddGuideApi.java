package net.pieroxy.notes.api.implementations.guide;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.GuideService;
import net.pieroxy.nullbird.services.IServiceProvider;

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
