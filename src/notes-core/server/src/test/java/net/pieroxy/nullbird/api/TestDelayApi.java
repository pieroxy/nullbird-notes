package net.pieroxy.nullbird.api;

import net.pieroxy.nullbird.api.metadata.ApiContext;
import net.pieroxy.nullbird.api.metadata.ApiMethod;
import net.pieroxy.nullbird.api.metadata.BaseApiEndpoint;
import net.pieroxy.nullbird.api.metadata.Endpoint;
import net.pieroxy.nullbird.api.metadata.InvalidInputException;

import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;

/** Test only: answers {@code value} after {@code delayMillis}, or fails with a 400 if {@code fail}, a 500 if {@code crash}. */
@Endpoint(method = ApiMethod.GET)
public class TestDelayApi extends BaseApiEndpoint<TestDelayApi.Input, TestDelayApi.Output> {
  public static class Input {
    long delayMillis;
    String value;
    boolean fail;
    boolean crash;
  }

  public static class Output {
    String value;
  }

  @Override
  public CompletableFuture<Output> processAsync(Input input, ApiContext context) {
    Executor later = CompletableFuture.delayedExecutor(input.delayMillis, TimeUnit.MILLISECONDS);
    return CompletableFuture.supplyAsync(() -> {
      if (input.fail) throw new InvalidInputException("Failed on purpose.");
      if (input.crash) throw new IllegalStateException("Could not read /secret/path");
      Output output = new Output();
      output.value = input.value;
      return output;
    }, later);
  }
}
