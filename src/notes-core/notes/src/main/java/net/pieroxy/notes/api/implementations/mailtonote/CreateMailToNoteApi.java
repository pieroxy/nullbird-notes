package net.pieroxy.notes.api.implementations.mailtonote;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.notes.services.MailToNoteService;

import java.util.List;
import java.util.logging.Logger;

/** A new mail-to-note address for the logged-in user. */
@Endpoint(method = ApiMethod.POST)
public class CreateMailToNoteApi extends AbstractAuthenticatedEndpoint<CreateMailToNoteApiInput, MailToNoteResult> {
  private final static Logger LOGGER = Logger.getLogger(CreateMailToNoteApi.class.getName());

  public CreateMailToNoteApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public MailToNoteResult processAuthenticated(CreateMailToNoteApiInput input) throws Exception {
    try {
      var address = serviceProvider.get(MailToNoteService.class).createAddress(input.getUsername(), input.getTags());
      LOGGER.info("User \"" + input.getUsername() + "\" created the mail-to-note address " + MailToNoteResult.shortId(address.getId())
          + "… from " + input.getClientAddress());
      return MailToNoteResult.done();
    } catch (IllegalArgumentException e) {
      return MailToNoteResult.refused(e.getMessage());
    }
  }
}

@TypeScriptType
class CreateMailToNoteApiInput extends AuthenticatedApiInput {
  @Required
  private List<String> tags;

  public List<String> getTags() {
    return tags;
  }

  public void setTags(List<String> tags) {
    this.tags = tags;
  }
}
