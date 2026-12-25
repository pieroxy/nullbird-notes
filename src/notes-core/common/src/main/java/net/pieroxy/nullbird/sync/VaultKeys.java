package net.pieroxy.nullbird.sync;

import net.pieroxy.nullbird.api.metadata.Required;
import net.pieroxy.nullbird.api.metadata.TypeScriptType;

import java.util.regex.Pattern;

/**
 * What the web app needs to read the user's password protected notes (see EncryptedText): the key
 * their bodies are encrypted with, wrapped twice. The server only checks the fields' format.
 *
 * @param kdf                how the vault password's key is derived, with {@code salt} and {@code iterations}.
 * @param salt               base64.
 * @param wrappedKey         base64: by the vault password's key.
 * @param recoveryWrappedKey base64: by the recovery key.
 */
@TypeScriptType
public record VaultKeys(@Required String kdf, @Required String salt, @Required int iterations, @Required String wrappedKey,
                        @Required String recoveryWrappedKey) {
  static final int MIN_ITERATIONS = 100_000;
  static final int MAX_ITERATIONS = 10_000_000;
  private static final Pattern KDF = Pattern.compile("[A-Za-z0-9-]{1,32}");
  private static final Pattern BASE64 = Pattern.compile("[A-Za-z0-9+/]{1,1024}={0,2}");

  /** @return why it can't be stored; null if it can. */
  public String invalid() {
    if (kdf == null || !KDF.matcher(kdf).matches()) return "Invalid kdf.";
    if (iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
      return "iterations must be " + MIN_ITERATIONS + " to " + MAX_ITERATIONS + ".";
    }
    for (String field : new String[]{salt, wrappedKey, recoveryWrappedKey}) {
      if (field == null || !BASE64.matcher(field).matches()) return "salt, wrappedKey and recoveryWrappedKey must be base64.";
    }
    return null;
  }
}
