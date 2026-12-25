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

/** Replaces the tags of one of the logged-in user's mail-to-note addresses. */
@Endpoint(method = ApiMethod.POST)
public class SetMailToNoteTagsApi extends AbstractAuthenticatedEndpoint<SetMailToNoteTagsApiInput, MailToNoteResult> {
  public SetMailToNoteTagsApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public MailToNoteResult processAuthenticated(SetMailToNoteTagsApiInput input) throws Exception {
    try {
      boolean found = serviceProvider.get(MailToNoteService.class).setTags(input.getUsername(), input.getId(), input.getTags());
      return found ? MailToNoteResult.done() : MailToNoteResult.refused(MailToNoteResult.GONE);
    } catch (IllegalArgumentException e) {
      return MailToNoteResult.refused(e.getMessage());
    }
  }
}

@TypeScriptType
class SetMailToNoteTagsApiInput extends AuthenticatedApiInput {
  @Required
  private String id;
  @Required
  private List<String> tags;

  public String getId() {
    return id;
  }

  public void setId(String id) {
    this.id = id;
  }

  public List<String> getTags() {
    return tags;
  }

  public void setTags(List<String> tags) {
    this.tags = tags;
  }
}
