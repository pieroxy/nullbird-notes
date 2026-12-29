package net.pieroxy.tasks.api.implementations.mail;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.InvalidInputException;
import net.pieroxy.nullbird.api.metadata.NotFoundException;
import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;
import net.pieroxy.nullbird.storage.UserNoteStore;
import net.pieroxy.tasks.services.TaskService;

/** Gives a task a mail-to-task address, or keeps the one it has; or takes it away. */
@Endpoint(method = ApiMethod.POST)
public class SetTaskMailApi extends AbstractAuthenticatedEndpoint<SetTaskMailApiInput, SetTaskMailApiOutput> {
  public SetTaskMailApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public SetTaskMailApiOutput processAuthenticated(SetTaskMailApiInput input) throws Exception {
    if (!UserNoteStore.NOTE_ID_PATTERN.matcher(input.getTaskId()).matches()) throw new InvalidInputException("Invalid taskId.");
    TaskService tasks = serviceProvider.get(TaskService.class);
    if (!input.isOn()) {
      if (!tasks.disableMail(input.getUsername(), input.getTaskId())) throw new NotFoundException("No such task: it may not be synced yet.");
      return new SetTaskMailApiOutput(null);
    }
    if (serviceProvider.getMailInService().domain() == null) throw new InvalidInputException("This server doesn't receive mail.");
    String mail = tasks.enableMail(input.getUsername(), input.getTaskId());
    if (mail == null) throw new NotFoundException("No such task: it may not be synced yet.");
    return new SetTaskMailApiOutput(mail);
  }
}

@TypeScriptType
class SetTaskMailApiInput extends AuthenticatedApiInput {
  @Required
  private String taskId;
  @Required
  private boolean on;

  public String getTaskId() {
    return taskId;
  }

  public void setTaskId(String taskId) {
    this.taskId = taskId;
  }

  public boolean isOn() {
    return on;
  }

  public void setOn(boolean on) {
    this.on = on;
  }
}

/** @param mail its address's ID, as its {@code mail} option has it; absent once off. */
@TypeScriptType
record SetTaskMailApiOutput(String mail) {
}
