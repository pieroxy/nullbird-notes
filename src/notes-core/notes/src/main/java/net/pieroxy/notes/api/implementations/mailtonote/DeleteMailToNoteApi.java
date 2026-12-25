package net.pieroxy.notes.api.implementations.mailtonote;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.notes.services.MailToNoteService;

import java.util.logging.Logger;

/** Deletes one of the logged-in user's mail-to-note addresses: mail to it is refused from then on. */
@Endpoint(method = ApiMethod.POST)
public class DeleteMailToNoteApi extends AbstractAuthenticatedEndpoint<DeleteMailToNoteApiInput, MailToNoteResult> {
  private final static Logger LOGGER = Logger.getLogger(DeleteMailToNoteApi.class.getName());

  public DeleteMailToNoteApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public MailToNoteResult processAuthenticated(DeleteMailToNoteApiInput input) throws Exception {
    if (!serviceProvider.get(MailToNoteService.class).removeAddress(input.getUsername(), input.getId())) return MailToNoteResult.done();
    LOGGER.info("User \"" + input.getUsername() + "\" deleted the mail-to-note address " + MailToNoteResult.shortId(input.getId())
        + "… from " + input.getClientAddress());
    return MailToNoteResult.done();
  }
}

@TypeScriptType
class DeleteMailToNoteApiInput extends AuthenticatedApiInput {
  @Required
  private String id;

  public String getId() {
    return id;
  }

  public void setId(String id) {
    this.id = id;
  }
}
