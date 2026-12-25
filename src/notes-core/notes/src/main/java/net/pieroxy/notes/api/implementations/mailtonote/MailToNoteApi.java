package net.pieroxy.notes.api.implementations.mailtonote;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.config.MailToNoteAddress;
import net.pieroxy.nullbird.config.UserCredential;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.notes.services.MailToNoteService;

import java.util.List;

/** The logged-in user's mail-to-note addresses, oldest first. */
@Endpoint(method = ApiMethod.GET)
public class MailToNoteApi extends AbstractAuthenticatedEndpoint<MailToNoteApiInput, MailToNoteStatus> {
  public MailToNoteApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public MailToNoteStatus processAuthenticated(MailToNoteApiInput input) throws Exception {
    String domain = serviceProvider.getMailInService().domain();
    UserCredential user = serviceProvider.getSettingsService().getUser(input.getUsername());
    List<MailToNoteAddress> addresses = user == null ? List.of() : user.getMailToNote();
    return new MailToNoteStatus(domain != null, MailToNoteService.MAX_ADDRESSES, addresses.stream()
        .map(a -> new MailToNoteEntry(a.getId(), domain == null ? null : a.getId() + "@" + domain, a.getTags(), a.getCreatedAt())).toList());
  }
}

/**
 * @param available the server receives mail: addresses can be made, and used.
 * @param max       the most addresses a user can have.
 */
@TypeScriptType
record MailToNoteStatus(@Required boolean available, @Required int max, @Required List<MailToNoteEntry> addresses) {
}

/**
 * @param address   absent while the server doesn't receive mail.
 * @param createdAt ISO 8601.
 */
@TypeScriptType
record MailToNoteEntry(@Required String id, String address, @Required List<String> tags, String createdAt) {
}

@TypeScriptType
class MailToNoteApiInput extends AuthenticatedApiInput {
}
