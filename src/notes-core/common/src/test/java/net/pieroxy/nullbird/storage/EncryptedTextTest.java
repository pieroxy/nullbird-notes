package net.pieroxy.nullbird.storage;

import org.junit.Test;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public class EncryptedTextTest {
  @Test
  public void isATitleThenTheBodyEncryptedOnASecondAndLastLine() {
    assertTrue(EncryptedText.is("Card\nnbenc1:AbC+/9=="));
    assertTrue(EncryptedText.is("\nnbenc1:AbC"));
    assertFalse("nothing encrypted", EncryptedText.is("Card\nnbenc1:"));
    assertFalse("a third line", EncryptedText.is("Card\nnbenc1:AbC\n"));
    assertFalse("not base64", EncryptedText.is("Card\nnbenc1:AbC def"));
    assertFalse("not the second line", EncryptedText.is("Card\n\nnbenc1:AbC"));
    assertFalse(EncryptedText.is("nbenc1:AbC"));
    assertFalse(EncryptedText.is(null));
  }
}
