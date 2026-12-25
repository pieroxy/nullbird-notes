package net.pieroxy.nullbird.api.metadata;

/** Turned into an HTTP 400 by {@link BaseApiEndpoint}: the client sent something malformed. */
public class InvalidInputException extends RuntimeException {
  public InvalidInputException(String message) {
    super(message);
  }
}
