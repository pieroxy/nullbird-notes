package net.pieroxy.nullbird.storage;

import java.util.regex.Pattern;

/**
 * A password protected note's text: its title in clear, then {@link #PREFIX} and the body
 * encrypted by the web app, in base64, on a second and last line. The server can't read the body;
 * it only tells such a text apart, so as not to merge it or publish it.
 */
public final class EncryptedText {
  public static final String PREFIX = "nbenc1:";
  private static final Pattern PATTERN = Pattern.compile("[^\n]*\n" + Pattern.quote(PREFIX) + "[A-Za-z0-9+/]+={0,2}");

  private EncryptedText() {}

  public static boolean is(String text) {
    return text != null && PATTERN.matcher(text).matches();
  }
}
