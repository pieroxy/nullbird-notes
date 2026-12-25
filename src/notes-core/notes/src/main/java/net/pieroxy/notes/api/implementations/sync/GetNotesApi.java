package net.pieroxy.notes.api.implementations.sync;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.NoteService;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.sync.NoteRequest;
import net.pieroxy.nullbird.sync.NotesResult;

import java.util.List;

/** Notes' contents, as splices of the revisions the client already has. POST: the list can outgrow a URL. */
@Endpoint(method = ApiMethod.POST)
public class GetNotesApi extends AbstractAuthenticatedEndpoint<GetNotesApiInput, NotesResult> {
  public GetNotesApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public NotesResult processAuthenticated(GetNotesApiInput input) throws Exception {
    return serviceProvider.get(NoteService.class).getNotes(input.getUsername(), input.getNotes());
  }
}

@TypeScriptType
class GetNotesApiInput extends AuthenticatedApiInput {
  @Required
  private List<NoteRequest> notes;

  public List<NoteRequest> getNotes() {
    return notes;
  }

  public void setNotes(List<NoteRequest> notes) {
    this.notes = notes;
  }
}
