package net.pieroxy.nullbird.mail;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** Connections in progress per client IP, up to a maximum each. */
class ClientLimit {
  private final int max;
  private final Map<String, Integer> counts = new ConcurrentHashMap<>();

  ClientLimit(int max) {
    this.max = max;
  }

  /** @return false, counting nothing, if the client is at the maximum already. */
  boolean acquire(String ip) {
    boolean[] acquired = {false};
    counts.compute(ip, (k, n) -> {
      int count = n == null ? 0 : n;
      if (count >= max) return n;
      acquired[0] = true;
      return count + 1;
    });
    return acquired[0];
  }

  /** After each successful {@link #acquire}. */
  void release(String ip) {
    counts.computeIfPresent(ip, (k, n) -> n <= 1 ? null : n - 1);
  }
}
