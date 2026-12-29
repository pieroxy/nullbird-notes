package net.pieroxy.tasks.api.implementations.mail;

import net.pieroxy.nullbird.api.metadata.AbstractAuthenticatedEndpoint;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.AuthenticatedApiInput;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;
import net.pieroxy.nullbird.services.IServiceProvider;

/** Whether tasks can be received by mail, and at which domain: each task's address is its {@code mail} option, at it. */
@Endpoint(method = ApiMethod.GET)
public class TaskMailApi extends AbstractAuthenticatedEndpoint<TaskMailApiInput, TaskMailApiOutput> {
  public TaskMailApi(IServiceProvider serviceProvider) {
    super(serviceProvider);
  }

  @Override
  public TaskMailApiOutput processAuthenticated(TaskMailApiInput input) {
    return new TaskMailApiOutput(serviceProvider.getMailInService().domain());
  }
}

/** @param domain absent while the server doesn't receive mail. */
@TypeScriptType
record TaskMailApiOutput(String domain) {
}

@TypeScriptType
class TaskMailApiInput extends AuthenticatedApiInput {
}
