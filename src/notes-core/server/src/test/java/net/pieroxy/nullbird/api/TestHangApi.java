package net.pieroxy.nullbird.api;

import net.pieroxy.nullbird.api.metadata.ApiContext;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.BaseApiEndpoint;
import net.pieroxy.nullbird.api.metadata.Endpoint;

import java.util.concurrent.CompletableFuture;

/** Test only: never answers, to hit the async timeout. */
@Endpoint(method = ApiMethod.GET)
public class TestHangApi extends BaseApiEndpoint<TestHangApi.Input, Object> {
  public static class Input {
  }

  @Override
  public CompletableFuture<Object> processAsync(Input input, ApiContext context) {
    return new CompletableFuture<>();
  }

  @Override
  protected long asyncTimeoutMillis() {
    return 300;
  }
}
