package net.pieroxy.notes.api.implementations.publish;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.InvalidInputException;
import net.pieroxy.nullbird.api.metadata.NotFoundException;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.notes.services.NoteService;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.storage.UserNoteStore;

/** The note's public link stops working. */
@Endpoint(method = ApiMethod.POST)
public class UnpublishNoteApi extends AbstractAuthenticatedEndpoint<UnpublishNoteApiInput, UnpublishNoteApiOutput> {
  public UnpublishNoteApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public UnpublishNoteApiOutput processAuthenticated(UnpublishNoteApiInput input) throws Exception {
    if (!UserNoteStore.NOTE_ID_PATTERN.matcher(input.getNoteId()).matches()) throw new InvalidInputException("Invalid noteId.");
    if (!serviceProvider.get(NoteService.class).unpublish(input.getUsername(), input.getNoteId())) throw new NotFoundException("No such note.");
    return new UnpublishNoteApiOutput();
  }
}

@TypeScriptType
class UnpublishNoteApiInput extends AuthenticatedApiInput {
  @Required
  private String noteId;

  public String getNoteId() {
    return noteId;
  }

  public void setNoteId(String noteId) {
    this.noteId = noteId;
  }
}

@TypeScriptType
class UnpublishNoteApiOutput {
}
